// QR 코드는 브라우저 안에서 만든다(외부 QR 생성 API 호출 없음).
// 라이브러리: qrcode-generator (jsdelivr)
import { h } from './dom.js';

const LIB_URL = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
let loading = null;

function loadLib() {
  if (typeof window.qrcode === 'function') return Promise.resolve(window.qrcode);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = LIB_URL;
      s.async = true;
      s.onload = () => (typeof window.qrcode === 'function' ? resolve(window.qrcode) : reject(new Error('qrcode 없음')));
      s.onerror = () => reject(new Error('QR 라이브러리를 불러오지 못함'));
      document.head.append(s);
    }).catch((e) => { loading = null; throw e; });
  }
  return loading;
}

function buildSvg(qr, title) {
  const n = qr.getModuleCount();
  const m = 4; // 둘레 여백(모듈 4칸)
  const size = n + m * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.isDark(r, c)) { c++; continue; }
      let len = 1;
      while (c + len < n && qr.isDark(r, c + len)) len++;
      d += `M${c + m} ${r + m}h${len}v1h-${len}z`;
      c += len;
    }
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svgEl = document.createElementNS(ns, 'svg');
  svgEl.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svgEl.setAttribute('shape-rendering', 'crispEdges');
  svgEl.setAttribute('role', 'img');
  svgEl.setAttribute('aria-label', title || 'QR 코드');
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', size);
  bg.setAttribute('height', size);
  bg.setAttribute('fill', '#fff');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#000');
  svgEl.append(bg, path);
  return svgEl;
}

export async function renderQR(container, text, { title } = {}) {
  container.replaceChildren(h('p', { class: 'qr-loading' }, 'QR 코드를 만드는 중…'));
  try {
    const qrcode = await loadLib();
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    container.replaceChildren(buildSvg(qr, title));
    return true;
  } catch (e) {
    console.warn(e);
    container.replaceChildren(h('p', { class: 'qr-fail' },
      'QR 코드를 만들지 못했어요. 인터넷 연결을 확인하거나, 아래 주소를 폰 브라우저에 직접 입력하세요.'));
    return false;
  }
}
