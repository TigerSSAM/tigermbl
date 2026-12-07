// 실시간 그래프: uPlot(jsdelivr)을 감싼다.
// 데이터는 받은 그대로 배열에 쌓고, 화면 갱신만 초당 20회 이하로 제한한다.
import { h } from './dom.js';

const VER = '1.6.30';
const JS_URL = `https://cdn.jsdelivr.net/npm/uplot@${VER}/dist/uPlot.esm.js`;
const CSS_URL = `https://cdn.jsdelivr.net/npm/uplot@${VER}/dist/uPlot.min.css`;
const MIN_DRAW_INTERVAL = 50; // ms → 초당 20회 이하

export const PALETTE = ['#2b59ff', '#e5484d', '#12a150', '#8e4ec6', '#f76b15', '#0894b3', '#d6409f', '#946800'];

let libP = null;
export function loadUPlot() {
  if (!libP) {
    if (!document.querySelector(`link[href="${CSS_URL}"]`)) {
      document.head.append(h('link', { rel: 'stylesheet', href: CSS_URL }));
    }
    libP = import(JS_URL).then((m) => m.default).catch((e) => { libP = null; throw e; });
  }
  return libP;
}

function padRange(min, max) {
  if (min == null || max == null || !Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (max - min < 1e-9) return [min - 1, max + 1];
  const pad = (max - min) * 0.08;
  return [min - pad, max + pad];
}

export class Chart {
  /**
   * @param {HTMLElement} el
   * @param {object} opts
   *  series: [{label, color}]  y 값 계열
   *  xLabel, yLabel, height
   *  minSpan: x축 최소 폭(초), windowSec: 최근 n초만 보기(0이면 전체)
   *  yRange: [min,max] 또는 (min,max)=>[min,max]
   *  regions: [{from,to,color}] 또는 함수 — 구간 색칠
   */
  constructor(el, opts = {}) {
    this.el = el;
    this.o = {
      height: 220, xLabel: '시간(초)', yLabel: '', series: [], minSpan: 5, windowSec: 0,
      xFromZero: true, yRange: null, regions: null, legend: undefined, ...opts,
    };
    this.data = [[], ...this.o.series.map(() => [])];
    this.u = null;
    this._queued = false;
    this._last = 0;
    this._dead = false;
    el.classList.add('chart');
    this.ready = this._init();
  }

  async _init() {
    let uPlot;
    try {
      uPlot = await loadUPlot();
    } catch {
      this.el.replaceChildren(h('p', { class: 'chart-fail' },
        '그래프 도구를 불러오지 못했어요. 인터넷 연결을 확인하세요. (측정과 저장은 그대로 돼요)'));
      return false;
    }
    if (this._dead) return false;
    const o = this.o;
    const axis = (label, size) => ({
      label, size, labelSize: 18, stroke: '#5b6478',
      grid: { stroke: '#eef1f6', width: 1 }, ticks: { stroke: '#e2e6ef', width: 1 },
      font: '12px system-ui, sans-serif', labelFont: '600 12px system-ui, sans-serif',
    });
    const opts = {
      width: Math.max(200, this.el.clientWidth || 320),
      height: o.height,
      scales: {
        x: { time: false, range: (u, min, max) => this._xRange(min, max) },
        y: {
          range: (u, min, max) => {
            if (typeof o.yRange === 'function') return o.yRange(min, max);
            if (Array.isArray(o.yRange)) return o.yRange;
            return padRange(min, max);
          },
        },
      },
      axes: [
        { ...axis(o.xLabel, 40), ...(o.xValues ? { values: o.xValues } : {}) },
        axis(o.yLabel, 56),
      ],
      series: [
        { label: o.xLabel },
        ...o.series.map((s, i) => {
          const color = s.color || PALETTE[i % PALETTE.length];
          const ser = {
            label: s.label,
            stroke: color,
            width: s.width || 2,
            dash: s.dash,
            spanGaps: s.spanGaps ?? true,
            points: s.points ? { show: true, size: s.pointSize || 7, fill: color, stroke: color } : { show: false },
          };
          // 점만 찍기(봉우리 표시 등)
          if (s.pointsOnly) {
            ser.paths = () => null;
            ser.points = { show: true, size: s.pointSize || 9, fill: color, stroke: '#fff', width: 1.5 };
          }
          return ser;
        }),
      ],
      legend: { show: o.legend ?? o.series.length > 1, live: false },
      cursor: { drag: { x: false, y: false, setScale: false }, points: { show: false } },
      hooks: {
        drawClear: [(u) => this._drawRegions(u)],
        draw: [(u) => this._drawHLines(u)], // 그래프 선 위에 그린다
      },
    };
    this.el.replaceChildren();
    this.u = new uPlot(opts, this.data, this.el);
    this._ro = new ResizeObserver(() => {
      const w = this.el.clientWidth;
      if (this.u && w > 0 && Math.abs(w - this.u.width) > 1) this.u.setSize({ width: w, height: o.height });
    });
    this._ro.observe(this.el);
    return true;
  }

  _xRange(min, max) {
    const o = this.o;
    if (typeof o.xRange === 'function') return o.xRange(min, max);
    if (Array.isArray(o.xRange)) return o.xRange;
    if (min == null || max == null || !Number.isFinite(min) || !Number.isFinite(max)) return [0, o.minSpan];
    if (o.windowSec > 0) {
      const hi = Math.max(max, o.windowSec);
      return [hi - o.windowSec, hi];
    }
    const lo = o.xFromZero ? Math.min(0, min) : min;
    return [lo, Math.max(max, lo + o.minSpan)];
  }

  _drawRegions(u) {
    const regs = typeof this.o.regions === 'function' ? this.o.regions() : this.o.regions;
    if (!regs || !regs.length) return;
    const { ctx, bbox } = u;
    ctx.save();
    for (const r of regs) {
      const a = u.valToPos(r.from, 'x', true);
      const b = u.valToPos(r.to, 'x', true);
      const L = Math.max(bbox.left, Math.min(a, b));
      const R = Math.min(bbox.left + bbox.width, Math.max(a, b));
      if (!(R > L)) continue;
      ctx.fillStyle = r.color || 'rgba(255, 196, 0, 0.22)';
      ctx.fillRect(L, bbox.top, R - L, bbox.height);
    }
    ctx.restore();
  }

  // 가로 기준선: [{y, color, label, dash}] 또는 함수
  _drawHLines(u) {
    const lines = typeof this.o.hlines === 'function' ? this.o.hlines() : this.o.hlines;
    if (!lines || !lines.length) return;
    const { ctx, bbox } = u;
    ctx.save();
    for (const l of lines) {
      if (l == null || !Number.isFinite(l.y)) continue;
      const y = u.valToPos(l.y, 'y', true);
      if (y < bbox.top || y > bbox.top + bbox.height) continue;
      ctx.strokeStyle = l.color || '#e5484d';
      ctx.lineWidth = 1.5 * (window.devicePixelRatio || 1);
      ctx.setLineDash((l.dash || [6, 4]).map((d) => d * (window.devicePixelRatio || 1)));
      ctx.beginPath();
      ctx.moveTo(bbox.left, y);
      ctx.lineTo(bbox.left + bbox.width, y);
      ctx.stroke();
      if (l.label) {
        ctx.setLineDash([]);
        ctx.fillStyle = l.color || '#e5484d';
        ctx.font = `${11 * (window.devicePixelRatio || 1)}px system-ui, sans-serif`;
        ctx.textAlign = 'right';
        ctx.fillText(l.label, bbox.left + bbox.width - 4, y - 4);
      }
    }
    ctx.restore();
  }

  // 축 범위를 다시 계산하게 한다(기준선이나 구간이 바뀌었을 때)
  redraw() {
    if (this.u) this.u.redraw(false);
  }

  // cols: [x[], y1[], y2[] ...] — 같은 배열에 값을 계속 쌓고 requestDraw()만 불러도 된다.
  setData(cols) {
    this.data = cols;
    this.requestDraw();
  }

  clear() {
    this.setData([[], ...this.o.series.map(() => [])]);
  }

  requestDraw() {
    if (this._queued || this._dead) return;
    this._queued = true;
    const wait = Math.max(0, MIN_DRAW_INTERVAL - (performance.now() - this._last));
    setTimeout(() => {
      requestAnimationFrame(() => {
        this._queued = false;
        if (this._dead || !this.u) return;
        this._last = performance.now();
        this.u.setData(this.data);
      });
    }, wait);
  }

  destroy() {
    this._dead = true;
    if (this._ro) this._ro.disconnect();
    if (this.u) this.u.destroy();
    this.u = null;
  }
}

// x 값이 서로 다른 여러 기록을 한 그래프에 겹쳐 그리기 위해 x를 합친다.
export function joinSeries(list) {
  const xs = new Set();
  for (const s of list) for (const x of s.x) xs.add(x);
  const X = [...xs].sort((a, b) => a - b);
  const cols = [X];
  for (const s of list) {
    const map = new Map();
    for (let i = 0; i < s.x.length; i++) map.set(s.x[i], s.y[i]);
    cols.push(X.map((x) => (map.has(x) ? map.get(x) : null)));
  }
  return cols;
}
