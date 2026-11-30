// Boot and the one loop: input is read every frame, the match advances in fixed 1/60 s
// steps (several in a slow frame, none in a fast one), and the renderer paints what is
// there. The game moves between two screens: title and fight (the fight screen carries
// its own intro, rounds, K.O. banner and match result inside it).
//
// ?seed=N fixes the spark pattern. ?shot=title|fight|special|ko (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets window.__shotReady for a
// screenshot.

import { STEP } from './config.js';
import { createMatch, resetMatch, stepMatch, EVENT_BLOCK, EVENT_HIT, EVENT_KO, EVENT_MATCH, EVENT_ROUND, EVENT_SPECIAL, EVENT_TIME } from './combat.js';
import { ACTION_CONFIRM, ACTION_RESTART, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_FIGHT, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const match = createMatch(seed);
const renderer = createRenderer(canvas);
const audio = createAudio();

function runShot(name) {
  const scene = stageShot(name, match);
  let painted = 0;
  function paint() {
    renderer.draw(match, scene.screen, 1.2);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let accumulator = 0;
  let last = performance.now();

  // Screen readers (and anyone watching the page's text) hear the screen changes and each KO.
  function announce(message) {
    status.textContent = message;
  }

  function startMatch() {
    resetMatch(match);
    screen = SCREEN_FIGHT;
    announce(`Round 1. ${match.p1.def.name} versus ${match.p2.def.name}.`);
  }

  function handleEvents(events) {
    if (events & EVENT_HIT) audio.hit();
    if (events & EVENT_BLOCK) audio.block();
    if (events & EVENT_SPECIAL) audio.special();
    if (events & EVENT_ROUND) {
      audio.round();
      announce(`Round ${match.round}. Fight!`);
    }
    if (events & EVENT_KO) {
      audio.ko();
      const winner = match.roundWinner;
      if (winner !== null) announce(`K.O.! ${winner.def.name} wins the round.`);
    }
    if (events & EVENT_TIME) {
      if (match.draw) announce('Time up. A draw — the round is fought again.');
      else if (match.roundWinner !== null) announce(`Time up. ${match.roundWinner.def.name} wins the round.`);
    }
    if (events & EVENT_MATCH) {
      const winner = match.matchWinner;
      if (winner !== null) announce(`${winner.def.name} wins the match! Press R for a rematch.`);
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_RESTART) {
      audio.unlock();
      startMatch();
      return;
    }
    if (actions & ACTION_CONFIRM) {
      audio.unlock();
      if (screen === SCREEN_TITLE) startMatch();
      else if (match.phase === 'matchEnd') startMatch();
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_FIGHT) {
      while (accumulator >= STEP) {
        const pads = input.poll();
        const events = stepMatch(match, pads.p1, pads.p2);
        handleEvents(events);
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(match, screen, now / 1000);
  }

  // Leaving the tab drops the backlog rather than letting the round run unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) accumulator = 0;
  });

  // A read-only handle for play-testing: the state a test reads, never a control.
  window.__ember = {
    state() {
      return {
        screen,
        phase: match.phase,
        round: match.round,
        timer: match.timer,
        p1hp: match.p1.hp,
        p2hp: match.p2.hp,
        p1x: Math.round(match.p1.x),
        p2x: Math.round(match.p2.x),
        p1rounds: match.p1.roundsWon,
        p2rounds: match.p2.roundsWon,
        matchWinner: match.matchWinner === null ? null : match.matchWinner.def.id,
      };
    },
  };

  announce('Ember Clash. Two-player fighting. Click or press Enter to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
