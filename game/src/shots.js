// The screenshot scenes behind ?shot=title|fight|special|ko. Each one plays the real rules
// forward from a fresh match with scripted pads, so the frame is what a short game really
// looks like and the same seed always gives the same frame. The fight scene stops on the
// exact step a kick lands, so its hit sparks are in the picture; the KO scene lands the
// blow that ends the round.

import { MOVES } from './config.js';
import { PHASE_FIGHT, resetRound, stepMatch, EVENT_HIT } from './combat.js';
import { SCREEN_FIGHT, SCREEN_TITLE } from './render.js';
import { startAttack } from './fighter.js';

function emptyPad() {
  return { left: false, right: false, jump: false, block: false, jab: false, kick: false, special: false };
}

function toFight(match) {
  resetRound(match);
  match.phase = PHASE_FIGHT;
  match.phaseTime = 1; // past the FIGHT! banner
}

function step(match, pad1, pad2) {
  return stepMatch(match, pad1, pad2);
}

/** Walk both fighters together, then land a kick: stop on the step the hit registers. */
function stageFight(match) {
  toFight(match);
  for (let i = 0; i < 600; i += 1) {
    const gap = match.p2.x - match.p1.x;
    const pad1 = emptyPad();
    const pad2 = emptyPad();
    if (gap > 110) {
      pad1.right = true;
      pad2.left = true;
    } else if (match.p1.state === 'idle' || match.p1.state === 'walk') {
      pad1.kick = true;
    }
    const events = step(match, pad1, pad2);
    if (events & EVENT_HIT) return;
  }
  // Fallback (never expected): put the fighters in range and force the kick's active frame.
  match.p1.x = 600;
  match.p2.x = 668;
  match.p1.facing = 1;
  match.p2.facing = -1;
  startAttack(match.p1, 'kick');
  match.p1.attack.frame = MOVES.kick.startup;
  step(match, emptyPad(), emptyPad());
}

/** Kira's fireball halfway across the stage, Bram bracing for it. */
function stageSpecial(match) {
  toFight(match);
  match.p1.x = 420;
  match.p2.x = 900;
  match.p1.facing = 1;
  match.p2.facing = -1;
  match.p1.meter = 100;
  const pad1 = emptyPad();
  pad1.special = true;
  step(match, pad1, emptyPad());
  for (let i = 0; i < 60 && match.projectiles.length === 0; i += 1) {
    step(match, emptyPad(), emptyPad());
  }
  // Let the fireball travel to mid-stage.
  for (let i = 0; i < 26; i += 1) step(match, emptyPad(), emptyPad());
}

/** The blow that ends the round: Bram at 5 HP, Kira's jab landing, K.O. banner up. */
function stageKo(match) {
  toFight(match);
  match.p1.roundsWon = 1; // the pips show this is the deciding round
  match.p1.x = 600;
  match.p2.x = 664;
  match.p1.facing = 1;
  match.p2.facing = -1;
  match.p2.hp = 5;
  startAttack(match.p1, 'jab');
  match.p1.attack.frame = MOVES.jab.startup;
  step(match, emptyPad(), emptyPad());
  // Let the loser slide and the banner settle.
  for (let i = 0; i < 12; i += 1) step(match, emptyPad(), emptyPad());
}

/**
 * Set `match` to the named scene (title, fight, special or ko; any other name is title)
 * and return the screen to draw over it.
 */
export function stageShot(name, match) {
  if (name === 'fight') {
    stageFight(match);
    return { screen: SCREEN_FIGHT };
  }
  if (name === 'special') {
    stageSpecial(match);
    return { screen: SCREEN_FIGHT };
  }
  if (name === 'ko') {
    stageKo(match);
    return { screen: SCREEN_FIGHT };
  }
  resetRound(match);
  return { screen: SCREEN_TITLE };
}
