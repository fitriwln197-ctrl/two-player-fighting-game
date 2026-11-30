// One fighter: its body, its state machine and the boxes the combat step tests.
// A fighter is idle, walking, jumping, blocking, attacking, reeling from a hit, blocking a
// hit, knocked out or celebrating. Positions are the fighter's centre at the feet.

import { FIELD, MOVES } from './config.js';

export const STATE_IDLE = 'idle';
export const STATE_WALK = 'walk';
export const STATE_JUMP = 'jump';
export const STATE_BLOCK = 'block';
export const STATE_ATTACK = 'attack';
export const STATE_HIT = 'hit';
export const STATE_BLOCKSTUN = 'blockstun';
export const STATE_KO = 'ko';
export const STATE_WIN = 'win';

export function createFighter(def, side) {
  return {
    def,
    side, // -1: starts on the left, 1: starts on the right
    x: 0,
    y: FIELD.groundY,
    vx: 0,
    vy: 0,
    facing: side === -1 ? 1 : -1,
    hp: def.maxHp,
    meter: 0,
    roundsWon: 0,
    state: STATE_IDLE,
    stateTime: 0,
    stunDuration: 0, // seconds of hitstun/blockstun left to serve
    attack: null, // { key, phase: 'startup'|'active'|'recovery', frame, hasHit }
    onGround: true,
    walkPhase: 0,
    flash: 0, // frames of white hit-flash left
    ko: false,
  };
}

/** Put a fighter at its corner for a fresh round, with full health. */
export function resetFighter(fighter, x) {
  fighter.x = x;
  fighter.y = FIELD.groundY;
  fighter.vx = 0;
  fighter.vy = 0;
  fighter.facing = fighter.side === -1 ? 1 : -1;
  fighter.hp = fighter.def.maxHp;
  fighter.meter = Math.min(fighter.meter, 50); // a little meter carries over between rounds
  fighter.state = STATE_IDLE;
  fighter.stateTime = 0;
  fighter.stunDuration = 0;
  fighter.attack = null;
  fighter.onGround = true;
  fighter.walkPhase = 0;
  fighter.flash = 0;
  fighter.ko = false;
}

/** Frames of the current attack that have elapsed, from its first startup frame. */
export function attackFrame(fighter) {
  return fighter.attack === null ? 0 : fighter.attack.frame;
}

export function attackPhase(fighter) {
  if (fighter.attack === null) return null;
  const move = MOVES[fighter.attack.key];
  const frame = fighter.attack.frame;
  if (frame < move.startup) return 'startup';
  if (frame < move.startup + move.active) return 'active';
  return 'recovery';
}

/** Whether the fighter can take a new command this frame. */
export function canAct(fighter) {
  return fighter.state === STATE_IDLE || fighter.state === STATE_WALK || fighter.state === STATE_BLOCK;
}

/** Whether the fighter is holding block and facing the attacker. */
export function isBlocking(fighter) {
  return fighter.state === STATE_BLOCK || fighter.state === STATE_BLOCKSTUN;
}

/** The hurtbox: the body other attacks test against. */
export function hurtbox(fighter) {
  const w = fighter.def.body.width;
  const h = fighter.def.body.height;
  const crouch = fighter.state === STATE_BLOCK ? 0.82 : 1;
  return { x: fighter.x - w / 2, y: fighter.y - h * crouch, w, h: h * crouch };
}

/** The attack's hitbox while its active frames run, else null. */
export function attackHitbox(fighter) {
  if (fighter.attack === null || attackPhase(fighter) !== 'active') return null;
  const move = MOVES[fighter.attack.key];
  const reach = move.range;
  const front = fighter.x + (fighter.facing * fighter.def.body.width) / 2;
  const x = fighter.facing === 1 ? front : front - reach;
  return { x, y: fighter.y - 118, w: reach, h: 74 };
}

/** Start an attack; returns false when the fighter cannot (mid-move, airborne, no meter). */
export function startAttack(fighter, key) {
  if (!canAct(fighter) || !fighter.onGround) return false;
  if (key === 'special') {
    if (fighter.meter < MOVES.special.meterCost) return false;
    fighter.meter -= MOVES.special.meterCost;
  }
  const move = MOVES[key];
  fighter.state = STATE_ATTACK;
  fighter.stateTime = 0;
  fighter.attack = { key, frame: 0, hasHit: false };
  // A short step into the blow, so attacks close a little distance.
  fighter.vx = fighter.facing * move.lunge;
  return true;
}

/** Advance the attack's frame counter; ends it and returns true when its last frame passed. */
export function advanceAttack(fighter) {
  if (fighter.attack === null) return false;
  fighter.attack.frame += 1;
  const move = MOVES[fighter.attack.key];
  const total = move.startup + move.active + move.recovery;
  if (fighter.attack.frame >= total) {
    fighter.attack = null;
    fighter.state = STATE_IDLE;
    fighter.stateTime = 0;
    fighter.vx = 0;
    return true;
  }
  return false;
}

/** Enter hitstun after a clean hit; returns false when the fighter is already out. */
export function takeHit(fighter, damage, hitstun, knockback, fromX) {
  if (fighter.ko) return false;
  fighter.hp = Math.max(0, fighter.hp - damage);
  fighter.state = STATE_HIT;
  fighter.stateTime = 0;
  fighter.stunDuration = hitstun;
  fighter.attack = null;
  fighter.vx = 0;
  const dir = fighter.x >= fromX ? 1 : -1;
  fighter.vx = dir * knockback;
  fighter.flash = 5;
  if (fighter.hp <= 0) {
    fighter.ko = true;
    fighter.state = STATE_KO;
    fighter.vx = dir * knockback * 1.4;
  }
  return true;
}

/** Enter blockstun after a blocked hit; chip damage still lands. */
export function takeBlockedHit(fighter, chip, blockstun, pushback, fromX) {
  if (fighter.ko) return false;
  fighter.hp = Math.max(0, fighter.hp - chip);
  fighter.state = STATE_BLOCKSTUN;
  fighter.stateTime = 0;
  fighter.stunDuration = blockstun;
  fighter.attack = null;
  const dir = fighter.x >= fromX ? 1 : -1;
  fighter.vx = dir * pushback;
  fighter.flash = 3;
  if (fighter.hp <= 0) {
    fighter.ko = true;
    fighter.state = STATE_KO;
  }
  return true;
}

/** Add meter, clamped to 100. */
export function gainMeter(fighter, amount) {
  fighter.meter = Math.min(100, Math.max(0, fighter.meter + amount));
}

/** Seconds the fighter has spent in its current state (stateTime counts in seconds). */
export function stateSeconds(fighter) {
  return fighter.stateTime;
}
