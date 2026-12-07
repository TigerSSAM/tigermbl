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
