// 程序化背景音乐：黑暗工业风的循环和声 + 低音脉冲，同样不依赖音频文件。

import { getAudioContext } from './context.js';

// 四个小节的和声进行（根音 Hz + 和弦音程），循环播放
const PROGRESSION = [
  { root: 55.0, notes: [0, 3, 7, 10] },
  { root: 43.65, notes: [0, 7, 10, 14] },
  { root: 49.0, notes: [0, 5, 7, 12] },
  { root: 41.2, notes: [0, 3, 7, 14] },
];

const BAR_SECONDS = 2;

export function createMusic(getSettings) {
  let gainNode = null;
  let playing = false;
  let bar = 0;
  let timer = null;
  let muted = false;

  function ensure() {
    const ctx = getAudioContext();
    if (!ctx) return null;
    if (!gainNode) {
      gainNode = ctx.createGain();
      gainNode.gain.value = 0;
      gainNode.connect(ctx.destination);
    }
    return ctx;
  }

  function applyVolume() {
    const ctx = ensure();
    if (!ctx) return;
    const settings = getSettings();
    const value = muted ? 0 : (settings.masterVolume ?? 0.7) * (settings.musicVolume ?? 0.45) * 0.55;
    gainNode.gain.setTargetAtTime(value, ctx.currentTime, 0.1);
  }

  function pad(freq, start, dur, peak, type = 'triangle') {
    const ctx = ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    osc.type = type;
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, start + 0.5);
    env.gain.linearRampToValueAtTime(0.0001, start + dur);
    osc.connect(filter).connect(env).connect(gainNode);
    osc.start(start);
    osc.stop(start + dur + 0.1);
  }

  function tick(start, gain = 0.05) {
    const ctx = ensure();
    if (!ctx) return;
    const length = Math.floor(ctx.sampleRate * 0.08);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 4000;
    const env = ctx.createGain();
    env.gain.value = gain;
    src.connect(filter).connect(env).connect(gainNode);
    src.start(start);
  }

  function scheduleBar() {
    const ctx = ensure();
    if (!ctx || !playing) return;
    const now = ctx.currentTime + 0.05;
    const chord = PROGRESSION[bar % PROGRESSION.length];

    // 低音
    pad(chord.root, now, BAR_SECONDS * 0.95, 0.22, 'sine');
    // 和声垫
    for (const semi of chord.notes) {
      const freq = chord.root * 4 * Math.pow(2, semi / 12);
      pad(freq, now, BAR_SECONDS * 0.9, 0.035);
    }
    // 高频点缀（每半拍）
    for (let i = 0; i < 4; i++) {
      tick(now + i * (BAR_SECONDS / 4), i % 2 === 0 ? 0.045 : 0.022);
    }
    // 每两小节加一次 arpeggio
    if (bar % 2 === 1) {
      for (let i = 0; i < 4; i++) {
        const semi = chord.notes[i % chord.notes.length];
        pad(chord.root * 8 * Math.pow(2, semi / 12), now + i * 0.25, 0.22, 0.028, 'square');
      }
    }

    bar += 1;
    timer = setTimeout(scheduleBar, BAR_SECONDS * 1000 - 60);
  }

  return {
    start() {
      const ctx = ensure();
      if (!ctx || playing) return;
      playing = true;
      applyVolume();
      scheduleBar();
    },
    stop() {
      playing = false;
      if (timer) clearTimeout(timer);
      timer = null;
      if (gainNode) gainNode.gain.value = 0;
    },
    setMuted(value) {
      muted = value;
      applyVolume();
    },
    refreshVolume: applyVolume,
    get playing() {
      return playing;
    },
  };
}
