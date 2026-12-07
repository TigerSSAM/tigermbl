// 교사용 수업 안내 페이지(PC, 폰 모두에서 볼 수 있다)
import { h } from '../lib/dom.js';
import { EXPERIMENTS, getUnit, PERMISSIONS } from '../data/experiments.js';
import { STANDARDS, TEACHER, BEFORE, FLOW, PRIVACY, FAQ } from '../data/teacher.js';
import { BROWSERS } from '../data/checklist.js';
import { guideFor } from '../gate/help.js';
import { badges } from '../lib/ui.js';

const app = document.getElementById('app');

const card = (id, title, ...body) => h('section', { class: 'section doc-sec', id }, h('h2', null, title), ...body);
const list = (items, tag = 'ul') => h(tag, null, items.map((t) => h('li', null, t)));
const qa = (pairs) => h('dl', { class: 'qa' }, pairs.map(([q, a]) => [h('dt', null, q), h('dd', null, a)]));

function expSection(e) {
  const t = TEACHER[e.id];
  const u = getUnit(e.unit);
  return h('section', { class: 'section doc-sec doc-exp', id: `exp-${e.id}` },
    h('div', { class: 'doc-exp-head' },
      h('div', null,
        h('span', { class: 'card-no' }, `실험 ${e.id} · ${u.no}. ${u.name}`),
        h('h3', null, e.title)),
      h('a', { class: 'btn btn-sm no-print', href: `qr.html?id=${e.id}` }, 'QR 화면 열기')),
    badges(e.sensors),
    h('dl', { class: 'doc-kv' },
      h('dt', null, '성취기준'),
      h('dd', null, t.standards.map((c) => h('p', { class: 'std' }, h('b', null, c), ' ', STANDARDS[c]))),
      h('dt', null, '시간'), h('dd', null, t.time),
      h('dt', null, '장소'), h('dd', null, t.place),
      h('dt', null, '모둠'), h('dd', null, t.group),
      h('dt', null, '준비물'), h('dd', null, e.materials.join(', ')),
      h('dt', null, '권한'), h('dd', null, e.permissions.map((p) => PERMISSIONS[p] || p).join(', '))),
    h('h4', null, '지도 팁'), list(t.tips),
    h('h4', null, '예상 결과'), list(t.expect),
    h('h4', null, '안전'), list(e.safety),
    h('h4', null, '자주 생기는 문제'), qa(t.troubles));
}

function permissionSection() {
  const block = (kind, key, label) => {
    const g = guideFor(key, 'denied', kind);
    return h('div', { class: 'perm-block' },
      h('b', null, label),
      list(g.steps, 'ol'),
      g.notes.map((n) => h('p', { class: 'muted small' }, n)));
  };
  return card('perm', '권한을 다시 허용하는 방법',
    h('p', { class: 'muted small mt0' }, '학생 폰의 권한 허용 창에도 같은 안내가 자동으로 떠요. 메뉴 이름은 기종과 버전에 따라 조금 다를 수 있어서, [실제 폰 점검표]로 확인한 결과에 맞춰 고쳐 나가요.'),
    h('div', { class: 'perm-grid' }, BROWSERS.map((b) => h('div', { class: 'perm-col' },
      h('h3', null, b.name),
      block(b.key, 'motion', '동작 센서'),
      block(b.key, 'camera', '카메라(마이크도 같은 방법)')))));
}

const TOC = [
  ['before', '수업 전 준비'], ['flow', '수업 흐름'], ['exps', '실험별 안내'],
  ['perm', '권한 다시 허용'], ['privacy', '기록과 개인정보'], ['faq', '자주 묻는 문제'],
];

app.replaceChildren(
  h('main', { class: 'wrap doc' },
    h('header', { class: 'site-header' },
      h('div', null,
        h('p', { class: 'doc-kicker' }, '스마트폰으로 실험하자!'),
        h('h1', { class: 'site-title' }, '교사용 수업 안내'),
        h('p', { class: 'lead' }, '중학교 1학년 과학(2022 개정) · 실험 8개의 수업 운영 안내')),
      h('div', { class: 'row no-print' },
        h('a', { class: 'btn', href: 'index.html' }, '실험 목록'),
        h('a', { class: 'btn', href: 'checklist.html' }, '실제 폰 점검표'),
        h('button', { class: 'btn', type: 'button', onClick: () => window.print() }, '인쇄'))),
    h('nav', { class: 'toc no-print', 'aria-label': '차례' },
      TOC.map(([id, name]) => h('a', { href: `#${id}` }, name)),
      EXPERIMENTS.map((e) => h('a', { href: `#exp-${e.id}`, class: 'toc-exp' }, `실험 ${e.id}`))),
    card('before', '수업 전 준비', list(BEFORE)),
    card('flow', '수업 흐름(모든 실험 공통)',
      h('ol', { class: 'doc-flow' }, FLOW.map(([k, v]) => h('li', null, h('b', null, k), h('span', null, v))))),
    h('h2', { class: 'doc-part', id: 'exps' }, '실험별 안내'),
    EXPERIMENTS.map(expSection),
    permissionSection(),
    card('privacy', '기록과 개인정보', list(PRIVACY)),
    card('faq', '자주 묻는 문제', qa(FAQ)),
    h('footer', { class: 'site-foot' },
      h('p', null, '성취기준 원문: 2022 개정 과학과 교육과정(중학교 과학).'),
      h('p', null, '센서, 카메라, 마이크는 https 주소에서만 동작해요.'))));

// 주소에 #exp-3 처럼 붙여 열었을 때 그 자리로
if (location.hash) {
  const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (el) requestAnimationFrame(() => el.scrollIntoView());
}
