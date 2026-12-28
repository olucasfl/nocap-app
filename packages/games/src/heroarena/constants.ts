/** Passo fixo da simulação (60 Hz). Servidor e aparelho usam o mesmo, senão a previsão diverge. */
export const HA_DT = 1 / 60;

/**
 * Corpo do herói: cápsula de 1,8 m (raio 0,35 + meio corpo 0,55 de cada lado).
 * Os números de movimento são "de jogo", não de laboratório: gravidade mais forte que a real
 * dá o salto curto e pesado que lê bem em terceira pessoa.
 */
export const HA_BODY = {
  radius: 0.35,
  halfHeight: 0.55,
  run: 7.2,
  groundAccel: 48,
  airAccel: 14,
  jump: 9.2,
  gravity: 26,
  maxFall: 40,
  /** Altura máxima de degrau que sobe sozinho (m) e largura mínima do degrau. */
  stepUp: 0.4,
  stepWidth: 0.2,
  /** Rampa máxima que sobe andando (graus -> radianos na hora de usar). */
  slopeDeg: 50,
  /** Cola no chão ao descer rampa e degrau, em vez de "voar" por 1 tick. */
  snap: 0.3,
} as const;

/** Altura dos pés ao centro da cápsula. */
export const HA_CENTER_Y = HA_BODY.halfHeight + HA_BODY.radius;

/** Câmera em terceira pessoa. */
export const HA_CAM = {
  dist: 4.2,
  /** Deslocamento lateral (ombro direito) e altura do pivô sobre os pés. */
  shoulder: 0.55,
  pivotY: 1.55,
  minPitch: -1.1,
  maxPitch: 1.2,
  /** Folga (m) entre a câmera e a parede em que ela encosta. */
  margin: 0.25,
} as const;
