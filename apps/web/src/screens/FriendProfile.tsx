import { useState } from 'react';
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { BackButton } from '@/components/BackButton';
import { LoadFailed } from '@/components/LoadFailed';
import { Loader } from '@/components/Loader';
import { Records } from '@/components/Records';
import {
  ago,
  fetchFriendProfile,
  fetchFriendWords,
  removeFriend,
  presenceText,
  type FriendProfile as FriendProfileData,
} from '@/lib/friends';
import { gameLabel, modeLabel } from '@/lib/labels';
import { FavoriteCard, Highlights, NowCard, ProfileHero } from '@/components/profile/ProfileParts';
import './profile.css';

const route = getRouteApi('/tabs/amigos/$username');

function Details({ data: raw }: { data: FriendProfileData }) {
  // Campos novos podem faltar (resposta de uma API ainda não atualizada): a tela não quebra.
  const data: FriendProfileData = {
    ...raw,
    online: raw.online ?? false,
    lastSeenAt: raw.lastSeenAt ?? null,
    lastPlayed: raw.lastPlayed ?? null,
    stats: raw.stats ?? null,
  };
  const words = useQuery({
    queryKey: ['friend-words', data.username],
    queryFn: () => fetchFriendWords(data.username),
    retry: false,
    enabled: !data.recordsHidden,
  });
  const info = data.profile;
  return (
    <div className="pfv-page">
      <div className="pfv-top">
        <ProfileHero
          username={data.username}
          title={`@${data.username}`}
          bio={info?.bio}
          avatarColor={info?.avatarColor}
          status={data.online || data.lastSeenAt ? presenceText(data) : undefined}
          online={data.online}
          since={info?.memberSince}
          actions={
            <Link to="/ranking" search={{ quem: 'friends' }} className="btn ghost pfv-btn" data-sfx="select">
              Ranking entre amigos
            </Link>
          }
        />
        <div className="pfv-side">
          {data.online && <NowCard activity={data.activity} />}
          <FavoriteCard game={info?.favoriteGame} />
        </div>
      </div>
      <Highlights stats={data.stats} hidden={data.recordsHidden} />
      {!data.online && data.lastPlayed && !data.recordsHidden && (
        <p className="mono pfv-since">
          Último jogo: {gameLabel(data.lastPlayed.game)} · {modeLabel(data.lastPlayed.mode)} · {ago(data.lastPlayed.playedAt)}
        </p>
      )}
      {data.stats ? (
        <>
          <h2 className="pfv-h">Recordes</h2>
          <Records stats={data.stats} words={words.data ?? (words.isError ? null : undefined)} />
        </>
      ) : null}
      <RemoveFriend username={data.username} />
    </div>
  );
}

/** Desfazer a amizade: fica aqui no perfil (longe dos toques da lista) e pede confirmação. */
function RemoveFriend({ username }: { username: string }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => removeFriend(username),
    onSuccess: async () => {
      // Amigos novos ou removidos mudam o recorte "Amigos" do ranking.
      void queryClient.invalidateQueries({ queryKey: ['ranking'] });
      await queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.removeQueries({ queryKey: ['friend-profile', username] });
      await navigate({ to: '/amigos' });
    },
    onError: () => setError('Não deu para remover agora. Tente de novo.'),
  });
  return (
    <section className="pf-danger" aria-label="Remover amigo">
      {error && (
        <p className="acc-failure mono" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn ghost"
        data-sfx="remove"
        disabled={remove.isPending}
        onClick={() => setAsking(true)}
      >
        {remove.isPending ? 'Removendo...' : `Remover @${username} dos amigos`}
      </button>
      <ConfirmDialog
        open={asking}
        title="Remover amigo?"
        text={`@${username} sai da sua lista de amigos e vocês deixam de aparecer no ranking um do outro. Para voltar, é preciso pedir amizade de novo.`}
        confirmLabel="Remover"
        confirmSfx="remove"
        onConfirm={() => {
          setAsking(false);
          setError('');
          remove.mutate();
        }}
        onCancel={() => setAsking(false)}
      />
    </section>
  );
}

/**
 * Perfil de um amigo: se está online, quando entrou por último, o que jogou por último, a
 * dias seguidos e recordes. Só amigos veem.
 */
export function FriendProfile() {
  const { username } = route.useParams();
  const q = useQuery({
    queryKey: ['friend-profile', username],
    queryFn: () => fetchFriendProfile(username),
    retry: false,
    refetchInterval: 15_000,
  });

  return (
    <main className="pf">
      <BackButton to="/amigos" label="Amigos" />
      {q.isPending && q.fetchStatus !== 'paused' && <Loader label="Carregando perfil" />}
      {q.isPending && q.fetchStatus === 'paused' && (
        <LoadFailed what="o perfil" onRetry={() => void q.refetch()} />
      )}
      {q.isError && (
        <>
          <h1>@{username}</h1>
          <p className="lead">
            Não deu para abrir esse perfil. Só dá para ver o perfil de quem é seu amigo.
          </p>
          <Link to="/amigos" className="btn ghost">
            Voltar aos amigos
          </Link>
        </>
      )}
      {q.data && <Details data={q.data} />}
    </main>
  );
}
