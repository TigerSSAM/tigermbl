// 측정 기록: 목록, 결과(자동 계산값 표 + 겹쳐 보기 그래프), 자세히 보기, CSV
//
// 기록 형식(모든 실험 공통)
// {
//   id, expId, createdAt, group, label,
//   columns: [{ key: 't', name: '시간', unit: '초' }, { key: 'a', name: '가속도 크기', unit: 'm/s²' }, ...],
//   data: { t: [...], a: [...], label?: [...] },   // 열별 배열. label 배열이 있으면 행마다 라벨
//   summary: [{ name, value, unit, digits }],
//   meta: { ... }
// }
import { h, append, fmt, formatDateTime, stamp } from '../lib/dom.js';
import { Chart, PALETTE, joinSeries } from '../lib/chart.js';
import { toCSV, safeName } from '../lib/csv.js';

export function round(arr, digits = 4) {
  const f = 10 ** digits;
  return arr.map((v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * f) / f));
}

export function colorOf(recs, id) {
  const i = recs.findIndex((r) => r.id === id);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}

export function recordNo(recs, rec) {
  return recs.findIndex((r) => r.id === rec.id) + 1;
}

export function recordTitle(rec, recs) {
  const n = recs ? recordNo(recs, rec) : 0;
  return `${n ? `#${n} ` : ''}${rec.label || '라벨 없음'}`;
}

function rowCount(rec) {
  const first = rec.columns && rec.columns[0];
  const arr = first && rec.data ? rec.data[first.key] : null;
  return Array.isArray(arr) ? arr.length : 0;
}

export function duration(rec) {
  const t = rec.data && rec.data.t;
  return Array.isArray(t) && t.length > 1 ? t[t.length - 1] - t[0] : 0;
}

export const colHeader = (c) => (c.unit ? `${c.name}(${c.unit})` : c.name);

function section(title, ...body) {
  return h('div', { class: 'section' }, h('h2', null, title), ...body);
}

// ---- 기록 목록 ----
export function renderRecordList(el, recs, { selected, onToggle, onView, onCsv, onDelete }) {
  if (!recs.length) {
    el.replaceChildren(h('p', { class: 'empty' }, '아직 측정 기록이 없어요.'));
    return;
  }
  el.replaceChildren(h('ul', { class: 'rec-list' }, recs.slice().reverse().map((rec) => {
    const id = `rc-${rec.id}`;
    const meta = [formatDateTime(rec.createdAt), rec.group || null, `${fmt(duration(rec), 1)}초`, `${rowCount(rec)}개 값`]
      .filter(Boolean).join(' · ');
    return h('li', { class: 'rec' },
      h('input', { type: 'checkbox', id, checked: selected.has(rec.id), onChange: (e) => onToggle(rec.id, e.target.checked) }),
      h('label', { for: id },
        h('div', { class: 'rec-title' }, h('span', { class: 'swatch', style: { background: colorOf(recs, rec.id) } }), recordTitle(rec, recs)),
        h('div', { class: 'rec-meta' }, meta)),
      h('div', { class: 'rec-actions' },
        h('button', { class: 'btn btn-sm', type: 'button', onClick: () => onView(rec) }, '다시 보기'),
        h('button', { class: 'btn btn-sm', type: 'button', onClick: () => onCsv(rec) }, 'CSV'),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onClick: () => onDelete(rec) }, '삭제')));
  })));
}

// ---- 결과 탭 기본 화면(실험 전용 결과 화면이 없을 때) ----
export function renderGenericResult(el, sel, recs) {
  if (!recs.length) {
    el.append(section('결과', h('p', { class: 'empty' }, '아직 측정 기록이 없어요. [측정] 탭에서 측정해 보세요.')));
    return () => {};
  }
  if (!sel.length) {
    el.append(section('결과', h('p', { class: 'empty' }, '아래 측정 기록에서 볼 기록을 체크해 주세요.')));
    return () => {};
  }
  // 자동 계산값 표
  const names = [];
  for (const r of sel) for (const s of r.summary || []) if (!names.some((n) => n.name === s.name)) names.push(s);
  const table = h('table', { class: 'data' },
    h('thead', null, h('tr', null,
      h('th', null, '기록'), h('th', null, '모둠/이름'),
      names.map((n) => h('th', { class: 'num' }, n.unit ? `${n.name}(${n.unit})` : n.name)))),
    h('tbody', null, sel.map((r) => h('tr', null,
      h('td', null, h('span', { class: 'swatch', style: { background: colorOf(recs, r.id) } }), recordTitle(r, recs)),
      h('td', null, r.group || '–'),
      names.map((n) => {
        const s = (r.summary || []).find((x) => x.name === n.name);
        return h('td', { class: 'num' }, s ? fmt(s.value, s.digits ?? 2) : '–');
      })))));
  el.append(section('자동 계산값', h('div', { class: 'table-wrap' }, table)));

  // 겹쳐 보기 그래프(첫 번째 측정값 열)
  const col = sel[0].columns && sel[0].columns[1];
  if (!col) return () => {};
  const chartEl = h('div');
  el.append(section(`겹쳐 보기: ${col.name}`, h('p', { class: 'muted small mt0' }, '측정을 시작한 때를 0초로 맞춰 겹쳐 그렸어요.'), chartEl));
  const usable = sel.filter((r) => r.data && Array.isArray(r.data.t) && Array.isArray(r.data[col.key]));
  const chart = new Chart(chartEl, {
    series: usable.map((r) => ({ label: recordTitle(r, recs), color: colorOf(recs, r.id) })),
    yLabel: colHeader(col),
    legend: true,
    minSpan: 1,
  });
  chart.setData(joinSeries(usable.map((r) => ({ x: r.data.t, y: r.data[col.key] }))));
  return () => chart.destroy();
}

// ---- 기록 자세히 보기 ----
export function renderRecordDetail(rec, recs, { regions = null, hlines = null, columns = null } = {}) {
  const charts = [];
  const body = h('div');
  const n = rowCount(rec);
  body.append(h('p', { class: 'muted mt0' },
    [formatDateTime(rec.createdAt), rec.group ? `모둠/이름: ${rec.group}` : null, `${n}개 값`].filter(Boolean).join(' · ')));
  if (rec.summary && rec.summary.length) {
    body.append(h('dl', { class: 'kv section' },
      rec.summary.map((s) => [h('dt', null, s.name), h('dd', null, `${fmt(s.value, s.digits ?? 2)} ${s.unit || ''}`)])));
  }
  const valueCols = (columns || (rec.columns || []).slice(1)).filter((c) => Array.isArray(rec.data[c.key]));
  if (valueCols.length && Array.isArray(rec.data.t)) {
    const chartEl = h('div');
    body.append(chartEl);
    const chart = new Chart(chartEl, {
      series: valueCols.map((c, i) => ({ label: c.name, color: PALETTE[i % PALETTE.length] })),
      yLabel: valueCols.length === 1 ? colHeader(valueCols[0]) : '',
      minSpan: 1,
      regions,
      hlines,
    });
    chart.setData([rec.data.t, ...valueCols.map((c) => rec.data[c.key])]);
    charts.push(chart);
  }
  const LIMIT = 300;
  const cols = rec.columns || [];
  const rows = [];
  for (let i = 0; i < Math.min(n, LIMIT); i++) {
    rows.push(h('tr', null, cols.map((c) => h('td', { class: 'num' }, fmtCell(rec.data[c.key] ? rec.data[c.key][i] : null))),
      h('td', null, rec.data.label ? (rec.data.label[i] ?? '') : (rec.label || ''))));
  }
  append(body, [
    h('h3', null, '측정값 표'),
    n > LIMIT ? h('p', { class: 'muted small mt0' }, `전체 ${n}행 중 처음 ${LIMIT}행만 보여요. 전체는 CSV로 내려받으세요.`) : null,
    h('div', { class: 'table-wrap', style: { maxHeight: '50vh' } },
      h('table', { class: 'data' },
        h('thead', null, h('tr', null, cols.map((c) => h('th', { class: 'num' }, colHeader(c))), h('th', null, '라벨'))),
        h('tbody', null, rows))),
  ]);
  return { body, cleanup: () => charts.forEach((c) => c.destroy()) };
}

function fmtCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(Math.round(v * 10000) / 10000);
  return String(v);
}

// ---- CSV ----
export function recordToCSV(rec) {
  const cols = rec.columns || [];
  const rows = [[...cols.map(colHeader), '라벨']];
  const n = rowCount(rec);
  for (let i = 0; i < n; i++) {
    const lab = rec.data.label ? (rec.data.label[i] ?? '') : (rec.label || '');
    rows.push([...cols.map((c) => (rec.data[c.key] ? rec.data[c.key][i] : '')), lab]);
  }
  return toCSV(rows);
}

export function recordsToCSV(recs) {
  const cols = [];
  for (const r of recs) for (const c of r.columns || []) if (!cols.some((x) => x.key === c.key)) cols.push(c);
  const rows = [['기록 번호', '측정 날짜', '모둠/이름', ...cols.map(colHeader), '라벨']];
  recs.forEach((r, idx) => {
    const n = rowCount(r);
    for (let i = 0; i < n; i++) {
      const lab = r.data.label ? (r.data.label[i] ?? '') : (r.label || '');
      rows.push([idx + 1, formatDateTime(r.createdAt), r.group || '', ...cols.map((c) => (r.data[c.key] ? r.data[c.key][i] : '')), lab]);
    }
  });
  return toCSV(rows);
}

export function csvName(exp, rec) {
  const parts = [`실험${exp.id}`];
  if (rec) {
    parts.push(safeName(rec.label || '기록'));
    if (rec.group) parts.push(safeName(rec.group));
    parts.push(stamp(rec.createdAt));
  } else {
    parts.push('전체기록', stamp());
  }
  return `${parts.filter(Boolean).join('_')}.csv`;
}
