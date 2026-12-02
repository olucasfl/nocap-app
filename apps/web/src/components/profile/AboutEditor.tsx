import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api-client';
import { useServerFeature } from '@/lib/server-meta';
import { AVATAR_COLORS, BIO_MAX, FAVORITE_GAMES, saveMyProfile, type MyProfile } from '@/lib/profile';
import './profile-v2.css';

/**
 * "Sobre mim" (spec 090): frase, cor do avatar, jogo favorito e o que os amigos podem ver. Uma folha só, com um Salvar;
 * fecha com Esc ou tocando fora. Os campos vazios voltam ao padrão.
 */
export function AboutEditor({ initial, onClose }: { initial: MyProfile; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [bio, setBio] = useState(initial.bio ?? '');
  const [color, setColor] = useState<number | null>(initial.avatarColor ?? null);
  const [fav, setFav] = useState<string | null>(initial.favoriteGame ?? null);
  const [showOnline, setShowOnline] = useState(initial.showOnline ?? true);
  const [showActivity, setShowActivity] = useState(initial.showActivity ?? true);
  const [showRecords, setShowRecords] = useState(initial.showRecords ?? true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'me' | 'privacy'>('me');
  // API ainda sem o perfil (deploy atrasado): avisa antes de tentar
  const serverHasProfile = useServerFeature('profile') !== false;
  const first = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const save = useMutation({
    mutationFn: () => saveMyProfile({ bio: bio.trim(), avatarColor: color, favoriteGame: fav, showOnline, showActivity, showRecords }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['my-profile'] });
      onClose();
    },
    onError: (e) =>
      setError(
        e instanceof ApiError && e.status === 404
          ? 'O servidor ainda não tem esta função (404). Ele precisa ser atualizado.'
          : e instanceof ApiError && e.status === 401
            ? 'Sua sessão expirou. Entre de novo para salvar.'
            : e instanceof ApiError && e.status === 503
              ? 'O banco de dados está fora do ar agora (503). Tente daqui a pouco.'
              : `Não deu para salvar agora${e instanceof ApiError ? ` (erro ${e.status})` : ''}. Tente de novo.`,
      ),
  });
  return createPortal(
    <div className="pfv-edit-backdrop" onClick={onClose}>
      <div className="pfv-edit" role="dialog" aria-modal="true" aria-label="Sobre mim" data-testid="about-editor" onClick={(e) => e.stopPropagation()}>
        <h2>Sobre mim</h2>
        <div className="pfv-tabs" role="tablist" aria-label="Seções">
          <button type="button" role="tab" aria-selected={tab === 'me'} className={tab === 'me' ? 'on' : ''} data-testid="about-tab-me" onClick={() => setTab('me')}>
            Perfil
          </button>
          <button type="button" role="tab" aria-selected={tab === 'privacy'} className={tab === 'privacy' ? 'on' : ''} data-testid="about-tab-privacy" onClick={() => setTab('privacy')}>
            O que os amigos veem
          </button>
        </div>

        {tab === 'me' ? (
          <div role="tabpanel">
            <label htmlFor="pfv-bio">
              Frase <span className="pfv-count">{bio.length}/{BIO_MAX}</span>
            </label>
            <textarea id="pfv-bio" ref={first} value={bio} maxLength={BIO_MAX} placeholder="Escreva algo curto sobre você" onChange={(e) => setBio(e.target.value)} />

            <span className="pfv-lab">Cor do avatar</span>
            <div className="pfv-swatches" role="radiogroup" aria-label="Cor do avatar">
              {AVATAR_COLORS.map((c, i) => (
                <button key={c} type="button" role="radio" aria-checked={color === i} aria-label={`Cor ${i + 1}`} className="pfv-swatch" style={{ background: c }} onClick={() => setColor(color === i ? null : i)} />
              ))}
            </div>

            <span className="pfv-lab">Jogo favorito</span>
            <div className="pfv-favs" role="radiogroup" aria-label="Jogo favorito">
              {FAVORITE_GAMES.map((g) => (
                <button key={g.id} type="button" role="radio" aria-checked={fav === g.id} className="pfv-fav-chip" onClick={() => setFav(fav === g.id ? null : g.id)}>
                  {g.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div role="tabpanel" className="pfv-priv" data-testid="about-privacy">
            <p className="pfv-priv-note">Escolha o que seus amigos podem ver no seu perfil.</p>
            <Toggle title="Online" text="Mostra se você está online e quando foi visto" checked={showOnline} onChange={setShowOnline} testId="priv-online" />
            <Toggle title="O que estou jogando" text="Mostra o jogo ou a sala em que você está agora" checked={showActivity && showOnline} disabled={!showOnline} onChange={setShowActivity} testId="priv-activity" />
            <Toggle title="Recordes e números" text="Partidas, sequências e melhores marcas" checked={showRecords} onChange={setShowRecords} testId="priv-records" />
          </div>
        )}

        {!serverHasProfile && (
          <p className="pfv-edit-err" role="status" data-testid="about-server-old">
            O servidor ainda está sendo atualizado. Tente de novo em alguns minutos.
          </p>
        )}
        {error && (
          <p className="pfv-edit-err" role="alert">
            {error}
          </p>
        )}
        <div className="pfv-edit-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn alt" data-testid="about-save" disabled={save.isPending || !serverHasProfile} onClick={() => save.mutate()}>
            {save.isPending ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Um interruptor de verdade (trilho e bolinha), com o título e uma linha de explicação. */
export function Toggle({ title, text, checked, disabled, onChange, testId }: { title: string; text: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-disabled={disabled || undefined} data-testid={testId} className="pfv-tg" onClick={() => !disabled && onChange(!checked)}>
      <span className="pfv-tg-txt">
        <b>{title}</b>
        <small>{text}</small>
      </span>
      <span className="pfv-tg-track" aria-hidden="true">
        <i />
      </span>
    </button>
  );
}
