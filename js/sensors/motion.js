// 가속도, 자이로: devicemotion
// - accelerationIncludingGravity, acceleration: m/s²
// - rotationRate: °/s
// - 값마다 받은 시각(performance.now)을 함께 넘긴다.
// - 기종/브라우저마다 축의 부호가 다를 수 있어, 정지 상태에서 중력 방향으로 부호를 판별해 보정한다.
import { getJSON, setJSON } from '../lib/storage.js';
import { isIOS } from '../lib/device.js';
import * as orientation from './orientation.js';

const subs = new Set();
let attached = false;
let lastAt = 0;
let last = null;
let rateCount = 0;
let rateT0 = 0;
let rateHz = 0;
let signCache = null;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const mul = (s, v) => (v == null ? null : s * v);

export function supported() {
  return typeof window.DeviceMotionEvent !== 'undefined';
}

export function needsPermission() {
  return supported() && typeof DeviceMotionEvent.requestPermission === 'function';
}

// ---- 축 부호 보정 ----
// 규약(W3C): 화면이 위를 보게 책상에 놓으면 z ≈ +9.8 m/s².
// 아이폰 Safari처럼 반대로 주는 기기는 sign = -1.
export function axisInfo() {
  return getJSON('axis', null);
}

export function axisSign() {
  if (signCache == null) {
    const saved = axisInfo();
    signCache = saved && (saved.sign === 1 || saved.sign === -1) ? saved.sign : (isIOS ? -1 : 1);
  }
  return signCache;
}

export function setAxis(sign, method) {
  signCache = sign;
  setJSON('axis', { sign, method, at: Date.now() });
}

function handle(e) {
  const t = performance.now();
  const g = e.accelerationIncludingGravity;
  const gx = num(g && g.x);
  const gy = num(g && g.y);
  const gz = num(g && g.z);
  if (gx == null && gy == null && gz == null) return; // 값이 없는 이벤트는 '들어온 값'으로 치지 않는다
  const s = axisSign();
  const a = e.acceleration;
  const r = e.rotationRate;
  const sample = {
    t,
    raw: { x: gx, y: gy, z: gz },
    gx: mul(s, gx), gy: mul(s, gy), gz: mul(s, gz),
    ax: mul(s, num(a && a.x)), ay: mul(s, num(a && a.y)), az: mul(s, num(a && a.z)),
    ra: num(r && r.alpha), rb: num(r && r.beta), rg: num(r && r.gamma),
    interval: num(e.interval),
  };
  lastAt = t;
  last = sample;
  rateCount++;
  if (t - rateT0 >= 1000) {
    rateHz = (rateCount * 1000) / (t - rateT0);
    rateCount = 0;
    rateT0 = t;
  }
  for (const fn of subs) {
    try { fn(sample); } catch (err) { console.error(err); }
  }
}

function attach() {
  if (attached || !supported()) return;
  window.addEventListener('devicemotion', handle);
  attached = true;
  rateT0 = performance.now();
  rateCount = 0;
}

function detach() {
  if (!attached) return;
  window.removeEventListener('devicemotion', handle);
  attached = false;
}

export function subscribe(fn) {
  subs.add(fn);
  attach();
  return () => {
    subs.delete(fn);
    if (!subs.size) detach();
  };
}

export function stopAll() {
  subs.clear();
  detach();
}

export function lastEventAt() { return lastAt; }
export function lastEventAge() { return lastAt ? performance.now() - lastAt : Infinity; }
export function getLast() { return last; }
export function getRate() { return rateHz; }

export function waitForData(ms = 2000) {
  return new Promise((resolve) => {
    const startAt = performance.now();
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsub();
      resolve(v);
    };
    const unsub = subscribe((s) => { if (s.t >= startAt) finish(true); });
    const timer = setTimeout(() => finish(false), ms);
  });
}

// 권한 요청(버튼을 누른 순간에 불러야 한다). 안드로이드는 요청 없이 값 확인만 한다.
export async function requestPermission() {
  if (!supported()) return { ok: false, reason: 'unsupported' };
  if (needsPermission()) {
    const t0 = performance.now();
    let state;
    try {
      state = await DeviceMotionEvent.requestPermission();
    } catch (e) {
      return { ok: false, reason: 'error', quick: performance.now() - t0 < 600, detail: e && e.name };
    }
    if (state !== 'granted') {
      const quick = performance.now() - t0 < 600;
      // 결과만 믿지 않고 실제 값으로 한 번 더 확인한다(값이 들어오면 허용된 것으로 본다).
      if (await waitForData(600)) return { ok: true };
      return { ok: false, reason: 'denied', quick };
    }
  }
  const ok = await waitForData(2000);
  return ok ? { ok: true } : { ok: false, reason: 'nodata' };
}

/**
 * 정지 상태에서 중력 방향으로 축 부호를 판별한다.
 * 1) 방향 센서(beta, gamma)가 있으면: 기울기로 예상한 '위쪽' 방향과 측정값을 비교한다.
 * 2) 없으면 pose가 'faceUp'(화면이 위)일 때 z의 부호로 판별한다.
 * 3) 둘 다 안 되면 저장된 값(또는 기본값)을 그대로 쓴다.
 */
export function calibrate({ timeoutMs = 5000, pose = null } = {}) {
  return new Promise((resolve) => {
    const buf = [];
    let ori = null;
    let done = false;
    const unOri = orientation.subscribe((o) => { ori = o; });
    const unMot = subscribe((s) => {
      const { x, y, z } = s.raw;
      if (x == null || y == null || z == null) return;
      buf.push({ t: s.t, x, y, z, rot: Math.hypot(s.ra || 0, s.rb || 0, s.rg || 0) });
      while (buf.length && s.t - buf[0].t > 600) buf.shift();
      if (buf.length < 8 || s.t - buf[0].t < 450) return;
      const mags = buf.map((b) => Math.hypot(b.x, b.y, b.z));
      const mean = mags.reduce((p, c) => p + c, 0) / mags.length;
      const sd = Math.sqrt(mags.reduce((p, c) => p + (c - mean) ** 2, 0) / mags.length);
      const maxRot = Math.max(...buf.map((b) => b.rot));
      if (sd > 0.25 || Math.abs(mean - 9.81) > 1.2 || maxRot > 15) return; // 아직 정지 상태가 아님
      const mx = buf.reduce((p, b) => p + b.x, 0) / buf.length;
      const my = buf.reduce((p, b) => p + b.y, 0) / buf.length;
      const mz = buf.reduce((p, b) => p + b.z, 0) / buf.length;
      const m = Math.hypot(mx, my, mz);
      if (ori && ori.beta != null && ori.gamma != null && performance.now() - ori.t < 500) {
        const b = (ori.beta * Math.PI) / 180;
        const g = (ori.gamma * Math.PI) / 180;
        // 기울기로 계산한 '위쪽' 방향(기기 좌표)
        const px = -Math.cos(b) * Math.sin(g);
        const py = Math.sin(b);
        const pz = Math.cos(b) * Math.cos(g);
        const dot = (mx * px + my * py + mz * pz) / m;
        if (Math.abs(dot) > 0.6) return finish({ sign: dot > 0 ? 1 : -1, method: 'orientation', confident: true });
      }
      if (pose === 'faceUp' && Math.abs(mz) > 7) {
        return finish({ sign: mz > 0 ? 1 : -1, method: 'pose', confident: true });
      }
    });
    const timer = setTimeout(() => finish({ sign: axisSign(), method: 'default', confident: false }), timeoutMs);
    function finish(res) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unMot();
      unOri();
      if (res.confident) setAxis(res.sign, res.method);
      resolve(res);
    }
  });
}
