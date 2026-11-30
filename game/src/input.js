// Keyboard and pointer input for both players. Held keys give movement and block; attack
// and jump presses are edge-triggered and queued, so a press between two frames is never
// lost and never counted twice. Player 1: A/D move, W jump, S block, F jab, G kick,
// H special. Player 2: arrows move/jump/block, comma jab, period kick, slash special.
// Click (or Enter/Space) confirms on the title screen; R restarts a finished match.

export const ACTION_CONFIRM = 1;
export const ACTION_RESTART = 2;

const P1_KEYS = {
  left: 'KeyA',
  right: 'KeyD',
  jump: 'KeyW',
  block: 'KeyS',
  jab: 'KeyF',
  kick: 'KeyG',
  special: 'KeyH',
};

const P2_KEYS = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  jump: 'ArrowUp',
  block: 'ArrowDown',
  jab: 'Comma',
  kick: 'Period',
  special: 'Slash',
};

const CONFIRM = new Set(['Enter', 'Space']);
const RESTART = new Set(['KeyR']);

/** A per-player control snapshot: held directions plus one-shot presses since last poll. */
function emptyPad() {
  return { left: false, right: false, jump: false, block: false, jab: false, kick: false, special: false };
}

export function createInput(target) {
  const held = new Set();
  const pressed = { p1: emptyPad(), p2: emptyPad() };
  let actions = 0;

  function notePress(pad, field) {
    pad[field] = true;
  }

  function mark(code, down) {
    const p1 = P1_KEYS;
    const p2 = P2_KEYS;
    if (down) {
      if (code === p1.jab) notePress(pressed.p1, 'jab');
      else if (code === p1.kick) notePress(pressed.p1, 'kick');
      else if (code === p1.special) notePress(pressed.p1, 'special');
      else if (code === p1.jump) notePress(pressed.p1, 'jump');
      else if (code === p2.jab) notePress(pressed.p2, 'jab');
      else if (code === p2.kick) notePress(pressed.p2, 'kick');
      else if (code === p2.special) notePress(pressed.p2, 'special');
      else if (code === p2.jump) notePress(pressed.p2, 'jump');
    }
  }

  window.addEventListener('keydown', (event) => {
    const code = event.code;
    if (CONFIRM.has(code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
      event.preventDefault();
      return;
    }
    if (RESTART.has(code)) {
      if (!event.repeat) actions |= ACTION_RESTART;
      return;
    }
    if (Object.values(P1_KEYS).includes(code) || Object.values(P2_KEYS).includes(code)) {
      if (!event.repeat) mark(code, true);
      held.add(code);
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    held.clear();
  });
  target.addEventListener('pointerdown', () => {
    actions |= ACTION_CONFIRM;
  });

  function padFor(keys, pressedPad) {
    const pad = {
      left: held.has(keys.left),
      right: held.has(keys.right),
      block: held.has(keys.block),
      jump: pressedPad.jump,
      jab: pressedPad.jab,
      kick: pressedPad.kick,
      special: pressedPad.special,
    };
    pressedPad.jump = false;
    pressedPad.jab = false;
    pressedPad.kick = false;
    pressedPad.special = false;
    return pad;
  }

  return {
    /** Both players' pads for this frame; attack/jump presses are consumed by the call. */
    poll() {
      return { p1: padFor(P1_KEYS, pressed.p1), p2: padFor(P2_KEYS, pressed.p2) };
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
