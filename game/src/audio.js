// Sound, synthesised with WebAudio: no audio files, no network. Every sound is a short
// oscillator sweep or a burst of filtered noise, built on the first user gesture (browsers
// keep the audio context suspended until then). In a screenshot run nothing calls unlock,
// so the game stays silent there.

export function createAudio() {
  let context = null;

  function ensure() {
    if (context !== null) return context;
    try {
      const AudioContext = window.AudioContext ?? window.webkitAudioContext;
      if (AudioContext === undefined) return null;
      context = new AudioContext();
    } catch {
      return null;
    }
    return context;
  }

  function tone(startFreq, endFreq, duration, type, gainValue) {
    const ctx = ensure();
    if (ctx === null || ctx.state !== 'running') return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      gain.gain.setValueAtTime(gainValue, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Sound is garnish: a failure here must never break the game.
    }
  }

  function noise(duration, gainValue, lowFreq) {
    const ctx = ensure();
    if (ctx === null || ctx.state !== 'running') return;
    try {
      const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = lowFreq;
      const gain = ctx.createGain();
      gain.gain.value = gainValue;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();
    } catch {
      // Sound is garnish: a failure here must never break the game.
    }
  }

  return {
    /** Call on the first click or key press so the context may start. */
    unlock() {
      const ctx = ensure();
      if (ctx !== null && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    },
    hit() {
      tone(180, 55, 0.12, 'square', 0.22);
      noise(0.08, 0.18, 900);
    },
    block() {
      tone(880, 620, 0.07, 'triangle', 0.14);
      noise(0.05, 0.08, 3200);
    },
    whoosh() {
      noise(0.14, 0.1, 1400);
    },
    special() {
      tone(320, 920, 0.22, 'sawtooth', 0.12);
      noise(0.18, 0.1, 2400);
    },
    ko() {
      tone(220, 40, 0.7, 'sawtooth', 0.2);
      noise(0.4, 0.16, 700);
    },
    round() {
      tone(523, 523, 0.09, 'square', 0.12);
      setTimeout(() => tone(784, 784, 0.14, 'square', 0.12), 90);
    },
  };
}
