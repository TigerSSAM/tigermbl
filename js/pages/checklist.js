// 실제 폰 점검표: 아이폰 Safari, 갤럭시 크롬, 삼성 인터넷에서 하나씩 점검하고 결과를 이 기기에 저장한다.
// 결과는 서버로 보내지 않는다. [결과 복사], [CSV 내려받기], [인쇄]로 모은다.
import { h, toast, modal, copyText } from '../lib/dom.js';
import { getJSON, setJSON } from '../lib/storage.js';
import { browserKind, BROWSER_NAMES, isPhone } from '../lib/device.js';
import { toCSV, download } from '../lib/csv.js';
import { BROWSERS, MARKS, GROUPS, ALL_ITEMS } from '../data/checklist.js';
import { guideFor } from '../gate/help.js';
import { segmented } from '../experiments/kit.js';

const KEY = 'checklist';
const app = document.getElementById('app');
const here = browserKind();
const hereKnown = BROWSERS.some((b) => b.key === here);
const MARK = Object.fromEntries(MARKS.map((m) => [m.v, m]));

const state = load();
let cur = hereKnown ? here : (state.last && BROWSERS.some((b) => b.key === state.last) ? state.last : BROWSERS[0].key);

function load() {
  const s = getJSON(KEY, null);
  const out = { info: {}, marks: {}, last: null, ...(s && typeof s === 'object' ? s : {}) };
  for (const b of BROWSERS) {
    out.info[b.key] = { model: '', os: '', browser: '', date: '', ...(out.info[b.key] || {}) };
    out.marks[b.key] = { ...(out.marks[b.key] || {}) };
  }
  return out;
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!setJSON(KEY, state)) toast('저장하지 못했어요(저장 공간 부족)');
  }, 250);
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const bname = (k) => BROWSERS.find((b) => b.key === k).name;
const markOf = (k, id) => state.marks[k][id] || {};

// 지금 이 폰의 OS·브라우저 버전(사용자 에이전트에서 읽기)
function uaInfo() {
  const ua = navigator.userAgent;
  let os = '';
  let br = '';
  const ios = ua.match(/OS (\d+)[_.](\d+)(?:[_.](\d+))? like Mac OS X/);
  const and = ua.match(/Android (\d+(?:\.\d+)?)/);
  if (ios) os = `iOS ${ios[1]}.${ios[2]}${ios[3] ? `.${ios[3]}` : ''}`;
  else if (and) os = `Android ${and[1]}`;
  const sam = ua.match(/SamsungBrowser\/([\d.]+)/);
  const chr = ua.match(/Chrome\/([\d.]+)/);
  const saf = ua.match(/Version\/([\d.]+).*Safari/);
  if (sam) br = `삼성 인터넷 ${sam[1]}`;
  else if (chr) br = `Chrome ${chr[1].split('.')[0]}`;
  else if (saf) br = `Safari ${saf[1]}`;
  return { os, browser: br };
}

function counts(k) {
  const c = { ok: 0, part: 0, fail: 0, na: 0, done: 0 };
  for (const it of ALL_ITEMS) {
    const s = markOf(k, it.id).s;
    if (s) { c[s]++; c.done++; }
  }
  return c;
}

// ---------- 화면 ----------
const els = {};

function header() {
  return h('header', { class: 'site-header' },
    h('div', null,
      h('p', { class: 'doc-kicker' }, '스마트폰으로 실험하자! · 교사용'),
      h('h1', { class: 'site-title' }, '실제 폰 점검표'),
      h('p', { class: 'lead' }, '아이폰 Safari, 갤럭시 크롬, 삼성 인터넷에서 수업 전에 확인해요.')),
    h('div', { class: 'row no-print' },
      h('a', { class: 'btn', href: 'index.html' }, '실험 목록'),
      h('a', { class: 'btn', href: 'teacher.html' }, '교사용 수업 안내')));
}

function intro() {
  return h('div', { class: 'no-print' },
    h('div', { class: 'banner banner-info' },
      h('strong', null, '점검 결과는 이 기기에만 저장돼요. '),
      '여러 폰에서 점검했다면 폰마다 [결과 복사]로 모으거나, 컴퓨터에서 이 페이지를 열어 함께 기록하세요.'),
    h('p', { class: 'muted small' },
      `지금 이 기기: ${BROWSER_NAMES[here] || here}${hereKnown ? ' (아래에서 자동으로 골랐어요)' : ''}. `,
      '점검할 때는 그 폰으로 이 페이지를 열고, 각 실험은 [열기] 버튼으로 연 뒤 뒤로 가기로 돌아오면 돼요.'),
    h('div', { class: 'legend-row' }, MARKS.map((m) => h('span', null, h('b', null, m.sym), ` ${m.long || m.name}`)), h('span', null, '같은 표시를 다시 누르면 지워져요')));
}

function infoCard() {
  const k = cur;
  const inf = state.info[k];
  const field = (key, label, ph) => {
    const id = `info-${key}`;
    return h('div', { class: 'field' },
      h('label', { for: id }, label),
      h('input', {
        class: 'input', id, type: 'text', maxlength: '40', autocomplete: 'off', placeholder: ph, value: inf[key] || '',
        onInput: (e) => { inf[key] = e.target.value; save(); renderMatrix(); },
      }));
  };
  const canFill = k === here;
  return h('section', { class: 'section no-print' },
    h('h2', null, `${bname(k)} 기기 정보`),
    h('div', { class: 'info-grid' },
      field('model', '기종', k === 'ios-safari' ? '예) 아이폰 13' : '예) 갤럭시 S23'),
      field('os', 'OS 버전', k === 'ios-safari' ? '예) iOS 17.5' : '예) Android 14'),
      field('browser', '브라우저 버전', k === 'samsung' ? '예) 삼성 인터넷 26' : k === 'ios-safari' ? '예) Safari 17.5' : '예) Chrome 131'),
      field('date', '점검한 날', '예) 2026-12-07')),
    h('div', { class: 'row', style: { marginTop: '10px' } },
      h('button', {
        class: 'btn btn-sm', type: 'button', disabled: !canFill,
        onClick: () => {
          const u = uaInfo();
          if (u.os) inf.os = u.os;
          if (u.browser) inf.browser = u.browser;
          if (!inf.date) inf.date = today();
          save();
          render();
          toast('이 폰의 OS와 브라우저 버전을 넣었어요. 기종은 직접 적어 주세요.');
        },
      }, '이 폰 정보로 채우기'),
      canFill ? null : h('span', { class: 'muted small' }, `${bname(k)}로 이 페이지를 열면 자동으로 채울 수 있어요.`)));
}

function openLink(open) {
  if (!open) return null;
  if (open.page === 'check') return h('a', { class: 'btn btn-sm', href: isPhone ? 'check.html' : 'qr.html?id=check' }, isPhone ? '센서 점검 열기' : 'QR 열기');
  return h('a', { class: 'btn btn-sm', href: isPhone ? `exp.html?id=${open.exp}` : `qr.html?id=${open.exp}` }, isPhone ? `실험 ${open.exp} 열기` : 'QR 열기');
}

function guideBox(key) {
  const g = guideFor(key, 'denied', cur);
  return h('details', { class: 'guide-box' },
    h('summary', null, '지금 앱의 안내 문구 보기'),
    h('p', null, h('b', null, g.title)),
    h('ol', null, g.steps.map((s) => h('li', null, s))),
    g.notes.map((n) => h('p', { class: 'muted small' }, n)));
}

function itemRow(it) {
  const k = cur;
  const m = markOf(k, it.id);
  const memo = h('input', {
    class: 'input memo', type: 'text', maxlength: '200', placeholder: '메모(다르게 동작한 점, 실제 메뉴 이름 등)', value: m.m || '',
    'aria-label': `${it.text} 메모`,
    onInput: (e) => {
      const cur2 = { ...markOf(k, it.id), m: e.target.value };
      if (!cur2.s && !cur2.m) delete state.marks[k][it.id]; else state.marks[k][it.id] = cur2;
      save();
      renderMatrix();
    },
  });
  const memoWrap = h('div', { class: 'memo-wrap', hidden: !(m.m || m.s === 'part' || m.s === 'fail') }, memo);
  const btns = MARKS.map((mk) => h('button', {
    type: 'button', class: `mark-btn mark-${mk.v}`, 'aria-pressed': String(m.s === mk.v), title: mk.name,
    onClick: () => {
      const now = markOf(k, it.id);
      const s = now.s === mk.v ? null : mk.v;
      const next = { ...now, s };
      if (!next.s) delete next.s;
      if (!next.s && !next.m) delete state.marks[k][it.id]; else state.marks[k][it.id] = next;
      if (!state.info[k].date) state.info[k].date = today();
      btns.forEach((b, i) => b.setAttribute('aria-pressed', String(MARKS[i].v === s)));
      if (s === 'part' || s === 'fail') { memoWrap.hidden = false; }
      row.dataset.s = s || '';
      save();
      renderProgress();
      renderMatrix();
    },
  }, h('b', null, mk.sym), ` ${mk.name}`));
  const row = h('li', { class: 'ck-item', 'data-s': m.s || '' },
    h('div', { class: 'ck-text' },
      h('span', null, it.text),
      it.how ? h('small', null, it.how) : null,
      it.guide ? guideBox(it.guide) : null),
    h('div', { class: 'ck-marks' }, btns,
      h('button', { type: 'button', class: 'mark-btn memo-btn', title: '메모', onClick: () => { memoWrap.hidden = false; memo.focus(); } }, '메모')),
    memoWrap);
  return row;
}

function groupsView() {
  return h('div', { class: 'no-print' }, GROUPS.map((g) => h('section', { class: 'section ck-group' },
    h('div', { class: 'ck-head' }, h('h2', null, g.title), openLink(g.open)),
    h('ol', { class: 'ck-list' }, g.items.map(itemRow)))));
}

function renderProgress() {
  const c = counts(cur);
  els.progress.replaceChildren(
    h('b', null, `${bname(cur)}: ${ALL_ITEMS.length}개 중 ${c.done}개 점검`),
    h('span', null, `○ ${c.ok} · △ ${c.part} · × ${c.fail} · – ${c.na}`));
}

// 한눈에 보기(인쇄용): 항목 × 브라우저
function renderMatrix() {
  if (!els.matrix) return;
  const cell = (k, it) => {
    const m = markOf(k, it.id);
    return h('td', { class: `mx-cell${m.s ? ` mx-${m.s}` : ''}` },
      h('span', { class: 'mx-sym' }, m.s ? MARK[m.s].sym : ''),
      m.m ? h('small', null, m.m) : null);
  };
  const infoRow = (label, key) => h('tr', { class: 'mx-info' }, h('th', { scope: 'row' }, label), BROWSERS.map((b) => h('td', null, state.info[b.key][key] || '')));
  els.matrix.replaceChildren(
    h('table', { class: 'data mx' },
      h('thead', null, h('tr', null, h('th', null, '점검 항목'), BROWSERS.map((b) => h('th', null, b.name)))),
      h('tbody', null,
        infoRow('기종', 'model'), infoRow('OS 버전', 'os'), infoRow('브라우저 버전', 'browser'), infoRow('점검한 날', 'date'),
        GROUPS.map((g) => [
          h('tr', { class: 'mx-group' }, h('th', { colspan: String(BROWSERS.length + 1), scope: 'colgroup' }, g.title)),
          g.items.map((it) => h('tr', null, h('th', { scope: 'row' }, it.text), BROWSERS.map((b) => cell(b.key, it)))),
        ]))));
}

// ---------- 내보내기 ----------
function summaryText() {
  const lines = [`[실제 폰 점검표] ${today()}`];
  for (const b of BROWSERS) {
    const c = counts(b.key);
    const inf = state.info[b.key];
    if (!c.done && !inf.model) continue;
    lines.push('', `■ ${b.name}${[inf.model, inf.os, inf.browser].filter(Boolean).length ? ` (${[inf.model, inf.os, inf.browser].filter(Boolean).join(', ')})` : ''}${inf.date ? ` ${inf.date}` : ''}`);
    lines.push(`  ${ALL_ITEMS.length}개 중 ${c.done}개 점검: ○ ${c.ok}, △ ${c.part}, × ${c.fail}, – ${c.na}`);
    for (const it of ALL_ITEMS) {
      const m = markOf(b.key, it.id);
      if (m.s === 'part' || m.s === 'fail' || m.m) {
        lines.push(`  ${m.s ? MARK[m.s].sym : '·'} [${it.group.title}] ${it.text}${m.m ? ` → ${m.m}` : ''}`);
      }
    }
  }
  if (lines.length === 1) lines.push('', '아직 점검한 항목이 없어요.');
  return lines.join('\n');
}

function csvRows() {
  const head = ['구분', '점검 항목'];
  for (const b of BROWSERS) head.push(b.name, `${b.name} 메모`);
  const rows = [head];
  for (const [label, key] of [['기종', 'model'], ['OS 버전', 'os'], ['브라우저 버전', 'browser'], ['점검한 날', 'date']]) {
    const r = ['기기 정보', label];
    for (const b of BROWSERS) r.push(state.info[b.key][key] || '', '');
    rows.push(r);
  }
  for (const it of ALL_ITEMS) {
    const r = [it.group.title, it.text];
    for (const b of BROWSERS) {
      const m = markOf(b.key, it.id);
      r.push(m.s ? `${MARK[m.s].sym} ${MARK[m.s].name}` : '', m.m || '');
    }
    rows.push(r);
  }
  return rows;
}

function actions() {
  return h('section', { class: 'section no-print' },
    h('h2', null, '결과 모으기'),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary', type: 'button', onClick: async () => toast((await copyText(summaryText())) ? '점검 결과를 복사했어요' : '복사하지 못했어요') }, '결과 복사'),
      h('button', { class: 'btn', type: 'button', onClick: () => download(`실제폰점검표_${today()}.csv`, toCSV(csvRows())) }, 'CSV 내려받기'),
      h('button', { class: 'btn', type: 'button', onClick: () => window.print() }, '인쇄')),
    h('p', { class: 'muted small' }, '[결과 복사]는 △, ×, 메모가 있는 항목만 모아 글로 복사해요. 메신저나 문서에 붙여 넣어 모으세요.'),
    h('div', { class: 'row', style: { marginTop: '12px' } },
      h('button', {
        class: 'btn btn-sm', type: 'button',
        onClick: async () => {
          if (!await modal({ title: `${bname(cur)} 점검을 지울까요?`, message: '이 브라우저 칸의 표시와 메모, 기기 정보가 지워져요. 되돌릴 수 없어요.', ok: '지우기', cancel: '취소', tone: 'danger' })) return;
          state.marks[cur] = {};
          state.info[cur] = { model: '', os: '', browser: '', date: '' };
          save();
          render();
        },
      }, `${bname(cur)} 칸 지우기`),
      h('button', {
        class: 'btn btn-sm', type: 'button',
        onClick: async () => {
          if (!await modal({ title: '점검표를 모두 지울까요?', message: '세 브라우저의 표시, 메모, 기기 정보가 모두 지워져요. 되돌릴 수 없어요.', ok: '모두 지우기', cancel: '취소', tone: 'danger' })) return;
          for (const b of BROWSERS) { state.marks[b.key] = {}; state.info[b.key] = { model: '', os: '', browser: '', date: '' }; }
          save();
          render();
        },
      }, '모두 지우기')));
}

function render() {
  const y = window.scrollY;
  els.progress = h('p', { class: 'ck-progress', 'aria-live': 'polite' });
  els.matrix = h('div', { class: 'table-wrap mx-wrap' });
  const pick = segmented(BROWSERS.map((b) => ({ value: b.key, label: b.name })), cur, (v) => {
    cur = v;
    state.last = v;
    save();
    render();
  }, { label: '점검할 브라우저' });
  app.replaceChildren(h('main', { class: 'wrap doc' },
    header(),
    intro(),
    h('div', { class: 'ck-sticky no-print' }, pick, els.progress),
    infoCard(),
    groupsView(),
    actions(),
    h('section', { class: 'section mx-sec' },
      h('h2', null, '한눈에 보기'),
      h('p', { class: 'muted small mt0 no-print' }, '세 브라우저의 점검 결과를 한 표로 보여 줘요. [인쇄]하면 이 표만 인쇄돼요.'),
      h('p', { class: 'print-only' }, `스마트폰으로 실험하자! · 실제 폰 점검표 · 인쇄한 날 ${today()}`),
      els.matrix)));
  renderProgress();
  renderMatrix();
  window.scrollTo(0, y);
}

render();
