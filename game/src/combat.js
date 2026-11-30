// The match: two fighters, a round clock, best-of-three rounds, projectiles, hit sparks,
// hitstop and screen shake. One fixed step advances everything; the step returns the
// events of that frame (hits, blocks, KOs) as bit flags for sound and announcements.

import {
  CHIP, FIELD, FIGHTERS, GRAVITY, INTRO_SECONDS, KO_SECONDS, MOVES, PROJECTILE,
  PUSH_APART, ROUND_TIME, ROUNDS_TO_WIN, STEP, createRandom,
} from './config.js';
import {
  STATE_ATTACK, STATE_BLOCK, STATE_BLOCKSTUN, STATE_HIT, STATE_IDLE, STATE_JUMP,
  STATE_KO, STATE_WALK, STATE_WIN, advanceAttack, attackHitbox, attackPhase,
  canAct, createFighter, gainMeter, hurtbox, isBlocking, resetFighter, startAttack,
  takeBlockedHit, takeHit,
} from './fighter.js';

export const EVENT_HIT = 1;
export const EVENT_BLOCK = 2;
export const EVENT_KO = 4;
export const EVENT_ROUND = 8;
export const EVENT_SPECIAL = 16;
export const EVENT_MATCH = 32;
export const EVENT_TIME = 64;

export const PHASE_INTRO = 'intro';
export const PHASE_FIGHT = 'fight';
export const PHASE_ROUND_END = 'roundEnd';
export const PHASE_MATCH_END = 'matchEnd';

export function createMatch(seed) {
  const match = {
    seed,
    rng: createRandom(seed),
    p1: createFighter(FIGHTERS.kira, -1),
    p2: createFighter(FIGHTERS.bram, 1),
    round: 1,
    timer: ROUND_TIME,
    phase: PHASE_INTRO,
    phaseTime: 0,
    hitstop: 0,
    shake: 0,
    sparks: [],
    projectiles: [],
    roundWinner: null,
    matchWinner: null,
    draw: false,
    events: 0,
  };
  resetRound(match);
  return match;
}

/** Fresh round: fighters at their corners, full health, clock reset, intro banner. */
export function resetRound(match) {
  resetFighter(match.p1, 380);
  resetFighter(match.p2, 900);
  match.timer = ROUND_TIME;
  match.phase = PHASE_INTRO;
  match.phaseTime = 0;
  match.hitstop = 0;
  match.shake = 0;
  match.sparks = [];
  match.projectiles = [];
  match.roundWinner = null;
  match.draw = false;
}

/** Start the whole match over (rematch). */
export function resetMatch(match) {
  match.p1.roundsWon = 0;
  match.p2.roundsWon = 0;
  match.p1.meter = 0;
  match.p2.meter = 0;
  match.round = 1;
  match.matchWinner = null;
  resetRound(match);
}

function spawnSparks(match, x, y, color, count, speed) {
  for (let i = 0; i < count; i += 1) {
    const angle = match.rng() * Math.PI * 2;
    const v = speed * (0.4 + match.rng() * 0.8);
    match.sparks.push({
      x, y,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v - 60,
      life: 0.22 + match.rng() * 0.2,
      maxLife: 0.42,
      size: 3 + match.rng() * 5,
      color,
    });
  }
}

function updateSparks(match, dt) {
  for (let i = match.sparks.length - 1; i >= 0; i -= 1) {
    const s = match.sparks[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vy += 500 * dt;
    s.vx *= 1 - 3 * dt;
    s.life -= dt;
    if (s.life <= 0) match.sparks.splice(i, 1);
  }
}

function boxesOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function moveDamage(fighter, key) {
  if (key === 'jab') return fighter.def.jabDamage;
  if (key === 'kick') return fighter.def.kickDamage;
  return 0;
}

function resolveAttackHit(match, attacker, defender) {
  const hitbox = attackHitbox(attacker);
  if (hitbox === null || attacker.attack.hasHit) return;
  if (!boxesOverlap(hitbox, hurtbox(defender))) return;
  attacker.attack.hasHit = true;
  const move = MOVES[attacker.attack.key];
  const cx = hitbox.x + hitbox.w / 2;
  const cy = hitbox.y + hitbox.h / 2;
  const defenderFacesAttacker = (attacker.x - defender.x) * defender.facing > 0;
  if (isBlocking(defender) && defenderFacesAttacker && defender.onGround) {
    takeBlockedHit(defender, CHIP, move.blockstun, 60, attacker.x);
    spawnSparks(match, cx, cy, '#7ee0ff', 7, 260);
    match.shake = Math.max(match.shake, 3);
    match.events |= EVENT_BLOCK;
    gainMeter(attacker, 4);
    gainMeter(defender, 4);
    return;
  }
  const damage = moveDamage(attacker, attacker.attack.key);
  takeHit(defender, damage, move.hitstun, move.knockback, attacker.x);
  spawnSparks(match, cx, cy, '#ffd94d', 12, 420);
  spawnSparks(match, cx, cy, '#ff7a2f', 6, 300);
  match.hitstop = Math.max(match.hitstop, move.hitstop);
  match.shake = Math.max(match.shake, attacker.attack.key === 'kick' ? 8 : 5);
  match.events |= EVENT_HIT;
  gainMeter(attacker, move.meterGain);
  gainMeter(defender, Math.floor(move.meterGain / 2));
  if (defender.ko) endRound(match, attacker, true);
}

function fireSpecial(match, fighter) {
  const spec = PROJECTILE[fighter.def.id];
  const x = fighter.x + fighter.facing * (fighter.def.body.width / 2 + spec.radius);
  match.projectiles.push({
    x,
    y: fighter.y - 104,
    vx: fighter.facing * spec.speed,
    radius: spec.radius,
    damage: fighter.def.specialDamage,
    color: spec.color,
    glow: spec.glow,
    owner: fighter,
  });
  match.events |= EVENT_SPECIAL;
}

function updateProjectileHits(match, proj) {
  const defender = proj.owner === match.p1 ? match.p2 : match.p1;
  if (defender.ko) return false;
  const box = { x: proj.x - proj.radius, y: proj.y - proj.radius, w: proj.radius * 2, h: proj.radius * 2 };
  if (!boxesOverlap(box, hurtbox(defender))) return false;
  const defenderFacesAttacker = (proj.owner.x - defender.x) * defender.facing > 0;
  if (isBlocking(defender) && defenderFacesAttacker && defender.onGround) {
    takeBlockedHit(defender, CHIP, 0.15, 80, proj.owner.x);
    spawnSparks(match, proj.x, proj.y, '#7ee0ff', 8, 300);
    match.events |= EVENT_BLOCK;
  } else {
    takeHit(defender, proj.damage, 0.32, 300, proj.owner.x);
    spawnSparks(match, proj.x, proj.y, proj.glow, 14, 460);
    match.hitstop = Math.max(match.hitstop, 0.09);
    match.shake = Math.max(match.shake, 9);
    match.events |= EVENT_HIT;
    gainMeter(proj.owner, 10);
    if (defender.ko) endRound(match, proj.owner, true);
  }
  return true;
}

function updateProjectiles(match, dt) {
  for (let i = match.projectiles.length - 1; i >= 0; i -= 1) {
    const proj = match.projectiles[i];
    proj.x += proj.vx * dt;
    if (updateProjectileHits(match, proj) || proj.x < -40 || proj.x > FIELD.width + 40) {
      match.projectiles.splice(i, 1);
    }
  }
  // Opposing projectiles cancel each other out.
  for (let i = match.projectiles.length - 1; i >= 0; i -= 1) {
    for (let j = i - 1; j >= 0; j -= 1) {
      const a = match.projectiles[i];
      const b = match.projectiles[j];
      if (a.owner !== b.owner && Math.abs(a.x - b.x) < a.radius + b.radius && Math.abs(a.y - b.y) < 40) {
        spawnSparks(match, (a.x + b.x) / 2, (a.y + b.y) / 2, '#ffffff', 10, 340);
        match.projectiles.splice(i, 1);
        match.projectiles.splice(j, 1);
        break;
      }
    }
  }
}

function updateFighter(match, fighter, opponent, pad) {
  fighter.stateTime += STEP;
  if (fighter.flash > 0) fighter.flash -= 1;

  if (fighter.state === STATE_KO) {
    fighter.x += fighter.vx * STEP;
    fighter.vx *= 1 - 4 * STEP;
    return;
  }
  if (fighter.state === STATE_WIN) return;

  // Face the opponent whenever free to act.
  if (canAct(fighter) && fighter.onGround) {
    fighter.facing = opponent.x >= fighter.x ? 1 : -1;
  }

  if (fighter.state === STATE_HIT || fighter.state === STATE_BLOCKSTUN) {
    if (fighter.stateTime >= fighter.stunDuration) {
      fighter.state = STATE_IDLE;
      fighter.stateTime = 0;
      fighter.vx = 0;
    }
  } else if (fighter.state === STATE_ATTACK) {
    const wasStartup = attackPhase(fighter) === 'startup';
    advanceAttack(fighter);
    if (fighter.attack !== null) {
      // The special's projectile leaves the hands as its startup ends.
      if (fighter.attack.key === 'special' && wasStartup && attackPhase(fighter) !== 'startup' && !fighter.attack.spawned) {
        fighter.attack.spawned = true;
        fireSpecial(match, fighter);
      }
      if (attackPhase(fighter) === 'active') resolveAttackHit(match, fighter, opponent);
    }
  } else if (canAct(fighter)) {
    if (pad.jump && fighter.onGround) {
      fighter.vy = -fighter.def.jumpSpeed;
      fighter.onGround = false;
      fighter.state = STATE_JUMP;
      fighter.stateTime = 0;
    } else if (pad.jab) {
      startAttack(fighter, 'jab');
    } else if (pad.kick) {
      startAttack(fighter, 'kick');
    } else if (pad.special) {
      startAttack(fighter, 'special');
    } else if (pad.block && fighter.onGround) {
      if (fighter.state !== STATE_BLOCK) {
        fighter.state = STATE_BLOCK;
        fighter.stateTime = 0;
      }
      fighter.vx = 0;
    } else {
      const dir = (pad.right ? 1 : 0) - (pad.left ? 1 : 0);
      if (dir !== 0 && fighter.onGround) {
        fighter.vx = dir * fighter.def.walkSpeed;
        if (fighter.state !== STATE_WALK) {
          fighter.state = STATE_WALK;
          fighter.stateTime = 0;
        }
        fighter.walkPhase += STEP * 11;
      } else {
        fighter.vx = 0;
        if (fighter.state !== STATE_IDLE && fighter.onGround) {
          fighter.state = STATE_IDLE;
          fighter.stateTime = 0;
        }
      }
    }
  }

  // Physics: gravity, ground, and the walls of the arena.
  fighter.x += fighter.vx * STEP;
  if (!fighter.onGround) {
    fighter.y += fighter.vy * STEP;
    fighter.vy += GRAVITY * STEP;
    if (fighter.y >= FIELD.groundY) {
      fighter.y = FIELD.groundY;
      fighter.vy = 0;
      fighter.onGround = true;
      if (fighter.state === STATE_JUMP) {
        fighter.state = STATE_IDLE;
        fighter.stateTime = 0;
      }
    }
  }
  // Friction on the ground for knocked-back and blocking fighters.
  if (fighter.onGround && (fighter.state === STATE_HIT || fighter.state === STATE_BLOCKSTUN || fighter.state === STATE_BLOCK)) {
    fighter.vx *= 1 - 6 * STEP;
  }
  if (fighter.state === STATE_ATTACK) fighter.vx *= 1 - 8 * STEP;
  fighter.x = Math.max(40, Math.min(FIELD.width - 40, fighter.x));
}

/** Keep the fighters from walking through each other. */
function separateFighters(match) {
  const a = match.p1;
  const b = match.p2;
  if (!a.onGround || !b.onGround) return;
  const gap = b.x - a.x;
  if (Math.abs(gap) >= PUSH_APART) return;
  const push = (PUSH_APART - Math.abs(gap)) / 2;
  const dir = gap >= 0 ? 1 : -1;
  a.x -= dir * push;
  b.x += dir * push;
  a.x = Math.max(40, Math.min(FIELD.width - 40, a.x));
  b.x = Math.max(40, Math.min(FIELD.width - 40, b.x));
}

function endRound(match, winner, byKo) {
  if (match.phase !== PHASE_FIGHT) return;
  match.roundWinner = winner;
  match.phase = PHASE_ROUND_END;
  match.phaseTime = 0;
  match.hitstop = 0;
  if (byKo) {
    match.events |= EVENT_KO;
    match.shake = 14;
    const loser = winner === match.p1 ? match.p2 : match.p1;
    spawnSparks(match, loser.x, loser.y - 90, '#ffd94d', 22, 560);
    spawnSparks(match, loser.x, loser.y - 90, '#ff7a2f', 12, 420);
  } else {
    match.events |= EVENT_TIME;
  }
  winner.state = STATE_WIN;
  winner.stateTime = 0;
  winner.attack = null;
  winner.vx = 0;
  if (!byKo) {
    const loser = winner === match.p1 ? match.p2 : match.p1;
    loser.state = STATE_IDLE;
    loser.stateTime = 0;
    loser.attack = null;
    loser.vx = 0;
  }
  if (!match.draw) {
    winner.roundsWon += 1;
    if (winner.roundsWon >= ROUNDS_TO_WIN) {
      match.matchWinner = winner;
    }
  }
}

function decideTimeUp(match) {
  if (match.p1.hp === match.p2.hp) {
    // A drawn round is replayed: nobody takes it.
    match.draw = true;
    match.roundWinner = null;
    match.phase = PHASE_ROUND_END;
    match.phaseTime = 0;
    match.events |= EVENT_TIME;
    match.p1.state = STATE_IDLE;
    match.p2.state = STATE_IDLE;
    return;
  }
  endRound(match, match.p1.hp > match.p2.hp ? match.p1 : match.p2, false);
}

/** Advance the match one fixed step. Returns the events of this step as bit flags. */
export function stepMatch(match, pad1, pad2) {
  match.events = 0;

  if (match.hitstop > 0) {
    match.hitstop -= STEP;
    updateSparks(match, STEP);
    return match.events;
  }
  match.shake *= 1 - 5 * STEP;
  if (match.shake < 0.2) match.shake = 0;
  updateSparks(match, STEP);

  if (match.phase === PHASE_INTRO) {
    match.phaseTime += STEP;
    if (match.phaseTime >= INTRO_SECONDS) {
      match.phase = PHASE_FIGHT;
      match.phaseTime = 0;
      match.events |= EVENT_ROUND;
    }
    return match.events;
  }

  if (match.phase === PHASE_ROUND_END) {
    match.phaseTime += STEP;
    // The loser keeps sliding to a stop; the winner holds the pose.
    for (const fighter of [match.p1, match.p2]) {
      if (fighter.state === STATE_KO) {
        fighter.x += fighter.vx * STEP;
        fighter.vx *= 1 - 4 * STEP;
        fighter.x = Math.max(40, Math.min(FIELD.width - 40, fighter.x));
      }
    }
    if (match.phaseTime >= KO_SECONDS) {
      if (match.matchWinner !== null) {
        match.phase = PHASE_MATCH_END;
        match.phaseTime = 0;
        match.events |= EVENT_MATCH;
      } else {
        match.round += 1;
        resetRound(match);
      }
    }
    return match.events;
  }

  if (match.phase !== PHASE_FIGHT) return match.events;

  match.phaseTime += STEP;
  match.timer -= STEP;
  updateFighter(match, match.p1, match.p2, pad1);
  updateFighter(match, match.p2, match.p1, pad2);
  separateFighters(match);
  updateProjectiles(match, STEP);
  if (match.phase === PHASE_FIGHT && match.timer <= 0) {
    match.timer = 0;
    decideTimeUp(match);
  }
  return match.events;
}
