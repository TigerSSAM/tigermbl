// 실험 5. 빗면 각도로 비교하는 마찰력
//  기울기 각도 = [영점 맞추기] 때의 중력 방향과 지금 중력 방향 사이의 각도(소수 첫째 자리)
//  [미끄러졌다!] → 누르기 전 1초 동안의 가장 큰 각도를 '미끄러진 각도'로 기록. 표면마다 3번 → 평균 → 막대그래프
import { h, append, fmt } from '../lib/dom.js';
import { Chart, PALETTE } from '../lib/chart.js';
import { round, renderRecordDetail } from '../frame/records.js';
import * as motion from '../sensors/motion.js';
import {
  section, note, dataTable, bigBlock, btn, statusLine, segmented, textField, hbars,
  settings as makeSettings, throttle20, mag, clamp, toDeg, stats, MotionRun,
} from './kit.js';

const SURFACES = ['사포', '종이', '비닐'];
const CUSTOM = '__custom';
const KEEP_SEC = 15; // 실시간 그래프에 남겨 둘 시간
const LOOKBACK = 1; // [미끄러졌다!] 전 몇 초 동안의 최댓값을 쓸지
const SAVE_SEC = 5; // 기록에 함께 저장할 각도 변화(누르기 전 5초)
const REPEAT = 3;

const COLS = [
  { key: 't', name: '시간', unit: '초' },
  { key: 'angle', name: '기울기 각도', unit: '°' },
];

function surfaceOrder(names) {
  return [...SURFACES.filter((s) => names.includes(s)), ...names.filter((n) => !SURFACES.includes(n))];
}

export default function createExp5(ctx) {
  const st = makeSettings(5, { zero: null, surface: '사포', custom: '' });
  const els = {};
  let zero = Array.isArray(st.get('zero')) ? st.get('zero') : null; // 단위 벡터
  let surface = st.get('surface');
  let entered = false;
  let live = false;
  let T = [];
  let ANG = [];
  let ema = null;
  let zeroing = null; // { until, xs, ys, zs }
  let lastRec = null;
  let chart = null;

  const run = new MotionRun(onSample);

  function angleOf(x, y, z) {
    const m = mag(x, y, z);
    if (!m) return null;
    const r = zero || [0, 0, 1];
    // 절댓값을 써서 축 방향(+/−)이 반대로 잡힌 폰에서도 같은 각도가 나오게 한다.
    return toDeg(Math.acos(clamp(Math.abs((x * r[0] + y * r[1] + z * r[2]) / m), 0, 1)));
  }

  function onSample(s, t) {
    if (zeroing) {
      zeroing.xs.push(s.gx); zeroing.ys.push(s.gy); zeroing.zs.push(s.gz);
      if (performance.now() >= zeroing.until) finishZero();
    }
    const a = angleOf(s.gx, s.gy, s.gz);
    if (a == null) return;
    T.push(t);
    ANG.push(a);
    ema = ema == null ? a : ema + 0.3 * (a - ema);
    if (T.length > 400 && T[0] < t - KEEP_SEC * 1.5) {
      let k = 0;
      while (k < T.length && T[k] < t - KEEP_SEC) k++;
      T.splice(0, k);
      ANG.splice(0, k);
    }
    chart.requestDraw();
    ui();
  }

  const ui = throttle20(() => {
    els.big.set(fmt(ema, 1));
  });

  function surfaceName() {
    if (surface === CUSTOM) return (els.customIn.value || '').trim() || '직접 입력';
    return surface;
  }

  // ---------- 실시간 측정 켜고 끄기(측정 탭에 있을 때만) ----------
  function syncLive() {
    const want = entered && ctx.frame.tab === 'measure';
    if (want && !live) {
      live = true;
      T = []; ANG = []; ema = null;
      chart.setData([T, ANG]);
      run.start();
      ctx.startSession({ kinds: ['motion'] });
    } else if (!want && live) {
      stopLive();
    }
  }

  function stopLive() {
    if (!live) return;
    live = false;
    run.stop();
    zeroing = null;
    ctx.endSession();
    els.zeroBtn.disabled = false;
  }

  // ---------- 영점 ----------
  function startZero() {
    if (!live) return;
    zeroing = { until: performance.now() + 1000, xs: [], ys: [], zs: [] };
    els.zeroBtn.disabled = true;
    els.zeroState.textContent = '영점을 맞추는 중… 판을 건드리지 마세요';
  }

  function finishZero() {
    const z = zeroing;
    zeroing = null;
    els.zeroBtn.disabled = false;
    const mx = stats(z.xs).mean;
    const my = stats(z.ys).mean;
    const mz = stats(z.zs).mean;
    const m = mag(mx, my, mz);
    const wobble = Math.max(stats(z.xs).sd, stats(z.ys).sd, stats(z.zs).sd);
    if (!(m > 5) || wobble > 0.35) {
      els.zeroState.textContent = '판이 흔들려서 영점을 맞추지 못했어요. 가만히 둔 채 다시 눌러 주세요.';
      return;
    }
    zero = [mx / m, my / m, mz / m];
    st.set('zero', zero);
    ema = null;
    els.zeroState.textContent = '영점을 맞췄어요. 지금 판의 기울기가 0°예요.';
    ctx.toast('영점을 맞췄어요');
  }

  // ---------- 미끄러졌다! ----------
  function slipped() {
    if (!live || T.length < 5) {
      ctx.toast('각도 값이 아직 들어오지 않았어요');
      return;
    }
    if (zeroing) {
      ctx.toast('영점을 맞추는 중이에요. 잠시 뒤에 눌러 주세요');
      return;
    }
    const tNow = T[T.length - 1];
    let best = -1;
    for (let i = T.length - 1; i >= 0 && T[i] >= tNow - LOOKBACK; i--) if (best < 0 || ANG[i] > ANG[best]) best = i;
    const maxAng = ANG[best];
    let i0 = T.length - 1;
    while (i0 > 0 && T[i0 - 1] >= tNow - SAVE_SEC) i0--;
    const t0 = T[i0];
    const tt = T.slice(i0).map((v) => v - t0);
    const lab = tt.map(() => '');
    lab[best - i0] = '미끄러진 순간';
    const name = surfaceName();
    const rec = ctx.save({
      label: name,
      columns: COLS,
      data: { t: round(tt, 4), angle: round(ANG.slice(i0), 2), label: lab },
      summary: [{ name: '미끄러진 각도', value: maxAng, unit: '°', digits: 1 }],
      meta: { module: 'exp5', surface: name, angle: maxAng, zeroSet: !!zero, axisSign: motion.axisSign() },
    });
    if (!rec) return;
    lastRec = rec;
    showTrials(name, maxAng);
    if (navigator.vibrate) { try { navigator.vibrate(60); } catch { /* 무시 */ } }
  }

  function trialsOf(name) {
    return ctx.records().filter((r) => r.meta && r.meta.module === 'exp5' && r.meta.surface === name);
  }

  function showTrials(name, justNow = null) {
    const list = trialsOf(name);
    const angles = list.map((r) => r.meta.angle);
    const n = list.length;
    const head = justNow != null
      ? h('p', { class: 'banner banner-ok' }, h('strong', null, `${name} ${n}번째: ${fmt(justNow, 1)}°`),
        n >= REPEAT ? ` · ${n}번 평균 ${fmt(stats(angles).mean, 1)}° — 다른 표면으로 바꿔 보세요.` : ` · ${REPEAT - n}번 더 해 보세요.`)
      : null;
    els.trials.replaceChildren(...[
      head,
      n ? dataTable(['회', { label: '미끄러진 각도(°)', num: true }],
        [...list.map((r, i) => [`${i + 1}회`, fmt(r.meta.angle, 1)]), [h('b', null, '평균'), h('b', null, fmt(stats(angles).mean, 1))]])
        : h('p', { class: 'empty' }, `아직 '${name}' 기록이 없어요.`),
      lastRec && justNow != null ? h('div', { class: 'row', style: { marginTop: '8px' } },
        h('button', {
          class: 'btn btn-sm btn-ghost', type: 'button',
          onClick: async () => {
            const id = lastRec.id;
            await ctx.frame.deleteRecord(lastRec);
            if (!ctx.records().some((r) => r.id === id)) { lastRec = null; showTrials(name); }
          },
        }, '잘못 눌렀어요(방금 기록 지우기)')) : null,
    ].filter(Boolean));
  }

  return {
    mountMeasure(el) {
      els.big = bigBlock('판의 기울기 각도', '°');
      els.zeroState = h('p', { class: 'muted small', style: { textAlign: 'center', margin: '4px 0 0' } },
        zero ? '저장된 영점을 쓰고 있어요. 판을 수평으로 두고 다시 맞춰도 돼요.' : '아직 영점을 맞추지 않았어요. 판을 수평으로 두고 [영점 맞추기]를 눌러 주세요.');
      els.zeroBtn = h('button', { class: 'btn btn-lg', type: 'button', onClick: startZero }, '영점 맞추기');
      els.customIn = h('input', {
        class: 'input', id: 'surface-custom', type: 'text', maxlength: '20', placeholder: '예) 고무판, 천',
        value: st.get('custom') || '',
        onInput: (e) => { st.set('custom', e.target.value); },
        onChange: () => showTrials(surfaceName()),
      });
      els.customField = h('div', { class: 'field', hidden: surface !== CUSTOM },
        h('label', { for: 'surface-custom' }, '표면 이름'), els.customIn);
      els.surface = segmented([
        ...SURFACES.map((s) => ({ value: s, label: s })),
        { value: CUSTOM, label: '직접 입력' },
      ], SURFACES.includes(surface) || surface === CUSTOM ? surface : '사포', (v) => {
        surface = v;
        st.set('surface', v);
        els.customField.hidden = v !== CUSTOM;
        showTrials(surfaceName());
      }, { label: '표면 종류' });
      if (!SURFACES.includes(surface) && surface !== CUSTOM) surface = '사포';
      els.slip = h('button', {
        class: 'btn btn-danger btn-lg btn-block', type: 'button', style: { minHeight: '72px', fontSize: '1.4rem', marginTop: '12px' },
        onClick: slipped,
      }, '미끄러졌다!');
      els.status = statusLine('');
      els.trials = h('div');
      const chartEl = h('div');
      append(el, [
        h('div', { class: 'section' },
          note('판이 수평일 때 [영점 맞추기]를 누르고, 판을 천천히 들어 올리다가 물체가 미끄러지는 순간 [미끄러졌다!]를 눌러요. 누르기 전 1초 동안의 가장 큰 각도가 기록돼요.'),
          els.big.el,
          els.zeroState,
          h('div', { class: 'row center', style: { marginTop: '8px' } }, els.zeroBtn),
          h('h3', null, '표면 종류'),
          els.surface,
          els.customField,
          els.slip,
          els.status,
          chartEl),
        section('이 표면의 기록', els.trials),
      ]);
      chart = new Chart(chartEl, {
        series: [{ label: '기울기 각도', color: PALETTE[0] }],
        yLabel: '기울기 각도(°)', windowSec: 10, minSpan: 10, legend: false,
        yRange: (min, max) => [0, Math.max(30, Math.ceil(((max || 0) + 5) / 10) * 10)],
      });
      chart.setData([T, ANG]);
      showTrials(surfaceName());
    },

    defaultSelect: (recs) => recs,

    onEnter() {
      entered = true;
      syncLive();
    },

    onTab() {
      syncLive();
    },

    onLost() {
      entered = false;
      stopLive();
    },

    renderResult(el, sel, all) {
      const mine = sel.filter((r) => r.meta && r.meta.module === 'exp5' && Number.isFinite(r.meta.angle));
      if (!all.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아직 측정 기록이 없어요. [측정] 탭에서 측정해 보세요.')));
        return () => {};
      }
      if (!mine.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아래 측정 기록에서 볼 기록을 체크해 주세요.')));
        return () => {};
      }
      const groups = new Map();
      for (const r of mine) {
        if (!groups.has(r.meta.surface)) groups.set(r.meta.surface, []);
        groups.get(r.meta.surface).push(r.meta.angle);
      }
      const names = surfaceOrder([...groups.keys()]);
      const maxN = Math.max(REPEAT, ...names.map((n) => groups.get(n).length));
      const cols = Math.min(maxN, 6);
      const rows = names.map((n) => {
        const a = groups.get(n);
        const cells = [];
        for (let i = 0; i < cols; i++) cells.push(i < a.length ? fmt(a[i], 1) : '');
        if (a.length > cols) cells[cols - 1] = `${cells[cols - 1]} …`;
        return [h('b', null, n), ...cells, h('b', null, fmt(stats(a).mean, 1))];
      });
      el.append(section('표면별 미끄러진 각도',
        dataTable(['표면', ...Array.from({ length: cols }, (_, i) => ({ label: `${i + 1}회`, num: true })), { label: '평균(°)', num: true }], rows),
        h('h3', null, '평균 각도 비교'),
        hbars(names.map((n, i) => ({ label: n, value: stats(groups.get(n)).mean, color: PALETTE[i % PALETTE.length] })),
          { unit: '°', digits: 1, max: Math.max(30, ...names.map((n) => stats(groups.get(n)).mean)) }),
        note('같은 물체로, 판을 같은 빠르기로 들어 올렸는지 확인해 보세요.', 'muted small')));
      return () => {};
    },

    renderDetail(rec, all) {
      const m = rec.meta || {};
      return renderRecordDetail(rec, all, {
        hlines: Number.isFinite(m.angle) ? [{ y: m.angle, color: '#e5484d', label: `${fmt(m.angle, 1)}°` }] : null,
      });
    },

    destroy() {
      stopLive();
      if (chart) chart.destroy();
    },
  };
}
