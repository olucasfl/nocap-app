import { useState } from 'react';
import { HeroScene, type HeroQuality } from './HeroScene';
import { setHeroSettings, useHeroSettings } from './settings';

type Page = 'main' | 'options' | 'controls' | 'leave';

interface Props {
  scene: HeroScene | null;
  quality: HeroQuality;
  onQuality: (q: HeroQuality) => void;
  /** Volta ao jogo (precisa ser num clique: é ele que recaptura o mouse). */
  onResume: () => void;
  onLeave: () => void;
  code: string;
  /** Treino offline: sem sala, e o jogo fica parado enquanto o menu está aberto. */
  training?: boolean;
  color?: string;
}

const QUALITIES: Array<{ id: HeroQuality; label: string }> = [
  { id: 'baixa', label: 'Baixa' },
  { id: 'media', label: 'Média' },
  { id: 'alta', label: 'Alta' },
];

/**
 * Menu de pausa (Esc). O jogo online NÃO pausa: o mundo segue no servidor, então o menu avisa. Opções valem na hora
 * e ficam guardadas no aparelho.
 */
export function HeroPauseMenu({ quality, onQuality, onResume, onLeave, code, color, training }: Props) {
  const [page, setPage] = useState<Page>('main');
  const s = useHeroSettings();

  return (
    <div className="hx-pause" role="dialog" aria-modal="true" aria-label="Menu do jogo">
      <div className="hx-sheet" style={{ ['--c' as string]: color }}>
        {page === 'main' && (
          <>
            <h1>Pausa</h1>
            <p className="sub">{training ? 'Treino · o jogo está parado' : `Sala ${code} · a partida continua para os outros`}</p>
            <div className="hx-stack">
              <button type="button" className="hx-btn block" onClick={onResume} autoFocus>Continuar</button>
              <button type="button" className="hx-btn alt block" onClick={() => setPage('options')}>Opções</button>
              <button type="button" className="hx-btn alt block" onClick={() => setPage('controls')}>Controles</button>
              <button type="button" className="hx-btn danger block" onClick={() => setPage('leave')}>{training ? 'Sair do treino' : 'Sair da sala'}</button>
            </div>
          </>
        )}

        {page === 'options' && (
          <>
            <button type="button" className="hx-back" onClick={() => setPage('main')}>Voltar</button>
            <h1>Opções</h1>
            <p className="sub">Valem na hora e ficam neste aparelho.</p>
            <div className="hx-field">
              <div className="lb">Qualidade gráfica</div>
              <div className="hx-seg">
                {QUALITIES.map((q) => (
                  <button key={q.id} type="button" aria-pressed={quality === q.id} onClick={() => onQuality(q.id)}>{q.label}</button>
                ))}
              </div>
            </div>
            <div className="hx-field">
              <label htmlFor="hx-sens">Sensibilidade do mouse <em>{s.sens.toFixed(2)}x</em></label>
              <input id="hx-sens" type="range" min={0.5} max={2} step={0.05} value={s.sens} onChange={(e) => setHeroSettings({ sens: Number(e.target.value) })} />
            </div>
            <div className="hx-field">
              <label htmlFor="hx-fov">Campo de visão <em>{s.fov}°</em></label>
              <input id="hx-fov" type="range" min={55} max={95} step={1} value={s.fov} onChange={(e) => setHeroSettings({ fov: Number(e.target.value) })} />
            </div>
            <div className="hx-field">
              <div className="lb">Inverter o eixo vertical</div>
              <div className="hx-seg">
                <button type="button" aria-pressed={!s.invertY} onClick={() => setHeroSettings({ invertY: false })}>Normal</button>
                <button type="button" aria-pressed={s.invertY} onClick={() => setHeroSettings({ invertY: true })}>Invertido</button>
              </div>
            </div>
            <div className="hx-field">
              <label htmlFor="hx-hs">Tamanho do HUD <em>{Math.round(s.hudScale * 100)}%</em></label>
              <input id="hx-hs" type="range" min={0.8} max={1.3} step={0.05} value={s.hudScale} onChange={(e) => setHeroSettings({ hudScale: Number(e.target.value) })} />
            </div>
            <div className="hx-field">
              <label htmlFor="hx-ho">Opacidade do HUD <em>{Math.round(s.hudOpacity * 100)}%</em></label>
              <input id="hx-ho" type="range" min={0.5} max={1} step={0.05} value={s.hudOpacity} onChange={(e) => setHeroSettings({ hudOpacity: Number(e.target.value) })} />
            </div>
            <div className="hx-field">
              <div className="lb">Tremor ao tomar dano</div>
              <div className="hx-seg">
                <button type="button" aria-pressed={s.shake} onClick={() => setHeroSettings({ shake: true })}>Ligado</button>
                <button type="button" aria-pressed={!s.shake} onClick={() => setHeroSettings({ shake: false })}>Desligado</button>
              </div>
            </div>
            <div className="hx-field">
              <div className="lb">Mostrar ping e desempenho</div>
              <div className="hx-seg">
                <button type="button" aria-pressed={s.perf} onClick={() => setHeroSettings({ perf: true })}>Sim</button>
                <button type="button" aria-pressed={!s.perf} onClick={() => setHeroSettings({ perf: false })}>Não</button>
              </div>
            </div>
            <button type="button" className="hx-btn block" style={{ marginTop: 14 }} onClick={() => setPage('main')}>Pronto</button>
          </>
        )}

        {page === 'controls' && (
          <>
            <button type="button" className="hx-back" onClick={() => setPage('main')}>Voltar</button>
            <h1>Controles</h1>
            <p className="sub">Teclado e mouse.</p>
            <div className="hx-keys">
              <kbd>W A S D</kbd><span>Andar</span>
              <kbd>Espaço</kbd><span>Pular</span>
              <kbd>Mouse</kbd><span>Olhar em volta</span>
              <kbd>Clique</kbd><span>Soco (ou a tecla F)</span>
              <kbd>← ↑ ↓ →</kbd><span>Olhar com o teclado</span>
              <kbd>Q</kbd><span>Poder de dano</span>
              <kbd>E</kbd><span>Poder de defesa</span>
              <kbd>Shift</kbd><span>Poder de movimento</span>
              <kbd>Tab</kbd><span>Segure para ver o placar</span>
              <kbd>Esc</kbd><span>Abrir e fechar este menu</span>
            </div>
            <button type="button" className="hx-btn block" style={{ marginTop: 16 }} onClick={() => setPage('main')}>Voltar</button>
          </>
        )}

        {page === 'leave' && (
          <>
            <h1>{training ? 'Sair do treino?' : 'Sair da sala?'}</h1>
            <p className="sub">{training ? 'Você deixa o treino.' : 'Você deixa a partida. Os outros continuam jogando.'}</p>
            <div className="hx-stack">
              <button type="button" className="hx-btn danger block" onClick={onLeave}>{training ? 'Sair do treino' : 'Sair da sala'}</button>
              <button type="button" className="hx-btn alt block" onClick={() => setPage('main')}>Ficar</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
