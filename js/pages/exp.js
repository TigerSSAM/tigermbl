// 실험 페이지(폰 전용): 폰 확인 → 인앱 브라우저 안내 → 권한 허용 창 → 실험 화면
import { params } from '../lib/dom.js';
import { getExperiment } from '../data/experiments.js';
import { isPhone, isSecure, detectInApp, pageUrl } from '../lib/device.js';
import { phoneOnlyScreen, inAppScreen, insecureScreen, notFoundScreen } from '../lib/entry.js';
import { PermissionGate } from '../gate/gate.js';
import { ExperimentFrame } from '../frame/frame.js';

// 실험별 전용 측정 모듈(2단계부터 하나씩 추가). 없으면 기본 측정 모듈을 쓴다.
const MODULES = {
  1: () => import('../experiments/exp1.js'),
  2: () => import('../experiments/exp2.js'),
  3: () => import('../experiments/exp3.js'),
  4: () => import('../experiments/exp4.js'),
  5: () => import('../experiments/exp5.js'),
  6: () => import('../experiments/exp6.js'),
  7: () => import('../experiments/exp7.js'),
  8: () => import('../experiments/exp8.js'),
};

const app = document.getElementById('app');
const exp = getExperiment(params().get('id'));

main();

async function main() {
  if (!exp) {
    notFoundScreen(app);
    return;
  }
  const label = `실험 ${exp.id}. ${exp.title}`;
  document.title = `${label} - 스마트폰으로 실험하자!`;
  const url = pageUrl('exp.html', { id: exp.id });

  if (!isPhone) {
    phoneOnlyScreen(app, { label, url });
    return;
  }
  const inApp = detectInApp();
  if (inApp) await inAppScreen(app, { app: inApp, url });
  if (!isSecure) {
    insecureScreen(app, url);
    return;
  }

  const frame = new ExperimentFrame(app, exp);
  frame.render();
  const gate = new PermissionGate({
    items: exp.permissions,
    context: label,
    onComplete: () => frame.enter(),
  });
  frame.gate = gate;
  gate.open(); // 폰에서 열리면 곧바로 권한 허용 창

  try {
    const load = MODULES[exp.id] || (() => import('../experiments/basic.js'));
    const m = await load();
    frame.setModule(m.default);
  } catch (e) {
    console.error(e);
    frame.showModuleError();
  }

  // 실험 페이지를 벗어나면 센서 구독과 카메라·마이크 트랙을 모두 해제한다.
  window.addEventListener('pagehide', () => frame.destroy());
  // 뒤로 가기 캐시에서 돌아오면 처음부터 다시(권한 창부터)
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
}
