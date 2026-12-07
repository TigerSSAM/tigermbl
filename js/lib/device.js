// 기기, 브라우저, 인앱 브라우저 판별

const ua = navigator.userAgent || '';
const uaData = navigator.userAgentData;

export const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/i.test(ua);
export const isSamsung = /SamsungBrowser/i.test(ua);

function shortSide() {
  return Math.min(screen.width || 0, screen.height || 0);
}

function coarsePointer() {
  try { return matchMedia('(pointer: coarse)').matches; } catch { return false; }
}

// 폰인지 판별한다. 태블릿, PC, 크롬북은 폰이 아니다.
// 폰에서 "PC 버전 보기(데스크톱 사이트)"를 켠 경우도 화면 크기와 터치로 폰으로 본다.
export const isPhone = (() => {
  if (/iPhone|iPod/i.test(ua)) return true;
  if (isAndroid && /Mobile/i.test(ua)) return true;
  if (uaData && uaData.mobile === true) return true;
  if (/Windows Phone|IEMobile|BlackBerry|webOS/i.test(ua)) return true;
  const s = shortSide();
  if (navigator.maxTouchPoints > 0 && coarsePointer() && s > 0 && s < 600) return true;
  return false;
})();

export function browserKind() {
  if (isIOS) {
    if (/CriOS|FxiOS|EdgiOS|Whale|NAVER|KAKAOTALK|DaumApps|SamsungBrowser/i.test(ua) || !/Safari\//.test(ua)) return 'ios-other';
    return 'ios-safari';
  }
  if (isAndroid) {
    if (isSamsung) return 'samsung';
    if (/Chrome\/\d+/.test(ua) && !/; wv\)|EdgA|OPR|Whale|NAVER|KAKAOTALK|Firefox|DaumApps/i.test(ua)) return 'android-chrome';
    return 'android-other';
  }
  return 'desktop';
}

export const BROWSER_NAMES = {
  'ios-safari': '아이폰 Safari',
  'ios-other': '아이폰 (Safari가 아닌 브라우저)',
  'android-chrome': '안드로이드 크롬',
  samsung: '삼성 인터넷',
  'android-other': '안드로이드 (다른 브라우저)',
  desktop: '컴퓨터 브라우저',
};

// 카카오톡, 네이버 앱처럼 앱 안에서 열린 브라우저인지
export function detectInApp() {
  const list = [
    [/KAKAOTALK/i, '카카오톡', 'kakao'],
    [/NAVER\(inapp/i, '네이버 앱', 'naver'],
    [/DaumApps/i, '다음 앱', 'daum'],
    [/Instagram/i, '인스타그램', 'instagram'],
    [/FBAN|FBAV|FB_IAB/i, '페이스북', 'facebook'],
    [/\bLine\//i, '라인', 'line'],
    [/BAND\//i, '밴드', 'band'],
    [/everytimeApp/i, '에브리타임', 'everytime'],
  ];
  for (const [re, name, key] of list) if (re.test(ua)) return { name, key };
  if (isAndroid && /; wv\)/.test(ua)) return { name: '앱', key: 'webview' };
  if (isIOS && !/Safari\//.test(ua)) return { name: '앱', key: 'webview' };
  return null;
}

export function isLocalHost() {
  const hn = location.hostname;
  return hn === 'localhost' || hn === '127.0.0.1' || hn === '[::1]' || hn.endsWith('.localhost');
}

export const isSecure = window.isSecureContext === true;

export function pageUrl(path, query = {}) {
  const u = new URL(path, location.href);
  u.search = new URLSearchParams(query).toString();
  u.hash = '';
  return u.href;
}
