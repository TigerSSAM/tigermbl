// 실험 2. 소리로 비교하는 장소별 생물다양성
//  장소 이름 → [시작](이때 오디오 처리 시작, iOS 정책) → 정한 시간(기본 60초) 동안 실시간 스펙트로그램
//  FFT 2048점, 세로 0∼12 kHz, 색은 세기. 녹음 파일은 만들지 않고 스펙트로그램 그림과 수치만 저장한다.
//  결과: 장소별 스펙트로그램, 대역별(0∼1, 1∼4, 4∼8, 8∼12 kHz) 평균 세기, 학생이 센 "소리 패턴 수" 비교
import { h, append, fmt, formatDateTime } from '../lib/dom.js';
import * as store from '../lib/storage.js';
import { AudioMeter } from '../sensors/audio.js';
import { recordTitle, colorOf, renderRecordDetail, round } from '../frame/records.js';
import {
  BANDS, ROWS, COL_SEC, SENS, SpecCanvas, specFigure, analyzeColumn, meanDb, toIndex,
} from '../lib/spectrogram.js';
import {
  section, note, btn, controls, statusLine, segmented, textField, hbars, settings as makeSettings, throttle20,
} from './kit.js';

const FFT = 2048;
const MIN_SAVE_SEC = 5;
const DURATIONS = [{ value: 30, label: '30초' }, { value: 60, label: '60초' }, { value: 120, label: '2분' }];

const COLS = [
  { key: 't', name: '시간', unit: '초' },
  ...BANDS.map((b) => ({ key: b.key, name: `${b.name} 세기`, unit: '상댓값' })),
];

const isMine = (r) => r.meta && r.meta.module === 'exp2';
const bandValues = (r) => (r.meta && Array.isArray(r.meta.bands) ? r.meta.bands : BANDS.map(() => null));

function summaryOf(bandIdx, dur, patterns) {
  const out = BANDS.map((b, j) => ({ name: `${b.name} 평균 세기`, value: bandIdx[j], unit: '상댓값', digits: 1 }));
  out.push({ name: '측정 시간', value: dur, unit: '초', digits: 1 });
  if (Number.isFinite(patterns)) out.push({ name: '소리 패턴 수', value: patterns, unit: '가지', digits: 0 });
  return out;
}

// 저장된 스펙트로그램 그림 불러오기(없으면 안내 문구)
function specImage(rec, urls) {
  const key = rec.meta && rec.meta.imageKey;
  const holder = h('div', { class: 'spec-img spec-missing' }, key ? '그림을 불러오는 중…' : '그림이 저장되지 않았어요');
  if (key) {
    store.blobs.get(key).then((blob) => {
      if (!blob) { holder.textContent = '그림을 찾지 못했어요'; return; }
      const url = URL.createObjectURL(blob);
      urls.push(url);
      holder.replaceWith(h('img', { class: 'spec-img', src: url, alt: `${rec.label} 스펙트로그램` }));
    }).catch(() => { holder.textContent = '그림을 불러오지 못했어요'; });
  }
  return holder;
}

function patternInput(rec, onSave) {
  const id = `pat-${rec.id}`;
  const v = rec.meta && Number.isFinite(rec.meta.patterns) ? String(rec.meta.patterns) : '';
  const input = h('input', {
    class: 'input', id, type: 'number', inputmode: 'numeric', min: '0', max: '99', placeholder: '예) 5', value: v,
    onChange: (e) => onSave(e.target.value),
    onKeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
  });
  return h('div', { class: 'pat-row' }, h('label', { for: id }, '서로 다른 소리 패턴 수'), input, h('span', null, '가지'));
}

export default function createExp2(ctx) {
  const st = makeSettings(2, { duration: 60, sens: 'mid' });
  let duration = DURATIONS.some((d) => d.value === st.get('duration')) ? st.get('duration') : 60;
  let sens = SENS[st.get('sens')] ? st.get('sens') : 'mid';
  const els = {};
  let running = false;
  let meter = null;
  let tick = 0;
  let t0 = 0;
  let startEpoch = 0;
  let spec = null;
  let fig = null;
  let D = null; // { t:[], b:[[],[],[],[]] }
  let lastCol = -1;
  let rows = new Float32Array(ROWS);
  const bandNow = new Float32Array(BANDS.length);
  let stalledSince = 0;
  let lastRec = null;
  let saving = false;

  function setButtons() {
    els.start.disabled = running || saving;
    els.stop.disabled = !running;
    els.dur.setDisabled(running || saving);
    els.place.input.disabled = running || saving;
  }

  const ui = throttle20(() => {
    if (!running) return;
    const e = D.t.length ? D.t[D.t.length - 1] : 0;
    els.status.set(`측정 중… 남은 시간 ${Math.max(0, Math.ceil(duration - e))}초 · 말하지 마세요`, true);
    fig.setNow(e / duration);
    BANDS.forEach((b, j) => {
      const v = toIndex(bandNow[j]);
      els.liveBars[j].style.width = `${v}%`;
      els.liveVals[j].textContent = fmt(v, 0);
    });
    if (stalledSince && performance.now() - stalledSince > 1500) {
      els.warn.hidden = false;
      els.warn.textContent = '소리 분석이 멈췄어요. 다른 앱이 소리를 쓰고 있거나 전화가 왔을 수 있어요. [멈추기]를 누르고 다시 시작해 주세요.';
    }
  });

  function sample() {
    if (!running || !meter) return;
    if (meter.state !== 'running') {
      if (!stalledSince) stalledSince = performance.now();
      if (meter.ctx && meter.state === 'suspended') meter.ctx.resume().catch(() => {});
      ui();
      return;
    }
    stalledSince = 0;
    els.warn.hidden = true;
    const e = (performance.now() - t0) / 1000;
    const s = meter.spectrum();
    if (!s) return;
    analyzeColumn(s, meter.sampleRate, FFT, rows, bandNow);
    const col = Math.min(spec.canvas.width - 1, Math.floor(e / COL_SEC));
    spec.draw(col, rows);
    lastCol = col;
    D.t.push(e);
    BANDS.forEach((b, j) => D.b[j].push(bandNow[j]));
    ui();
    if (e >= duration) stop('done');
  }

  function start() {
    if (running || saving) return;
    const place = els.place.input.value.trim();
    if (!place) {
      ctx.toast('장소 이름을 먼저 입력해 주세요');
      els.place.input.focus();
      return;
    }
    const stream = ctx.stream('mic');
    if (!stream) { ctx.lost(['mic']); return; }
    meter = new AudioMeter(stream, { fftSize: FFT });
    try {
      meter.start(); // 버튼을 누른 이 순간에 오디오 처리를 시작한다(iOS 오디오 정책)
    } catch {
      meter = null;
      ctx.toast('소리 분석을 시작하지 못했어요');
      return;
    }
    D = { t: [], b: BANDS.map(() => []), sampleRate: meter.sampleRate };
    lastCol = -1;
    stalledSince = 0;
    spec.floor = SENS[sens];
    spec.resize(Math.round(duration / COL_SEC));
    fig.replaceWith(fig = specFigure(spec.canvas, duration));
    running = true;
    t0 = performance.now();
    startEpoch = Date.now();
    tick = setInterval(sample, COL_SEC * 1000);
    ctx.startSession({ kinds: ['mic'] });
    els.after.hidden = true;
    els.warn.hidden = true;
    setButtons();
    els.status.set('측정 중… 말하지 마세요', true);
  }

  function stop(by = 'user') {
    if (!running) return;
    running = false;
    clearInterval(tick);
    tick = 0;
    if (meter) meter.stop(); // 오디오 처리를 끝낸다(소리는 어디에도 남지 않는다)
    meter = null;
    if (by !== 'lost') ctx.endSession();
    fig.setNow(null);
    setButtons();
    els.status.set('');
    if (by === 'leave') return;
    const dur = D.t.length ? D.t[D.t.length - 1] : 0;
    if (dur < MIN_SAVE_SEC) {
      els.status.set(by === 'lost' ? '마이크 연결이 끊겨 측정을 멈췄어요.' : `${MIN_SAVE_SEC}초보다 짧아서 저장하지 않았어요.`);
      return;
    }
    save(by, dur);
  }

  async function save(by, dur) {
    saving = true;
    setButtons();
    els.status.set('저장하는 중…');
    const place = els.place.input.value.trim();
    const bandIdx = D.b.map((arr) => toIndex(meanDb(arr)));
    let imageKey = `exp2-${store.newId()}`;
    try {
      const blob = await spec.toBlob();
      if (!blob) throw new Error('no blob');
      await store.blobs.put(imageKey, blob);
    } catch {
      imageKey = null;
    }
    const rec = ctx.save({
      label: place,
      columns: COLS,
      data: { t: round(D.t, 3), ...Object.fromEntries(BANDS.map((b, j) => [b.key, round(D.b[j].map(toIndex), 1)])) },
      summary: summaryOf(bandIdx, dur, null),
      blobKeys: imageKey ? [imageKey] : [],
      meta: {
        module: 'exp2', place, duration, measured: dur, bands: bandIdx, patterns: null, imageKey,
        sens, sampleRate: D.sampleRate || null, startEpoch, stoppedBy: by,
      },
    });
    saving = false;
    setButtons();
    if (!rec) {
      els.status.set('저장하지 못했어요.');
      if (imageKey) store.blobs.delete(imageKey).catch(() => {});
      return;
    }
    lastRec = rec;
    els.patWrap.replaceChildren(patternInput(rec, savePatterns));
    els.after.hidden = false;
    let msg = by === 'lost' ? '마이크 연결이 끊겨 측정을 멈췄어요. 그때까지의 결과는 저장했어요.' : '저장했어요. 스펙트로그램에서 서로 다른 소리 패턴을 세어 아래에 입력해 보세요.';
    if (!imageKey) msg += ' (이 브라우저에서는 그림을 저장하지 못했어요)';
    els.status.set(msg);
  }

  function savePatterns(value, rec = lastRec) {
    if (!rec) return;
    const n = value === '' ? null : Math.round(Number(value));
    if (n != null && !(n >= 0 && n < 100)) { ctx.toast('0∼99 사이 숫자로 입력해 주세요'); return; }
    const fresh = ctx.records().find((r) => r.id === rec.id) || rec;
    const m = fresh.meta || {};
    const out = ctx.update(rec.id, {
      summary: summaryOf(m.bands || [], m.measured || 0, n),
      meta: { ...m, patterns: n },
    });
    if (out && lastRec && out.id === lastRec.id) lastRec = out;
    ctx.toast(n == null ? '소리 패턴 수를 지웠어요' : `소리 패턴 ${n}가지를 저장했어요`);
  }

  return {
    mountMeasure(el) {
      els.place = textField({ id: 'place', label: '장소 이름', placeholder: '예) 학교 화단, 운동장 옆 숲', maxlength: 20 });
      els.dur = segmented(DURATIONS, duration, (v) => { duration = v; st.set('duration', v); if (!running) { spec.resize(Math.round(v / COL_SEC)); fig.replaceWith(fig = specFigure(spec.canvas, v)); } }, { label: '측정 시간' });
      spec = new SpecCanvas(Math.round(duration / COL_SEC), SENS[sens]);
      fig = specFigure(spec.canvas, duration);
      els.status = statusLine('장소 이름을 입력하고 [시작]을 누르세요.');
      els.warn = h('p', { class: 'banner banner-warn', hidden: true });
      els.start = btn('시작', 'btn-primary', start);
      els.stop = btn('멈추기', 'btn-danger', () => stop('user'));
      els.liveBars = [];
      els.liveVals = [];
      const live = h('div', { class: 'hbars' }, BANDS.map((b, j) => {
        const bar = h('i', { style: { width: '0%', background: b.color } });
        const val = h('span', { class: 'hbar-val' }, '–');
        els.liveBars[j] = bar;
        els.liveVals[j] = val;
        return h('div', { class: 'hbar' }, h('span', { class: 'hbar-label' }, b.name), h('div', { class: 'hbar-track' }, bar), val);
      }));
      els.patWrap = h('div');
      els.after = h('div', { class: 'section', hidden: true },
        h('h2', null, '소리 패턴 세기'),
        els.patWrap,
        h('ul', { class: 'small muted tips' },
          h('li', null, '모양이 같은 소리가 되풀이되면 한 가지로 세요.'),
          h('li', null, '높이(세로 위치)나 모양이 다르면 다른 패턴이에요.'),
          h('li', null, '사람 말소리, 자동차·기계 소리는 빼고 세요.')),
        note('[결과] 탭에서 장소별로 비교할 수 있어요. 나중에 고쳐도 돼요.', 'muted small'));
      const sensSeg = segmented([
        { value: 'low', label: '흐리게' }, { value: 'mid', label: '보통' }, { value: 'high', label: '진하게' },
      ], sens, (v) => { sens = v; st.set('sens', v); if (!running) spec.floor = SENS[v]; }, { label: '색 감도' });
      append(el, [
        h('div', { class: 'banner banner-info' },
          h('strong', null, '이 앱은 생물 종을 알아내지 않아요. '),
          '서로 다른 소리 패턴의 수로 장소별 생물다양성을 비교하는 활동이에요. 녹음 파일은 만들지 않고, 스펙트로그램 그림과 수치만 이 폰에 저장해요.'),
        h('div', { class: 'section' },
          els.place,
          h('div', { class: 'field' }, h('label', null, '측정 시간'), els.dur),
          h('h3', null, '스펙트로그램'),
          note('세로는 소리의 높낮이(높을수록 높은 소리), 가로는 시간, 밝은 색일수록 센 소리예요.'),
          fig,
          els.status,
          els.warn,
          controls([els.start, els.stop]),
          h('h3', null, '지금 대역별 세기'),
          live,
          note('세기는 0∼100 상댓값이에요. 마이크를 손으로 막지 마세요.', 'muted small'),
          h('details', { class: 'settings' },
            h('summary', null, '설정(색 감도)'),
            note('스펙트로그램이 너무 어두우면 [진하게], 너무 밝으면 [흐리게]를 고르세요. 장소끼리 비교할 때는 같은 감도로 재세요.', 'muted small'),
            sensSeg)),
        els.after,
      ]);
      setButtons();
    },

    defaultSelect: (recs) => recs.filter(isMine).slice(-6),

    onLost() {
      stop('lost');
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
      const urls = [];
      const title = (r) => recordTitle(r, all);
      const sw = (r) => h('span', { class: 'swatch', style: { background: colorOf(all, r.id) } });

      // 1) 장소별 스펙트로그램 나란히 보기
      el.append(section('장소별 스펙트로그램',
        note('같은 감도로 잰 기록끼리 비교하세요. 그림에서 서로 다른 소리 패턴을 세어 입력하면 아래 막대그래프에 나와요.'),
        mine.map((r) => h('div', { class: 'spec-card' },
          h('h3', null, sw(r), title(r)),
          h('p', { class: 'muted small mt0' }, `${formatDateTime(r.createdAt)} · ${fmt(r.meta.measured, 0)}초${r.group ? ` · ${r.group}` : ''}`
            + (r.meta.sens && r.meta.sens !== 'mid' ? ` · 감도 ${r.meta.sens === 'low' ? '흐리게' : '진하게'}` : '')),
          specFigure(specImage(r, urls), r.meta.duration || 60, { caption: false }),
          patternInput(r, (v) => savePatterns(v, r))))));

      // 2) 대역별 평균 세기
      const top = Math.max(40, ...mine.flatMap((r) => bandValues(r).filter(Number.isFinite)));
      // 같은 대역 안에서 장소끼리 비교한다.
      el.append(section('대역별 평균 세기',
        BANDS.map((b, j) => h('div', { class: 'band-group' },
          h('h3', null, b.name, h('small', { class: 'muted' }, j === 0 ? ' 낮은 소리' : j === 3 ? ' 아주 높은 소리' : '')),
          hbars(mine.map((r) => ({ label: title(r), value: bandValues(r)[j], color: colorOf(all, r.id) })), { digits: 0, max: Math.ceil(top / 10) * 10 }))),
        note('세기는 0∼100 상댓값이에요. 낮은 소리(0∼1 kHz)에는 바람·자동차 소리가, 높은 소리(4 kHz 이상)에는 새·풀벌레 소리가 많이 들어 있어요. 같은 폰으로 잰 기록끼리 비교하세요.', 'muted small')));

      // 3) 소리 패턴 수 비교
      const counted = mine.filter((r) => Number.isFinite(r.meta.patterns));
      el.append(section('장소별 소리 패턴 수',
        counted.length
          ? hbars(counted.map((r) => ({ label: title(r), value: r.meta.patterns, color: colorOf(all, r.id) })), { unit: '가지', digits: 0, max: Math.max(5, ...counted.map((r) => r.meta.patterns)) })
          : h('p', { class: 'empty' }, '위 스펙트로그램 카드에 소리 패턴 수를 입력하면 막대그래프가 나와요.'),
        counted.length && counted.length < mine.length ? note(`${mine.length - counted.length}개 기록은 아직 소리 패턴 수를 입력하지 않았어요.`, 'muted small') : null));

      return () => urls.forEach((u) => URL.revokeObjectURL(u));
    },

    renderDetail(rec, all) {
      if (!isMine(rec)) return renderRecordDetail(rec, all);
      const urls = [];
      const d = renderRecordDetail(rec, all);
      d.body.insertBefore(specFigure(specImage(rec, urls), rec.meta.duration || 60), d.body.children[1] || null);
      const clean = d.cleanup;
      return { body: d.body, cleanup: () => { clean(); urls.forEach((u) => URL.revokeObjectURL(u)); } };
    },

    destroy() {
      stop('leave');
    },
  };
}
