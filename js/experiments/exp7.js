// 실험 7. 태양 고도 변화로 보는 지구의 자전
//  폰의 긴 쪽(위 끝)을 태양 쪽으로 향하게 하고, 그림자가 가장 작을 때 [기록]
//  태양 고도 = 폰의 긴 축(y축)이 수평면과 이루는 각 = asin(|gy| / |g|)
//  [기록] 한 번 = 1초 평균 고도 1개 = 기록 1개. 여러 날의 기록을 날짜별로 겹쳐 그린다.
import { h, append, fmt } from '../lib/dom.js';
import { Chart, PALETTE, joinSeries } from '../lib/chart.js';
import { round, renderRecordDetail } from '../frame/records.js';
import * as motion from '../sensors/motion.js';
import {
  section, note, dataTable, bigBlock, statusLine, textField,
  throttle20, mag, clamp, toDeg, stats, MotionRun, clock, hourOfDay, hoursLabel, dateKey, dateLabel,
} from './kit.js';

const AVG_SEC = 1;
const SHAKY = 2; // 1초 동안 흔들림(표준편차)이 이보다 크면 다시 기록하라고 알려 준다(°)

const COLS = [
  { key: 't', name: '시간', unit: '초' },
  { key: 'alt', name: '태양 고도', unit: '°' },
];

const isMine = (r) => r.meta && r.meta.module === 'exp7' && Number.isFinite(r.meta.alt);

export default function createExp7(ctx) {
  const els = {};
  let entered = false;
  let live = false;
  let T = [];
  let ALT = [];
  let ema = null;

  const run = new MotionRun((s, t) => {
    const m = mag(s.gx, s.gy, s.gz);
    if (!m) return;
    const a = toDeg(Math.asin(clamp(Math.abs(s.gy) / m, 0, 1)));
    T.push(t);
    ALT.push(a);
    ema = ema == null ? a : ema + 0.25 * (a - ema);
    if (T.length > 600) { T.splice(0, 300); ALT.splice(0, 300); }
    ui();
  });

  function recent() {
    const tNow = T[T.length - 1];
    let i0 = T.length;
    while (i0 > 0 && T[i0 - 1] >= tNow - AVG_SEC) i0--;
    return { i0, t: T.slice(i0), a: ALT.slice(i0) };
  }

  const ui = throttle20(() => {
    els.big.set(fmt(ema, 1));
    if (T.length > 5) {
      const sd = stats(recent().a).sd;
      els.steady.dataset.ok = String(sd <= SHAKY);
      els.steady.textContent = sd <= SHAKY ? `안정됨 (흔들림 ±${fmt(sd, 1)}°)` : `흔들리고 있어요 (±${fmt(sd, 1)}°)`;
    }
  });

  function syncLive() {
    const want = entered && ctx.frame.tab === 'measure';
    if (want && !live) {
      live = true;
      T = []; ALT = []; ema = null;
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
    ctx.endSession();
  }

  function record() {
    if (!live || T.length < 5 || T[T.length - 1] - T[0] < AVG_SEC * 0.8) {
      ctx.toast('값을 모으는 중이에요. 1초 뒤에 다시 눌러 주세요');
      return;
    }
    const r = recent();
    const s = stats(r.a);
    const now = Date.now();
    const t0 = r.t[0];
    const userLabel = els.label.input.value.trim();
    const rec = ctx.save({
      label: userLabel ? `${clock(now)} ${userLabel}` : `${clock(now)} 관측`,
      columns: COLS,
      data: { t: round(r.t.map((v) => v - t0), 4), alt: round(r.a, 2) },
      summary: [
        { name: '태양 고도', value: s.mean, unit: '°', digits: 1 },
        { name: '흔들림(표준편차)', value: s.sd, unit: '°', digits: 2 },
      ],
      meta: {
        module: 'exp7', alt: s.mean, sd: s.sd, observedAt: now, day: dateKey(now), hour: hourOfDay(now), place: userLabel,
        axisSign: motion.axisSign(),
      },
    });
    if (!rec) return;
    els.last.replaceChildren(h('div', { class: `banner ${s.sd > SHAKY ? 'banner-warn' : 'banner-ok'}` },
      h('strong', null, `${clock(now)} 태양 고도 ${fmt(s.mean, 1)}°를 기록했어요.`),
      s.sd > SHAKY ? ` 폰이 흔들렸어요(±${fmt(s.sd, 1)}°). 다시 기록해도 돼요.` : ' 1시간쯤 뒤에 또 기록해 보세요.'));
    showToday();
    if (navigator.vibrate) { try { navigator.vibrate(60); } catch { /* 무시 */ } }
  }

  function showToday() {
    const today = dateKey(Date.now());
    const list = ctx.records().filter((r) => isMine(r) && r.meta.day === today).sort((a, b) => a.meta.hour - b.meta.hour);
    els.today.replaceChildren(list.length
      ? dataTable(['시각', { label: '태양 고도(°)', num: true }, '장소/메모'],
        list.map((r) => [clock(r.meta.observedAt), fmt(r.meta.alt, 1), r.meta.place || '']))
      : h('p', { class: 'empty' }, '오늘 기록이 아직 없어요.'));
  }

  return {
    mountMeasure(el) {
      els.label = textField({ id: 'rec-label', label: '장소/메모 (선택)', placeholder: '예) 운동장' });
      els.big = bigBlock('태양 고도', '°');
      els.steady = h('p', { class: 'steady', 'aria-live': 'polite' });
      els.status = statusLine('');
      els.rec = h('button', {
        class: 'btn btn-primary btn-lg btn-block', type: 'button', style: { minHeight: '72px', fontSize: '1.4rem', marginTop: '12px' },
        onClick: record,
      }, '기록');
      els.last = h('div');
      els.today = h('div');
      append(el, [
        h('div', { class: 'banner banner-danger' }, h('strong', null, '태양을 직접 보지 마세요. '), '그림자만 보세요.'),
        h('div', { class: 'section' },
          note('폰의 위 끝을 태양 쪽으로 향하게 들고, 바닥에 생긴 폰 그림자가 가장 작아지게 기울기를 맞춰요. 그림자가 가장 작을 때 [기록]을 누르면 1초 동안의 평균 고도가 기록돼요.'),
          els.label,
          els.big.el,
          els.steady,
          els.status,
          els.rec,
          els.last),
        section('오늘의 기록', els.today, note('여러 날 기록하면 [결과] 탭에서 날짜별로 비교할 수 있어요.', 'muted small')),
      ]);
      showToday();
    },

    defaultSelect: (recs) => recs,

    onEnter() {
      entered = true;
      syncLive();
      showToday();
    },

    onTab() {
      syncLive();
    },

    onLost() {
      entered = false;
      stopLive();
    },

    renderResult(el, sel, all) {
      if (!all.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아직 측정 기록이 없어요. [측정] 탭에서 기록해 보세요.')));
        return () => {};
      }
      const mine = sel.filter(isMine);
      if (!mine.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아래 측정 기록에서 볼 기록을 체크해 주세요.')));
        return () => {};
      }
      const days = new Map();
      for (const r of mine) {
        if (!days.has(r.meta.day)) days.set(r.meta.day, []);
        days.get(r.meta.day).push(r);
      }
      const keys = [...days.keys()].sort();
      for (const k of keys) days.get(k).sort((a, b) => a.meta.hour - b.meta.hour);
      const chartEl = h('div');
      const summaryRows = keys.map((k) => {
        const list = days.get(k);
        const top = list.reduce((b, r) => (!b || r.meta.alt > b.meta.alt ? r : b), null);
        return [dateLabel(top.meta.observedAt), `${list.length}번`, fmt(top.meta.alt, 1), clock(top.meta.observedAt)];
      });
      el.append(section('시각에 따른 태양 고도',
        chartEl,
        note('날짜마다 색이 달라요. 점 하나가 [기록] 한 번이에요.', 'muted small'),
        h('h3', null, '날짜별로 가장 높았던 때'),
        dataTable(['날짜', '횟수', { label: '최고 고도(°)', num: true }, '그 시각'], summaryRows),
        note('관측과 관측 사이에 더 높았을 수도 있어요. 태양이 가장 높이 뜨는 때(남중)는 우리나라에서 대략 낮 12시 반 무렵이에요.', 'muted small')));
      el.append(section('모든 관측',
        dataTable(['날짜', '시각', { label: '고도(°)', num: true }, { label: '흔들림(±°)', num: true }, '장소/메모'],
          keys.flatMap((k) => days.get(k).map((r) => [dateLabel(r.meta.observedAt), clock(r.meta.observedAt),
            fmt(r.meta.alt, 1), fmt(r.meta.sd, 1), r.meta.place || ''])))));
      const c = new Chart(chartEl, {
        series: keys.map((k, i) => ({
          label: dateLabel(days.get(k)[0].meta.observedAt), color: PALETTE[i % PALETTE.length], points: true, pointSize: 8,
        })),
        xLabel: '시각', yLabel: '태양 고도(°)', legend: keys.length > 1, xFromZero: false,
        xValues: (u, vals) => vals.map((v) => hoursLabel(v)),
        xRange: (min, max) => [Math.min(9, Math.floor(min ?? 9)), Math.max(16, Math.ceil(max ?? 16))],
        yRange: (min, max) => [0, Math.max(60, Math.ceil(((max || 0) + 5) / 10) * 10)],
      });
      c.setData(joinSeries(keys.map((k) => ({ x: days.get(k).map((r) => r.meta.hour), y: days.get(k).map((r) => r.meta.alt) }))));
      return () => c.destroy();
    },

    renderDetail(rec, all) {
      return renderRecordDetail(rec, all);
    },

    destroy() {
      stopLive();
    },
  };
}
