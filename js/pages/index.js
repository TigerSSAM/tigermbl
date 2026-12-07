// 첫 화면: 단원별 실험 목록
import { h, svg } from '../lib/dom.js';
import { EXPERIMENTS, UNITS } from '../data/experiments.js';
import { badges } from '../lib/ui.js';
import { ICONS } from '../lib/icons.js';

const app = document.getElementById('app');

function card(e) {
  return h('a', { class: 'card', href: `qr.html?id=${e.id}` },
    h('span', { class: 'card-no' }, `실험 ${e.id}`),
    h('h3', { class: 'card-title' }, e.title),
    badges(e.sensors));
}

app.replaceChildren(
  h('main', { class: 'wrap' },
    h('header', { class: 'site-header' },
      h('div', null,
        h('h1', { class: 'site-title' }, '스마트폰으로 실험하자!'),
        h('p', { class: 'lead' }, '중학교 1학년 과학 · 내 스마트폰 센서로 하는 실험')),
      h('a', { class: 'btn', href: 'qr.html?id=check' }, svg(ICONS.gauge), '센서 점검')),
    h('ol', { class: 'flow', 'aria-label': '실험하는 순서' },
      h('li', null, '실험 고르기'),
      h('li', null, 'QR 찍기'),
      h('li', null, '폰에서 권한 허용'),
      h('li', null, '실험하기')),
    UNITS.map((u) => {
      const list = EXPERIMENTS.filter((e) => e.unit === u.no);
      if (!list.length) return null;
      return h('section', { class: 'unit' },
        h('h2', { class: 'unit-head' }, h('span', { class: 'unit-no' }, u.no), u.name),
        h('div', { class: 'cards' }, list.map(card)));
    }),
    h('footer', { class: 'site-foot' },
      h('nav', { class: 'row teacher-links', 'aria-label': '선생님용' },
        h('span', null, '선생님용'),
        h('a', { class: 'btn btn-sm', href: 'teacher.html' }, '수업 안내'),
        h('a', { class: 'btn btn-sm', href: 'checklist.html' }, '실제 폰 점검표')),
      h('p', null, '이름, 소리, 사진은 어디에도 보내지 않아요. 측정 기록은 각자의 폰에만 저장돼요.'),
      h('p', null, '센서, 카메라, 마이크는 https 주소에서만 동작해요.'))));
