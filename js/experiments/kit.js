// 실험 모듈에서 함께 쓰는 도구: 화면 조각, 계산 함수, 동작 센서 구독
import { h, append, fmt, pad2 } from '../lib/dom.js';
import { getJSON, setJSON } from '../lib/storage.js';
import * as motion from '../sensors/motion.js';

// ---------- 화면 조각 ----------
export function section(title, ...body) {
  return h('div', { class: 'section' }, title ? h('h2', null, title) : null, ...body);
}

export function note(text, cls = 'muted small mt0') {
  return h('p', { class: cls }, text);
}

// headers: '제목' 또는 {label, num}
export function dataTable(headers, rows) {
  const meta = headers.map((hd) => (typeof hd === 'string' ? { label: hd } : hd));
  return h('div', { class: 'table-wrap' },
    h('table', { class: 'data' },
      h('thead', null, h('tr', null, meta.map((m) => h('th', { class: m.num ? 'num' : null }, m.label)))),
      h('tbody', null, rows.map((r) => h('tr', null, r.map((c, i) => h('td', { class: meta[i] && meta[i].num ? 'num' : null },
        c instanceof Node ? c : (c == null || c === '' ? '–' : String(c)))))))));
}

export function stat(label, value, sub) {
  return h('div', { class: 'stat' }, h('b', null, label), h('span', null, value), sub ? h('small', null, sub) : null);
}

export function bigBlock(label, unit, { word = false } = {}) {
  const num = h('div', { class: `big${word ? ' word' : ''}` }, '–');
  const unitEl = h('div', { class: 'big-unit' }, unit);
  const labelEl = h('div', { class: 'big-label' }, label);
  return {
    el: h('div', { class: 'big-wrap' }, labelEl, num, unitEl),
    set(t) { if (num.textContent !== t) num.textContent = t; },
    setUnit(u) { if (unitEl.textContent !== u) unitEl.textContent = u; },
    setLabel(l) { if (labelEl.textContent !== l) labelEl.textContent = l; },
    numEl: num,
  };
}

export function btn(label, cls, onClick) {
  return h('button', { class: `btn btn-lg ${cls || ''}`, type: 'button', onClick }, label);
}

export function controls(buttons) {
  return h('div', { class: `controls${buttons.length === 4 || buttons.length === 2 ? ' four' : ''}` }, buttons);
}

export function statusLine(text = '') {
  const el = h('p', { class: 'status-line', 'aria-live': 'polite' }, text);
  el.set = (t, rec = false) => { el.textContent = t; el.classList.toggle('rec', rec); };
  return el;
}

// 여러 개 중 하나 고르기
export function segmented(options, value, onChange, { label = '' } = {}) {
  const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  const btns = options.map((o) => h('button', {
    type: 'button', class: 'seg-btn', role: 'radio', 'aria-checked': String(o.value === value),
    onClick: () => set(o.value, true),
  }, o.label));
  function set(v, fire) {
    value = v;
    btns.forEach((b, i) => b.setAttribute('aria-checked', String(options[i].value === v)));
    if (fire && onChange) onChange(v);
  }
  append(wrap, btns);
  wrap.setValue = (v) => set(v, false);
  wrap.getValue = () => value;
  wrap.setDisabled = (d) => btns.forEach((b) => { b.disabled = d; });
  return wrap;
}

export function slider({ id, label, min, max, step, value, unit = '', digits = 1, onInput }) {
  const text = (v) => `${fmt(v, digits)}${unit ? ` ${unit}` : ''}`;
  const out = h('output', { for: id }, text(value));
  const input = h('input', {
    type: 'range', id, min, max, step, value: String(value), class: 'range',
    onInput: (e) => { const v = Number(e.target.value); out.textContent = text(v); if (onInput) onInput(v); },
  });
  const el = h('div', { class: 'field' },
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('label', { for: id }, label), out),
    input);
  el.setValue = (v) => { input.value = String(v); out.textContent = text(v); };
  el.input = input;
  return el;
}

export function textField({ id, label, placeholder = '', value = '', maxlength = 30, type = 'text', inputmode, onInput }) {
  const input = h('input', {
    class: 'input', id, type, placeholder, maxlength: String(maxlength), autocomplete: 'off', value, inputmode,
    onInput: onInput ? (e) => onInput(e.target.value) : null,
  });
  const el = h('div', { class: 'field' }, h('label', { for: id }, label), input);
  el.input = input;
  return el;
}

// 가로 막대그래프(HTML) — 폰에서도 글자가 작아지지 않게 SVG 대신 HTML로 그린다.
export function hbars(items, { unit = '', digits = 1, max = null } = {}) {
  const top = max ?? Math.max(1e-9, ...items.map((it) => it.value || 0));
  return h('div', { class: 'hbars', role: 'list' },
    items.map((it) => h('div', { class: 'hbar', role: 'listitem' },
      h('span', { class: 'hbar-label', title: it.label }, it.label),
      h('div', { class: 'hbar-track' },
        h('i', { style: { width: `${Math.max(0, Math.min(100, ((it.value || 0) / top) * 100))}%`, background: it.color || 'var(--primary)' } })),
      h('span', { class: 'hbar-val' }, `${fmt(it.value, digits)}${unit}`))));
}

// ---------- 설정(실험별로 이 폰에 저장) ----------
export function settings(expId, defaults) {
  const s = { ...defaults, ...(getJSON(`settings:${expId}`, {}) || {}) };
  return {
    get: (k) => s[k],
    set: (k, v) => { s[k] = v; setJSON(`settings:${expId}`, s); },
  };
}

// ---------- 화면 갱신은 초당 20회 이하 ----------
export function throttle20(fn) {
  let queued = false;
  let last = 0;
  return () => {
    if (queued) return;
    queued = true;
    const wait = Math.max(0, 50 - (performance.now() - last));
    setTimeout(() => requestAnimationFrame(() => {
      queued = false;
      last = performance.now();
      fn();
    }), wait);
  };
}

// ---------- 계산 ----------
export const mag = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
export const toDeg = (r) => (r * 180) / Math.PI;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function stats(arr) {
  const v = arr.filter((x) => typeof x === 'number' && Number.isFinite(x));
  const n = v.length;
  if (!n) return { n: 0, mean: NaN, sd: NaN, min: NaN, max: NaN };
  let sum = 0; let min = Infinity; let max = -Infinity;
  for (const x of v) { sum += x; if (x < min) min = x; if (x > max) max = x; }
  const mean = sum / n;
  let ss = 0;
  for (const x of v) ss += (x - mean) ** 2;
  return { n, mean, sd: Math.sqrt(ss / n), min, max };
}

// 시간 기준 이동평균(가운데 정렬). T: 초, w: 창 폭(초)
export function centeredMA(T, V, w) {
  const n = V.length;
  const out = new Array(n);
  const half = w / 2;
  let lo = 0; let hi = -1; let sum = 0;
  for (let i = 0; i < n; i++) {
    while (hi + 1 < n && T[hi + 1] - T[i] <= half) { hi++; sum += V[hi]; }
    while (T[i] - T[lo] > half) { sum -= V[lo]; lo++; }
    out[i] = sum / (hi - lo + 1);
  }
  return out;
}

// 시간 기준 이동평균(지난 w초). 실시간 그래프용
export function trailingMA(T, V, w) {
  const n = V.length;
  const out = new Array(n);
  let lo = 0; let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += V[i];
    while (T[i] - T[lo] > w) { sum -= V[lo]; lo++; }
    out[i] = sum / (i - lo + 1);
  }
  return out;
}

export function medianStep(T) {
  if (T.length < 2) return 0;
  const d = [];
  for (let i = 1; i < T.length; i++) d.push(T[i] - T[i - 1]);
  d.sort((a, b) => a - b);
  return d[Math.floor(d.length / 2)];
}

// 상태 배열을 구간으로 나눈다. minDur보다 짧은 구간은 옆 구간에 합친다.
export function segmentRuns(T, states, minDur = 0.3) {
  const runs = [];
  for (let i = 0; i < states.length; i++) {
    const last = runs[runs.length - 1];
    if (!last || last.state !== states[i]) runs.push({ state: states[i], i0: i, i1: i });
    else last.i1 = i;
  }
  const dur = (r) => T[r.i1] - T[r.i0];
  let changed = true;
  while (changed && runs.length > 1) {
    changed = false;
    // 가장 짧은 구간부터 없앤다
    let k = -1;
    for (let j = 0; j < runs.length; j++) if (dur(runs[j]) < minDur && (k < 0 || dur(runs[j]) < dur(runs[k]))) k = j;
    if (k >= 0) {
      const r = runs[k];
      const tgt = k > 0 ? runs[k - 1] : runs[k + 1];
      tgt.i0 = Math.min(tgt.i0, r.i0);
      tgt.i1 = Math.max(tgt.i1, r.i1);
      runs.splice(k, 1);
      changed = true;
    }
    for (let j = 1; j < runs.length; j++) {
      if (runs[j].state === runs[j - 1].state) {
        runs[j - 1].i1 = runs[j].i1;
        runs.splice(j, 1);
        j--;
        changed = true;
      }
    }
  }
  return runs.map((r, j) => ({
    ...r,
    t0: T[r.i0],
    t1: j + 1 < runs.length ? T[runs[j + 1].i0] : T[r.i1],
  }));
}

// ---------- 시각 ----------
export function clock(ts) {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
export function hourOfDay(ts) {
  const d = new Date(ts);
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}
export function hoursLabel(hr) {
  const m = Math.round(hr * 60);
  return `${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;
}
export function dateKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function dateLabel(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// ---------- 동작 센서 구독 ----------
// 받은 값마다 (sample, 시작 후 경과 초)를 넘긴다. 값이 없는 이벤트는 건너뛴다.
export class MotionRun {
  constructor(onSample) {
    this.onSample = onSample;
    this.unsub = null;
    this.t0 = 0;
  }
  start() {
    this.stop();
    this.t0 = performance.now();
    this.unsub = motion.subscribe((s) => {
      if (s.gx == null || s.gy == null || s.gz == null) return;
      this.onSample(s, (s.t - this.t0) / 1000);
    });
  }
  stop() {
    if (this.unsub) this.unsub();
    this.unsub = null;
  }
  get running() {
    return !!this.unsub;
  }
}
