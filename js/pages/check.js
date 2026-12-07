// 센서 점검 페이지(수업 전 점검용, 폰 전용)
// 권한 허용 창을 거친 뒤 동작 센서, 방위, 마이크, 카메라가 실제로 값을 주는지 한 화면에 보여 준다.
import { h, append, fmt, toast, copyText } from '../lib/dom.js';
import { CHECK_PAGE } from '../data/experiments.js';
import { isPhone, isSecure, detectInApp, pageUrl, browserKind, BROWSER_NAMES } from '../lib/device.js';
import { phoneOnlyScreen, inAppScreen, insecureScreen } from '../lib/entry.js';
import { PermissionGate } from '../gate/gate.js';
import * as wake from '../lib/wakelock.js';
import * as motion from '../sensors/motion.js';
import * as orientation from '../sensors/orientation.js';
import * as media from '../sensors/media.js';
import { AudioMeter } from '../sensors/audio.js';
import { FrameSampler, attachStream } from '../sensors/frame-sampler.js';

const app = document.getElementById('app');

const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
const dirName = (deg) => DIRS[Math.round(deg / 45) % 8];

const AXIS_METHOD = {
  orientation: '자동 판별(기울기와 비교)',
  pose: '자동 판별(화면이 위인 자세)',
};

class CheckDashboard {
  constructor(root) {
    this.root = root;
    this.v = {};
    this.meter = null;
    this.sampler = null;
    this.bright = null;
    this.skipped = [];
  }

  kvRow(key, label) {
    this.v[key] = h('dd', null, '–');
    return [h('dt', null, label), this.v[key]];
  }

  sumItem(key, label) {
    this.v[`sum-${key}`] = h('span', null, '확인 중');
    this.v[`sumBox-${key}`] = h('div', { class: 'sum-item' }, h('b', null, label), this.v[`sum-${key}`]);
    return this.v[`sumBox-${key}`];
  }

  renderShell() {
    this.calBtn = h('button', { class: 'btn btn-sm', type: 'button', onClick: () => this.calibrate() }, '축 방향 다시 판별하기');
    this.calMsg = h('p', { class: 'muted small', style: { margin: '8px 0 0' } }, '폰을 화면이 위로 오게 책상에 놓으면 z가 약 +9.8이어야 정상이에요.');
    this.micBtn = h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => this.startMic() }, '소리 세기 보기 시작');
    this.micBar = h('i');
    this.video = h('video', { playsinline: true, muted: true, autoplay: true });
    this.camMsg = h('div', { class: 'cam-msg' }, '카메라 권한을 허용하면 여기에 보여요.');
    this.cam = h('div', { class: 'cam', onClick: () => this.video.play().catch(() => {}) }, this.video, this.camMsg);

    append(this.root, [h('main', { class: 'wrap' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } },
        h('p', { class: 'eyebrow' }, '수업 전 점검'),
        h('a', { class: 'btn btn-sm btn-ghost', href: 'index.html' }, '목록')),
      h('h1', { class: 'page-title' }, '센서 점검'),
      h('p', { class: 'muted mt0' }, '폰을 이리저리 움직이고, 손뼉을 치고, 카메라를 손으로 가려 보세요. 값이 바뀌면 정상이에요.'),
      h('div', { class: 'check-summary' },
        this.sumItem('motion', '동작 센서'),
        this.sumItem('gyro', '자이로스코프'),
        this.sumItem('ori', '방향 센서'),
        this.sumItem('heading', '방위(나침반)'),
        this.sumItem('mic', '마이크'),
        this.sumItem('camera', '카메라'),
        this.sumItem('wake', '화면 꺼짐 방지')),
      h('div', { class: 'check-grid' },
        h('div', { class: 'section' },
          h('h2', null, '동작 센서 (가속도, 자이로)'),
          h('dl', { class: 'kv' },
            this.kvRow('rate', '초당 값 개수'),
            this.kvRow('gx', 'x (m/s²)'),
            this.kvRow('gy', 'y (m/s²)'),
            this.kvRow('gz', 'z (m/s²)'),
            this.kvRow('gm', '가속도 크기 |a|'),
            this.kvRow('ra', '회전 속도 α (°/s)'),
            this.kvRow('rb', '회전 속도 β (°/s)'),
            this.kvRow('rg', '회전 속도 γ (°/s)'),
            this.kvRow('axis', '축 부호')),
          this.calMsg,
          h('div', { class: 'row', style: { marginTop: '8px' } }, this.calBtn)),
        h('div', { class: 'section' },
          h('h2', null, '방향과 방위'),
          h('dl', { class: 'kv' },
            this.kvRow('beta', '앞뒤 기울기 β (°)'),
            this.kvRow('gamma', '좌우 기울기 γ (°)'),
            this.kvRow('alpha', '회전 α (°)'),
            this.kvRow('hsrc', '방위 정보'),
            this.kvRow('head', '방위각 (°)'),
            this.kvRow('hacc', '방위 정확도')),
          h('p', { class: 'muted small', style: { margin: '8px 0 0' } }, '방위가 이상하면 폰으로 공중에 8자를 몇 번 그려 나침반을 보정하고, 금속이나 전자 기기에서 떨어져 보세요.')),
        h('div', { class: 'section' },
          h('h2', null, '마이크'),
          h('dl', { class: 'kv' },
            this.kvRow('mtrack', '마이크 상태'),
            this.kvRow('mlevel', '소리 세기(0∼100)'),
            this.kvRow('mdb', 'dBFS')),
          h('div', { class: 'meter' }, this.micBar),
          h('p', { class: 'muted small', style: { margin: '8px 0' } }, '버튼을 누른 뒤 손뼉을 쳐 보세요. 녹음하지 않아요.'),
          this.micBtn),
        h('div', { class: 'section' },
          h('h2', null, '카메라 (후면)'),
          this.cam,
          h('dl', { class: 'kv', style: { marginTop: '8px' } },
            this.kvRow('ctrack', '카메라 상태'),
            this.kvRow('cres', '해상도'),
            this.kvRow('cbright', '평균 밝기(0∼255)')),
          h('p', { class: 'muted small', style: { margin: '8px 0 0' } }, '손으로 카메라를 가리면 밝기가 작아져야 정상이에요.')),
        h('div', { class: 'section' },
          h('h2', null, '브라우저 정보'),
          h('dl', { class: 'kv' },
            this.kvRow('browser', '브라우저'),
            this.kvRow('secure', '보안 연결(https)'),
            this.kvRow('inapp', '인앱 브라우저'),
            this.kvRow('wakeinfo', '화면 꺼짐 방지')),
          h('p', { class: 'muted small', style: { margin: '8px 0 0', wordBreak: 'break-all' } }, navigator.userAgent))),
      h('div', { class: 'row', style: { marginTop: '16px' } },
        h('button', { class: 'btn', type: 'button', onClick: () => this.copySummary() }, '점검 결과 복사하기')))]);
  }

  start(skipped) {
    this.skipped = skipped || [];
    this.unM = motion.subscribe(() => {});
    this.unO = orientation.subscribe(() => {});
    this.attachCamera();
    this.loop = setInterval(() => this.update(), 100);
    this.update();
    if (!motion.axisInfo()) this.calibrate(true);
  }

  async attachCamera() {
    const s = media.getStream('camera');
    if (!s) {
      this.camMsg.textContent = '카메라 권한이 없어요.';
      return;
    }
    this.camMsg.textContent = '카메라를 켜는 중…';
    const ok = await attachStream(this.video, s);
    this.camMsg.hidden = ok;
    if (!ok) this.camMsg.textContent = '화면을 한 번 누르면 카메라가 켜져요.';
    this.video.addEventListener('loadedmetadata', () => {
      if (this.video.videoWidth) this.cam.style.aspectRatio = `${this.video.videoWidth} / ${this.video.videoHeight}`;
    }, { once: true });
    this.sampler = new FrameSampler(this.video);
  }

  startMic() {
    const s = media.getStream('mic');
    if (!s) {
      toast('마이크 권한이 없어요. 새로고침해서 다시 허용해 주세요.', 3500);
      return;
    }
    if (this.meter) return;
    this.meter = new AudioMeter(s);
    try {
      this.meter.start(); // 버튼을 누른 순간 시작(iOS)
      this.micBtn.disabled = true;
      this.micBtn.textContent = '소리 세기 보는 중';
    } catch {
      this.meter = null;
      toast('소리 분석을 시작하지 못했어요');
    }
  }

  async calibrate(silent = false) {
    this.calBtn.disabled = true;
    this.calMsg.textContent = '폰을 책상 위에 가만히 놓아 두세요… 축 방향을 판별하는 중이에요.';
    const r = await motion.calibrate({ timeoutMs: 6000, pose: 'faceUp' });
    this.calBtn.disabled = false;
    if (r.confident) {
      this.calMsg.textContent = `판별 완료: 이 기기는 축 부호가 ${r.sign > 0 ? '표준(+1)' : '반대(−1)'}이에요. 자동으로 보정해요.`;
    } else {
      this.calMsg.textContent = silent
        ? '폰을 화면이 위로 오게 책상에 놓고 [축 방향 다시 판별하기]를 누르세요.'
        : '판별하지 못했어요. 폰을 화면이 위로 오게 책상에 놓고 다시 눌러 보세요.';
    }
  }

  setSum(key, ok, text) {
    this.v[`sum-${key}`].textContent = text;
    this.v[`sumBox-${key}`].dataset.ok = String(ok);
  }

  update() {
    const m = motion.getLast();
    const mAlive = motion.lastEventAge() < 1000;
    const o = orientation.getLast();
    const oAlive = orientation.lastEventAge() < 1000;
    const hd = orientation.headingInfo();
    const set = (k, t) => { if (this.v[k].textContent !== t) this.v[k].textContent = t; };

    set('rate', mAlive ? `${fmt(motion.getRate(), 0)} 회` : '값 없음');
    set('gx', fmt(m && m.gx, 2));
    set('gy', fmt(m && m.gy, 2));
    set('gz', fmt(m && m.gz, 2));
    set('gm', m && m.gx != null ? fmt(Math.hypot(m.gx, m.gy || 0, m.gz || 0), 2) : '–');
    set('ra', fmt(m && m.ra, 1));
    set('rb', fmt(m && m.rb, 1));
    set('rg', fmt(m && m.rg, 1));
    const ax = motion.axisInfo();
    set('axis', `${motion.axisSign() > 0 ? '+1 표준' : '−1 반대'} · ${ax ? AXIS_METHOD[ax.method] || ax.method : '기본값(판별 전)'}`);
    const gyro = !!(m && (m.ra != null || m.rb != null || m.rg != null));
    this.setSum('motion', mAlive, mAlive ? '값 들어옴' : '값 없음');
    this.setSum('gyro', mAlive && gyro, mAlive && gyro ? '값 들어옴' : '값 없음');

    set('beta', fmt(o && o.beta, 1));
    set('gamma', fmt(o && o.gamma, 1));
    set('alpha', fmt(o && o.alpha, 1));
    set('hsrc', hd.source === 'ios' ? '아이폰 나침반' : hd.source === 'absolute' ? '안드로이드 절대 방향' : '없음');
    set('head', hd.heading != null ? `${fmt(hd.heading, 0)}° (${dirName(hd.heading)})` : '–');
    set('hacc', hd.accuracy != null ? `±${fmt(hd.accuracy, 0)}°` : '–');
    this.setSum('ori', oAlive, oAlive ? '값 들어옴' : '값 없음');
    this.setSum('heading', hd.heading != null, hd.heading != null ? '사용 가능' : '쓸 수 없음');

    const micLive = media.isLive('mic');
    set('mtrack', micLive ? '켜짐(live)' : '꺼짐');
    if (this.meter) {
      const l = this.meter.level();
      if (l) {
        set('mlevel', fmt(l.index, 0));
        set('mdb', fmt(l.db, 1));
        this.micBar.style.width = `${l.index}%`;
      }
    }
    this.setSum('mic', micLive, micLive ? (this.meter ? '값 들어옴' : '켜짐') : '꺼짐');

    const camLive = media.isLive('camera');
    set('ctrack', camLive ? '켜짐(live)' : '꺼짐');
    set('cres', this.video.videoWidth ? `${this.video.videoWidth}×${this.video.videoHeight}` : '–');
    this.bright = this.sampler && camLive ? this.sampler.brightness() : null;
    set('cbright', fmt(this.bright, 0));
    this.setSum('camera', camLive && this.bright != null, camLive ? (this.bright != null ? '값 들어옴' : '켜짐') : '꺼짐');

    const inApp = detectInApp();
    set('browser', BROWSER_NAMES[browserKind()]);
    set('secure', isSecure ? '예' : '아니요');
    set('inapp', inApp ? inApp.name : '아니요');
    set('wakeinfo', wake.supported ? '지원' : '지원 안 함');
    this.setSum('wake', wake.supported, wake.supported ? '지원' : '지원 안 함');
  }

  async copySummary() {
    const items = ['motion', 'gyro', 'ori', 'heading', 'mic', 'camera', 'wake'];
    const names = { motion: '동작 센서', gyro: '자이로스코프', ori: '방향 센서', heading: '방위', mic: '마이크', camera: '카메라', wake: '화면 꺼짐 방지' };
    const lines = [
      `[센서 점검] ${new Date().toLocaleString('ko-KR')}`,
      `브라우저: ${BROWSER_NAMES[browserKind()]}`,
      ...items.map((k) => `${names[k]}: ${this.v[`sum-${k}`].textContent}`),
      `축 부호: ${this.v.axis.textContent}`,
      `초당 값 개수: ${this.v.rate.textContent}`,
      navigator.userAgent,
    ];
    toast((await copyText(lines.join('\n'))) ? '점검 결과를 복사했어요' : '복사하지 못했어요');
  }

  destroy() {
    clearInterval(this.loop);
    if (this.unM) this.unM();
    if (this.unO) this.unO();
    if (this.meter) this.meter.stop();
    motion.stopAll();
    orientation.stopAll();
    media.releaseAll();
  }
}

main();

async function main() {
  const url = pageUrl('check.html');
  if (!isPhone) {
    phoneOnlyScreen(app, { label: '센서 점검', url });
    return;
  }
  const inApp = detectInApp();
  if (inApp) await inAppScreen(app, { app: inApp, url });
  if (!isSecure) {
    insecureScreen(app, url);
    return;
  }
  app.replaceChildren();
  const dash = new CheckDashboard(app);
  dash.renderShell();
  const gate = new PermissionGate({
    items: CHECK_PAGE.permissions,
    context: '센서 점검',
    title: '점검을 시작하려면 허용해 주세요',
    target: '점검 화면',
    allowSkip: true,
    onComplete: ({ skipped }) => dash.start(skipped),
  });
  gate.open();
  window.addEventListener('pagehide', () => dash.destroy());
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
}
