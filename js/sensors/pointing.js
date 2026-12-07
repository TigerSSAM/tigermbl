// 후면 카메라가 향하는 방향
//  고도각: 수평이면 0°, 하늘 꼭대기면 90° — 가속도 센서(중력 방향)로 계산
//  방위각: 북 0°, 동 90°, 남 180°, 서 270° — 방향 센서(북쪽 기준 alpha, beta, gamma)로 계산
//  자북 기준이다(지도상의 북쪽과 우리나라에서는 8∼9° 차이가 난다).
import * as motion from './motion.js';
import * as orientation from './orientation.js';

const D = Math.PI / 180;

// 중력 측정값(위쪽을 가리킨다) → 후면 카메라(−z축)의 고도각
export function altitudeFromGravity(gx, gy, gz) {
  const m = Math.hypot(gx, gy, gz);
  if (!m) return null;
  return Math.asin(Math.max(-1, Math.min(1, -gz / m))) / D;
}

// W3C 명세의 방위 계산 예제와 같은 식: 폰 뒷면(−z축)이 향하는 방위
export function azimuthFromAngles(alpha, beta, gamma) {
  const x = beta * D;
  const y = gamma * D;
  const z = alpha * D;
  const cX = Math.cos(x); const cY = Math.cos(y); const cZ = Math.cos(z);
  const sX = Math.sin(x); const sY = Math.sin(y); const sZ = Math.sin(z);
  const vx = -cZ * sY - sZ * sX * cY; // 동쪽 성분
  const vy = -sZ * sY + cZ * sX * cY; // 북쪽 성분
  if (Math.hypot(vx, vy) < 0.08) return null; // 거의 바로 위나 아래를 볼 때는 방위가 정해지지 않는다
  return ((Math.atan2(vx, vy) / D) + 360) % 360;
}

// 지금 방향 { azimuth|null, altitude|null, source }
export function current() {
  const g = motion.getLast();
  const fresh = g && performance.now() - g.t < 1000 && g.gx != null;
  const altitude = fresh ? altitudeFromGravity(g.gx, g.gy, g.gz) : null;
  const a = orientation.absoluteAngles();
  const azimuth = a ? azimuthFromAngles(a.alpha, a.beta, a.gamma) : null;
  return { azimuth, altitude, source: a ? a.source : null, accuracy: orientation.headingInfo().accuracy };
}

const NAMES = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
export function dirName16(deg) {
  return deg == null ? '' : NAMES[Math.round(deg / 22.5) % 16];
}

// 각도 평균(359°와 1°의 평균이 0°가 되게)
export function meanAngle(list) {
  let sx = 0; let sy = 0;
  for (const a of list) { sx += Math.sin(a * D); sy += Math.cos(a * D); }
  if (!list.length) return null;
  return ((Math.atan2(sx, sy) / D) + 360) % 360;
}
