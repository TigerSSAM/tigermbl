// 실험 3. 물의 온도에 따른 확산 속도 비교
//  후면 카메라 미리보기 위의 측정 영역(끌어서 옮기기, 모서리로 크기 조절)의 평균 밝기(0∼255)를 1초에 4번 기록
//  시작할 때(처음 1초 평균)의 밝기를 100%로 놓고, 50%까지 떨어진 시간을 자동으로 계산한다.
//  노출·화이트밸런스는 고정을 시도하고, 안 되면 "측정 중에는 조명을 바꾸지 마세요" 경고
import { h, append, fmt } from '../lib/dom.js';
import { Chart, joinSeries } from '../lib/chart.js';
import { round, recordTitle, colorOf, renderRecordDetail } from '../frame/records.js';
import {
  FrameSampler, attachStream, lockSupport, lockExposure, unlockExposure,
} from '../sensors/frame-sampler.js';
import {
  section, note, dataTable, stat, bigBlock, btn, controls, statusLine, segmented, hbars,
  settings as makeSettings, throttle20, clamp, stats,
} from './kit.js';

const RATE_MS = 250; // 1초에 4번
const BASE_SEC = 1; // 처음 1초 평균을 100%로
const MAX_SEC = 900; // 15분이 지나면 자동으로 멈춘다
const ROI_DEF = { x: 0.35, y: 0.35, w: 0.3, h: 0.3 };
const MIN_ROI = 0.06;
const CONDS = ['따뜻한 물', '찬물'];
const CUSTOM = '__custom';

const COLS = [
  { key: 't', name: '시간', unit: '초' },
  { key: 'b', name: '밝기', unit: '0∼255' },
  { key: 'p', name: '밝기 비율', unit: '%' },
];

const LOCK_TEXT = {
  locked: '카메라 밝기와 색 자동 조절을 고정했어요.',
  partial: '카메라 자동 조절을 일부만 고정했어요. 측정 중에는 조명을 바꾸지 마세요.',
  unsupported: '이 폰은 카메라 밝기 자동 조절을 고정할 수 없어요. 측정 중에는 조명을 바꾸지 마세요.',
  failed: '카메라 밝기 자동 조절을 고정하지 못했어요. 측정 중에는 조명을 바꾸지 마세요.',
};

const isMine = (r) => r.meta && r.meta.module === 'exp3';
const sv = (rec, name) => {
  const s = (rec.summary || []).find((x) => x.name === name);
  return s ? s.value : null;
};

// p 배열(3점 평균)이 처음으로 level 이하가 되는 시각(직선 보간)
export function crossTime(T, P, level) {
  let prev = null;
  for (let i = 0; i < P.length; i++) {
    const m = (P[Math.max(0, i - 2)] + P[Math.max(0, i - 1)] + P[i]) / 3;
    if (m <= level) {
      if (prev == null || i === 0) return T[i];
      const f = (prev - level) / (prev - m);
      return T[i - 1] + f * (T[i] - T[i - 1]);
    }
    prev = m;
  }
  return null;
}

function analyze(T, B) {
  let n = 0; let sum = 0;
  for (let i = 0; i < T.length && T[i] <= BASE_SEC; i++) { sum += B[i]; n++; }
  const b0 = n ? sum / n : B[0];
  const P = B.map((b) => (b0 > 0 ? (b / b0) * 100 : null));
  const t50 = crossTime(T, P, 50);
  const t95 = crossTime(T, P, 95);
  return { b0, P, t50, t95, minP: stats(P).min };
}

function summaryOf(a, dur) {
  const out = [{ name: '시작 밝기', value: a.b0, unit: '0∼255', digits: 0 }];
  out.push({ name: '50%까지 걸린 시간', value: a.t50, unit: '초', digits: 1 });
  if (a.t50 != null && a.t95 != null) out.push({ name: '95%부터 50%까지', value: a.t50 - a.t95, unit: '초', digits: 1 });
  out.push({ name: '가장 어두울 때', value: a.minP, unit: '%', digits: 0 });
  out.push({ name: '측정 시간', value: dur, unit: '초', digits: 1 });
  return out.filter((s) => s.value != null);
}

export default function createExp3(ctx) {
  const st = makeSettings(3, { roi: ROI_DEF, cond: '따뜻한 물', custom: '' });
  let roi = { ...ROI_DEF, ...(st.get('roi') || {}) };
  let cond = st.get('cond');
  const els = {};
  let entered = false;
  let sampler = null;
  let running = false;
  let timer = 0;
  let previewTimer = 0;
  let t0 = 0;
  let T = []; let B = []; let P = [];
  let b0 = null;
  let t50 = null;
  let lockState = null;
  let chart = null;

  // ---------- 측정 영역 ----------
  function placeRoi() {
    Object.assign(els.roi.style, { left: `${roi.x * 100}%`, top: `${roi.y * 100}%`, width: `${roi.w * 100}%`, height: `${roi.h * 100}%` });
  }

  function bindRoi() {
    let drag = null;
    els.roi.addEventListener('pointerdown', (e) => {
      if (running) { ctx.toast('측정 중에는 영역을 옮길 수 없어요'); return; }
      e.preventDefault();
      els.roi.setPointerCapture(e.pointerId);
      drag = { mode: e.target === els.handle ? 'size' : 'move', x: e.clientX, y: e.clientY, r: { ...roi }, rect: els.cam.getBoundingClientRect() };
    });
    els.roi.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = (e.clientX - drag.x) / drag.rect.width;
      const dy = (e.clientY - drag.y) / drag.rect.height;
      const r = drag.r;
      if (drag.mode === 'move') {
        roi = { ...r, x: clamp(r.x + dx, 0, 1 - r.w), y: clamp(r.y + dy, 0, 1 - r.h) };
      } else {
        roi = { ...r, w: clamp(r.w + dx, MIN_ROI, 1 - r.x), h: clamp(r.h + dy, MIN_ROI, 1 - r.y) };
      }
      placeRoi();
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      st.set('roi', roi);
    };
    els.roi.addEventListener('pointerup', end);
    els.roi.addEventListener('pointercancel', end);
  }

  // ---------- 카메라 ----------
  function fitCam() {
    const v = els.video;
    if (!v.videoWidth) return;
    els.cam.style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`;
    els.cam.style.setProperty('--ar', String(v.videoWidth / v.videoHeight)); // 세로로 긴 영상도 화면 절반을 넘지 않게
  }

  async function showCamera() {
    const s = ctx.stream('camera');
    if (!s) return;
    els.camMsg.hidden = false;
    els.camMsg.textContent = '카메라를 켜는 중…';
    els.video.addEventListener('loadedmetadata', fitCam, { once: true });
    const ok = await attachStream(els.video, s);
    fitCam();
    if (ok) els.camMsg.hidden = true;
    else els.camMsg.textContent = '화면을 한 번 누르면 카메라가 켜져요.';
    if (!sampler) sampler = new FrameSampler(els.video);
    const sup = lockSupport(s);
    if (sup !== 'yes' && !running) showLock(sup === 'partial' ? 'partial' : 'unsupported');
    startPreview();
  }

  function showLock(state) {
    lockState = state;
    els.lock.hidden = state === 'locked';
    els.lock.textContent = LOCK_TEXT[state] || '';
  }

  function startPreview() {
    clearInterval(previewTimer);
    previewTimer = setInterval(() => {
      if (running || !sampler || ctx.frame.tab !== 'measure') return;
      const b = sampler.brightness(roi);
      if (b == null) return;
      els.big.set(fmt(b, 0));
    }, 500);
  }

  // ---------- 측정 ----------
  const ui = throttle20(() => {
    const i = T.length - 1;
    if (!running || i < 0) return; // 멈춘 뒤에 늦게 도착한 화면 갱신은 버린다
    const p = P[i];
    els.big.set(p == null ? '–' : fmt(p, 0));
    els.sub.textContent = `밝기 ${fmt(B[i], 0)} (0∼255)`;
    const tt = fmt(T[i], 1);
    let msg;
    if (b0 == null) msg = `시작 밝기를 재는 중… 잉크는 아직 떨어뜨리지 마세요`;
    else if (t50 != null) msg = `측정 중… ${tt}초 · 50%에 도달했어요(${fmt(t50, 1)}초). [정지]를 눌러도 돼요`;
    else if (p == null || p > 95) msg = `${tt}초 · 이제 잉크를 떨어뜨리세요`;
    else msg = `측정 중… ${tt}초`;
    els.status.set(msg, true);
  });

  function condName() {
    if (cond === CUSTOM) return (els.customIn.value || '').trim() || '직접 입력';
    return cond;
  }

  function setButtons() {
    els.start.disabled = running;
    els.stop.disabled = !running;
    els.reset.disabled = running;
    els.cond.setDisabled(running);
    els.customIn.disabled = running;
    els.roi.classList.toggle('locked', running);
  }

  async function start() {
    if (running) return;
    const stream = ctx.stream('camera');
    if (!stream) { ctx.lost(['camera']); return; }
    if (!sampler || sampler.brightness(roi) == null) {
      ctx.toast('카메라 화면이 나온 뒤에 눌러 주세요');
      return;
    }
    T = []; B = []; P = []; b0 = null; t50 = null;
    chart.setData([T, P]);
    els.result.replaceChildren();
    showBig(true);
    running = true;
    setButtons();
    els.status.set('카메라 밝기를 고정하는 중…', true);
    showLock(await lockExposure(stream));
    if (!running) return;
    t0 = performance.now();
    timer = setInterval(sample, RATE_MS);
    ctx.startSession({ kinds: ['camera'] });
    sample();
  }

  function sample() {
    if (!running) return;
    const b = sampler.brightness(roi);
    if (b == null) return;
    const t = (performance.now() - t0) / 1000;
    T.push(t);
    B.push(b);
    if (b0 == null && t >= BASE_SEC) {
      b0 = stats(B).mean; // 처음 1초 평균을 100%로
      for (let i = 0; i < B.length; i++) P[i] = (B[i] / b0) * 100;
    }
    const ref = b0 ?? stats(B).mean;
    P[B.length - 1] = ref > 0 ? (b / ref) * 100 : null;
    if (t50 == null && b0 != null) {
      t50 = crossTime(T, P, 50);
      if (t50 != null) ctx.toast(`밝기가 50%까지 떨어졌어요(${fmt(t50, 1)}초)`, 3000);
    }
    chart.requestDraw();
    ui();
    if (t >= MAX_SEC) stop('max');
  }

  function stop(by = 'user') {
    if (!running) return;
    running = false;
    clearInterval(timer);
    timer = 0;
    const stream = ctx.stream('camera');
    if (stream) unlockExposure(stream);
    if (by !== 'lost') ctx.endSession();
    setButtons();
    if (by === 'leave') return;
    showBig(false);
    els.sub.textContent = '';
    if (T.length < 8) {
      els.status.set(by === 'lost' ? '카메라 연결이 끊겨 측정을 멈췄어요.' : '기록된 값이 너무 적어서 저장하지 않았어요.');
      return;
    }
    const a = analyze(T, B);
    P = a.P;
    chart.setData([T, P]);
    const dur = T[T.length - 1];
    const lab = T.map(() => '');
    if (a.t50 != null) {
      let k = 0;
      for (let i = 1; i < T.length; i++) if (Math.abs(T[i] - a.t50) < Math.abs(T[k] - a.t50)) k = i;
      lab[k] = '50% 도달';
    }
    const name = condName();
    const rec = ctx.save({
      label: name,
      columns: COLS,
      data: { t: round(T, 3), b: round(B, 2), p: round(P, 2), label: lab },
      summary: summaryOf(a, dur),
      meta: { module: 'exp3', cond: name, b0: a.b0, t50: a.t50, t95: a.t95, minP: a.minP, roi, lock: lockState, stoppedBy: by },
    });
    els.result.replaceChildren(h('div', { class: 'stats' },
      stat('50%까지 걸린 시간', a.t50 != null ? `${fmt(a.t50, 1)}초` : '–', a.t50 != null ? `[시작]을 누른 때부터` : '50%까지 떨어지지 않았어요'),
      stat('가장 어두울 때', `${fmt(a.minP, 0)}%`, `시작 밝기 ${fmt(a.b0, 0)}를 100%로`)));
    if (!rec) els.status.set('저장하지 못했어요.');
    else if (by === 'lost') els.status.set('카메라 연결이 끊겨 측정을 멈췄어요. 그때까지의 기록은 저장했어요.');
    else if (by === 'max') els.status.set('15분이 지나 자동으로 멈추고 저장했어요.');
    else els.status.set(`저장했어요(${name}). 다른 온도의 물로도 측정해 보세요.`);
  }

  // 큰 숫자: 기다릴 때는 밝기(0∼255), 측정 중에는 시작 밝기에 대한 비율(%)
  function showBig(ratio) {
    els.big.setLabel(ratio ? '시작 밝기에 대한 비율' : '측정 영역의 밝기');
    els.big.setUnit(ratio ? '%' : '0∼255');
    if (ratio) els.big.set('100');
  }

  function reset() {
    if (running) return;
    T = []; B = []; P = []; b0 = null; t50 = null;
    chart.setData([T, P]);
    els.result.replaceChildren();
    els.sub.textContent = '';
    showBig(false);
    els.status.set('측정 영역을 맞추고 [시작]을 누르세요. "이제 잉크를 떨어뜨리세요"가 나오면 떨어뜨려요.');
  }

  return {
    mountMeasure(el) {
      els.video = h('video', { playsinline: true, muted: true, autoplay: true });
      els.camMsg = h('div', { class: 'cam-msg' }, '카메라를 켜는 중…');
      els.handle = h('span', { class: 'roi-handle', 'aria-hidden': 'true' });
      els.roi = h('div', { class: 'roi edit', role: 'img', 'aria-label': '측정 영역' }, els.handle);
      els.cam = h('div', { class: 'cam fit', onClick: () => els.video.play().catch(() => {}) }, els.video, els.roi, els.camMsg);
      placeRoi();
      bindRoi();
      els.lock = h('p', { class: 'banner banner-warn', hidden: true });
      els.customIn = h('input', {
        class: 'input', id: 'cond-custom', type: 'text', maxlength: '20', placeholder: '예) 미지근한 물', value: st.get('custom') || '',
        onInput: (e) => st.set('custom', e.target.value),
      });
      els.customField = h('div', { class: 'field', hidden: cond !== CUSTOM }, h('label', { for: 'cond-custom' }, '조건 이름'), els.customIn);
      els.cond = segmented([...CONDS.map((c) => ({ value: c, label: c })), { value: CUSTOM, label: '직접 입력' }],
        CONDS.includes(cond) || cond === CUSTOM ? cond : CONDS[0], (v) => {
          cond = v;
          st.set('cond', v);
          els.customField.hidden = v !== CUSTOM;
        }, { label: '조건' });
      if (!CONDS.includes(cond) && cond !== CUSTOM) cond = CONDS[0];
      els.big = bigBlock('측정 영역의 밝기', '0∼255');
      els.sub = h('p', { class: 'muted small', style: { textAlign: 'center', margin: '2px 0 0' } });
      els.status = statusLine('측정 영역을 맞추고 [시작]을 누르세요. "이제 잉크를 떨어뜨리세요"가 나오면 떨어뜨려요.');
      els.start = btn('시작', 'btn-primary', start);
      els.stop = btn('정지', 'btn-danger', () => stop('user'));
      els.reset = btn('초기화', '', reset);
      els.result = h('div');
      const chartEl = h('div');
      append(el, [
        h('div', { class: 'section' },
          note('거치대로 폰을 단단히 고정하고, 컵 뒤에 흰 종이를 세워요. 두 컵에 같은 양의 잉크를 떨어뜨려요.'),
          els.cam,
          note('노란 사각형을 끌어서 잉크가 퍼질 자리로 옮기고, 오른쪽 아래 모서리를 끌어서 크기를 바꿔요.', 'muted small'),
          els.lock,
          h('h3', null, '조건'),
          els.cond,
          els.customField,
          els.big.el,
          els.sub,
          els.status,
          controls([els.start, els.stop, els.reset]),
          chartEl,
          els.result),
      ]);
      chart = new Chart(chartEl, {
        series: [{ label: '밝기 비율' }],
        yLabel: '밝기 비율(%)', minSpan: 30, legend: false,
        yRange: (min, max) => [0, Math.max(110, Math.ceil(((max || 0) + 5) / 10) * 10)],
        hlines: [{ y: 50, color: '#e5484d', label: '50%' }, { y: 100, color: '#9aa3b5', label: '100%', dash: [2, 4] }],
      });
      chart.setData([T, P]);
      setButtons();
    },

    defaultSelect: (recs) => recs.filter(isMine).slice(-6),

    onEnter() {
      entered = true;
      showCamera();
    },

    onLost() {
      stop('lost');
      clearInterval(previewTimer);
      els.camMsg.hidden = false;
      els.camMsg.textContent = '카메라 연결이 끊겼어요.';
    },

    renderResult(el, sel, all) {
      if (!all.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아직 측정 기록이 없어요. [측정] 탭에서 측정해 보세요.')));
        return () => {};
      }
      const mine = sel.filter(isMine);
      if (!mine.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아래 측정 기록에서 볼 기록을 체크해 주세요.')));
        return () => {};
      }
      const sw = (r) => h('span', { class: 'swatch', style: { background: colorOf(all, r.id) } });
      const reached = mine.filter((r) => Number.isFinite(r.meta.t50));
      const chartEl = h('div');
      el.append(section('조건별 비교',
        dataTable(['기록', { label: '50%까지(초)', num: true }, { label: '95%→50%(초)', num: true }, { label: '최저 밝기(%)', num: true }],
          mine.map((r) => [h('span', null, sw(r), recordTitle(r, all)),
            r.meta.t50 != null ? fmt(r.meta.t50, 1) : '도달 못 함',
            r.meta.t50 != null && r.meta.t95 != null ? fmt(r.meta.t50 - r.meta.t95, 1) : '–',
            fmt(r.meta.minP, 0)])),
        reached.length ? h('h3', null, '50%까지 걸린 시간') : null,
        reached.length ? hbars(reached.map((r) => ({ label: recordTitle(r, all), value: r.meta.t50, color: colorOf(all, r.id) })), { unit: '초', digits: 1 }) : null,
        note('95%→50%는 밝기가 줄기 시작한 때부터 잰 시간이에요. 잉크를 떨어뜨린 때가 서로 달라도 비교하기 좋아요.', 'muted small'),
        h('h3', null, '겹쳐 보기: 밝기 비율'),
        chartEl,
        mine.some((r) => r.meta.lock && r.meta.lock !== 'locked')
          ? note('카메라 자동 조절을 고정하지 못한 기록이 있어요. 조명이 바뀌었다면 결과가 달라질 수 있어요.', 'muted small') : null));
      const c = new Chart(chartEl, {
        series: mine.map((r) => ({ label: recordTitle(r, all), color: colorOf(all, r.id) })),
        yLabel: '밝기 비율(%)', legend: true, minSpan: 10,
        yRange: (min, max) => [0, Math.max(110, Math.ceil(((max || 0) + 5) / 10) * 10)],
        hlines: [{ y: 50, color: '#e5484d', label: '50%' }],
      });
      c.setData(joinSeries(mine.map((r) => ({ x: r.data.t, y: r.data.p }))));
      return () => c.destroy();
    },

    renderDetail(rec, all) {
      if (!isMine(rec)) return renderRecordDetail(rec, all);
      return renderRecordDetail(rec, all, { columns: [COLS[2]], hlines: [{ y: 50, color: '#e5484d', label: '50%' }] });
    },

    destroy() {
      stop('leave');
      clearInterval(previewTimer);
      if (chart) chart.destroy();
    },
  };
}
