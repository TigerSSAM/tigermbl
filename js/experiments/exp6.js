// 실험 6. 엘리베이터 속 알짜힘과 운동
//  처음 3초: 영점(가만히 있을 때의 중력 g0). 그 뒤 위아래 가속도 a = (g · g0의 방향) − |g0|
//  이동평균(기본 0.5초)이 +0.15보다 크면 위쪽(↑), −0.15보다 작으면 아래쪽(↓), 나머지는 0
//  구간마다 알짜힘 방향과 운동 상태(빨라짐/일정한 속력/느려짐/정지)를 카드로 보여 준다.
import { h, append, fmt } from '../lib/dom.js';
import { Chart, PALETTE } from '../lib/chart.js';
import { round, recordTitle, renderRecordDetail } from '../frame/records.js';
import * as motion from '../sensors/motion.js';
import {
  section, note, bigBlock, btn, controls, statusLine, segmented, slider, textField,
  settings as makeSettings, throttle20, mag, stats, centeredMA, segmentRuns, MotionRun,
} from './kit.js';

const ZERO_SEC = 3;
const MAX_SEC = 300;
const MIN_SEG = 0.3;
const COLOR = { up: 'rgba(229, 72, 77, 0.18)', down: 'rgba(43, 89, 255, 0.16)' };
const FORCE = { up: '위쪽', down: '아래쪽', zero: '0' };
const ARROW = { up: '↑', down: '↓', zero: '0' };

const COLS = [
  { key: 't', name: '시간', unit: '초' },
  { key: 'av', name: '위아래 가속도', unit: 'm/s²' },
  { key: 'avs', name: '위아래 가속도(이동평균)', unit: 'm/s²' },
];

const stateOf = (v, thr) => (v > thr ? 'up' : v < -thr ? 'down' : 'zero');

// 구간 나누기: 이동평균값 → 상태 → 0.3초보다 짧은 구간은 옆 구간에 합치기
export function analyze(T, AVS, thr) {
  if (!T.length) return [];
  const states = AVS.map((v) => stateOf(v, thr));
  return segmentRuns(T, states, MIN_SEG).map((s) => {
    let peak = 0;
    for (let i = s.i0; i <= s.i1; i++) if (Math.abs(AVS[i]) > Math.abs(peak)) peak = AVS[i];
    return { state: s.state, t0: s.t0, t1: s.t1, i0: s.i0, i1: s.i1, peak };
  });
}

// 운동 상태 해석. dir: '오름' | '내림' | ''
export function interpret(segs, dir) {
  let moving = false;
  let startSign = null;
  return segs.map((s) => {
    if (s.state === 'zero') return moving ? '일정한 속력' : '정지';
    let word = '';
    if (dir) {
      const up = dir === '오름';
      word = (s.state === 'up') === up ? '빨라짐' : '느려짐';
    }
    if (!moving) { moving = true; startSign = s.state; } else if (s.state !== startSign) { moving = false; }
    return word || '오름/내림을 고르면 알 수 있어요';
  });
}

function labelsOf(T, segs) {
  const lab = new Array(T.length).fill('');
  for (const s of segs) for (let i = s.i0; i <= s.i1; i++) lab[i] = `알짜힘 ${FORCE[s.state]}`;
  return lab;
}

function cards(segs, dir) {
  if (!segs.length) return h('p', { class: 'empty' }, '구간이 없어요.');
  const motions = interpret(segs, dir);
  return h('div', { class: 'seg-cards' }, segs.map((s, i) => h('div', { class: 'seg-card', dataset: { state: s.state } },
    h('div', { class: 'arrow', 'aria-hidden': 'true' }, ARROW[s.state]),
    h('div', null, h('b', null, `구간 ${i + 1}`), h('small', null, `  ${fmt(s.t0, 1)}∼${fmt(s.t1, 1)}초`)),
    h('div', null, '알짜힘 ', h('b', null, FORCE[s.state]), h('span', { class: 'muted' }, ' · '), '운동 상태 ', h('b', null, motions[i])),
    s.state !== 'zero' ? h('small', null, `가장 클 때 ${signed(s.peak)} m/s²`) : null)));
}

const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v), 2)}`;

const sv = (rec, name) => {
  const s = (rec.summary || []).find((x) => x.name === name);
  return s ? s.value : null;
};

function summaryOf(T, AVS, g0mag) {
  const s = stats(AVS);
  return [
    { name: '가장 큰 위쪽 가속도', value: Math.max(0, s.max), unit: 'm/s²', digits: 2 },
    { name: '가장 큰 아래쪽 가속도', value: Math.min(0, s.min), unit: 'm/s²', digits: 2 },
    { name: '측정 시간', value: T.length ? T[T.length - 1] - T[0] : 0, unit: '초', digits: 1 },
    { name: '영점 때 중력 가속도', value: g0mag, unit: 'm/s²', digits: 2 },
  ];
}

export default function createExp6(ctx) {
  const st = makeSettings(6, { thr: 0.15, win: 0.5, dir: '' });
  let thr = st.get('thr');
  let win = st.get('win');
  let dir = st.get('dir') || '';
  const els = {};
  let phase = 'idle'; // idle | zero | rec
  let tZeroEnd = 0;
  let Z = { x: [], y: [], z: [] };
  let g0 = null; // 단위 벡터
  let g0mag = 0;
  let zeroSd = 0;
  let D = { T: [], av: [], avs: [] };
  let lo = 0;
  let sum = 0;
  let liveRegs = [];
  let segs = [];
  let lastRec = null;
  let patchTimer = 0;
  let chart = null;

  const run = new MotionRun(onSample);

  function onSample(s) {
    const now = s.t;
    if (phase === 'zero') {
      Z.x.push(s.gx); Z.y.push(s.gy); Z.z.push(s.gz);
      if (now >= tZeroEnd) finishZero();
      ui();
      return;
    }
    if (phase !== 'rec') return;
    const t = (now - tZeroEnd) / 1000;
    const av = s.gx * g0[0] + s.gy * g0[1] + s.gz * g0[2] - g0mag;
    D.T.push(t);
    D.av.push(av);
    // 지난 win초 이동평균(실시간)
    sum += av;
    while (t - D.T[lo] > win) { sum -= D.av[lo]; lo++; }
    const avs = sum / (D.T.length - lo);
    D.avs.push(avs);
    const stt = stateOf(avs, thr);
    const last = liveRegs[liveRegs.length - 1];
    if (last && last.state === stt) last.to = t; else liveRegs.push({ from: last ? last.to : t, to: t, state: stt });
    chart.requestDraw();
    ui();
    if (t >= MAX_SEC) stop('max');
  }

  function finishZero() {
    const mx = stats(Z.x).mean;
    const my = stats(Z.y).mean;
    const mz = stats(Z.z).mean;
    g0mag = mag(mx, my, mz);
    if (!(g0mag > 5)) {
      ctx.toast('영점을 잡지 못했어요. 다시 시작해 주세요');
      stop('cancel');
      return;
    }
    g0 = [mx / g0mag, my / g0mag, mz / g0mag];
    zeroSd = stats(Z.x.map((x, i) => mag(x, Z.y[i], Z.z[i]))).sd;
    phase = 'rec';
    if (zeroSd > 0.15) ctx.toast('영점을 잡는 동안 폰이 조금 움직였어요', 3000);
  }

  const ui = throttle20(() => {
    if (phase === 'zero') {
      const left = Math.max(0, (tZeroEnd - performance.now()) / 1000);
      els.big.numEl.classList.add('countdown');
      els.big.set(String(Math.ceil(left) || 1));
      els.big.setUnit('초 동안 영점 잡기');
      els.big.setLabel('폰을 건드리지 마세요');
      els.status.set('영점 잡는 중… 아직 층 버튼을 누르지 마세요', true);
      els.dirLine.textContent = '';
      return;
    }
    els.big.numEl.classList.remove('countdown');
    els.big.setLabel('위아래 가속도(이동평균)');
    els.big.setUnit('m/s² (+ 위쪽, − 아래쪽)');
    const v = D.avs[D.avs.length - 1];
    els.big.set(v == null ? '–' : Math.abs(v) < 0.005 ? '0.00' : signed(v));
    if (v != null) {
      const s = stateOf(v, thr);
      els.dirLine.textContent = s === 'zero' ? '알짜힘 0' : `알짜힘 ${FORCE[s]} ${ARROW[s]}`;
      els.dirLine.dataset.state = s;
    }
    if (phase === 'rec') els.status.set(`측정 중… ${fmt(D.T[D.T.length - 1] || 0, 1)}초 · 이제 층 버튼을 누르세요`, true);
  });

  function setButtons() {
    els.start.disabled = phase !== 'idle';
    els.stop.disabled = phase === 'idle';
    els.reset.disabled = phase !== 'idle';
  }

  function clearData() {
    D = { T: [], av: [], avs: [] };
    lo = 0; sum = 0;
    liveRegs = [];
    segs = [];
    chart.setData([D.T, D.av, D.avs]);
    els.cards.replaceChildren();
    els.after.hidden = true;
    lastRec = null;
  }

  function start() {
    if (phase !== 'idle') return;
    clearData();
    Z = { x: [], y: [], z: [] };
    phase = 'zero';
    tZeroEnd = performance.now() + ZERO_SEC * 1000;
    run.start();
    ctx.startSession({ kinds: ['motion'] });
    setButtons();
    ui();
  }

  function stop(by = 'user') {
    if (phase === 'idle') return;
    const was = phase;
    phase = 'idle';
    run.stop();
    if (by !== 'lost') ctx.endSession();
    setButtons();
    ui();
    if (by === 'cancel' || by === 'leave') return;
    if (was === 'zero' || D.T.length < 10) {
      els.status.set(by === 'lost' ? '센서 연결이 끊겨 측정을 멈췄어요.' : '영점을 잡는 중에 멈춰서 저장하지 않았어요.');
      return;
    }
    // 저장용 이동평균은 가운데 정렬(늦어짐이 없게)로 다시 계산한다.
    D.avs = centeredMA(D.T, D.av, win);
    segs = analyze(D.T, D.avs, thr);
    liveRegs = [];
    chart.setData([D.T, D.av, D.avs]);
    const userLabel = els.label.input.value.trim();
    const rec = ctx.save({
      label: [dir, userLabel].filter(Boolean).join(' ') || '엘리베이터',
      columns: COLS,
      data: { t: round(D.T, 4), av: round(D.av, 4), avs: round(D.avs, 4), label: labelsOf(D.T, segs) },
      summary: summaryOf(D.T, D.avs, g0mag),
      meta: { module: 'exp6', g0, g0mag, zeroSd, thr, win, dir, userLabel, stoppedBy: by, axisSign: motion.axisSign() },
    });
    if (rec) lastRec = rec;
    els.after.hidden = false;
    els.cards.replaceChildren(cards(segs, dir));
    if (!rec) els.status.set('저장하지 못했어요.');
    else if (by === 'lost') els.status.set('센서 연결이 끊겨 측정을 멈췄어요. 그때까지의 기록은 저장했어요.');
    else if (by === 'max') els.status.set('5분이 지나 자동으로 멈추고 저장했어요.');
    else els.status.set(dir ? '저장했어요. 아래 구간 카드를 확인하세요.' : '저장했어요. 오름/내림을 고르면 운동 상태가 나와요.');
  }

  function reset() {
    if (phase !== 'idle') return;
    clearData();
    els.big.set('–');
    els.dirLine.textContent = '';
    els.status.set('[시작]을 누르고 3초 동안 폰을 건드리지 마세요.');
  }

  // 설정이나 오름/내림이 바뀌면 방금 기록을 다시 분석해 저장한다.
  function reanalyze() {
    if (phase !== 'idle' || !D.T.length) return;
    D.avs = centeredMA(D.T, D.av, win);
    segs = analyze(D.T, D.avs, thr);
    chart.setData([D.T, D.av, D.avs]);
    els.cards.replaceChildren(cards(segs, dir));
    if (lastRec) els.status.set(dir ? '저장했어요. 아래 구간 카드를 확인하세요.' : '저장했어요. 오름/내림을 고르면 운동 상태가 나와요.');
    clearTimeout(patchTimer);
    patchTimer = setTimeout(patchLast, 300);
  }

  function patchLast() {
    if (!lastRec) return;
    const m = lastRec.meta || {};
    const rec = ctx.update(lastRec.id, {
      label: [dir, m.userLabel].filter(Boolean).join(' ') || '엘리베이터',
      data: { ...lastRec.data, avs: round(D.avs, 4), label: labelsOf(D.T, segs) },
      summary: summaryOf(D.T, D.avs, m.g0mag),
      meta: { ...m, thr, win, dir },
    });
    if (rec) lastRec = rec;
  }

  const regionsOf = (list) => list.filter((r) => r.state !== 'zero').map((r) => ({ from: r.from ?? r.t0, to: r.to ?? r.t1, color: COLOR[r.state] }));

  return {
    mountMeasure(el) {
      els.label = textField({ id: 'rec-label', label: '라벨 (선택)', placeholder: '예) 1층→5층' });
      els.big = bigBlock('위아래 가속도(이동평균)', 'm/s² (+ 위쪽, − 아래쪽)');
      els.dirLine = h('p', { class: 'dir-line', 'aria-live': 'polite' });
      els.status = statusLine('[시작]을 누르고 3초 동안 폰을 건드리지 마세요.');
      els.start = btn('시작', 'btn-primary', start);
      els.stop = btn('정지', 'btn-danger', () => stop('user'));
      els.reset = btn('초기화', '', reset);
      els.dir = segmented([{ value: '오름', label: '↑ 오름' }, { value: '내림', label: '↓ 내림' }], dir, (v) => {
        dir = v;
        st.set('dir', v);
        reanalyze();
      }, { label: '엘리베이터가 움직인 방향' });
      els.cards = h('div');
      els.after = h('div', { hidden: true },
        h('h3', null, '구간별 알짜힘과 운동 상태'),
        els.cards,
        note('이동평균값이 +문턱값보다 크면 위쪽, −문턱값보다 작으면 아래쪽, 그 사이는 0으로 나눠요. 문턱값은 아래 설정에서 바꿀 수 있어요.', 'muted small'));
      const thrS = slider({
        id: 'thr', label: '문턱값(이보다 크면 알짜힘이 있다고 봐요)', min: 0.05, max: 0.5, step: 0.01, value: thr, unit: 'm/s²', digits: 2,
        onInput: (v) => { thr = v; st.set('thr', v); chart.redraw(); reanalyze(); },
      });
      const winS = slider({
        id: 'win', label: '이동평균 시간', min: 0.2, max: 2, step: 0.1, value: win, unit: '초', digits: 1,
        onInput: (v) => { win = v; st.set('win', v); reanalyze(); },
      });
      const chartEl = h('div');
      append(el, [
        h('div', { class: 'banner banner-warn' }, h('strong', null, '안전: '), '반드시 선생님과 함께 실험하고, 다른 사람이 엘리베이터를 쓰는 데 방해가 되지 않게 해요.'),
        h('div', { class: 'section' },
          note('엘리베이터 바닥에 폰을 화면이 위를 보게 놓아요. [시작]을 누르고 3초 동안 영점을 잡은 뒤 층 버튼을 눌러요. 엘리베이터가 멈추면 [정지]를 눌러요.'),
          els.label,
          els.big.el,
          els.dirLine,
          els.status,
          controls([els.start, els.stop, els.reset]),
          chartEl,
          h('div', { class: 'legend-row' },
            h('span', null, h('i', { style: { background: COLOR.up } }), '알짜힘 위쪽'),
            h('span', null, h('i', { style: { background: COLOR.down } }), '알짜힘 아래쪽'),
            h('span', null, h('i', { style: { background: PALETTE[0], height: '3px' } }), '이동평균'),
            h('span', null, h('i', { style: { background: '#b8c0cf', height: '2px' } }), '측정값')),
          h('h3', null, '엘리베이터가 움직인 방향'),
          els.dir,
          els.after,
          h('details', { class: 'settings' },
            h('summary', null, '설정(문턱값, 이동평균)'),
            thrS, winS)),
      ]);
      chart = new Chart(chartEl, {
        series: [
          { label: '측정값', color: '#b8c0cf', width: 1 },
          { label: '이동평균', color: PALETTE[0], width: 2.5 },
        ],
        yLabel: '위아래 가속도(m/s²)', minSpan: 10, legend: false,
        yRange: (min, max) => {
          const m = Math.max(0.6, Math.abs(min || 0), Math.abs(max || 0));
          return [-Math.min(m, 4), Math.min(m, 4)];
        },
        regions: () => regionsOf(phase === 'rec' ? liveRegs : segs),
        hlines: () => [
          { y: thr, color: '#e5484d', label: `+${fmt(thr, 2)}` },
          { y: -thr, color: '#2b59ff', label: `−${fmt(thr, 2)}` },
        ],
      });
      chart.setData([D.T, D.av, D.avs]);
      setButtons();
    },

    defaultSelect: (recs) => recs.slice(-2),

    onLost() {
      stop('lost');
    },

    renderResult(el, sel, all) {
      if (!all.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아직 측정 기록이 없어요. [측정] 탭에서 측정해 보세요.')));
        return () => {};
      }
      const mine = sel.filter((r) => r.meta && r.meta.module === 'exp6');
      if (!mine.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아래 측정 기록에서 볼 기록을 체크해 주세요.')));
        return () => {};
      }
      const shown = mine.slice(-4);
      const made = [];
      const box = section('구간별 알짜힘과 운동 상태',
        mine.length > shown.length ? note(`체크한 기록이 많아서 마지막 ${shown.length}개만 보여요.`, 'muted small') : null,
        note('오름과 내림 기록을 함께 체크해 그래프를 비교해 보세요.', 'muted small mt0'));
      for (const r of shown) {
        const m = r.meta;
        const sg = analyze(r.data.t, r.data.avs, m.thr);
        const chartEl = h('div');
        box.append(h('div', { class: 'ride' },
          h('h3', { style: { marginTop: 0 } }, recordTitle(r, all), m.dir ? '' : h('small', { class: 'muted' }, ' (오름/내림 미정)')),
          h('p', { class: 'muted small mt0' }, `가장 큰 위쪽 ${signed(sv(r, '가장 큰 위쪽 가속도'))} · 아래쪽 ${signed(sv(r, '가장 큰 아래쪽 가속도'))} m/s² · 문턱값 ±${fmt(m.thr, 2)}`),
          chartEl,
          cards(sg, m.dir)));
        const c = new Chart(chartEl, {
          series: [{ label: '이동평균', color: PALETTE[0], width: 2 }],
          yLabel: '위아래 가속도(m/s²)', minSpan: 5, legend: false, height: 180,
          yRange: (min, max) => { const k = Math.max(0.6, Math.abs(min || 0), Math.abs(max || 0)); return [-Math.min(k, 4), Math.min(k, 4)]; },
          regions: regionsOf(sg),
          hlines: [{ y: m.thr, color: '#e5484d' }, { y: -m.thr, color: '#2b59ff' }],
        });
        c.setData([r.data.t, r.data.avs]);
        made.push(c);
      }
      el.append(box);
      return () => made.forEach((c) => c.destroy());
    },

    renderDetail(rec, all) {
      const m = rec.meta || {};
      if (m.module !== 'exp6') return renderRecordDetail(rec, all);
      const sg = analyze(rec.data.t, rec.data.avs, m.thr);
      const d = renderRecordDetail(rec, all, {
        regions: regionsOf(sg),
        hlines: [{ y: m.thr, color: '#e5484d' }, { y: -m.thr, color: '#2b59ff' }],
      });
      d.body.insertBefore(cards(sg, m.dir), d.body.children[2] || null);
      return d;
    },

    destroy() {
      clearTimeout(patchTimer);
      if (lastRec) patchLast();
      stop('leave');
      run.stop();
      if (chart) chart.destroy();
    },
  };
}
