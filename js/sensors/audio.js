// 마이크 소리 세기: Web Audio AnalyserNode
// iOS 오디오 정책 때문에 start()는 반드시 버튼을 누른 순간에 불러야 한다.
// 소리를 녹음하거나 파일로 만들지 않는다. 세기(수치)만 계산한다.

export class AudioMeter {
  constructor(stream, { fftSize = 2048 } = {}) {
    this.stream = stream;
    this.fftSize = fftSize;
    this.ctx = null;
  }

  // 버튼 클릭 처리 함수 안에서 바로 부를 것
  start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('이 브라우저는 Web Audio를 지원하지 않아요');
    this.ctx = new AC();
    const resumed = this.ctx.state === 'suspended' ? this.ctx.resume() : Promise.resolve();
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.an = this.ctx.createAnalyser();
    this.an.fftSize = this.fftSize;
    this.an.smoothingTimeConstant = 0;
    this.src.connect(this.an); // 스피커로는 연결하지 않는다
    this.buf = new Float32Array(this.an.fftSize);
    return resumed;
  }

  get sampleRate() {
    return this.ctx ? this.ctx.sampleRate : 0;
  }

  // 'running'이 아니면(전화, 다른 앱 소리 등으로 멈춤) 값이 들어오지 않는다.
  get state() {
    return this.ctx ? this.ctx.state : 'closed';
  }

  // 주파수별 세기(dBFS). 길이 fftSize/2, k번째 칸의 주파수 = k × sampleRate / fftSize
  spectrum() {
    if (!this.an) return null;
    const n = this.an.frequencyBinCount;
    if (!this.fbuf || this.fbuf.length !== n) this.fbuf = new Float32Array(n);
    this.an.getFloatFrequencyData(this.fbuf);
    return this.fbuf;
  }

  // rms: 0~1, db: dBFS(0이 최대), index: 0~100 상댓값
  level() {
    if (!this.an) return null;
    this.an.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(sum / this.buf.length);
    const db = 20 * Math.log10(Math.max(rms, 1e-7));
    return { rms, db, index: Math.max(0, Math.min(100, db + 100)) };
  }

  stop() {
    try { if (this.src) this.src.disconnect(); } catch { /* 무시 */ }
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {});
    this.ctx = null;
    this.an = null;
    this.src = null;
  }
}
