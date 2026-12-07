// 실험 페이지 들어오기 전 확인 화면들: 폰이 아님 / 인앱 브라우저 / https 아님 / 실험 없음
import { h, toast, copyText } from './dom.js';
import { isIOS, isAndroid } from './device.js';
import { renderQR } from './qr.js';

export function notFoundScreen(root) {
  root.replaceChildren(h('main', { class: 'wrap notice-page' },
    h('div', { class: 'notice-card' },
      h('h1', null, '실험을 찾을 수 없어요'),
      h('p', null, '주소가 바르지 않아요. 실험 목록에서 다시 골라 주세요.'),
      h('a', { class: 'btn btn-primary', href: 'index.html' }, '실험 목록으로'))));
}

// 폰이 아닌 기기(PC, 태블릿, 크롬북)에서 열었을 때: 실험을 막고 이 페이지의 QR을 보여 준다.
export function phoneOnlyScreen(root, { label, url }) {
  const qrBox = h('div', { class: 'qr-box' });
  root.replaceChildren(h('main', { class: 'wrap notice-page' },
    h('div', { class: 'notice-card' },
      h('p', { class: 'eyebrow' }, label),
      h('h1', null, '폰으로 QR을 찍어 접속하세요'),
      h('p', { class: 'mt0' }, '이 실험은 스마트폰의 센서를 써요. 컴퓨터, 태블릿, 크롬북에서는 실험할 수 없어요.'),
      qrBox,
      h('p', { class: 'qr-url' }, url),
      h('p', { class: 'qr-tip' }, '폰 기본 카메라 앱으로 QR을 찍으세요'),
      h('p', { class: 'muted small' }, '폰인데 이 화면이 보이면: 브라우저 메뉴에서 "PC 버전으로 보기" 또는 "데스크톱 사이트"를 끄고 새로고침하세요.'),
      h('div', { class: 'row center' }, h('a', { class: 'btn', href: 'index.html' }, '실험 목록으로')))));
  renderQR(qrBox, url, { title: `${label} QR 코드` });
}

export function insecureScreen(root, url) {
  const https = url.replace(/^http:/, 'https:');
  root.replaceChildren(h('main', { class: 'wrap notice-page' },
    h('div', { class: 'notice-card' },
      h('h1', null, 'https 주소로 접속하세요'),
      h('p', null, '센서, 카메라, 마이크는 보안 연결(https) 주소에서만 동작해요.'),
      h('p', { class: 'qr-url' }, https),
      h('div', { class: 'row center' }, h('a', { class: 'btn btn-primary', href: https }, 'https 주소로 다시 열기')))));
}

function openOutsideHref(app, url) {
  if (app.key === 'kakao') return `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`;
  if (isAndroid) {
    const u = new URL(url);
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;end`;
  }
  return null;
}

function inAppSteps(app) {
  const where = isIOS ? '아래쪽이나 위쪽' : '오른쪽 위';
  switch (app.key) {
    case 'kakao':
      return [`화면 ${where}의 메뉴(⋯ 또는 ⋮)를 눌러요.`, `[${isIOS ? 'Safari' : '다른 브라우저'}로 열기]를 눌러요.`];
    case 'naver':
      return ['화면 아래쪽 메뉴(⋯)를 눌러요.', '[기본 브라우저로 열기]를 눌러요.'];
    case 'instagram':
    case 'facebook':
      return ['화면 오른쪽 위의 메뉴(⋯)를 눌러요.', `[${isIOS ? 'Safari' : '외부 브라우저'}에서 열기]를 눌러요.`];
    default:
      return ['화면의 메뉴(⋯ 또는 ⋮)에서 "브라우저로 열기"와 비슷한 메뉴를 찾아 눌러요.', '없으면 [주소 복사하기]를 누르고, Safari나 크롬 주소창에 붙여 넣어요.'];
  }
}

// 카카오톡, 네이버 앱 같은 인앱 브라우저: Safari/크롬으로 다시 여는 방법을 안내한다.
export function inAppScreen(root, { app, url }) {
  const KEY = 'sp-exp:inapp-continue';
  try { if (sessionStorage.getItem(KEY) === '1') return Promise.resolve(); } catch { /* 무시 */ }
  return new Promise((resolve) => {
    const outside = openOutsideHref(app, url);
    const browser = isIOS ? 'Safari' : '크롬';
    const browserRo = isIOS ? 'Safari로' : '크롬으로';
    root.replaceChildren(h('main', { class: 'wrap notice-page' },
      h('div', { class: 'notice-card' },
        h('p', { class: 'eyebrow' }, `${app.name} 안에서 열렸어요`),
        h('h1', null, `${browserRo} 다시 열어 주세요`),
        h('p', { class: 'mt0' }, `앱 안의 브라우저에서는 센서 권한이 제대로 동작하지 않을 수 있어요. ${isIOS ? '아이폰은 Safari' : '안드로이드는 크롬이나 삼성 인터넷'}으로 열면 잘 돼요.`),
        outside ? h('a', { class: 'btn btn-primary btn-lg btn-block', href: outside }, `${app.key === 'kakao' ? '다른 브라우저로' : browserRo} 열기`) : null,
        h('div', { class: 'section' },
          h('h2', null, outside ? '버튼이 안 되면' : '다시 여는 방법'),
          h('ol', null, inAppSteps(app).map((s) => h('li', null, s)))),
        h('div', { class: 'stack', style: { marginTop: '12px' } },
          h('button', {
            class: 'btn btn-block', type: 'button',
            onClick: async () => toast((await copyText(url)) ? `주소를 복사했어요. ${browser} 주소창에 붙여 넣으세요.` : '복사하지 못했어요', 3500),
          }, '주소 복사하기'),
          h('button', {
            class: 'btn btn-ghost btn-block', type: 'button',
            onClick: () => {
              try { sessionStorage.setItem(KEY, '1'); } catch { /* 무시 */ }
              resolve();
            },
          }, '그래도 이 앱에서 계속하기')))));
  });
}
