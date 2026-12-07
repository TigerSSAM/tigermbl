// 실험 4. 중력과 자유낙하
//  [시작] → 3초 카운트다운(움직이지 않기, 이때의 평균이 '정지 때 가속도 크기') → 5초 자동 기록
//  |a| < 2 m/s²인 구간을 자유낙하 구간으로 색칠하고 그 시간을 잰다.
import { h, append, fmt } from '../lib/dom.js';
import { Chart, joinSeries } from '../lib/chart.js';
import { round, recordTitle, colorOf, renderRecordDetail } from '../frame/records.js';
import * as motion from '../sensors/motion.js';
import {
  section, note, dataTable, stat, bigBlock, btn, controls, statusLine, textField, throttle20, mag, stats, MotionRun,
} from './kit.js';

const G = 9.8;
const FREE = 2; // 이보다 작으면 자유낙하로 본다(m/s²)
const MIN_FALL = 0.06; // 이보다 짧은 구간은 버린다(초)
const COUNT = 3;
const RECORD = 5;
const FALL_COLOR = 'rgba(247, 107, 21, 0.22)';

const COLS = [
  { key: 't', name: '시간', unit: '초' },
  { key: 'a', name: '가속도 크기', unit: 'm/s²' },
  { key: 'gx', name: 'x축 가속도', unit: 'm/s²' },
  { key: 'gy', name: 'y축 가속도', unit: 'm/s²' },
  { key: 'gz', name: 'z축 가속도', unit: 'm/s²' },
];

// |a| < 2인 구간 찾기(아주 짧게 끊긴 곳은 이어 붙인다)
export function fallRegions(T, A) {
  const raw = [];
  let s = -1;
  for (let i = 0; i <= A.length; i++) {
    const low = i < A.length && A[i] != null && A[i] < FREE;
    if (low && s < 0) s = i;
    else if (!low && s >= 0) { raw.push({ i0: s, i1: i - 1 }); s = -1; }
  }
  const out = [];
  for (const r of raw) {
    const from = r.i0 > 0 ? (T[r.i0 - 1] + T[r.i0]) / 2 : T[r.i0];
    const to = r.i1 + 1 < T.length ? (T[r.i1] + T[r.i1 + 1]) / 2 : T[r.i1];
    const prev = out[out.length - 1];
    if (prev && from - prev.to < 0.03) { prev.to = to; prev.i1 = r.i1; } else out.push({ from, to, i0: r.i0, i1: r.i1 });
  }
  return out.map((r) => ({ ...r, dur: r.to - r.from })).filter((r) => r.dur >= MIN_FALL);
}

function summarize(restMean, regs, A) {
  const main = regs.reduce((b, r) => (!b || r.dur > b.dur ? r : b), null);
  const fallMean = main ? stats(A.slice(main.i0, main.i1 + 1)).mean : NaN;
  const t = main ? main.dur : 0;
  return {
    main,
    summary: [
      { name: '정지 때 가속도 크기', value: restMean, unit: 'm/s²', digits: 2 },
      { name: '9.8과의 차이', value: ((restMean - G) / G) * 100, unit: '%', digits: 1 },
      { name: '자유낙하 시간', value: t, unit: '초', digits: 3 },
      { name: '자유낙하 중 가속도 크기', value: fallMean, unit: 'm/s²', digits: 2 },
      { name: '추정 높이(½gt²)', value: main ? 0.5 * G * t * t * 100 : 0, unit: 'cm', digits: 1 },
      { name: '가장 큰 가속도 크기', value: stats(A).max, unit: 'm/s²', digits: 1 },
    ],
  };
}

const sv = (rec, name) => {
  const s = (rec.summary || []).find((x) => x.name === name);
  return s ? s.value : null;
};

export default function createExp4(ctx) {
  const els = {};
  let phase = 'idle'; // idle | count | rec
  let D = { T: [], a: [], gx: [], gy: [], gz: [] };
  let rest = [];
  let regs = [];
  let countEnd = 0;
  let tick = 0;
  let live = null;
  let lastA = null;
  let chart = null;

  // 기록 중이 아닐 때도 지금 가속도 크기를 보여 준다(그래프에는 쌓지 않는다).
  const preview = new MotionRun((s) => {
    lastA = mag(s.gx, s.gy, s.gz);
    ui();
  });
  const run = new MotionRun(onSample);

  function onSample(s) {
    const now = performance.now();
    const a = mag(s.gx, s.gy, s.gz);
    lastA = a;
    if (phase === 'count') {
      if (countEnd - now <= 2000) rest.push(a); // 카운트다운 마지막 2초의 평균을 '정지 때' 값으로
    } else if (phase === 'rec') {
      const t = (s.t - countEnd) / 1000;
      if (t < 0) return;
      D.T.push(t); D.a.push(a); D.gx.push(s.gx); D.gy.push(s.gy); D.gz.push(s.gz);
      chart.requestDraw();
    }
    ui();
  }

  const ui = throttle20(() => {
    if (phase === 'count') {
      const left = Math.max(0, (countEnd - performance.now()) / 1000);
      els.big.numEl.classList.add('countdown');
      els.big.set(String(Math.ceil(left) || 1));
      els.big.setUnit('초 뒤 기록 시작');
      els.big.setLabel('움직이지 마세요');
    } else {
      els.big.numEl.classList.remove('countdown');
      els.big.set(fmt(lastA, 2));
      els.big.setUnit('m/s²');
      els.big.setLabel(phase === 'rec' ? '가속도 크기(기록 중)' : '지금 가속도 크기');
      if (phase === 'rec') {
        const t = D.T[D.T.length - 1] || 0;
        els.status.set(`기록 중… ${fmt(Math.max(0, RECORD - t), 1)}초 남음 · ${t < 1.2 ? '곧 폰을 놓으세요' : '폰을 놓으세요!'}`, true);
      }
    }
  });

  function setButtons() {
    els.start.disabled = phase !== 'idle';
    els.cancel.disabled = phase === 'idle';
  }

  function startPreview() {
    if (phase === 'idle' && !preview.running) preview.start();
  }

  function start() {
    if (phase !== 'idle') return;
    preview.stop();
    D = { T: [], a: [], gx: [], gy: [], gz: [] };
    rest = [];
    regs = [];
    chart.setData([D.T, D.a]);
    els.result.replaceChildren();
    phase = 'count';
    countEnd = performance.now() + COUNT * 1000;
    run.start();
    ctx.startSession({ kinds: ['motion'] });
    setButtons();
    els.status.set('폰을 매트 위에서 가만히 들고 있으세요', true);
    clearInterval(tick);
    tick = setInterval(() => {
      const now = performance.now();
      if (phase === 'count' && now >= countEnd) {
        phase = 'rec';
        if (navigator.vibrate) { try { navigator.vibrate(80); } catch { /* 무시 */ } }
      } else if (phase === 'rec' && now >= countEnd + RECORD * 1000) {
        finish('done');
        return;
      }
      ui();
    }, 100);
    ui();
  }

  function cancel() {
    if (phase === 'idle') return;
    finish('cancel');
  }

  function finish(by) {
    if (phase === 'idle') return;
    const wasRec = phase === 'rec';
    phase = 'idle';
    clearInterval(tick);
    run.stop();
    if (by !== 'lost') ctx.endSession();
    setButtons();
    ui();
    if (by === 'cancel') {
      els.status.set('취소했어요. 저장하지 않았어요.');
      startPreview();
      return;
    }
    if (by === 'leave') return;
    if (!wasRec || D.T.length < 10) {
      els.status.set(by === 'lost' ? '센서 연결이 끊겨 측정을 멈췄어요.' : '기록된 값이 너무 적어서 저장하지 않았어요.');
      return;
    }
    const restMean = rest.length >= 5 ? stats(rest).mean : stats(D.a.slice(0, 20)).mean;
    regs = fallRegions(D.T, D.a);
    chart.requestDraw();
    const { main, summary } = summarize(restMean, regs, D.a);
    const lab = new Array(D.T.length).fill('');
    for (const r of regs) for (let i = r.i0; i <= r.i1; i++) lab[i] = '자유낙하';
    const rec = ctx.save({
      label: els.label.input.value.trim(),
      columns: COLS,
      data: {
        t: round(D.T, 4), a: round(D.a, 3), gx: round(D.gx, 3), gy: round(D.gy, 3), gz: round(D.gz, 3), label: lab,
      },
      summary,
      meta: {
        module: 'exp4', restMean, restSd: stats(rest).sd, regions: regs.map((r) => ({ from: r.from, to: r.to })),
        stoppedBy: by, axisSign: motion.axisSign(),
      },
    });
    showResult(summary, main);
    if (!rec) els.status.set('저장하지 못했어요.');
    else if (by === 'lost') els.status.set('센서 연결이 끊겨 측정을 멈췄어요. 그때까지의 기록은 저장했어요.');
    else els.status.set(main ? '저장했어요. 색칠된 곳이 자유낙하 구간이에요.' : '저장했어요. 자유낙하 구간을 찾지 못했어요. 폰을 그대로 놓았는지 확인해 보세요.');
    if (by !== 'lost') startPreview();
  }

  function showResult(summary, main) {
    const v = (n) => summary.find((s) => s.name === n).value;
    const rs = stats(rest);
    els.result.replaceChildren(
      h('div', { class: 'stats' },
        stat('정지 때 가속도 크기', `${fmt(v('정지 때 가속도 크기'), 2)} m/s²`, `9.8과 ${fmt(v('9.8과의 차이'), 1)}% 차이`),
        stat('자유낙하 시간', main ? `${fmt(v('자유낙하 시간'), 3)}초` : '–', main ? `그동안 평균 ${fmt(v('자유낙하 중 가속도 크기'), 2)} m/s²` : '구간을 찾지 못했어요'),
        stat('추정 높이', main ? `${fmt(v('추정 높이(½gt²)'), 1)} cm` : '–', '높이 = ½ × 9.8 × 시간²')),
      rs.sd > 0.4 ? h('p', { class: 'banner banner-warn' }, '카운트다운 동안 폰이 조금 움직였어요. 정지 때 값이 정확하지 않을 수 있어요.') : null,
    );
  }

  return {
    mountMeasure(el) {
      els.label = textField({ id: 'rec-label', label: '라벨 (선택)', placeholder: '예) 30 cm' });
      els.big = bigBlock('지금 가속도 크기', 'm/s²');
      els.status = statusLine('[시작]을 누르면 3초 뒤에 5초 동안 기록해요.');
      els.start = btn('시작', 'btn-primary', start);
      els.cancel = btn('취소', '', cancel);
      els.result = h('div');
      const chartEl = h('div');
      append(el, [
        h('div', { class: 'banner banner-warn' },
          h('strong', null, '안전: '), '50 cm 이하 높이에서, 쿠션이나 매트 위로만 떨어뜨려요. 폰을 던지지 마세요.'),
        h('div', { class: 'section' },
          note('가만히 들고 있을 때와 떨어지는 동안의 가속도 크기를 비교해요.'),
          els.label,
          els.big.el,
          els.status,
          controls([els.start, els.cancel]),
          chartEl,
          h('div', { class: 'legend-row' },
            h('span', null, h('i', { style: { background: FALL_COLOR } }), `자유낙하 구간(${FREE} m/s²보다 작음)`),
            h('span', null, h('i', { style: { background: '#e5484d', height: '2px' } }), '중력 가속도 9.8')),
          els.result),
      ]);
      chart = new Chart(chartEl, {
        series: [{ label: '가속도 크기' }],
        yLabel: '가속도 크기(m/s²)', minSpan: RECORD, legend: false,
        xRange: (min, max) => [0, Math.max(RECORD, max || 0)],
        yRange: (min, max) => [0, Math.max(15, Math.min(60, (max || 0) * 1.05))],
        regions: () => regs.map((r) => ({ from: r.from, to: r.to, color: FALL_COLOR })),
        hlines: [{ y: G, color: '#e5484d', label: '9.8' }, { y: FREE, color: '#f76b15', label: '2', dash: [2, 4] }],
      });
      chart.setData([D.T, D.a]);
      setButtons();
    },

    onEnter() {
      startPreview();
    },

    onLost() {
      preview.stop();
      finish('lost');
    },

    renderResult(el, sel, all) {
      if (!all.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아직 측정 기록이 없어요. [측정] 탭에서 측정해 보세요.')));
        return () => {};
      }
      if (!sel.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아래 측정 기록에서 볼 기록을 체크해 주세요.')));
        return () => {};
      }
      const mine = sel.filter((r) => r.meta && r.meta.module === 'exp4');
      const sw = (r) => h('span', { class: 'swatch', style: { background: colorOf(all, r.id) } });
      el.append(section('자동 계산값',
        dataTable(['기록', { label: '정지 때 |a|', num: true }, { label: '9.8과 차이(%)', num: true },
          { label: '자유낙하 시간(초)', num: true }, { label: '추정 높이(cm)', num: true }],
        mine.map((r) => [h('span', null, sw(r), recordTitle(r, all)), fmt(sv(r, '정지 때 가속도 크기'), 2),
          fmt(sv(r, '9.8과의 차이'), 1), sv(r, '자유낙하 시간') ? fmt(sv(r, '자유낙하 시간'), 3) : '없음',
          sv(r, '자유낙하 시간') ? fmt(sv(r, '추정 높이(½gt²)'), 1) : '–'])),
        note('추정 높이는 공기 저항을 생각하지 않은 값이에요. 자로 잰 높이와 비교해 보세요.', 'muted small')));
      if (!mine.length) return () => {};
      const chartEl = h('div');
      el.append(section('겹쳐 보기: 가속도 크기', note('기록을 시작한 때를 0초로 맞춰 겹쳐 그렸어요.'), chartEl));
      const c = new Chart(chartEl, {
        series: mine.map((r) => ({ label: recordTitle(r, all), color: colorOf(all, r.id) })),
        yLabel: '가속도 크기(m/s²)', legend: true, minSpan: RECORD,
        hlines: [{ y: G, color: '#9aa3b5', label: '9.8' }],
        yRange: (min, max) => [0, Math.max(15, Math.min(60, (max || 0) * 1.05))],
      });
      c.setData(joinSeries(mine.map((r) => ({ x: r.data.t, y: r.data.a }))));
      return () => c.destroy();
    },

    renderDetail(rec, all) {
      const regions = ((rec.meta && rec.meta.regions) || []).map((r) => ({ ...r, color: FALL_COLOR }));
      return renderRecordDetail(rec, all, {
        columns: [COLS[1]],
        regions,
        hlines: [{ y: G, color: '#e5484d', label: '9.8' }, { y: FREE, color: '#f76b15', label: '2', dash: [2, 4] }],
      });
    },

    destroy() {
      clearInterval(tick);
      preview.stop();
      finish('leave');
      run.stop();
      if (chart) chart.destroy();
    },
  };
}
