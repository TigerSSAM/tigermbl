// 측정 중 화면 꺼짐 방지(Screen Wake Lock API)

export const supported = 'wakeLock' in navigator;

let sentinel = null;
let wanted = false;

export async function keepAwake() {
  wanted = true;
  if (!supported) return false;
  if (sentinel) return true;
  try {
    sentinel = await navigator.wakeLock.request('screen');
    sentinel.addEventListener('release', () => { sentinel = null; });
    return true;
  } catch {
    sentinel = null;
    return false;
  }
}

export function releaseAwake() {
  wanted = false;
  if (sentinel) {
    sentinel.release().catch(() => {});
    sentinel = null;
  }
}

// 다른 앱에 갔다 오면 화면 꺼짐 방지가 풀리므로 다시 건다.
document.addEventListener('visibilitychange', () => {
  if (wanted && document.visibilityState === 'visible' && !sentinel) keepAwake();
});
