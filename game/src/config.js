// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical
// area; the renderer scales it to the window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720, groundY: 620 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Seconds on the round clock; a round ends early on a KO. */
export const ROUND_TIME = 60;

/** Round wins needed to take the match. */
export const ROUNDS_TO_WIN = 2;

/** How long the ROUND / FIGHT intro and the K.O. banner each hold, in seconds. */
export const INTRO_SECONDS = 1.4;
export const KO_SECONDS = 2.6;

export const GRAVITY = 2400;
export const PUSH_APART = 58;

/** Move data: frames are converted with STEP. damage is HP (fighters have 100-115 HP). */
export const MOVES = {
  jab: { startup: 4, active: 3, recovery: 8, damage: 5, range: 78, knockback: 130, hitstun: 0.20, blockstun: 0.12, hitstop: 0.06, meterGain: 9, lunge: 60 },
  kick: { startup: 9, active: 4, recovery: 16, damage: 9, range: 112, knockback: 280, hitstun: 0.30, blockstun: 0.18, hitstop: 0.09, meterGain: 13, lunge: 90 },
  special: { startup: 12, active: 2, recovery: 22, damage: 0, range: 0, knockback: 0, hitstun: 0, blockstun: 0, hitstop: 0, meterGain: 0, meterCost: 50, lunge: 0 },
};

/** Chip damage a blocked hit still deals. */
export const CHIP = 1;

export const PROJECTILE = {
  kira: { speed: 560, radius: 16, damage: 14, color: '#ff7a2f', glow: '#ffb347' },
  bram: { speed: 430, radius: 20, damage: 16, color: '#8fd0c9', glow: '#d8f3ef' },
};

/** The two fighters. Kira is fast and light; Bram is slow, heavy and hits harder. */
export const FIGHTERS = {
  kira: {
    id: 'kira',
    name: 'KIRA',
    title: 'Ember Dancer',
    walkSpeed: 330,
    jumpSpeed: 820,
    maxHp: 100,
    jabDamage: 5,
    kickDamage: 9,
    specialDamage: 14,
    body: { width: 62, height: 148 },
    colors: { skin: '#f2c09a', hair: '#ff5a1f', hairGlow: '#ffb347', top: '#c22e1f', pants: '#3a2a33', accent: '#ff8c42', boots: '#5b1f16' },
  },
  bram: {
    id: 'bram',
    name: 'BRAM',
    title: 'Stone Breaker',
    walkSpeed: 245,
    jumpSpeed: 720,
    maxHp: 115,
    jabDamage: 6,
    kickDamage: 11,
    specialDamage: 16,
    body: { width: 78, height: 158 },
    colors: { skin: '#c9a184', hair: '#5b6b7a', hairGlow: '#8fd0c9', top: '#4a5d6b', pants: '#2e3440', accent: '#8fd0c9', boots: '#232a33' },
  },
};

export const PALETTE = {
  skyTop: '#1c1030',
  skyMid: '#4a1f2e',
  skyLow: '#8a3b1e',
  floor: '#241a20',
  floorEdge: '#3a2b33',
  lava: '#ff7a2f',
  lavaGlow: '#ffb347',
  banner: '#7a1f2b',
  bannerTrim: '#e8b64c',
  panel: '#171019',
  panelEdge: '#4a2b33',
  text: '#f5ead9',
  muted: '#c9a98f',
  p1: '#ff5a1f',
  p2: '#3fb8a6',
  hpBack: '#3a1420',
  hp: '#ffcf3f',
  hpLow: '#ff3b30',
  hpGhost: '#ffffff',
  meter: '#7ee0ff',
  meterBack: '#12303a',
  spark: '#ffd94d',
  sparkHot: '#ff7a2f',
  blockSpark: '#7ee0ff',
  ko: '#ff3b30',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** A tiny deterministic RNG (mulberry32) so screenshot staging replays the same frame. */
export function createRandom(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
