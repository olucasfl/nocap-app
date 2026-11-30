import { useNavigate } from '@tanstack/react-router';
import { closeRoom, leaveRoom, sendRoom, useMeId, useRoom, at, type RoomSnapshot } from '@/lib/rooms';
import { GOLF_SCORE_LABEL, golfScoreName } from '@nocap/games';
import { RematchBoard } from '@/components/final/RematchBoard';
import { useTouchGuard } from '../foxgp/touch-guard';
import { GolfSheet } from './GolfSheet';
import { RoomPodium } from '@/components/final/RoomPodium';
import { themeVars } from '@/lib/game-theme';
import './minigolf.css';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const nameOf = (id: string, username: string) => (id.startsWith('guest:') ? username : at(username));

/** Pódio do Mini Golf em sala: os três primeiros em degraus, o resto em lista, o resumo e a votação de revanche. */
export function GolfRoomFinal({ snapshot }: { snapshot: RoomSnapshot }) {
  useTouchGuard();
  const me = useMeId();
  const navigate = useNavigate();
  const message = useRoom((s) => s.message);
  const info = snapshot.golf;
  const rows = [...(snapshot.final ?? [])].sort((a, b) => a.placement - b.placement);
  const mine = snapshot.members.find((m) => m.id === me);
  const looks = info?.looks ?? {};
  const results = info?.results ?? [];
  const stat = (id: string) => {
    let aces = 0, eagles = 0, fails = 0;
    for (const r of results) {
      const row = r.rows[id];
      if (!row) continue;
      const n = golfScoreName(row.s, r.par, row.h);
      if (n === 'ace') aces++;
      else if (n === 'eagle' || n === 'albatross') eagles++;
      else if (n === 'fail') fails++;
    }
    return { aces, eagles, fails };
  };
  const leave = () => void navigate({ to: '/minigolf' }).then(() => leaveRoom());

  return (
    <div className="mgh mg-podium" data-testid="golf-final" style={themeVars('golf')}>
      <div className="mgh-wrap">
        <div className="mgh-top">
          <div>
            <div className="mg-kick">Fim de partida · {results.length} {results.length === 1 ? 'buraco' : 'buracos'}</div>
          </div>
        </div>
        <RoomPodium
          rows={rows}
          me={me}
          nameOf={(r) => nameOf(r.userId, r.username)}
          score={(r) => {
            const st = stat(r.userId);
            const total = rows.find((x) => x.userId === r.userId)?.totalTenths ?? 0;
            return `${total} tacadas${st.aces ? ` · ${st.aces} ACE` : ''}${st.eagles ? ` · ${st.eagles} Eagle` : ''}`;
          }}
          testId="golf-podium"
        />
        {info && results.length > 0 && (
          <section className="mgh-card" aria-label="Placar completo" data-testid="golf-final-sheet">
            <div className="mg-kick">Placar completo</div>
            <GolfSheet info={info} members={[...snapshot.members].sort((a, b) => (rows.find((r) => r.userId === a.id)?.placement ?? 99) - (rows.find((r) => r.userId === b.id)?.placement ?? 99))} me={me ?? ''} hole={null} />
          </section>
        )}
        {message && <p className="mgh-mut" role="alert">{message}</p>}
        <RematchBoard
          players={snapshot.members.map((m) => ({
            id: m.id,
            name: nameOf(m.id, m.username),
            connected: m.connected,
            rematch: m.rematch,
            me: m.id === me,
            avatar: <span className="mg-podium-ball" style={{ background: hex(looks[m.id]?.color ?? 0xffc83d), width: 44, height: 44 }} />,
          }))}
        />
        <div className="mgh-save">
          <button type="button" className={`mg-pill${mine?.rematch ? '' : ' pri'}`} onClick={() => sendRoom('vote', { again: !mine?.rematch })} data-testid="golf-again">
            {mine?.rematch ? 'Cancelar revanche' : 'Jogar de novo com os mesmos'}
          </button>
          <button type="button" className="mg-pill ghost" onClick={leave}>Sair</button>
          {mine?.isHost && <button type="button" className="mg-pill ghost" onClick={() => closeRoom()}>Fechar a sala</button>}
        </div>
        <p className="mgh-mut mg-podium-note">{rows.length > 0 ? `${GOLF_SCORE_LABEL.ace}: 1 tacada · menos tacadas ganha.` : ''}</p>
      </div>
    </div>
  );
}
