// 程序化音效：不加载任何音频文件，全部用 WebAudio 合成，仓库保持零二进制资产。

import { getAudioContext } from './context.js';

export function createSfx(getSettings) {
  let masterGain = null;
  let noiseBuffer = null;
  let muted = false;

  function ensure() {
    const ctx = getAudioContext();
    if (!ctx) return null;
    if (!masterGain) {
      masterGain = ctx.createGain();
      masterGain.gain.value = 0;
      masterGain.connect(ctx.destination);
    }
    return ctx;
  }

  function applyVolume() {
    const ctx = ensure();
    if (!ctx) return;
    const settings = getSettings();
    const value = muted ? 0 : (settings.masterVolume ?? 0.7) * (settings.sfxVolume ?? 0.8);
    masterGain.gain.value = value;
  }

  function noiseSource(ctx) {
    if (!noiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 0.7);
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    return src;
  }

  function tone({ freq, to = freq, dur = 0.15, type = 'square', gain = 0.2, delay = 0 }) {
    const ctx = ensure();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + dur);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(env).connect(masterGain);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  function noise({ dur = 0.2, gain = 0.3, freq = 1600, delay = 0, type = 'lowpass' }) {
    const ctx = ensure();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const src = noiseSource(ctx);
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, start);
    env.gain.setValueAtTime(Math.max(0.0002, gain), start);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter).connect(env).connect(masterGain);
    src.start(start);
    src.stop(start + dur + 0.05);
  }

  const bank = {
    pistol() {
      noise({ dur: 0.09, gain: 0.24, freq: 2400 });
      tone({ freq: 210, to: 70, dur: 0.09, type: 'square', gain: 0.16 });
    },
    shotgun() {
      noise({ dur: 0.3, gain: 0.42, freq: 1100 });
      tone({ freq: 110, to: 38, dur: 0.28, type: 'sawtooth', gain: 0.22 });
    },
    hit() {
      tone({ freq: 900, to: 1400, dur: 0.05, type: 'square', gain: 0.08 });
    },
    kill() {
      tone({ freq: 360, to: 90, dur: 0.28, type: 'sawtooth', gain: 0.13 });
    },
    hurt() {
      noise({ dur: 0.16, gain: 0.2, freq: 520 });
      tone({ freq: 150, to: 60, dur: 0.22, type: 'square', gain: 0.14 });
    },
    attack() {
      noise({ dur: 0.12, gain: 0.16, freq: 900 });
    },
    enemyShoot() {
      tone({ freq: 520, to: 170, dur: 0.22, type: 'sine', gain: 0.11 });
    },
    pickup() {
      tone({ freq: 680, dur: 0.07, type: 'triangle', gain: 0.1 });
      tone({ freq: 1020, dur: 0.09, type: 'triangle', gain: 0.08, delay: 0.07 });
    },
    wave() {
      tone({ freq: 300, to: 620, dur: 0.35, type: 'sawtooth', gain: 0.11 });
    },
    spawn() {
      tone({ freq: 170, to: 330, dur: 0.25, type: 'sine', gain: 0.08 });
    },
    switch() {
      noise({ dur: 0.06, gain: 0.1, freq: 1800 });
    },
    dead() {
      tone({ freq: 220, to: 40, dur: 0.9, type: 'sawtooth', gain: 0.18 });
      noise({ dur: 0.6, gain: 0.14, freq: 300 });
    },
    victory() {
      [0, 0.12, 0.24].forEach((delay, index) => {
        tone({
          freq: [440, 554, 740][index],
          to: [440, 554, 880][index],
          dur: 0.24,
          type: 'triangle',
          gain: 0.13,
          delay,
        });
      });
    },
  };

  return {
    play(name) {
      if (muted) return;
      const ctx = ensure();
      if (!ctx) return;
      applyVolume();
      try {
        bank[name]?.();
      } catch {
        /* 音频节点创建失败时不影响游戏 */
      }
    },
    setMuted(value) {
      muted = value;
      applyVolume();
    },
    get muted() {
      return muted;
    },
    refreshVolume: applyVolume,
  };
}
