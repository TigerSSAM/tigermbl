// [1단계 임시] 기본 측정 모듈
// 실험별 전용 측정 화면(2∼4단계)을 만들기 전까지, 공통 틀(시작/정지/초기화, 실시간 숫자와 그래프,
// 자동 저장, 기록 목록, CSV, 측정 중 권한 감시)이 제대로 동작하는지 점검하는 데 쓴다.
//  - 동작 센서 실험: 가속도 크기 |a| (중력 포함)
//  - 마이크 실험: 소리 세기(0~100 상댓값). 녹음하지 않는다.
//  - 카메라 실험: 화면 가운데 영역의 평균 밝기(0~255)
import { h, append, fmt } from '../lib/dom.js';
import { Chart } from '../lib/chart.js';
import * as motion from '../sensors/motion.js';
import * as media from '../sensors/media.js';
import { AudioMeter } from '../sensors/audio.js';
import { FrameSampler, attachStream } from '../sensors/frame-sampler.js';
import { round } from '../frame/records.js';

const SIGNALS = {
  motion: {
    key: 'a', name: '가속도 크기', unit: 'm/s²', digits: 2, yRange: null,
    explain: '폰이 받는 가속도의 크기예요(중력 포함). 가만히 두면 약 9.8이 나와요.',
  },
  mic: {
    key: 'level', name: '소리 세기', unit: '상댓값', digits: 0, yRange: [0, 100],
    explain: '마이크로 들어온 소리의 세기를 0∼100 사이 상댓값으로 나타내요. 녹음하지 않아요.',
  },
  camera: {
    key: 'bright', name: '밝기', unit: '0∼255', digits: 0, yRange: [0, 255],
    explain: '노란 사각형 안의 평균 밝기예요. 0은 아주 어둡고 255는 아주 밝아요.',
  },
};

const ROI = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 };

function summarize(T, V, sig) {
  const n = V.length;
  let sum = 0;
  let max = -Infinity;
  let min = Infinity;
  for (const v of V) { sum += v; if (v > max) max = v; if (v < min) min = v; }
  const dur = T[n - 1] - T[0];
  return [
    { name: '평균', value: sum / n, unit: sig.unit, digits: sig.digits + 1 },
    { name: '최댓값', value: max, unit: sig.unit, digits: sig.digits + 1 },
    { name: '최솟값', value: min, unit: sig.unit, digits: sig.digits + 1 },
    { name: '측정 시간', value: dur, unit: '초', digits: 1 },
    { name: '초당 측정 횟수', value: dur > 0 ? (n - 1) / dur : 0, unit: '회', digits: 1 },
  ];
}

export default function createBasic(ctx) {
  const { exp } = ctx;
  const kind = exp.permissions.includes('mic') ? 'mic' : exp.permissions.includes('camera') ? 'camera' : 'motion';
  const sig = SIGNALS[kind];
  const els = {};
  let running = false;
  let t0 = 0;
  let startEpoch = 0;
  let T = [];
  let V = [];
  let chart = null;
  let unsub = null;
  let timer = 0;
  let previewTimer = 0;
  let meter = null;
  let sampler = null;
  let uiQueued = false;
  let uiLast = 0;

  function setButtons() {
    els.start.disabled = running;
    els.stop.disabled = !running;
    els.reset.disabled = running;
  }

  function scheduleUI() {
    chart.requestDraw();
    if (uiQueued) return;
    uiQueued = true;
    const wait = Math.max(0, 50 - (performance.now() - uiLast)); // 초당 20회 이하
    setTimeout(() => requestAnimationFrame(() => {
      uiQueued = false;
      uiLast = performance.now();
      els.big.textContent = fmt(V[V.length - 1], sig.digits);
      if (running) els.status.textContent = `측정 중… ${fmt(T[T.length - 1] || 0, 1)}초`;
    }), wait);
  }

  function push(t, v) {
    T.push((t - t0) / 1000);
    V.push(v);
    scheduleUI();
  }

  function fitCam() {
    const v = els.video;
    if (v && v.videoWidth) els.cam.style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`;
  }

  function startPreview() {
    clearInterval(previewTimer);
    previewTimer = setInterval(() => {
      if (running || !sampler) return;
      const b = sampler.brightness(ROI);
      if (b != null) els.big.textContent = fmt(b, 0);
    }, 250);
  }

  function start() {
    if (running) return;
    let stream = null;
    if (kind !== 'motion') {
      stream = media.getStream(kind);
      if (!stream) { ctx.lost([kind]); return; }
    }
    if (kind === 'mic') {
      meter = new AudioMeter(stream);
      try {
        meter.start(); // 버튼을 누른 순간 오디오 처리를 시작한다(iOS 오디오 정책)
      } catch {
        meter = null;
        ctx.toast('소리 분석을 시작하지 못했어요');
        return;
      }
    }
    T = [];
    V = [];
    chart.setData([T, V]);
    running = true;
    t0 = performance.now();
    startEpoch = Date.now();
    if (kind === 'motion') {
      unsub = motion.subscribe((s) => {
        if (s.gx == null) return;
        push(s.t, Math.hypot(s.gx, s.gy || 0, s.gz || 0));
      });
    } else if (kind === 'mic') {
      timer = setInterval(() => {
        const l = meter && meter.level();
        if (l) push(performance.now(), l.index);
      }, 50);
    } else {
      timer = setInterval(() => {
        const b = sampler && sampler.brightness(ROI);
        if (b != null) push(performance.now(), b);
      }, 200);
    }
    ctx.startSession({ kinds: [kind] });
    setButtons();
    els.status.classList.add('rec');
    els.status.textContent = '측정 중…';
  }

  function stop(by = 'user') {
    if (!running) return;
    running = false;
    if (unsub) unsub();
    unsub = null;
    clearInterval(timer);
    timer = 0;
    if (meter) meter.stop();
    meter = null;
    if (by === 'user') ctx.endSession();
    setButtons();
    els.status.classList.remove('rec');
    if (T.length < 2) {
      els.status.textContent = '기록된 값이 너무 적어서 저장하지 않았어요.';
      return;
    }
    const rec = ctx.save({
      label: els.label.value.trim(),
      columns: [{ key: 't', name: '시간', unit: '초' }, { key: sig.key, name: sig.name, unit: sig.unit }],
      data: { t: round(T, 4), [sig.key]: round(V, 4) },
      summary: summarize(T, V, sig),
      meta: { module: 'basic', kind, startEpoch, stoppedBy: by, axisSign: kind === 'motion' ? motion.axisSign() : null },
    });
    if (!rec) els.status.textContent = '저장하지 못했어요.';
    else if (by === 'lost') els.status.textContent = '연결이 끊겨 측정을 멈췄어요. 그때까지의 기록은 저장했어요.';
    else els.status.textContent = '저장했어요. [결과] 탭에서 볼 수 있어요.';
  }

  function reset() {
    if (running) return;
    T = [];
    V = [];
    chart.setData([T, V]);
    els.big.textContent = '–';
    els.status.textContent = '[시작]을 누르면 측정해요.';
  }

  return {
    mountMeasure(el) {
      els.big = h('div', { class: 'big' }, '–');
      els.status = h('p', { class: 'status-line', 'aria-live': 'polite' }, '[시작]을 누르면 측정해요.');
      els.label = h('input', { class: 'input', id: 'rec-label', type: 'text', maxlength: '30', placeholder: '예) 1회, 책상 위' });
      els.start = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onClick: start }, '시작');
      els.stop = h('button', { class: 'btn btn-danger btn-lg', type: 'button', onClick: () => stop('user') }, '정지');
      els.reset = h('button', { class: 'btn btn-lg', type: 'button', onClick: reset }, '초기화');
      els.chart = h('div');
      if (kind === 'camera') {
        els.video = h('video', { playsinline: true, muted: true, autoplay: true });
        els.camMsg = h('div', { class: 'cam-msg' }, '카메라를 켜는 중…');
        els.cam = h('div', { class: 'cam', onClick: () => els.video.play().catch(() => {}) },
          els.video,
          h('div', { class: 'roi', style: { left: `${ROI.x * 100}%`, top: `${ROI.y * 100}%`, width: `${ROI.w * 100}%`, height: `${ROI.h * 100}%` } }),
          els.camMsg);
      }
      append(el, [
        h('div', { class: 'banner banner-info' },
          h('strong', null, `이 실험의 전용 측정 화면은 ${exp.stage}단계에서 만들어요. `),
          '지금은 기본 측정으로 센서, 그래프, 기록 저장, CSV 내려받기가 잘 되는지 점검할 수 있어요.'),
        h('div', { class: 'section' },
          h('h2', null, `기본 측정: ${sig.name}`),
          h('p', { class: 'muted small mt0' }, sig.explain),
          h('div', { class: 'field' },
            h('label', { for: 'rec-label' }, '라벨 (선택)'),
            els.label),
          els.cam || null,
          h('div', { class: 'big-wrap' }, els.big, h('div', { class: 'big-unit' }, sig.unit)),
          els.status,
          h('div', { class: 'controls' }, els.start, els.stop, els.reset),
          els.chart),
      ]);
      chart = new Chart(els.chart, {
        series: [{ label: sig.name }],
        yLabel: `${sig.name}(${sig.unit})`,
        yRange: sig.yRange,
        minSpan: 10,
      });
      chart.setData([T, V]);
      setButtons();
    },

    async onEnter() {
      if (kind !== 'camera') return;
      const s = media.getStream('camera');
      if (!s) return;
      els.camMsg.hidden = false;
      els.camMsg.textContent = '카메라를 켜는 중…';
      els.video.addEventListener('loadedmetadata', fitCam, { once: true });
      const ok = await attachStream(els.video, s);
      fitCam();
      if (ok) els.camMsg.hidden = true;
      else els.camMsg.textContent = '화면을 한 번 누르면 카메라가 켜져요.';
      if (!sampler) sampler = new FrameSampler(els.video);
      startPreview();
    },

    onLost() {
      stop('lost');
    },

    destroy() {
      stop('leave');
      clearInterval(previewTimer);
      if (chart) chart.destroy();
    },
  };
}
