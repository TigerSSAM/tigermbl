// 카메라 프레임의 밝기 분석(canvas 픽셀 분석). 영상은 폰 밖으로 보내지 않는다.

export class FrameSampler {
  constructor(video) {
    this.video = video;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  /**
   * rect: 영상 원본 기준 비율 좌표 {x, y, w, h} (0~1)
   * 반환: 평균 밝기 0~255 (영상이 아직 준비되지 않았으면 null)
   */
  brightness(rect = { x: 0, y: 0, w: 1, h: 1 }) {
    const v = this.video;
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    if (!vw || !vh || v.readyState < 2) return null;
    const sx = Math.max(0, rect.x * vw);
    const sy = Math.max(0, rect.y * vh);
    const sw = Math.max(1, Math.min(vw - sx, rect.w * vw));
    const sh = Math.max(1, Math.min(vh - sy, rect.h * vh));
    const W = Math.max(1, Math.min(96, Math.round(sw)));
    const H = Math.max(1, Math.min(96, Math.round((sh / sw) * W)));
    if (this.canvas.width !== W) this.canvas.width = W;
    if (this.canvas.height !== H) this.canvas.height = H;
    this.ctx.drawImage(v, sx, sy, sw, sh, 0, 0, W, H);
    const d = this.ctx.getImageData(0, 0, W, H).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return sum / (d.length / 4);
  }
}

// video 요소에 스트림을 연결하고 재생한다(iOS: muted + playsinline 필요).
export async function attachStream(video, stream) {
  video.muted = true;
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', '');
  video.autoplay = true;
  if (video.srcObject !== stream) video.srcObject = stream;
  try {
    await video.play();
    return true;
  } catch {
    return false;
  }
}

// ---------- 카메라 노출(밝기)과 화이트밸런스 고정 ----------
// 밝기 변화를 재는 동안 카메라가 스스로 밝기를 맞추면 측정이 틀어진다.
// getCapabilities로 지원 여부를 보고 applyConstraints로 고정을 시도한다.
function videoTrack(stream) {
  const t = stream && stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
  return t && typeof t.getCapabilities === 'function' ? t : null;
}

function caps(track) {
  try { return track.getCapabilities() || {}; } catch { return {}; }
}

// 고정할 수 있는지만 확인: 'yes' | 'partial' | 'no'
export function lockSupport(stream) {
  const t = videoTrack(stream);
  if (!t) return 'no';
  const c = caps(t);
  const e = Array.isArray(c.exposureMode) && c.exposureMode.includes('manual');
  const w = Array.isArray(c.whiteBalanceMode) && c.whiteBalanceMode.includes('manual');
  return e && w ? 'yes' : e || w ? 'partial' : 'no';
}

// 지금 값 그대로 고정: 'locked' | 'partial' | 'unsupported' | 'failed'
export async function lockExposure(stream) {
  const t = videoTrack(stream);
  if (!t) return 'unsupported';
  const c = caps(t);
  const s = t.getSettings ? t.getSettings() : {};
  const adv = [];
  if (Array.isArray(c.exposureMode) && c.exposureMode.includes('manual')) {
    adv.push(s.exposureTime != null ? { exposureMode: 'manual', exposureTime: s.exposureTime } : { exposureMode: 'manual' });
  }
  if (Array.isArray(c.whiteBalanceMode) && c.whiteBalanceMode.includes('manual')) {
    adv.push(s.colorTemperature != null ? { whiteBalanceMode: 'manual', colorTemperature: s.colorTemperature } : { whiteBalanceMode: 'manual' });
  }
  if (!adv.length) return 'unsupported';
  try {
    await t.applyConstraints({ advanced: adv });
  } catch {
    return 'failed';
  }
  const s2 = t.getSettings ? t.getSettings() : {};
  const e = s2.exposureMode === 'manual';
  const w = s2.whiteBalanceMode === 'manual';
  return e && w ? 'locked' : e || w ? 'partial' : 'failed';
}

export async function unlockExposure(stream) {
  const t = videoTrack(stream);
  if (!t) return;
  const c = caps(t);
  const adv = [];
  if (Array.isArray(c.exposureMode) && c.exposureMode.includes('continuous')) adv.push({ exposureMode: 'continuous' });
  if (Array.isArray(c.whiteBalanceMode) && c.whiteBalanceMode.includes('continuous')) adv.push({ whiteBalanceMode: 'continuous' });
  if (!adv.length) return;
  try { await t.applyConstraints({ advanced: adv }); } catch { /* 무시 */ }
}

// 지금 화면을 JPEG로. maxSide: 긴 변 최대 픽셀, crop: 영상 기준 비율 좌표 {x,y,w,h}
export function captureJPEG(video, { maxSide = 1280, crop = null, quality = 0.85 } = {}) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return Promise.resolve(null);
  const r = crop || { x: 0, y: 0, w: 1, h: 1 };
  const sx = r.x * vw; const sy = r.y * vh; const sw = r.w * vw; const sh = r.h * vh;
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k));
  c.height = Math.max(1, Math.round(sh * k));
  c.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return new Promise((resolve) => {
    try { c.toBlob((b) => resolve(b), 'image/jpeg', quality); } catch { resolve(null); }
  });
}
