import { useEffect, useRef } from 'react';
import { HA_KITS, haKit } from '@nocap/games/heroarena';
import { HangarStage } from './HangarStage';
import { HERO_KINDS } from './HeroGear';
import { ALL_HEROES } from './heroInfo';

/** Maiores valores entre as classes, para as barras mostrarem a comparação. */
const MAX = {
  hp: Math.max(...HA_KITS.map((k) => k.hp)),
  speed: Math.max(...HA_KITS.map((k) => k.speed)),
  power: Math.max(...HA_KITS.map((k) => k.power)),
};

interface Props {
  kit: number;
  onPick: (kit: number) => void;
  /** Quem escolheu cada herói (nomes), para a turma ver. */
  takenBy: Map<number, string[]>;
}

/**
 * Hangar da Arena de Heróis: palco 3D com o herói escolhido (arraste para girar), abas com os quatro heróis, barras de
 * vida, velocidade e dano, e os três poderes. Tudo na cor do herói (spec 093, `docs/DESIGN-HEROARENA.md`).
 */
export function HeroHangar({ kit, onPick, takenBy }: Props) {
  const cv = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HangarStage | null>(null);
  const info = ALL_HEROES[kit]!;
  const k = haKit(kit);

  useEffect(() => {
    const s = new HangarStage(cv.current!);
    stage.current = s;
    return () => { s.dispose(); stage.current = null; };
  }, []);
  useEffect(() => { stage.current?.setKind(HERO_KINDS[kit]!); }, [kit]);

  const bars: Array<[string, number, string]> = [
    ['VIDA', k.hp / MAX.hp, String(k.hp)],
    ['VELOCIDADE', k.speed / MAX.speed, `${Math.round(k.speed * 100)}%`],
    ['DANO', k.power / MAX.power, `${Math.round(k.power * 100)}%`],
  ];

  return (
    <div className="hx-hangar" style={{ ['--c' as string]: info.color, ['--d' as string]: info.deep }}>
      <div className="hx-stage">
        <canvas ref={cv} aria-label={`Modelo 3D de ${info.name}. Arraste para girar.`} />
        <div className="hx-wipe cross" key={kit} style={{ ['--c' as string]: info.color }} />
        <div className="hx-name"><small>{info.role}</small><b>{info.name}</b></div>
        <div className="hx-shint">Arraste para girar</div>
      </div>
      <div>
        <div className="hx-tabs" role="group" aria-label="Escolher herói">
          {ALL_HEROES.map((h, i) => (
            <button key={h.kind} type="button" className="hx-tab" style={{ ['--c' as string]: h.color }} aria-pressed={i === kit} onClick={() => onPick(i)}>
              {h.name}
            </button>
          ))}
        </div>
        <p className="hx-tag" style={{ margin: 0 }}>{info.blurb}</p>
        <div className="hx-bars" aria-label="Atributos">
          {bars.map(([n, v, t]) => (
            <div className="hx-bar" key={n}><span>{n}</span><i style={{ ['--v' as string]: v }} /><em>{t}</em></div>
          ))}
        </div>
        <ul className="hx-abl">
          {info.abilities.map((a) => (
            <li key={a.key}>
              <span className="hx-key">{a.key}</span>
              <span className="tx"><b>{a.name}</b><br />{a.text}</span>
            </li>
          ))}
        </ul>
        <div className="hx-kitnote"><b>Passiva</b>{k.passive}</div>
        <div className="hx-kitnote ult"><b>Ultimate [R] · {k.ult.name}</b>{k.ult.desc}</div>
        {(takenBy.get(kit)?.length ?? 0) > 0 && (
          <div className="hx-picked">{takenBy.get(kit)!.map((n) => <span key={n}>{n}</span>)}</div>
        )}
      </div>
    </div>
  );
}
