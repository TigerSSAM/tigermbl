// 실험 1. 걸음 수 세기와 화면 자동 회전의 원리
//  측정 A(걸음): 가속도 크기 |a|(3점 이동평균)에서 임계값보다 높은 봉우리를 센다. 봉우리 사이는 0.3초 이상.
//  측정 B(회전): x·y·z 가속도와 회전 속도 그래프, 중력이 가장 크게 걸리는 축으로 세로/가로/눕힘 판정
import { h, append, fmt } from '../lib/dom.js';
import { Chart, PALETTE, joinSeries } from '../lib/chart.js';
import { round, recordTitle, colorOf, renderRecordDetail } from '../frame/records.js';
import * as motion from '../sensors/motion.js';
import {
  section, note, dataTable, bigBlock, btn, controls, statusLine, segmented, slider, textField,
  settings as makeSettings, throttle20, mag, MotionRun,
} from './kit.js';

const G = 9.8;
const MIN_GAP = 0.3; // 봉우리 사이 최소 간격(초)
const MAX_SEC = 180; // 너무 길면 저장 공간이 부족해지므로 3분에서 자동으로 멈춘다

// 방향 판정 이름
const ORI = {
  py: ['세로', '정방향'],
  ny: ['세로', '거꾸로'],
  px: ['가로', '오른쪽이 위'],
  nx: ['가로', '왼쪽이 위'],
  pz: ['눕힘', '화면이 위'],
  nz: ['눕힘', '화면이 아래'],
  tilt: ['기울어짐', '어느 쪽인지 애매해요'],
};
const ORI_MAIN = ['세로', '가로', '눕힘', '기울어짐'];
const AXIS_OF = { py: 'y', ny: 'y', px: 'x', nx: 'x', pz: 'z', nz: 'z' };

// 3점 이동평균(실시간 세기와 다시 세기에서 똑같이 쓴다)
function smooth3(A, i) {
  return (A[Math.max(0, i - 2)] + A[Math.max(0, i - 1)] + A[i]) / 3;
}

// j번째 값이 봉우리인지 보고, 봉우리 목록 P를 고친다.
// 0.3초 안에 봉우리가 또 나오면 더 높은 쪽만 남긴다. 바뀐 내용을 돌려준다.
function acceptPeak(P, T, S, j, thr) {
  if (!(S[j] > thr && S[j] >= S[j - 1] && S[j] > S[j + 1])) return null;
  const last = P.length ? P[P.length - 1] : -1;
  if (last >= 0 && T[j] - T[last] < MIN_GAP) {
    if (S[j] > S[last]) {
      P[P.length - 1] = j;
      return { removed: last, added: j };
    }
    return null;
  }
  P.push(j);
  return { removed: -1, added: j };
}

function detectPeaks(T, S, thr) {
  const P = [];
  for (let j = 1; j < S.length - 1; j++) acceptPeak(P, T, S, j, thr);
  return P;
}

// 중력 방향으로 폰의 방향을 판정한다. prev: 직전 판정(경계에서 판정이 떨리지 않게)
function classify(x, y, z, prev) {
  const m = mag(x, y, z);
  if (!m || Math.abs(m - G) > 3) return prev || 'tilt'; // 흔들리는 중에는 판정을 유지
  const c = { px: x / m, nx: -x / m, py: y / m, ny: -y / m, pz: z / m, nz: -z / m };
  let best = 'tilt';
  let top = 0;
  for (const k of Object.keys(c)) if (c[k] > top) { top = c[k]; best = k; }
  if (prev && prev !== 'tilt' && prev !== best && c[prev] >= 0.7) return prev;
  return top >= 0.75 ? best : 'tilt';
}

const sv = (rec, name) => {
  const s = (rec.summary || []).find((x) => x.name === name);
  return s ? s.value : null;
};

function summaryA(count, thr, dur, actual) {
  const out = [
    { name: '앱이 센 걸음 수', value: count, unit: '걸음', digits: 0 },
    { name: '임계값', value: thr, unit: 'm/s²', digits: 1 },
    { name: '측정 시간', value: dur, unit: '초', digits: 1 },
  ];
  if (actual > 0) {
    out.push(
      { name: '실제 걸음 수', value: actual, unit: '걸음', digits: 0 },
      { name: '오차', value: count - actual, unit: '걸음', digits: 0 },
      { name: '오차율', value: (Math.abs(count - actual) / actual) * 100, unit: '%', digits: 1 },
    );
  }
  return out;
}

const COLS_A = [
  { key: 't', name: '시간', unit: '초' },
  { key: 'a', name: '가속도 크기', unit: 'm/s²' },
  { key: 'as', name: '가속도 크기(3점 평균)', unit: 'm/s²' },
];
const COLS_B = [
  { key: 't', name: '시간', unit: '초' },
  { key: 'gx', name: 'x축 가속도', unit: 'm/s²' },
  { key: 'gy', name: 'y축 가속도', unit: 'm/s²' },
  { key: 'gz', name: 'z축 가속도', unit: 'm/s²' },
  { key: 'rx', name: 'x축 회전 속도', unit: '°/s' },
  { key: 'ry', name: 'y축 회전 속도', unit: '°/s' },
  { key: 'rz', name: 'z축 회전 속도', unit: '°/s' },
];

export default function createExp1(ctx) {
  const st = makeSettings(1, { mode: 'A', threshold: 11.0 });
  let mode = st.get('mode') === 'B' ? 'B' : 'A';
  let thr = st.get('threshold');
  let running = false;
  let lastRec = null; // 방금 저장한 측정 A 기록(임계값을 바꾸면 다시 센다)
  let actual = 0;
  let patchTimer = 0;
  const els = {};
  const charts = [];

  // 측정 A 데이터
  let A = { T: [], a: [], S: [], PK: [], peaks: [] };
  // 측정 B 데이터
  let B = { T: [], gx: [], gy: [], gz: [], rx: [], ry: [], rz: [], lab: [], time: {}, ori: null, sm: null, hasRot: false };

  const run = new MotionRun(onSample);

  function onSample(s, t) {
    if (mode === 'A') {
      const i = A.T.length;
      A.T.push(t);
      A.a.push(mag(s.gx, s.gy, s.gz));
      A.S.push(smooth3(A.a, i));
      A.PK.push(null);
      if (i >= 2) {
        const r = acceptPeak(A.peaks, A.T, A.S, i - 1, thr);
        if (r) {
          if (r.removed >= 0) A.PK[r.removed] = null;
          A.PK[r.added] = A.S[r.added];
        }
      }
      els.chartA.requestDraw();
    } else {
      const prevT = B.T.length ? B.T[B.T.length - 1] : t;
      B.T.push(t);
      B.gx.push(s.gx); B.gy.push(s.gy); B.gz.push(s.gz);
      B.rx.push(s.rb); B.ry.push(s.rg); B.rz.push(s.ra);
      if (s.rb != null || s.rg != null || s.ra != null) B.hasRot = true;
      // 판정은 살짝 부드럽게 한 중력값으로
      const k = 0.25;
      B.sm = B.sm ? B.sm.map((v, j) => v + k * ([s.gx, s.gy, s.gz][j] - v)) : [s.gx, s.gy, s.gz];
      B.ori = classify(B.sm[0], B.sm[1], B.sm[2], B.ori);
      const [main, sub] = ORI[B.ori];
      B.lab.push(B.ori === 'tilt' ? main : `${main}(${sub})`);
      B.time[main] = (B.time[main] || 0) + (t - prevT);
      els.chartG.requestDraw();
      if (els.chartR) els.chartR.requestDraw();
    }
    ui();
    if (t >= MAX_SEC) stop('max');
  }

  const ui = throttle20(() => {
    if (mode === 'A') {
      els.bigA.set(String(A.peaks.length));
      if (running) els.status.set(`측정 중… ${fmt(A.T[A.T.length - 1] || 0, 1)}초 · 걸으세요!`, true);
    } else {
      if (B.ori) {
        const [main, sub] = ORI[B.ori];
        els.bigB.set(main);
        els.bigB.setUnit(sub);
      }
      const sm = B.sm;
      if (sm) {
        const ax = AXIS_OF[B.ori];
        els.axisLine.textContent = `x ${fmt(sm[0], 1)} · y ${fmt(sm[1], 1)} · z ${fmt(sm[2], 1)} m/s²`
          + (ax ? ` → 중력이 주로 ${ax}축에 걸려요` : ' → 중력이 여러 축에 나뉘어 걸려요');
      }
      if (els.rotMsg) els.rotMsg.hidden = B.hasRot || B.T.length < 30;
      if (running) els.status.set(`측정 중… ${fmt(B.T[B.T.length - 1] || 0, 1)}초 · 폰을 천천히 돌려 보세요`, true);
    }
  });

  function setButtons() {
    els.start.disabled = running;
    els.stop.disabled = !running;
    els.reset.disabled = running;
    els.mode.setDisabled(running);
  }

  function showMode() {
    for (const k of ['topA', 'botA']) els[k].hidden = mode !== 'A';
    for (const k of ['topB', 'botB']) els[k].hidden = mode !== 'B';
    els.label.input.placeholder = mode === 'A' ? '예) 주머니에 넣고, 손에 쥐고' : '예) 1회';
  }

  function clearA() {
    A = { T: [], a: [], S: [], PK: [], peaks: [] };
    els.chartA.o.windowSec = 10;
    els.chartA.setData([A.T, A.S, A.PK]);
    els.bigA.set('–');
    lastRec = null;
    actual = 0;
    els.after.hidden = true;
  }

  function clearB() {
    B = { T: [], gx: [], gy: [], gz: [], rx: [], ry: [], rz: [], lab: [], time: {}, ori: null, sm: null, hasRot: false };
    els.chartG.o.windowSec = 10;
    els.chartG.setData([B.T, B.gx, B.gy, B.gz]);
    if (els.chartR) {
      els.chartR.o.windowSec = 10;
      els.chartR.setData([B.T, B.rx, B.ry, B.rz]);
    }
    els.bigB.set('–');
    els.bigB.setUnit('');
    els.axisLine.textContent = '';
  }

  function start() {
    if (running) return;
    if (mode === 'A') clearA(); else clearB();
    running = true;
    run.start();
    ctx.startSession({ kinds: ['motion'] });
    setButtons();
    els.status.set('측정 중…', true);
  }

  function stop(by = 'user') {
    if (!running) return;
    running = false;
    run.stop();
    if (by !== 'lost') ctx.endSession();
    setButtons();
    els.status.set('');
    if (mode === 'A') {
      els.chartA.o.windowSec = 0;
      els.chartA.requestDraw();
    } else {
      els.chartG.o.windowSec = 0;
      els.chartG.requestDraw();
      if (els.chartR) { els.chartR.o.windowSec = 0; els.chartR.requestDraw(); }
    }
    const n = mode === 'A' ? A.T.length : B.T.length;
    if (n < 10) {
      els.status.set('기록된 값이 너무 적어서 저장하지 않았어요.');
      return;
    }
    const rec = mode === 'A' ? saveA(by) : saveB(by);
    if (!rec) els.status.set('저장하지 못했어요.');
    else if (by === 'lost') els.status.set('센서 연결이 끊겨 측정을 멈췄어요. 그때까지의 기록은 저장했어요.');
    else if (by === 'max') els.status.set(`${MAX_SEC / 60}분이 지나 자동으로 멈추고 저장했어요.`);
    else els.status.set(mode === 'A' ? '저장했어요. 아래에 실제 걸음 수를 입력해 보세요.' : '저장했어요. [결과] 탭에서 방향별 시간을 볼 수 있어요.');
  }

  function labelsA() {
    const lab = new Array(A.T.length).fill('');
    for (const j of A.peaks) lab[j] = '봉우리';
    return lab;
  }

  function saveA(by) {
    const dur = A.T[A.T.length - 1] - A.T[0];
    const rec = ctx.save({
      label: els.label.input.value.trim() || '걸음 측정',
      columns: COLS_A,
      data: { t: round(A.T, 4), a: round(A.a, 4), as: round(A.S, 4), label: labelsA() },
      summary: summaryA(A.peaks.length, thr, dur, 0),
      meta: { module: 'exp1', mode: 'A', threshold: thr, actual: 0, stoppedBy: by, axisSign: motion.axisSign() },
    });
    if (rec) {
      lastRec = rec;
      els.after.hidden = false;
      els.actualIn.value = '';
      els.errLine.textContent = '';
    }
    return rec;
  }

  function saveB(by) {
    const time = {};
    for (const k of ORI_MAIN) time[k] = B.time[k] || 0;
    return ctx.save({
      label: els.label.input.value.trim() || '회전 측정',
      columns: COLS_B,
      data: {
        t: round(B.T, 4), gx: round(B.gx, 3), gy: round(B.gy, 3), gz: round(B.gz, 3),
        rx: round(B.rx, 2), ry: round(B.ry, 2), rz: round(B.rz, 2), label: B.lab.slice(),
      },
      summary: [
        ...ORI_MAIN.map((k) => ({ name: `${k} 시간`, value: time[k], unit: '초', digits: 1 })),
        { name: '측정 시간', value: B.T[B.T.length - 1] - B.T[0], unit: '초', digits: 1 },
      ],
      meta: { module: 'exp1', mode: 'B', hasRot: B.hasRot, stoppedBy: by, axisSign: motion.axisSign() },
    });
  }

  // 임계값이 바뀌면 지금까지의 값으로 다시 센다.
  function recount() {
    A.peaks = detectPeaks(A.T, A.S, thr);
    A.PK = new Array(A.T.length).fill(null);
    for (const j of A.peaks) A.PK[j] = A.S[j];
    els.chartA.setData([A.T, A.S, A.PK]);
    if (A.T.length) els.bigA.set(String(A.peaks.length));
    if (lastRec && !running) {
      showError();
      clearTimeout(patchTimer);
      patchTimer = setTimeout(patchLast, 300);
    }
  }

  function patchLast() {
    if (!lastRec) return;
    const dur = A.T[A.T.length - 1] - A.T[0];
    const rec = ctx.update(lastRec.id, {
      data: { ...lastRec.data, label: labelsA() },
      summary: summaryA(A.peaks.length, thr, dur, actual),
      meta: { ...lastRec.meta, threshold: thr, actual },
    });
    if (rec) lastRec = rec;
  }

  function showError() {
    if (!(actual > 0)) { els.errLine.textContent = ''; return; }
    const n = A.peaks.length;
    const err = n - actual;
    els.errLine.replaceChildren(
      h('b', null, `앱 ${n}걸음 − 실제 ${actual}걸음 = 오차 ${err > 0 ? '+' : ''}${err}걸음`),
      h('br'),
      `오차율 ${fmt((Math.abs(err) / actual) * 100, 1)}% `,
      h('span', { class: 'muted' }, err === 0 ? '(딱 맞았어요!)' : err > 0 ? '(실제보다 많이 셌어요)' : '(실제보다 적게 셌어요)'),
    );
  }

  function compare() {
    const v = Math.round(Number(els.actualIn.value));
    if (!(v > 0 && v < 10000)) {
      ctx.toast('실제 걸음 수를 숫자로 입력해 주세요');
      return;
    }
    actual = v;
    showError();
    clearTimeout(patchTimer);
    patchLast();
    ctx.toast('기록에 실제 걸음 수를 함께 저장했어요');
  }

  function reset() {
    if (running) return;
    if (mode === 'A') clearA(); else clearB();
    els.status.set('[시작]을 누르면 측정해요.');
  }

  return {
    mountMeasure(el) {
      els.mode = segmented([
        { value: 'A', label: 'A. 걸음 수' },
        { value: 'B', label: 'B. 화면 회전' },
      ], mode, (v) => {
        mode = v;
        st.set('mode', v);
        showMode();
        els.status.set('[시작]을 누르면 측정해요.');
      }, { label: '측정 고르기' });
      els.label = textField({ id: 'rec-label', label: '라벨 (선택)', placeholder: '' });

      // 측정 A
      els.bigA = bigBlock('앱이 센 걸음 수', '걸음');
      els.thrSlider = slider({
        id: 'thr', label: '임계값(이보다 높은 봉우리를 한 걸음으로 세요)', min: 10, max: 16, step: 0.1, value: thr, unit: 'm/s²',
        onInput: (v) => { thr = v; st.set('threshold', v); recount(); },
      });
      els.actualIn = h('input', {
        class: 'input', id: 'actual', type: 'number', inputmode: 'numeric', min: '1', max: '9999', placeholder: '예) 20',
        onKeydown: (e) => { if (e.key === 'Enter') compare(); },
      });
      els.errLine = h('p', { class: 'mt0', 'aria-live': 'polite' });
      els.after = h('div', { class: 'section', hidden: true },
        h('h2', null, '실제 걸음 수와 비교'),
        h('div', { class: 'inline-row' },
          h('div', { class: 'field' }, h('label', { for: 'actual' }, '마음속으로 센 실제 걸음 수'), els.actualIn),
          h('button', { class: 'btn btn-primary', type: 'button', onClick: compare }, '비교하기')),
        els.errLine,
        note('임계값을 바꾸면 방금 측정한 기록을 다시 세어 저장해요.', 'muted small'));
      els.topA = h('div', null,
        note('폰을 손에 쥐거나 주머니에 넣고 걸어요. 걸을 때마다 가속도 크기에 봉우리가 생겨요. 걸으면서 화면을 보지 마세요.'),
        els.bigA.el);
      const chartAEl = h('div');
      els.botA = h('div', null,
        chartAEl,
        h('div', { class: 'legend-row' },
          h('span', null, h('i', { style: { background: PALETTE[0] } }), '가속도 크기(3점 평균)'),
          h('span', null, h('i', { style: { background: PALETTE[1] } }), '센 봉우리'),
          h('span', null, h('i', { style: { background: '#e5484d', height: '2px' } }), '임계값')),
        els.thrSlider,
        els.after);

      // 측정 B
      els.bigB = bigBlock('지금 폰의 방향', '', { word: true });
      els.axisLine = h('p', { class: 'muted small', style: { textAlign: 'center', margin: '4px 0 0' } });
      els.topB = h('div', null,
        note('폰을 세로 → 가로 → 책상 위에 눕힘 순서로 천천히 돌려 보세요. 화면 자동 회전도 중력이 어느 축에 걸리는지로 방향을 판단해요.'),
        els.bigB.el, els.axisLine);
      const chartGEl = h('div');
      const chartREl = h('div');
      els.rotMsg = h('p', { class: 'banner banner-warn', hidden: true }, '이 폰은 회전 속도(자이로) 값을 주지 않아요. 가속도 그래프만 보세요.');
      els.botB = h('div', null,
        h('h3', null, 'x·y·z축 가속도(중력 포함)'),
        note('가만히 있을 때 위쪽을 향한 축의 값이 약 +9.8이 돼요.'),
        chartGEl,
        h('h3', null, '회전 속도'),
        els.rotMsg,
        chartREl);

      els.status = statusLine('[시작]을 누르면 측정해요.');
      els.start = btn('시작', 'btn-primary', start);
      els.stop = btn('정지', 'btn-danger', () => stop('user'));
      els.reset = btn('초기화', '', reset);

      append(el, [
        h('div', { class: 'section' },
          els.mode,
          els.label,
          els.topA, els.topB,
          els.status,
          controls([els.start, els.stop, els.reset]),
          els.botA, els.botB),
      ]);

      els.chartA = new Chart(chartAEl, {
        series: [
          { label: '가속도 크기(3점 평균)', color: PALETTE[0] },
          { label: '봉우리', color: PALETTE[1], pointsOnly: true },
        ],
        yLabel: '가속도 크기(m/s²)', windowSec: 10, minSpan: 10, legend: false,
        hlines: () => [{ y: thr, color: '#e5484d', label: `임계값 ${fmt(thr, 1)}` }],
        yRange: (min, max) => [Math.min(min ?? G, thr - 2, 7), Math.max(max ?? G, thr + 2)],
      });
      els.chartG = new Chart(chartGEl, {
        series: [{ label: 'x축' }, { label: 'y축' }, { label: 'z축' }],
        yLabel: '가속도(m/s²)', windowSec: 10, minSpan: 10, legend: true,
        yRange: (min, max) => [Math.min(min ?? -11, -11), Math.max(max ?? 11, 11)],
        hlines: [{ y: G, color: '#9aa3b5', label: '+9.8' }, { y: -G, color: '#9aa3b5', label: '−9.8' }],
      });
      els.chartR = new Chart(chartREl, {
        series: [{ label: 'x축 회전' }, { label: 'y축 회전' }, { label: 'z축 회전' }],
        yLabel: '회전 속도(°/s)', windowSec: 10, minSpan: 10, legend: true,
      });
      charts.push(els.chartA, els.chartG, els.chartR);
      clearA();
      clearB();
      showMode();
      setButtons();
    },

    onLost() {
      stop('lost');
    },

    // 측정 A와 B를 나누어 정리한다.
    renderResult(el, sel, all) {
      const made = [];
      if (!all.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아직 측정 기록이 없어요. [측정] 탭에서 측정해 보세요.')));
        return () => {};
      }
      if (!sel.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아래 측정 기록에서 볼 기록을 체크해 주세요.')));
        return () => {};
      }
      const recA = sel.filter((r) => r.meta && r.meta.mode === 'A');
      const recB = sel.filter((r) => r.meta && r.meta.mode === 'B');
      const swatch = (r) => h('span', { class: 'swatch', style: { background: colorOf(all, r.id) } });
      if (recA.length) {
        const chartEl = h('div');
        el.append(section('측정 A. 걸음 수 비교',
          dataTable(
            ['기록', { label: '앱이 센 걸음 수', num: true }, { label: '실제 걸음 수', num: true },
              { label: '오차', num: true }, { label: '오차율(%)', num: true }, { label: '임계값', num: true }],
            recA.map((r) => {
              const act = sv(r, '실제 걸음 수');
              const err = sv(r, '오차');
              return [h('span', null, swatch(r), recordTitle(r, all)),
                fmt(sv(r, '앱이 센 걸음 수'), 0), act ? fmt(act, 0) : '',
                act ? `${err > 0 ? '+' : ''}${fmt(err, 0)}` : '', act ? fmt(sv(r, '오차율'), 1) : '', fmt(sv(r, '임계값'), 1)];
            })),
          note('오차 = 앱이 센 걸음 수 − 실제 걸음 수, 오차율 = |오차| ÷ 실제 걸음 수 × 100', 'muted small'),
          h('h3', null, '겹쳐 보기: 가속도 크기(3점 평균)'),
          chartEl));
        const usable = recA.filter((r) => r.data && Array.isArray(r.data.t) && Array.isArray(r.data.as));
        const c = new Chart(chartEl, {
          series: usable.map((r) => ({ label: recordTitle(r, all), color: colorOf(all, r.id) })),
          yLabel: '가속도 크기(m/s²)', legend: true, minSpan: 5,
        });
        c.setData(joinSeries(usable.map((r) => ({ x: r.data.t, y: r.data.as }))));
        made.push(c);
      }
      if (recB.length) {
        el.append(section('측정 B. 방향별 시간',
          dataTable(['기록', ...ORI_MAIN.map((k) => ({ label: `${k}(초)`, num: true }))],
            recB.map((r) => [h('span', null, swatch(r), recordTitle(r, all)), ...ORI_MAIN.map((k) => fmt(sv(r, `${k} 시간`), 1))])),
          note('기록을 [다시 보기]로 열면 x·y·z축 가속도 그래프와 시간별 판정(라벨)을 볼 수 있어요.', 'muted small')));
      }
      if (!recA.length && !recB.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '체크한 기록은 1단계 기본 측정 기록이에요. [다시 보기]로 확인하세요.')));
      }
      return () => made.forEach((c) => c.destroy());
    },

    renderDetail(rec, all) {
      const m = rec.meta || {};
      if (m.mode === 'A') {
        return renderRecordDetail(rec, all, {
          columns: [COLS_A[2]],
          hlines: [{ y: m.threshold, color: '#e5484d', label: `임계값 ${fmt(m.threshold, 1)}` }],
        });
      }
      if (m.mode === 'B') return renderRecordDetail(rec, all, { columns: COLS_B.slice(1, 4) });
      return renderRecordDetail(rec, all);
    },

    destroy() {
      clearTimeout(patchTimer);
      if (lastRec) patchLast();
      stop('leave');
      run.stop();
      charts.forEach((c) => c.destroy());
    },
  };
}
