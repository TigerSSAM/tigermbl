// 스펙트로그램: 가로는 시간, 세로는 소리의 높낮이(0∼12 kHz), 색은 세기
// 소리 자체는 저장하지 않는다. 세기를 색으로 바꾼 그림과 수치만 남긴다.
import { h } from './dom.js';

export const MAX_HZ = 12000;
export const ROWS = 256; // 세로 칸 수(한 칸 ≈ 47 Hz)
export const COL_SEC = 0.05; // 가로 한 칸 = 0.05초(초당 20칸)
export const BANDS = [
  { key: 'b1', name: '0∼1 kHz', lo: 0, hi: 1000, color: '#8e4ec6' },
  { key: 'b2', name: '1∼4 kHz', lo: 1000, hi: 4000, color: '#2b59ff' },
  { key: 'b3', name: '4∼8 kHz', lo: 4000, hi: 8000, color: '#12a150' },
  { key: 'b4', name: '8∼12 kHz', lo: 8000, hi: 12000, color: '#f76b15' },
];
// 색 감도: 이 세기(dBFS)부터 색이 밝아지기 시작한다. 폰마다 마이크 감도가 달라서 고를 수 있게 한다.
export const SENS = { low: -95, mid: -105, high: -115 };
const SPAN = 70; // 가장 어두운 색부터 가장 밝은 색까지의 세기 폭(dB)

// 색맹인 사람도 구분하기 쉬운 색 띠(어두운 보라 → 초록 → 노랑)
const STOPS = ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'];
const LUT = (() => {
  const rgb = STOPS.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * (rgb.length - 1);
    const k = Math.min(rgb.length - 2, Math.floor(x));
    const f = x - k;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(rgb[k][c] + (rgb[k + 1][c] - rgb[k][c]) * f);
  }
  return out;
})();

// 세기(dBFS) → 0∼100 상댓값. 조용한 방 ≈ 10, 새소리 ≈ 40∼60
export const toIndex = (db) => Math.max(0, Math.min(100, db + 110));

// 스펙트럼 한 번 → 세로 줄 하나(아래가 0 Hz)의 세기(dB)와 대역별 평균 세기(dB)
export function analyzeColumn(spec, sampleRate, fftSize, rowsOut, bandsOut) {
  const binHz = sampleRate / fftSize;
  const n = spec.length;
  for (let r = 0; r < ROWS; r++) {
    const f0 = (r * MAX_HZ) / ROWS;
    const f1 = ((r + 1) * MAX_HZ) / ROWS;
    const k0 = Math.max(1, Math.floor(f0 / binHz));
    const k1 = Math.min(n - 1, Math.max(k0, Math.ceil(f1 / binHz) - 1));
    let m = -Infinity;
    for (let k = k0; k <= k1; k++) if (spec[k] > m) m = spec[k];
    rowsOut[r] = Number.isFinite(m) ? m : -160;
  }
  for (let j = 0; j < BANDS.length; j++) {
    const b = BANDS[j];
    const k0 = Math.max(1, Math.round(b.lo / binHz));
    const k1 = Math.min(n - 1, Math.round(b.hi / binHz) - 1);
    let sum = 0;
    let c = 0;
    for (let k = k0; k <= k1; k++) {
      const v = spec[k];
      sum += Number.isFinite(v) ? 10 ** (v / 10) : 0;
      c++;
    }
    bandsOut[j] = c ? 10 * Math.log10(Math.max(sum / c, 1e-16)) : -160;
  }
}

// 세기(dB) 여러 개의 평균(에너지로 평균한 뒤 다시 dB로)
export function meanDb(list) {
  let sum = 0;
  let c = 0;
  for (const v of list) if (Number.isFinite(v)) { sum += 10 ** (v / 10); c++; }
  return c ? 10 * Math.log10(Math.max(sum / c, 1e-16)) : -160;
}

export class SpecCanvas {
  constructor(cols, floor = SENS.mid) {
    this.canvas = h('canvas', { width: String(cols), height: String(ROWS), class: 'spec-img', 'aria-label': '스펙트로그램' });
    this.g = this.canvas.getContext('2d');
    this.col = this.g.createImageData(1, ROWS);
    this.floor = floor;
    this.last = -1;
    this.clear();
  }

  clear() {
    this.g.fillStyle = `rgb(${LUT[0]}, ${LUT[1]}, ${LUT[2]})`;
    this.g.fillRect(0, 0, this.canvas.width, ROWS);
    this.last = -1;
  }

  resize(cols) {
    this.canvas.width = cols;
    this.clear();
  }

  // x번째 세로 줄까지 그린다. 사이에 빠진 줄은 같은 값으로 채운다.
  draw(x, rowsDb) {
    if (x >= this.canvas.width) return;
    const d = this.col.data;
    for (let r = 0; r < ROWS; r++) {
      const v = Math.max(0, Math.min(255, Math.round(((rowsDb[r] - this.floor) / SPAN) * 255)));
      const p = (ROWS - 1 - r) * 4;
      d[p] = LUT[v * 3];
      d[p + 1] = LUT[v * 3 + 1];
      d[p + 2] = LUT[v * 3 + 2];
      d[p + 3] = 255;
    }
    for (let i = Math.max(0, this.last + 1); i <= x; i++) this.g.putImageData(this.col, i, 0);
    this.last = Math.max(this.last, x);
  }

  // JPEG 그림으로(녹음이 아니라 그림만 저장). crop이면 그린 부분만 자른다.
  // 기본은 자르지 않는다: 일찍 멈춘 기록도 같은 시간 눈금으로 나란히 비교할 수 있게
  toBlob({ crop = false } = {}) {
    const w = crop ? Math.max(1, this.last + 1) : this.canvas.width;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = ROWS;
    c.getContext('2d').drawImage(this.canvas, 0, 0, w, ROWS, 0, 0, w, ROWS);
    return new Promise((resolve) => {
      try { c.toBlob((b) => resolve(b), 'image/jpeg', 0.88); } catch { resolve(null); }
    });
  }
}

const secLabel = (s) => (s >= 60 && s % 60 === 0 ? `${s / 60}분` : `${Math.round(s)}초`);

// 축 이름이 붙은 스펙트로그램 그림. plot: canvas 또는 img
export function specFigure(plot, durationSec, { caption = true } = {}) {
  const now = h('div', { class: 'spec-now', hidden: true });
  const fig = h('figure', { class: 'spec' },
    h('div', { class: 'spec-y', 'aria-hidden': 'true' }, ['12', '8', '4', '0'].map((t) => h('span', null, t))),
    h('div', { class: 'spec-plot' }, plot, now),
    h('div', { class: 'spec-yu', 'aria-hidden': 'true' }, 'kHz'),
    h('div', { class: 'spec-x', 'aria-hidden': 'true' },
      h('span', null, '0'), h('span', null, secLabel(durationSec / 2)), h('span', null, secLabel(durationSec))),
    caption ? h('figcaption', { class: 'spec-legend' },
      h('span', null, '약함'), h('i', { style: { background: `linear-gradient(90deg, ${STOPS.join(', ')})` } }), h('span', null, '셈')) : null);
  fig.setNow = (frac) => {
    if (frac == null) { now.hidden = true; return; }
    now.hidden = false;
    now.style.left = `${Math.max(0, Math.min(1, frac)) * 100}%`;
  };
  return fig;
}
