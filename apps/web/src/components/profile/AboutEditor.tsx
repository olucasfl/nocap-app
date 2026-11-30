import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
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
    onError: () => setError('Não deu para salvar agora. Tente de novo.'),
  });
  return createPortal(
    <div className="pfv-edit-backdrop" onClick={onClose}>
      <div className="pfv-edit" role="dialog" aria-modal="true" aria-label="Sobre mim" data-testid="about-editor" onClick={(e) => e.stopPropagation()}>
        <h2>Sobre mim</h2>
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

        <span className="pfv-lab">O que os amigos veem</span>
        <label className="pfv-switch">
          <span>
            <b>Quando estou online</b>
            <small>Mostra "online agora" e "visto há..."</small>
          </span>
          <input type="checkbox" role="switch" checked={showOnline} onChange={(e) => setShowOnline(e.target.checked)} />
        </label>
        <label className="pfv-switch">
          <span>
            <b>O que estou jogando</b>
            <small>Mostra "jogando Mini Golf" em tempo real</small>
          </span>
          <input type="checkbox" role="switch" checked={showActivity} disabled={!showOnline} onChange={(e) => setShowActivity(e.target.checked)} />
        </label>
        <label className="pfv-switch">
          <span>
            <b>Meus recordes e números</b>
            <small>Partidas, sequências e melhores marcas</small>
          </span>
          <input type="checkbox" role="switch" checked={showRecords} onChange={(e) => setShowRecords(e.target.checked)} />
        </label>

        {error && (
          <p className="pfv-edit-err" role="alert">
            {error}
          </p>
        )}
        <div className="pfv-edit-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn alt" data-testid="about-save" disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
