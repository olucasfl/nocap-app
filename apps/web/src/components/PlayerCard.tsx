import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { acceptRequest, sendRequest, type RelationState } from '@/lib/friends';
import { FoxAvatar } from '@/components/HubArt';
import { sfx } from '@/lib/sfx';
import { at, muteMember, sendRoom, toggleSilence, transferHost, useRoom, type RoomMember, type RoomSnapshot } from '@/lib/rooms';
import './player-card.css';

export type CardRelation = RelationState | 'guest';

/** O selo de amizade de uma pessoa (spec 091, P4): o mesmo texto e cor em qualquer lista. */
export function relationBadge(rel: CardRelation): { text: string; tone: 'friend' | 'pending' | 'ask' | 'guest' } | null {
  if (rel === 'friends') return { text: 'Amigo', tone: 'friend' };
  if (rel === 'outgoing') return { text: 'Pedido enviado', tone: 'pending' };
  if (rel === 'incoming') return { text: 'Quer ser seu amigo', tone: 'ask' };
  if (rel === 'guest') return { text: 'Visitante', tone: 'guest' };
  return null;
}

/**
 * Cartão de jogador (spec 091, item 5): uma folha única aberta ao tocar numa pessoa. Mostra quem é, como vocês se
 * relacionam e as ações possíveis; as que não dá para fazer ficam apagadas e, ao tocar, explicam o motivo.
 */
export function PlayerCard({
  m,
  snapshot,
  me,
  relation,
  fur,
  onClose,
}: {
  m: RoomMember;
  snapshot: Pick<RoomSnapshot, 'hostId' | 'chat'>;
  me: string | undefined;
  relation: CardRelation;
  fur: string;
  onClose: () => void;
}) {
  // eu sou o líder e a pessoa é outra: posso tirar, passar a liderança e silenciar no chat da sala
  const leader = !!me && snapshot.hostId === me && m.id !== me;
  const canKick = leader;
  const serverMuted = snapshot.chat.muted.includes(m.id);
  const silenced = useRoom((s) => s.silenced.includes(m.id));
  const [passing, setPassing] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  const name = m.guest ? m.username : at(m.username);
  const badge = relationBadge(relation);

  useEffect(() => {
    sfx.tab?.();
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const friend = useMutation({
    mutationFn: () => (relation === 'incoming' ? acceptRequest(m.username) : sendRequest(m.username)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['friends'] });
      void queryClient.invalidateQueries({ queryKey: ['ranking'] });
      onClose();
    },
    onError: (e) => setNote(e instanceof Error ? e.message : 'Não deu para enviar o pedido agora.'),
  });

  const canAsk = relation === 'none' || relation === 'incoming';
  const profile = () => {
    if (relation === 'friends') {
      onClose();
      void navigate({ to: '/amigos/$username', params: { username: m.username } });
    } else
      setNote(
        relation === 'guest'
          ? 'Visitantes não têm perfil. Quem entra com conta aparece aqui como amigo ou pode receber um pedido.'
          : 'Só dá para ver o perfil de amigos. Peça amizade e, quando aceitar, o perfil abre aqui.',
      );
  };

  // no corpo da página: o lobby redefine as cores (vidro) e o cartão ficaria translúcido lá dentro
  return createPortal(
    <div className="pc-backdrop" onClick={onClose}>
      <div className="pc" role="dialog" aria-modal="true" aria-label={`Cartão de ${name}`} data-testid="player-card" onClick={(e) => e.stopPropagation()}>
        <div className="pc-head">
          <div className="pc-fox">
            <FoxAvatar fur={fur} />
          </div>
          <div className="pc-who">
            <b className="pc-name">{name}</b>
            <span className="mono pc-state">
              {!m.connected ? 'Sem conexão' : m.isHost ? 'Líder da sala' : m.ready ? 'Pronto' : 'Esperando'}
            </span>
            {badge && (
              <span className={`pc-badge ${badge.tone}`} data-testid="pc-badge">
                {badge.text}
              </span>
            )}
          </div>
          <button ref={close} type="button" className="pc-x" aria-label="Fechar" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="pc-actions">
          <button type="button" className={`pc-act${relation === 'friends' ? '' : ' dim'}`} aria-disabled={relation !== 'friends'} onClick={profile}>
            Ver perfil
          </button>
          {canAsk && (
            <button type="button" className="pc-act pri" disabled={friend.isPending} onClick={() => friend.mutate()} data-testid="pc-friend">
              {relation === 'incoming' ? 'Aceitar amizade' : 'Pedir amizade'}
            </button>
          )}
          {relation === 'outgoing' && (
            <button type="button" className="pc-act dim" aria-disabled="true" onClick={() => setNote('Você já mandou o pedido. Quando a pessoa aceitar, ela vira amiga.')}>
              Pedido enviado
            </button>
          )}
          {relation === 'guest' && (
            <button type="button" className="pc-act dim" aria-disabled="true" onClick={() => setNote('Amizade só existe entre contas. Convide a pessoa a criar uma conta para vocês se adicionarem.')}>
              Pedir amizade
            </button>
          )}
          {m.id !== me && (
            <button
              type="button"
              className="pc-act"
              data-testid="pc-silence"
              onClick={() => {
                toggleSilence(m.id);
                setNote(silenced ? `Você voltou a ouvir ${name} no chat.` : `Você não vê mais as mensagens de ${name} nesta sala. Só você é afetado.`);
              }}
            >
              {silenced ? 'Ouvir de novo' : 'Silenciar para mim'}
            </button>
          )}
          {leader && (
            <button
              type="button"
              className="pc-act"
              data-testid="pc-mute"
              onClick={() => {
                muteMember(m.id);
                setNote(serverMuted ? `${name} pode escrever no chat de novo.` : `${name} não pode escrever no chat da sala.`);
              }}
            >
              {serverMuted ? 'Liberar no chat' : 'Calar no chat da sala'}
            </button>
          )}
          {leader &&
            (passing ? (
              <button
                type="button"
                className="pc-act pri"
                data-testid="pc-host-confirm"
                onClick={() => {
                  if (!m.connected) {
                    setNote('Essa pessoa está sem conexão. Escolha alguém que está online.');
                    return;
                  }
                  transferHost(m.id);
                  onClose();
                }}
              >
                Confirmar: passar a liderança
              </button>
            ) : (
              <button
                type="button"
                className={`pc-act${m.connected ? '' : ' dim'}`}
                aria-disabled={!m.connected}
                data-testid="pc-host"
                onClick={() => (m.connected ? setPassing(true) : setNote('Essa pessoa está sem conexão. Escolha alguém que está online.'))}
              >
                Passar a liderança
              </button>
            ))}
          {canKick &&
            (sure ? (
              <button
                type="button"
                className="pc-act danger"
                onClick={() => {
                  sendRoom('kick', { id: m.id });
                  onClose();
                }}
                data-testid="pc-kick-confirm"
              >
                Confirmar: tirar da sala
              </button>
            ) : (
              <button type="button" className="pc-act danger" onClick={() => setSure(true)} data-testid="pc-kick">
                Tirar da sala
              </button>
            ))}
        </div>
        {sure && <p className="pc-note">A pessoa sai e precisa que você convide de novo para voltar.</p>}
        {passing && <p className="pc-note">{name} vira o líder: escolhe o jogo, as regras e quem fica na sala. Você deixa de ser o líder.</p>}
        {note && (
          <p className="pc-note" role="status" data-testid="pc-note">
            {note}
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
}
