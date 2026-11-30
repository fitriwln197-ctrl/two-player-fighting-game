// The renderer: one canvas, one fixed 1280x720 logical stage, scaled to the window by CSS.
// It paints the Ember Forge arena, the two fighters as vector-drawn original characters,
// projectiles, hit sparks, the HUD (health, meter, timer, round pips) and the banners.
// Nothing here loads a file: every shape is drawn from code.

import { FIELD, PALETTE } from './config.js';
import { STATE_ATTACK, STATE_BLOCK, STATE_BLOCKSTUN, STATE_HIT, STATE_JUMP, STATE_KO, STATE_WALK, STATE_WIN, attackPhase } from './fighter.js';
import { PHASE_FIGHT, PHASE_INTRO, PHASE_MATCH_END, PHASE_ROUND_END } from './combat.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_FIGHT = 'fight';

const W = FIELD.width;
const H = FIELD.height;
const GROUND = FIELD.groundY;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function limb(ctx, x1, y1, x2, y2, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

export function createRenderer(canvas) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  // Displayed HP lags behind real HP so damage reads as a white ghost bar.
  const ghost = { p1: 1, p2: 1 };

  function drawBackground(time) {
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, PALETTE.skyTop);
    sky.addColorStop(0.55, PALETTE.skyMid);
    sky.addColorStop(1, PALETTE.skyLow);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, GROUND + 2);

    // The forge glow on the horizon.
    const glow = ctx.createRadialGradient(640, GROUND, 40, 640, GROUND, 560);
    glow.addColorStop(0, 'rgba(255, 122, 47, 0.55)');
    glow.addColorStop(1, 'rgba(255, 122, 47, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, GROUND);

    // Distant forge silhouette: chimneys, roofline, an anvil arch.
    ctx.fillStyle = '#170d18';
    ctx.fillRect(0, 470, 180, 160);
    ctx.fillRect(60, 400, 42, 90);
    ctx.fillRect(1100, 470, 180, 160);
    ctx.fillRect(1150, 410, 46, 80);
    ctx.beginPath();
    ctx.moveTo(430, 500);
    ctx.lineTo(850, 500);
    ctx.lineTo(800, 430);
    ctx.lineTo(480, 430);
    ctx.closePath();
    ctx.fill();
    // Forge windows, warm and lit.
    ctx.fillStyle = '#ff9a3d';
    for (const x of [500, 560, 620, 680, 740]) {
      ctx.fillRect(x, 462, 26, 22);
    }
    // Banners flanking the stage.
    for (const x of [250, 1030]) {
      ctx.fillStyle = PALETTE.banner;
      ctx.fillRect(x, 120, 70, 210);
      ctx.fillStyle = PALETTE.bannerTrim;
      ctx.fillRect(x, 120, 70, 8);
      ctx.fillRect(x, 322, 70, 8);
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.arc(x + 35, 225, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.banner;
      ctx.beginPath();
      ctx.arc(x + 35, 225, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    // Torches with a flickering flame.
    for (const x of [180, 1100]) {
      ctx.fillStyle = '#3a2b33';
      ctx.fillRect(x - 4, 480, 8, 90);
      const flick = 1 + Math.sin(time * 9 + x) * 0.12;
      ctx.fillStyle = '#ff7a2f';
      ctx.beginPath();
      ctx.ellipse(x, 462, 12 * flick, 20 * flick, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd94d';
      ctx.beginPath();
      ctx.ellipse(x, 468, 6 * flick, 10 * flick, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // The floor: dark stone with glowing lava cracks.
    ctx.fillStyle = PALETTE.floor;
    ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.fillStyle = PALETTE.floorEdge;
    ctx.fillRect(0, GROUND, W, 6);
    ctx.strokeStyle = 'rgba(255, 122, 47, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(90, GROUND + 34);
    ctx.lineTo(300, GROUND + 52);
    ctx.lineTo(520, GROUND + 30);
    ctx.moveTo(760, GROUND + 58);
    ctx.lineTo(980, GROUND + 34);
    ctx.lineTo(1200, GROUND + 56);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 179, 71, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(200, GROUND + 78);
    ctx.lineTo(420, GROUND + 88);
    ctx.moveTo(880, GROUND + 82);
    ctx.lineTo(1080, GROUND + 90);
    ctx.stroke();
    // Drifting embers.
    ctx.fillStyle = 'rgba(255, 179, 71, 0.8)';
    for (let i = 0; i < 14; i += 1) {
      const ex = (i * 173 + time * 22) % W;
      const ey = GROUND - ((i * 97 + time * 40) % 420);
      ctx.beginPath();
      ctx.arc(ex, ey, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFighter(fighter, time) {
    const def = fighter.def;
    const c = def.colors;
    const hgt = def.body.height;
    const wid = def.body.width;
    ctx.save();
    ctx.translate(fighter.x, fighter.y);

    if (fighter.state === STATE_KO) {
      // Lying flat on the floor, feet toward the centre.
      ctx.rotate(-fighter.facing * Math.PI * 0.5 * 0.94);
      ctx.translate(0, 6);
      drawBody(fighter, def, c, hgt, wid, time, true);
      ctx.restore();
      return;
    }

    ctx.scale(fighter.facing, 1);
    const bob = fighter.state === STATE_WALK ? Math.abs(Math.sin(fighter.walkPhase)) * 3 : Math.sin(time * 2.4 + fighter.x) * 1.5;
    const lean = fighter.state === STATE_HIT || fighter.state === STATE_BLOCKSTUN ? -0.22 : fighter.state === STATE_WIN ? 0.08 : 0;
    ctx.translate(0, -bob);
    ctx.rotate(lean);
    drawBody(fighter, def, c, hgt, wid, time, false);
    ctx.restore();

    // Hit flash: the fighter's own silhouette, redrawn in white over the body.
    if (fighter.flash > 0) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.translate(fighter.x, fighter.y);
      if (fighter.state !== STATE_KO) {
        ctx.scale(fighter.facing, 1);
        ctx.rotate(fighter.state === STATE_HIT || fighter.state === STATE_BLOCKSTUN ? -0.22 : 0);
      } else {
        ctx.rotate(-fighter.facing * Math.PI * 0.5 * 0.94);
        ctx.translate(0, 6);
      }
      drawBody(fighter, def, c, hgt, wid, time, fighter.state === STATE_KO, true);
      ctx.restore();
    }
  }

  function drawBody(fighter, def, c, hgt, wid, time, lying, white = false) {
    const col = white
      ? { skin: '#ffffff', hair: '#ffffff', hairGlow: '#ffffff', top: '#ffffff', pants: '#ffffff', accent: '#ffffff', boots: '#ffffff' }
      : c;
    c = col;
    const phase = fighter.state === STATE_ATTACK ? attackPhase(fighter) : null;
    const move = fighter.attack === null ? null : fighter.attack.key;
    const jump = fighter.state === STATE_JUMP;
    const block = fighter.state === STATE_BLOCK || fighter.state === STATE_BLOCKSTUN;
    const crouch = block ? 10 : 0;
    const hipY = -62 + crouch;
    const shoulderY = -106 + crouch;
    const headY = -hgt + 16 + crouch;
    const swing = fighter.state === STATE_WALK ? Math.sin(fighter.walkPhase) : 0;
    const isBram = def.id === 'bram';

    // Legs.
    const legSpread = jump ? 14 : 12 + Math.abs(swing) * 6;
    limb(ctx, -6, hipY, -legSpread - swing * 8, -2, isBram ? 15 : 11, c.pants);
    limb(ctx, 6, hipY, legSpread - swing * 8, -2, isBram ? 15 : 11, c.pants);
    // Boots.
    ctx.fillStyle = c.boots;
    ctx.fillRect(-legSpread - swing * 8 - 7, -8, 16, 8);
    ctx.fillRect(legSpread - swing * 8 - 7, -8, 16, 8);

    if (move === 'kick' && phase !== null) {
      // The kicking leg drives forward.
      const ext = phase === 'active' ? 62 : phase === 'startup' ? 26 : 40;
      limb(ctx, 4, hipY, ext, -58, isBram ? 16 : 12, c.pants);
      ctx.fillStyle = c.boots;
      ctx.fillRect(ext - 2, -66, 18, 10);
    }

    // Torso.
    ctx.fillStyle = c.top;
    roundRect(ctx, -wid / 2 + 4, shoulderY, wid - 8, hipY - shoulderY + 6, 10);
    ctx.fill();
    // Belt / sash.
    ctx.fillStyle = c.accent;
    ctx.fillRect(-wid / 2 + 4, hipY - 8, wid - 8, 6);

    if (isBram) {
      // Stone shoulder pads.
      ctx.fillStyle = '#6b7c8a';
      ctx.beginPath();
      ctx.arc(-wid / 2 + 2, shoulderY + 8, 13, 0, Math.PI * 2);
      ctx.arc(wid / 2 - 2, shoulderY + 8, 13, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Kira's trailing scarf.
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-6, shoulderY + 6);
      const wave = Math.sin(time * 5) * 6;
      ctx.quadraticCurveTo(-26, shoulderY + 12 + wave, -40, shoulderY + 26 + wave);
      ctx.stroke();
    }

    // Arms: guard by default, extended on attacks, crossed on block.
    const guardY = shoulderY + 16;
    if (move === 'jab' && phase !== null) {
      const ext = phase === 'active' ? 56 : phase === 'startup' ? 20 : 36;
      limb(ctx, 6, guardY, ext, guardY - 6, 9, c.skin);
      limb(ctx, -4, guardY + 4, -16, guardY + 18, 9, c.skin);
    } else if (move === 'special' && phase !== null) {
      limb(ctx, 6, guardY, 44, guardY - 8, 9, c.skin);
      limb(ctx, -4, guardY + 6, 30, guardY + 8, 9, c.skin);
      if (phase === 'active' || phase === 'startup') {
        const spec = white ? '#ffffff' : def.id === 'kira' ? '#ff7a2f' : '#8fd0c9';
        ctx.fillStyle = spec;
        ctx.beginPath();
        ctx.arc(52, guardY - 8, phase === 'active' ? 14 : 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(52, guardY - 8, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (block) {
      limb(ctx, 6, guardY, 26, guardY - 2, 10, c.skin);
      limb(ctx, -4, guardY + 6, 24, guardY + 14, 10, c.skin);
      // The block's guard shimmer (not part of the white hit-flash silhouette).
      if (!white) {
        ctx.strokeStyle = 'rgba(126, 224, 255, 0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(30, guardY + 4, 26, -Math.PI / 2.4, Math.PI / 2.4);
        ctx.stroke();
      }
    } else {
      const raise = fighter.state === STATE_WIN ? -34 : 0;
      limb(ctx, 6, guardY, 24, guardY - 12 + raise, 9, c.skin);
      limb(ctx, -4, guardY + 4, -14, guardY + 16, 9, c.skin);
    }

    // Head.
    ctx.fillStyle = c.skin;
    ctx.beginPath();
    ctx.arc(2, headY, 15, 0, Math.PI * 2);
    ctx.fill();
    // Eyes (two dots looking forward).
    ctx.fillStyle = '#1c1030';
    ctx.beginPath();
    ctx.arc(9, headY - 2, 2.2, 0, Math.PI * 2);
    ctx.arc(14, headY - 2, 2.2, 0, Math.PI * 2);
    ctx.fill();
    if (isBram) {
      // Stone crest.
      ctx.fillStyle = c.hair;
      ctx.beginPath();
      ctx.moveTo(-10, headY - 10);
      ctx.lineTo(2, headY - 30);
      ctx.lineTo(14, headY - 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-12, headY - 4, 28, 4);
    } else {
      // Flame hair.
      ctx.fillStyle = c.hair;
      ctx.beginPath();
      ctx.moveTo(-12, headY - 4);
      ctx.quadraticCurveTo(-16, headY - 26, -4, headY - 24);
      ctx.quadraticCurveTo(2, headY - 34, 8, headY - 22);
      ctx.quadraticCurveTo(16, headY - 26, 14, headY - 6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = c.hairGlow;
      ctx.beginPath();
      ctx.arc(4, headY - 22, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (lying) return;
  }

  function drawProjectiles(match) {
    for (const proj of match.projectiles) {
      const glow = ctx.createRadialGradient(proj.x, proj.y, 2, proj.x, proj.y, proj.radius * 2.4);
      glow.addColorStop(0, proj.glow);
      glow.addColorStop(0.4, proj.color);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, proj.radius * 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, proj.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSparks(match) {
    for (const s of match.sparks) {
      const alpha = Math.max(0, s.life / s.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(s.x - s.size, s.y);
      ctx.lineTo(s.x + s.size, s.y);
      ctx.moveTo(s.x, s.y - s.size);
      ctx.lineTo(s.x, s.y + s.size);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawHealthBar(x, y, w, h, frac, ghostFrac, alignRight, color) {
    ctx.fillStyle = PALETTE.hpBack;
    roundRect(ctx, x, y, w, h, 6);
    ctx.fill();
    const ghostW = Math.max(0, ghostFrac) * w;
    const fillW = Math.max(0, frac) * w;
    ctx.fillStyle = PALETTE.hpGhost;
    if (alignRight) roundRect(ctx, x + w - ghostW, y + 2, ghostW, h - 4, 4);
    else roundRect(ctx, x, y + 2, ghostW, h - 4, 4);
    ctx.fill();
    ctx.fillStyle = frac < 0.25 ? PALETTE.hpLow : color;
    if (alignRight) roundRect(ctx, x + w - fillW, y + 2, fillW, h - 4, 4);
    else roundRect(ctx, x, y + 2, fillW, h - 4, 4);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, 6);
    ctx.stroke();
  }

  function drawHud(match) {
    const barW = 460;
    const barH = 28;
    const y = 26;
    ghost.p1 += (match.p1.hp / match.p1.def.maxHp - ghost.p1) * 0.08;
    ghost.p2 += (match.p2.hp / match.p2.def.maxHp - ghost.p2) * 0.08;

    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = PALETTE.text;
    ctx.font = `800 26px ${'system-ui, sans-serif'}`;
    ctx.textAlign = 'left';
    ctx.fillText(match.p1.def.name, 40, y - 6);
    const p1NameW = ctx.measureText(match.p1.def.name).width;
    ctx.font = `600 15px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(`— ${match.p1.def.title}`, 40 + p1NameW + 12, y - 6);
    ctx.font = `800 26px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = PALETTE.text;
    ctx.textAlign = 'right';
    ctx.fillText(match.p2.def.name, W - 40, y - 6);
    const p2NameW = ctx.measureText(match.p2.def.name).width;
    ctx.font = `600 15px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(`${match.p2.def.title} —`, W - 40 - p2NameW - 12, y - 6);

    drawHealthBar(40, y, barW, barH, match.p1.hp / match.p1.def.maxHp, ghost.p1, true, PALETTE.hp);
    drawHealthBar(W - 40 - barW, y, barW, barH, match.p2.hp / match.p2.def.maxHp, ghost.p2, false, PALETTE.hp);

    // Round pips under each bar.
    for (let i = 0; i < 2; i += 1) {
      ctx.beginPath();
      ctx.arc(52 + i * 26, y + barH + 14, 8, 0, Math.PI * 2);
      ctx.fillStyle = i < match.p1.roundsWon ? '#ffcf3f' : '#3a2b33';
      ctx.fill();
      ctx.strokeStyle = PALETTE.panelEdge;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(W - 52 - i * 26, y + barH + 14, 8, 0, Math.PI * 2);
      ctx.fillStyle = i < match.p2.roundsWon ? '#ffcf3f' : '#3a2b33';
      ctx.fill();
      ctx.stroke();
    }

    // Timer in the middle.
    ctx.fillStyle = '#171019';
    ctx.beginPath();
    ctx.arc(W / 2, y + barH / 2, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.bannerTrim;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = match.timer <= 10 ? '#ff5a4a' : PALETTE.text;
    ctx.font = `800 34px ${'system-ui, sans-serif'}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.ceil(match.timer)), W / 2, y + barH / 2 + 12);

    // Meter bars under the health bars.
    const meterY = y + barH + 26;
    ctx.fillStyle = PALETTE.meterBack;
    roundRect(ctx, 40, meterY, barW, 10, 5);
    ctx.fill();
    roundRect(ctx, W - 40 - barW, meterY, barW, 10, 5);
    ctx.fill();
    ctx.fillStyle = PALETTE.meter;
    const m1 = (match.p1.meter / 100) * barW;
    const m2 = (match.p2.meter / 100) * barW;
    roundRect(ctx, 40 + barW - m1, meterY + 1, m1, 8, 4);
    ctx.fill();
    roundRect(ctx, W - 40 - barW, meterY + 1, m2, 8, 4);
    ctx.fill();
    ctx.font = `700 11px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = match.p1.meter >= 50 ? '#7ee0ff' : PALETTE.muted;
    ctx.textAlign = 'left';
    ctx.fillText(match.p1.meter >= 50 ? 'SPECIAL READY  [H]' : 'METER', 40, meterY + 24);
    ctx.fillStyle = match.p2.meter >= 50 ? '#7ee0ff' : PALETTE.muted;
    ctx.textAlign = 'right';
    ctx.fillText(match.p2.meter >= 50 ? 'SPECIAL READY  [/]' : 'METER', W - 40, meterY + 24);
  }

  function banner(text, sub, color) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = `900 92px ${'system-ui, sans-serif'}`;
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(20, 8, 12, 0.9)';
    ctx.strokeText(text, W / 2, 330);
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, 330);
    if (sub) {
      ctx.font = `800 30px ${'system-ui, sans-serif'}`;
      ctx.lineWidth = 6;
      ctx.strokeText(sub, W / 2, 386);
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(sub, W / 2, 386);
    }
    ctx.restore();
  }

  function drawControlsHint() {
    ctx.save();
    ctx.font = `600 14px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = 'rgba(245, 234, 217, 0.75)';
    ctx.textAlign = 'left';
    ctx.fillText('P1  A/D move · W jump · S block · F jab · G kick · H special', 40, H - 14);
    ctx.textAlign = 'right';
    ctx.fillText('P2  ←/→ move · ↑ jump · ↓ block · , jab · . kick · / special', W - 40, H - 14);
    ctx.restore();
  }

  function drawTitle(match, time) {
    ctx.fillStyle = 'rgba(12, 6, 14, 0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = `900 104px ${'system-ui, sans-serif'}`;
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(20, 8, 12, 0.95)';
    ctx.strokeText('EMBER CLASH', W / 2, 210);
    const titleGrad = ctx.createLinearGradient(0, 120, 0, 215);
    titleGrad.addColorStop(0, '#ffb347');
    titleGrad.addColorStop(0.5, '#ff7a2f');
    titleGrad.addColorStop(1, '#ff3b30');
    ctx.fillStyle = titleGrad;
    ctx.fillText('EMBER CLASH', W / 2, 210);
    ctx.font = `700 26px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = PALETTE.text;
    ctx.fillText('KIRA, the Ember Dancer  —  vs  —  BRAM, the Stone Breaker', W / 2, 262);
    ctx.font = `600 19px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('First to two rounds takes the match. Blocking stops the hurt — but a little chip damage always gets through.', W / 2, 296);
    ctx.restore();

    // Controls, two columns.
    ctx.save();
    ctx.font = `700 20px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = '#ff8c42';
    ctx.textAlign = 'center';
    ctx.fillText('PLAYER 1 — KIRA', 400, 380);
    ctx.fillStyle = '#3fb8a6';
    ctx.fillText('PLAYER 2 — BRAM', 880, 380);
    ctx.font = `600 18px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = PALETTE.text;
    ctx.fillText('A / D — move      W — jump', 400, 414);
    ctx.fillText('S — block      F — jab', 400, 442);
    ctx.fillText('G — kick      H — special', 400, 470);
    ctx.fillText('← / → — move      ↑ — jump', 880, 414);
    ctx.fillText('↓ — block      , — jab', 880, 442);
    ctx.fillText('. — kick      / — special', 880, 470);
    ctx.restore();

    const pulse = 0.65 + Math.sin(time * 4) * 0.35;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.font = `800 26px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = '#ffd94d';
    ctx.textAlign = 'center';
    ctx.fillText('CLICK OR PRESS ENTER TO START', W / 2, 560);
    ctx.restore();
    ctx.save();
    ctx.font = `600 15px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.textAlign = 'center';
    ctx.fillText('R — restart the match at any time', W / 2, 592);
    ctx.restore();
  }

  function draw(match, screen, time) {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (match.shake > 0) {
      const ox = (match.rng() - 0.5) * match.shake;
      const oy = (match.rng() - 0.5) * match.shake;
      ctx.translate(ox, oy);
    }
    drawBackground(time);
    drawFighter(match.p1, time);
    drawFighter(match.p2, time);
    drawProjectiles(match);
    drawSparks(match);
    ctx.restore();

    if (screen === SCREEN_TITLE) {
      drawTitle(match, time);
      return;
    }

    drawHud(match);

    if (match.phase === PHASE_INTRO) {
      if (match.phaseTime < 1.0) banner(`ROUND ${match.round}`, null, '#ffd94d');
      else banner('FIGHT!', null, '#ff7a2f');
    } else if (match.phase === PHASE_FIGHT && match.phaseTime < 0.4) {
      banner('FIGHT!', null, '#ff7a2f');
    } else if (match.phase === PHASE_ROUND_END) {
      if (match.draw) banner('DRAW', 'No one takes the round — fight it again', '#ffd94d');
      else if (match.timer <= 0 && match.roundWinner !== null) banner('TIME UP', `${match.roundWinner.def.name} WINS THE ROUND`, '#ffd94d');
      else if (match.roundWinner !== null) banner('K.O.!', `${match.roundWinner.def.name} WINS THE ROUND`, PALETTE.ko);
    } else if (match.phase === PHASE_MATCH_END && match.matchWinner !== null) {
      banner(`${match.matchWinner.def.name} WINS!`, 'Press R or click for a rematch', '#ffd94d');
    }

    drawControlsHint();
  }

  return { draw };
}
