// QR 화면: 고른 실험의 QR 코드를 크게 보여 준다.
import { h, svg, params, toast, copyText } from '../lib/dom.js';
import { getExperiment, getUnit, CHECK_PAGE } from '../data/experiments.js';
import { isPhone, isSecure, isLocalHost, pageUrl } from '../lib/device.js';
import { renderQR } from '../lib/qr.js';
import { badges, permissionNames } from '../lib/ui.js';
import { ICONS } from '../lib/icons.js';

const app = document.getElementById('app');
const id = params().get('id');
const isCheck = id === 'check';
const exp = isCheck ? CHECK_PAGE : getExperiment(id);

if (!exp) {
  app.replaceChildren(h('main', { class: 'wrap notice-page' },
    h('div', { class: 'notice-card' },
      h('h1', null, '실험을 찾을 수 없어요'),
      h('p', null, '목록에서 실험을 다시 골라 주세요.'),
      h('a', { class: 'btn btn-primary', href: 'index.html' }, '목록으로'))));
} else {
  render();
}

function addressWarning() {
  if (isLocalHost()) {
    return h('div', { class: 'banner banner-warn' },
      h('strong', null, '이 QR은 이 컴퓨터 안에서만 열려요. '),
      '폰으로 시험하려면 GitHub Pages(https://…) 주소로 이 화면을 여세요.');
  }
  if (!isSecure || location.protocol !== 'https:') {
    return h('div', { class: 'banner banner-danger' },
      h('strong', null, 'https 주소가 아니에요. '),
      '센서, 카메라, 마이크는 https 주소에서만 동작해요. 주소가 https://로 시작하는지 확인하세요.');
  }
  return null;
}

function showFull(target, label) {
  const holder = h('div', { class: 'qr-holder' });
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const el = h('div', {
    class: 'qr-full', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'QR 크게 보기', onClick: () => close(),
  }, h('h2', null, label), holder, h('p', null, '화면을 누르면 닫혀요'));
  function close() {
    el.remove();
    document.removeEventListener('keydown', onKey);
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }
  document.body.append(el);
  document.addEventListener('keydown', onKey);
  renderQR(holder, target, { title: `${label} QR 코드` });
  if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
}

function render() {
  const target = isCheck ? pageUrl('check.html') : pageUrl('exp.html', { id: exp.id });
  const unit = isCheck ? null : getUnit(exp.unit);
  const label = isCheck ? '센서 점검' : `실험 ${exp.id}. ${exp.title}`;
  document.title = `${label} - 스마트폰으로 실험하자!`;
  const qrBox = h('div', { class: 'qr-box' });

  app.replaceChildren(h('main', { class: 'wrap qr-page' },
    h('div', { class: 'row' }, h('a', { class: 'btn btn-sm btn-ghost', href: 'index.html' }, '← 목록으로')),
    h('p', { class: 'eyebrow' }, isCheck ? '수업 전 점검' : `실험 ${exp.id} · ${unit.no}. ${unit.name}`),
    h('h1', { class: 'page-title' }, isCheck ? '센서 점검' : exp.title),
    badges(exp.sensors),
    addressWarning(),
    qrBox,
    h('p', { class: 'qr-url' }, target),
    h('p', { class: 'qr-tip' }, '폰 기본 카메라 앱으로 QR을 찍으세요'),
    h('div', { class: 'qr-actions' },
      isPhone ? h('a', { class: 'btn btn-primary btn-lg wide', href: target }, '이 폰에서 바로 시작') : null,
      h('button', { class: 'btn', type: 'button', onClick: () => showFull(target, label) }, svg(ICONS.qr), 'QR 크게 보기'),
      h('button', {
        class: 'btn', type: 'button',
        onClick: async () => toast((await copyText(target)) ? '주소를 복사했어요' : '복사하지 못했어요'),
      }, '주소 복사')),
    h('section', { class: 'section' },
      h('h2', null, '준비물'),
      h('p', { class: 'mt0' }, exp.materialsShort),
      h('h2', null, '폰에서 허용할 권한'),
      h('p', { class: 'mt0' }, permissionNames(exp.permissions))),
    h('div', { class: 'row center', style: { marginTop: '20px' } },
      h('a', { class: 'btn', href: 'index.html' }, '목록으로'))));

  renderQR(qrBox, target, { title: `${label} QR 코드` });
}
