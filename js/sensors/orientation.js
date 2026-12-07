// 방향(기울기)과 방위: deviceorientation
// 방위: iOS는 webkitCompassHeading, 안드로이드 크롬은 deviceorientationabsolute.
// 둘 다 없으면 방위 기능만 끈다(heading = null).

const subs = new Set();
let attached = false;
let lastAt = 0;
let last = null;
let headingSource = null; // 'ios' | 'absolute' | null
let heading = null;
let headingAt = 0;
let headingAccuracy = null;
let abs = null; // 북쪽 기준 각도 { t, alpha, beta, gamma } (안드로이드: deviceorientationabsolute)
let iosOffset = null; // iOS: 상대 alpha를 북쪽 기준으로 바꾸는 보정값(webkitCompassHeading으로 계산)

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function supported() {
  return typeof window.DeviceOrientationEvent !== 'undefined';
}

export function needsPermission() {
  return supported() && typeof DeviceOrientationEvent.requestPermission === 'function';
}

function onOrientation(e) {
  const t = performance.now();
  const alpha = num(e.alpha);
  const beta = num(e.beta);
  const gamma = num(e.gamma);
  if (beta == null && gamma == null && alpha == null) return;
  const h = num(e.webkitCompassHeading);
  if (h != null) {
    headingSource = 'ios';
    heading = h;
    headingAt = t;
    headingAccuracy = num(e.webkitCompassAccuracy);
    // 폰이 너무 곧게 서 있지 않을 때 webkitCompassHeading = 360 − (북쪽 기준 alpha)
    if (alpha != null && beta != null && Math.abs(beta) < 70) {
      const off = wrap360(360 - h - alpha);
      iosOffset = iosOffset == null ? off : wrap360(iosOffset + 0.2 * wrap180(off - iosOffset));
    }
  } else if (e.absolute === true && alpha != null && headingSource !== 'ios') {
    headingSource = 'absolute';
    heading = (360 - alpha) % 360;
    headingAt = t;
    abs = { t, alpha, beta, gamma };
  }
  lastAt = t;
  last = { t, alpha, beta, gamma };
  for (const fn of subs) {
    try { fn(last); } catch (err) { console.error(err); }
  }
}

function onAbsolute(e) {
  const alpha = num(e.alpha);
  if (alpha == null || headingSource === 'ios') return;
  headingSource = 'absolute';
  heading = (360 - alpha) % 360;
  headingAt = performance.now();
  abs = { t: headingAt, alpha, beta: num(e.beta), gamma: num(e.gamma) };
}

function wrap360(a) { return ((a % 360) + 360) % 360; }
function wrap180(a) { return wrap360(a + 180) - 180; }

// 북쪽 기준 alpha와 beta, gamma(1초 안에 들어온 값). 방위를 알 수 없으면 null
export function absoluteAngles() {
  const now = performance.now();
  if (abs && now - abs.t < 1000 && abs.beta != null && abs.gamma != null) return { ...abs, source: 'absolute' };
  if (iosOffset != null && last && now - last.t < 1000 && last.alpha != null && last.beta != null && last.gamma != null) {
    return { t: last.t, alpha: wrap360(last.alpha + iosOffset), beta: last.beta, gamma: last.gamma, source: 'ios' };
  }
  return null;
}

function attach() {
  if (attached || !supported()) return;
  window.addEventListener('deviceorientation', onOrientation);
  if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', onAbsolute);
  attached = true;
}

function detach() {
  if (!attached) return;
  window.removeEventListener('deviceorientation', onOrientation);
  window.removeEventListener('deviceorientationabsolute', onAbsolute);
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

export function headingInfo() {
  const fresh = headingAt && performance.now() - headingAt < 2000;
  return {
    source: fresh ? headingSource : null,
    heading: fresh ? heading : null,
    accuracy: headingSource === 'ios' ? headingAccuracy : null,
  };
}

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

// 권한 요청(버튼을 누른 순간에 불러야 한다)
export async function requestPermission() {
  if (!supported()) return { ok: false, reason: 'unsupported' };
  if (needsPermission()) {
    const t0 = performance.now();
    let state;
    try {
      state = await DeviceOrientationEvent.requestPermission();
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
