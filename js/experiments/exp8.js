// 실험 8. 달의 위상과 위치 변화
//  카메라 미리보기 가운데 십자선에 달을 맞추고 [기록]
//  → 사진(canvas로 프레임 캡처 → JPEG → IndexedDB), 후면 카메라가 향하는 방위각과 고도각, 날짜와 시각 저장
//  방위: iOS는 webkitCompassHeading, 안드로이드 크롬은 deviceorientationabsolute. 둘 다 없으면 방위만 끈다.
//  고도: 가속도 센서(중력 방향)
//  시험 모드: 지금 방위와 고도를 큰 숫자로 보여 주어 나침반 앱과 비교한다.
import { h, append, fmt, formatDateTime } from '../lib/dom.js';
import * as store from '../lib/storage.js';
import * as motion from '../sensors/motion.js';
import * as orientation from '../sensors/orientation.js';
import { current, dirName16, meanAngle } from '../sensors/pointing.js';
import { attachStream, captureJPEG } from '../sensors/frame-sampler.js';
import { PALETTE } from '../lib/chart.js';
import { recordTitle, renderRecordDetail, round } from '../frame/records.js';
import {
  section, note, btn, statusLine, segmented, bigBlock, stats, clock, dateKey, dateLabel,
} from './kit.js';

const PHASES = ['초승달', '상현달', '보름달', '하현달', '그믐달'];
const SAMPLE_MS = 100; // 방향은 1초에 10번 읽는다
const AVG_SEC = 1; // [기록]을 누르기 전 1초 평균
const BAD_ACCURACY = 25; // iOS webkitCompassAccuracy(오차 각도)가 이보다 크면 보정 안내
const MAP = { az0: 45, az1: 315 }; // 하늘 지도 가로 범위(북동 → 동 → 남 → 서 → 북서)

const COLS = [
  { key: 't', name: '시간', unit: '초' },
  { key: 'az', name: '방위각', unit: '°' },
  { key: 'alt', name: '고도', unit: '°' },
];

const isMine = (r) => r.meta && r.meta.module === 'exp8';
const azText = (az) => (az == null ? '방위 없음' : `${fmt(az, 0)}° (${dirName16(az)})`);
const altText = (alt) => (alt == null ? '–' : `${fmt(alt, 0)}°`);
const when = (ts) => `${dateLabel(ts)} ${clock(ts)}`;
const labelOf = (ts, phase) => `${when(ts)}${phase ? ` ${phase}` : ''}`;

function summaryOf(m) {
  const out = [];
  if (m.az != null) out.push({ name: '방위각', value: m.az, unit: `° (${dirName16(m.az)})`, digits: 0 });
  if (m.alt != null) out.push({ name: '고도', value: m.alt, unit: '°', digits: 0 });
  return out;
}

// 저장된 사진을 불러와 img에 넣는다(object URL은 urls에 모아 두었다가 정리)
function loadImg(key, img, urls, onFail) {
  if (!key) { onFail(); return; }
  store.blobs.get(key).then((blob) => {
    if (!blob) { onFail(); return; }
    const url = URL.createObjectURL(blob);
    urls.push(url);
    if (img instanceof SVGElement) img.setAttribute('href', url);
    else img.src = url;
  }).catch(onFail);
}

// 위상 고르기(다시 누르면 지움)
function phasePicker(value, onPick) {
  const wrap = h('div', { class: 'phase-chips', role: 'group', 'aria-label': '달의 위상' });
  const btns = PHASES.map((p) => h('button', {
    type: 'button', class: 'seg-btn', 'aria-pressed': String(p === value),
    onClick: () => {
      value = value === p ? null : p;
      btns.forEach((b, i) => b.setAttribute('aria-pressed', String(PHASES[i] === value)));
      onPick(value);
    },
  }, p));
  append(wrap, btns);
  return wrap;
}

// ---------- 하늘 지도(SVG) ----------
const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  for (const c of children.flat()) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

function skyMap(recs, dayColor, urls) {
  const W = 330; const H = 230;
  const L = 28; const R = 318; const T = 14; const B = 196;
  const X = (az) => L + ((az - MAP.az0) / (MAP.az1 - MAP.az0)) * (R - L);
  const Y = (alt) => B - (alt / 90) * (B - T);
  const svgEl = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'sky', role: 'img', 'aria-label': '하늘 지도: 가로는 방위(동→남→서), 세로는 고도' });
  const defs = s('defs');
  svgEl.append(defs);
  // 배경과 눈금
  svgEl.append(s('rect', { x: L, y: T, width: R - L, height: B - T, class: 'sky-bg', rx: 6 }));
  for (const alt of [30, 60]) {
    svgEl.append(s('line', { x1: L, x2: R, y1: Y(alt), y2: Y(alt), class: 'sky-grid' }));
    svgEl.append(s('text', { x: L - 4, y: Y(alt) + 4, class: 'sky-ylab' }, `${alt}°`));
  }
  svgEl.append(s('text', { x: L - 4, y: Y(90) + 9, class: 'sky-ylab' }, '90°'));
  for (const [az, name] of [[90, '동'], [135, '남동'], [180, '남'], [225, '남서'], [270, '서']]) {
    svgEl.append(s('line', { x1: X(az), x2: X(az), y1: T, y2: B, class: az % 90 ? 'sky-grid' : 'sky-grid main' }));
    svgEl.append(s('text', { x: X(az), y: B + 16, class: `sky-xlab${az % 90 ? '' : ' main'}` }, name));
    svgEl.append(s('text', { x: X(az), y: B + 29, class: 'sky-xdeg' }, `${az}°`));
  }
  svgEl.append(s('line', { x1: L, x2: R, y1: B, y2: B, class: 'sky-horizon' }));
  svgEl.append(s('text', { x: R - 4, y: B - 5, class: 'sky-hlab' }, '지평선'));

  const pts = recs.filter((r) => r.meta.az != null && r.meta.alt != null)
    .sort((a, b) => a.meta.observedAt - b.meta.observedAt);
  // 날짜 순서대로 옅은 점선으로 잇기
  if (pts.length > 1) {
    const d = pts.map((r, i) => `${i ? 'L' : 'M'}${X(clampAz(r.meta.az)).toFixed(1)},${Y(Math.max(0, r.meta.alt)).toFixed(1)}`).join(' ');
    svgEl.append(s('path', { d, class: 'sky-path' }));
  }
  const RAD = 14;
  pts.forEach((r, i) => {
    const cx = X(clampAz(r.meta.az));
    const cy = Y(Math.max(0, Math.min(90, r.meta.alt)));
    const color = dayColor(r.meta.day);
    const clipId = `sky-clip-${r.id}`;
    defs.append(s('clipPath', { id: clipId }, s('circle', { cx, cy, r: RAD })));
    const g = s('g', { class: 'sky-pt' });
    g.append(s('circle', { cx, cy, r: RAD, fill: '#1b2333' }));
    const img = s('image', { x: cx - RAD, y: cy - RAD, width: RAD * 2, height: RAD * 2, 'clip-path': `url(#${clipId})`, preserveAspectRatio: 'xMidYMid slice' });
    g.append(img);
    g.append(s('circle', { cx, cy, r: RAD, fill: 'none', stroke: color, 'stroke-width': 3 }));
    // 이웃한 기록끼리 글자가 겹치지 않게 위·아래를 번갈아 쓰고, 지도 밖으로 나가지 않게 한다
    const canBelow = cy < B - 34;
    const canAbove = cy > T + 30;
    const below = canBelow && (!canAbove || i % 2 === 1);
    const tx = Math.max(L + 30, Math.min(R - 30, cx));
    g.append(s('text', { x: tx, y: below ? cy + RAD + 13 : cy - RAD - 5, class: 'sky-ptlab', fill: color },
      `${new Date(r.meta.observedAt).getMonth() + 1}/${new Date(r.meta.observedAt).getDate()} ${clock(r.meta.observedAt)}`));
    g.append(s('title', {}, `${when(r.meta.observedAt)} · 방위 ${azText(r.meta.az)} · 고도 ${altText(r.meta.alt)}${r.meta.phase ? ` · ${r.meta.phase}` : ''}`));
    svgEl.append(g);
    loadImg(r.meta.thumbKey, img, urls, () => img.remove());
  });
  return svgEl;
}

function clampAz(az) {
  // 북쪽 하늘(지도 범위 밖)은 가까운 가장자리에 붙인다
  if (az >= MAP.az0 && az <= MAP.az1) return az;
  return az < 180 ? MAP.az0 : MAP.az1;
}

export default function createExp8(ctx) {
  const els = {};
  let entered = false;
  let live = false;
  let unsubs = [];
  let timer = 0;
  let buf = []; // { t, az, alt }
  let liveT0 = 0;
  let mode = 'observe';
  let busy = false;
  let lastRec = null;

  // ---------- 카메라 ----------
  function fitCam() {
    const v = els.video;
    if (!v.videoWidth) return;
    els.cam.style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`;
    els.cam.style.setProperty('--ar', String(v.videoWidth / v.videoHeight));
    els.cam.classList.toggle('portrait', v.videoHeight > v.videoWidth); // 사진 조각(썸네일) 크기와 원 크기를 맞춘다
  }

  async function showCamera() {
    const st = ctx.stream('camera');
    if (!st) return;
    els.camMsg.hidden = false;
    els.camMsg.textContent = '카메라를 켜는 중…';
    els.video.addEventListener('loadedmetadata', fitCam, { once: true });
    const ok = await attachStream(els.video, st);
    fitCam();
    if (ok) els.camMsg.hidden = true;
    else els.camMsg.textContent = '화면을 한 번 누르면 카메라가 켜져요.';
  }

  // ---------- 방향 읽기 ----------
  function syncLive() {
    const want = entered && ctx.frame.tab === 'measure';
    if (want && !live) startLive();
    else if (!want && live) stopLive();
  }

  function startLive() {
    live = true;
    buf = [];
    liveT0 = performance.now();
    unsubs = [motion.subscribe(() => {}), orientation.subscribe(() => {})];
    timer = setInterval(tick, SAMPLE_MS);
    // 방향 센서 값이 아예 오지 않는 기기도 있으므로, 값이 들어오는 센서만 감시한다
    const kinds = ['camera', 'motion'];
    if (orientation.lastEventAge() < 3000) kinds.push('orientation');
    ctx.startSession({ kinds });
  }

  function stopLive() {
    if (!live) return;
    live = false;
    clearInterval(timer);
    timer = 0;
    unsubs.forEach((u) => u());
    unsubs = [];
    ctx.endSession();
  }

  function tick() {
    const now = performance.now();
    const p = current();
    buf.push({ t: now, az: p.azimuth, alt: p.altitude });
    while (buf.length && now - buf[0].t > 3000) buf.shift();
    render(p, now);
  }

  function render(p, now) {
    const az = p.azimuth;
    const alt = p.altitude;
    els.roAz.textContent = az == null ? '방위 –' : `방위 ${fmt(az, 0)}° ${dirName16(az)}`;
    els.roAlt.textContent = alt == null ? '고도 –' : `고도 ${fmt(alt, 0)}°`;
    // 시험 모드 큰 숫자
    if (mode === 'test') {
      if (az != null) {
        els.bigAz.setLabel('카메라가 향하는 방위');
        els.bigAz.set(fmt(az, 0));
        els.bigAz.setUnit(`° · ${dirName16(az)}`);
      } else {
        const hd = orientation.headingInfo().heading;
        els.bigAz.setLabel(hd != null ? '폰 윗부분이 향하는 방위(폰이 누워 있어요)' : '방위');
        els.bigAz.set(hd != null ? fmt(hd, 0) : '–');
        els.bigAz.setUnit(hd != null ? `° · ${dirName16(hd)}` : '°');
      }
      els.bigAlt.set(alt == null ? '–' : fmt(alt, 0));
    }
    // 안내
    const info = orientation.headingInfo();
    let warn = '';
    if (now - liveT0 > 2500) {
      if (!info.source && az == null) warn = '이 폰(브라우저)은 방위를 알려 주지 않아요. 고도와 사진만 기록돼요.';
      else if (info.source === 'ios' && az == null && alt != null && Math.abs(alt) < 80) warn = '방위를 맞추는 중이에요. 폰을 잠깐 눕혔다가 다시 들어 주세요.';
      else if (info.accuracy != null && (info.accuracy < 0 || info.accuracy > BAD_ACCURACY)) warn = '나침반이 정확하지 않아요. 폰으로 공중에 8자를 몇 번 그려 보정해 주세요.';
    }
    if (els.warn.textContent !== warn) els.warn.textContent = warn;
    els.warn.hidden = !warn;
    if (!busy) els.rec.disabled = alt == null;
  }

  // ---------- 기록 ----------
  async function record() {
    if (busy) return;
    const now = performance.now();
    const win = buf.filter((b) => now - b.t <= AVG_SEC * 1000);
    const alts = win.map((b) => b.alt).filter((v) => v != null);
    if (!live || alts.length < 5) { ctx.toast('방향 값을 모으는 중이에요. 1초 뒤에 다시 눌러 주세요'); return; }
    if (!els.video.videoWidth) { ctx.toast('카메라 화면이 나온 뒤에 눌러 주세요'); return; }
    busy = true;
    els.rec.disabled = true;
    els.status.set('사진을 저장하는 중…');
    const azs = win.map((b) => b.az).filter((v) => v != null);
    const az = azs.length >= win.length / 2 ? meanAngle(azs) : null;
    const alt = stats(alts).mean;
    const shaky = stats(alts).sd > 2;
    const ts = Date.now();
    const id = store.newId();
    let photoKey = `exp8-${id}`;
    let thumbKey = `exp8-${id}-t`;
    try {
      const vw = els.video.videoWidth; const vh = els.video.videoHeight;
      const side = 0.3 * Math.min(vw, vh);
      const crop = { x: 0.5 - side / vw / 2, y: 0.5 - side / vh / 2, w: side / vw, h: side / vh };
      const [photo, thumb] = await Promise.all([
        captureJPEG(els.video, { maxSide: 1280, quality: 0.85 }),
        captureJPEG(els.video, { maxSide: 160, crop, quality: 0.8 }),
      ]);
      if (!photo) throw new Error('no photo');
      await store.blobs.put(photoKey, photo);
      if (thumb) await store.blobs.put(thumbKey, thumb); else thumbKey = null;
    } catch {
      if (photoKey) store.blobs.delete(photoKey).catch(() => {});
      photoKey = null; thumbKey = null;
    }
    const info = orientation.headingInfo();
    const meta = {
      module: 'exp8', az, alt, observedAt: ts, day: dateKey(ts), photoKey, thumbKey, phase: null,
      headingSource: az != null ? info.source : null, accuracy: info.accuracy, shaky,
    };
    const t0 = win[0].t;
    const rec = ctx.save({
      label: labelOf(ts, null),
      columns: COLS,
      data: { t: round(win.map((b) => (b.t - t0) / 1000), 3), az: round(win.map((b) => b.az), 1), alt: round(win.map((b) => b.alt), 1) },
      summary: summaryOf(meta),
      blobKeys: [photoKey, thumbKey].filter(Boolean),
      meta,
    });
    busy = false;
    els.rec.disabled = false;
    if (!rec) {
      [photoKey, thumbKey].filter(Boolean).forEach((k) => store.blobs.delete(k).catch(() => {}));
      els.status.set('저장하지 못했어요.');
      return;
    }
    lastRec = rec;
    showLast();
    let msg = '기록했어요. 아래에서 달의 모양(위상)을 골라 주세요.';
    if (!photoKey) msg += ' (이 브라우저에서는 사진을 저장하지 못했어요)';
    if (shaky) msg += ' 폰이 조금 흔들렸어요. 필요하면 다시 기록하세요.';
    els.status.set(msg);
  }

  function setPhase(rec, phase) {
    const fresh = ctx.records().find((r) => r.id === rec.id) || rec;
    const m = { ...(fresh.meta || {}), phase };
    const out = ctx.update(rec.id, { label: labelOf(m.observedAt, phase), meta: m });
    if (out && lastRec && out.id === lastRec.id) lastRec = out;
    ctx.toast(phase ? `${phase}(으)로 저장했어요` : '위상을 지웠어요');
  }

  function recCard(rec, all, cardUrls, { title = null } = {}) {
    const m = rec.meta;
    const img = h('img', { class: 'moon-thumb', alt: `${when(m.observedAt)} 달 사진` });
    const ph = h('div', { class: 'moon-thumb moon-none' }, '사진 없음');
    const holder = h('div', { class: 'moon-thumb-wrap' }, img);
    loadImg(m.thumbKey, img, cardUrls, () => holder.replaceChildren(ph));
    return h('div', { class: 'moon-card' },
      holder,
      h('div', { class: 'moon-info' },
        h('b', null, title || recordTitle(rec, all)),
        h('span', null, `방위 ${azText(m.az)}`),
        h('span', null, `고도 ${altText(m.alt)}`),
        phasePicker(m.phase, (p) => setPhase(rec, p))));
  }

  const lastUrls = [];
  function showLast() {
    lastUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    if (!lastRec) { els.last.replaceChildren(); return; }
    els.last.replaceChildren(h('h3', null, '방금 한 기록'), recCard(lastRec, ctx.records(), lastUrls, { title: when(lastRec.meta.observedAt) }));
  }

  // 시험 모드에서는 카메라 화면을 접고 큰 숫자만 보여 준다(나침반 앱과 나란히 비교)
  function setMode(v) {
    mode = v;
    els.test.hidden = v !== 'test';
    els.observe.hidden = v === 'test';
    els.cam.hidden = v === 'test';
    if (v !== 'test') els.video.play().catch(() => {});
  }

  return {
    mountMeasure(el) {
      els.video = h('video', { playsinline: true, muted: true, autoplay: true });
      els.camMsg = h('div', { class: 'cam-msg' }, '카메라를 켜는 중…');
      els.roAz = h('span', null, '방위 –');
      els.roAlt = h('span', null, '고도 –');
      els.cam = h('div', { class: 'cam fit moon-cam', onClick: () => els.video.play().catch(() => {}) },
        els.video,
        h('div', { class: 'crosshair', 'aria-hidden': 'true' }, h('i', { class: 'ch-h' }), h('i', { class: 'ch-v' }), h('i', { class: 'ch-o' })),
        h('div', { class: 'cam-readout', 'aria-live': 'off' }, els.roAz, els.roAlt),
        els.camMsg);
      els.warn = h('p', { class: 'banner banner-warn', hidden: true });
      els.mode = segmented([{ value: 'observe', label: '관측' }, { value: 'test', label: '시험 모드' }], mode, setMode, { label: '모드' });
      els.bigAz = bigBlock('카메라가 향하는 방위', '°');
      els.bigAlt = bigBlock('고도(수평 0°, 머리 위 90°)', '°');
      els.test = h('div', { hidden: true },
        h('div', { class: 'big-pair' }, els.bigAz.el, els.bigAlt.el),
        note('나침반 앱을 켜고 폰을 같은 방향으로 들어 숫자를 비교해 보세요. 10° 넘게 다르면 폰으로 8자를 그려 보정해요.', 'muted small'),
        note('이 앱은 자석이 가리키는 북쪽(자북) 기준이에요. 나침반 앱이 "진북"을 쓰면 우리나라에서는 8° 정도 차이가 나요.', 'muted small'));
      els.status = statusLine('달을 십자선 가운데에 맞추고 [기록]을 누르세요.');
      els.rec = btn('기록', 'btn-primary', record);
      els.last = h('div');
      els.observe = h('div', null,
        els.status,
        h('div', { class: 'controls one' }, els.rec),
        els.last);
      append(el, [
        h('div', { class: 'section' },
          note('먼저 폰으로 공중에 8자를 몇 번 그려 나침반을 보정하세요. 금속(철제 난간, 자동차)과 전자 기기에서 떨어져서 측정해요.'),
          els.cam,
          els.warn,
          els.mode,
          els.test,
          els.observe),
      ]);
    },

    defaultSelect: (recs) => recs.filter(isMine),

    onEnter() {
      entered = true;
      showCamera();
      syncLive();
    },

    onTab() {
      syncLive();
    },

    onLost(kinds) {
      stopLive();
      entered = false;
      if (kinds.includes('camera')) {
        els.camMsg.hidden = false;
        els.camMsg.textContent = '카메라 연결이 끊겼어요.';
      }
    },

    renderResult(el, sel, all) {
      const cleanupUrls = [];
      const done = () => cleanupUrls.forEach((u) => URL.revokeObjectURL(u));
      if (!all.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아직 관측 기록이 없어요. [측정] 탭에서 달을 기록해 보세요.')));
        return done;
      }
      const mine = sel.filter(isMine).sort((a, b) => a.meta.observedAt - b.meta.observedAt);
      if (!mine.length) {
        el.append(section('결과', h('p', { class: 'empty' }, '아래 측정 기록에서 볼 기록을 체크해 주세요.')));
        return done;
      }
      const days = [...new Set(mine.map((r) => r.meta.day))].sort();
      const dayColor = (d) => PALETTE[Math.max(0, days.indexOf(d)) % PALETTE.length];
      const noAz = mine.filter((r) => r.meta.az == null).length;
      const outside = mine.filter((r) => r.meta.az != null && (r.meta.az < MAP.az0 || r.meta.az > MAP.az1)).length;
      const legend = h('div', { class: 'legend-row' }, days.map((d) => {
        const ph = [...new Set(mine.filter((r) => r.meta.day === d && r.meta.phase).map((r) => r.meta.phase))].join(', ');
        return h('span', null, h('span', { class: 'swatch', style: { background: dayColor(d) } }), dateLabel(mine.find((r) => r.meta.day === d).meta.observedAt), ph ? ` ${ph}` : '');
      }));
      el.append(section('하늘 지도',
        note('가로는 방위(동 → 남 → 서), 세로는 고도예요. 동그라미 안이 그때 찍은 달 사진이에요.', 'muted small'),
        h('div', { class: 'sky-wrap' }, skyMap(mine, dayColor, cleanupUrls)),
        legend,
        noAz ? note(`방위가 없는 기록 ${noAz}개는 지도에 넣지 않았어요.`, 'muted small') : null,
        outside ? note(`북쪽 하늘 기록 ${outside}개는 지도 가장자리에 붙여 그렸어요.`, 'muted small') : null));
      el.append(section('기록 목록',
        note('달의 모양을 보고 위상 이름을 골라 주세요. 다시 누르면 지워져요.', 'muted small'),
        h('div', { class: 'moon-list' }, mine.map((r) => recCard(r, all, cleanupUrls)))));
      return done;
    },

    renderDetail(rec, all) {
      if (!isMine(rec)) return renderRecordDetail(rec, all);
      const d = renderRecordDetail(rec, all);
      const detailUrls = [];
      const m = rec.meta;
      const img = h('img', { class: 'moon-photo', alt: `${when(m.observedAt)} 달 사진` });
      const wrap = h('div', { class: 'section' }, img);
      loadImg(m.photoKey, img, detailUrls, () => wrap.replaceChildren(h('p', { class: 'muted' }, '사진이 저장되지 않았어요.')));
      d.body.prepend(wrap);
      d.body.insertBefore(h('p', { class: 'muted small' },
        [`관측 ${formatDateTime(m.observedAt)}`, m.phase ? `위상 ${m.phase}` : null,
          m.headingSource ? `방위 출처 ${m.headingSource === 'ios' ? 'iOS 나침반' : '안드로이드 방향 센서'}` : null].filter(Boolean).join(' · ')), wrap.nextSibling);
      return { body: d.body, cleanup: () => { d.cleanup(); detailUrls.forEach((u) => URL.revokeObjectURL(u)); } };
    },

    destroy() {
      stopLive();
      lastUrls.forEach((u) => URL.revokeObjectURL(u));
    },
  };
}
