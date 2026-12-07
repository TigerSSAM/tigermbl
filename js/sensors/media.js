// 카메라, 마이크: getUserMedia
// 권한 허용 창에서 받은 스트림을 실험 페이지에서 그대로 쓴다(권한 창이 두 번 뜨지 않게).
// 실험 페이지를 벗어나면 releaseAll()로 모든 트랙을 끈다.

const streams = { camera: null, mic: null };
const endedHandlers = new Set();

const CONSTRAINTS = {
  camera: [
    { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    { video: true, audio: false },
  ],
  mic: [
    { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false },
    { audio: true, video: false },
  ],
};

export function supported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

export function isLive(kind) {
  const s = streams[kind];
  if (!s) return false;
  const tracks = s.getTracks();
  return tracks.length > 0 && tracks.every((t) => t.readyState === 'live');
}

export function getStream(kind) {
  return isLive(kind) ? streams[kind] : null;
}

function reasonOf(name) {
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'nodevice';
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy';
  return 'error';
}

// 권한 요청 겸 스트림 열기. 결과는 트랙이 live인지로 확인한다.
export async function request(kind) {
  if (!supported()) return { ok: false, reason: 'unsupported' };
  if (isLive(kind)) return { ok: true, stream: streams[kind] };
  const t0 = performance.now();
  let lastErr = null;
  for (const c of CONSTRAINTS[kind]) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(c);
      const tracks = stream.getTracks();
      if (!tracks.length || !tracks.every((t) => t.readyState === 'live')) {
        tracks.forEach((t) => t.stop());
        return { ok: false, reason: 'notlive' };
      }
      adopt(kind, stream);
      return { ok: true, stream };
    } catch (e) {
      lastErr = e;
      if (e && (e.name === 'OverconstrainedError' || e.name === 'ConstraintNotSatisfiedError' || e.name === 'TypeError')) continue;
      break;
    }
  }
  const name = (lastErr && lastErr.name) || 'Error';
  return { ok: false, reason: reasonOf(name), quick: performance.now() - t0 < 600, detail: name };
}

function adopt(kind, stream) {
  release(kind);
  streams[kind] = stream;
  for (const tr of stream.getTracks()) {
    tr.addEventListener('ended', () => {
      if (streams[kind] !== stream) return;
      for (const fn of endedHandlers) {
        try { fn(kind); } catch (err) { console.error(err); }
      }
    });
  }
}

export function onEnded(fn) {
  endedHandlers.add(fn);
  return () => endedHandlers.delete(fn);
}

export function release(kind) {
  const s = streams[kind];
  streams[kind] = null;
  if (s) s.getTracks().forEach((t) => t.stop());
}

export function releaseAll() {
  release('camera');
  release('mic');
}

// 권한 상태(granted / denied / prompt). 지원하지 않으면 null.
export async function queryState(kind) {
  try {
    if (!navigator.permissions || !navigator.permissions.query) return null;
    const r = await navigator.permissions.query({ name: kind === 'camera' ? 'camera' : 'microphone' });
    return r.state;
  } catch {
    return null;
  }
}
