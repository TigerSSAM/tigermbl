// 작은 DOM 도우미 모음

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of [children].flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

// 믿을 수 있는(코드 안에 적힌) SVG 문자열만 넣는다.
export function svg(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild;
}

export function fmt(n, digits = 1) {
  return typeof n === 'number' && Number.isFinite(n) ? n.toFixed(digits) : '–';
}

export function params() {
  return new URLSearchParams(location.search);
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatDateTime(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function stamp(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

let toastTimer = 0;
export function toast(msg, ms = 2400) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 오래된 브라우저용
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' }, readonly: true });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

// 아래에서 올라오는 창(닫을 수 있음)
export function openSheet(title, body, onClose = null) {
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const back = h('div', { class: 'sheet-backdrop', onClick: (e) => { if (e.target === back) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'sheet-head' },
        h('h2', null, title),
        h('button', { class: 'btn btn-sm', type: 'button', onClick: () => close() }, '닫기')),
      body));
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    back.remove();
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
  }
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  return close;
}

// 버튼을 눌러야만 닫히는 확인 창
export function modal({ title, message, ok = '확인', cancel = null, tone = 'primary' }) {
  return new Promise((resolve) => {
    const done = (v) => { back.remove(); resolve(v); };
    const back = h('div', { class: 'modal-backdrop' },
      h('div', { class: 'modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
        h('h2', null, title),
        h('p', null, message),
        h('div', { class: 'modal-actions' },
          cancel ? h('button', { class: 'btn', type: 'button', onClick: () => done(false) }, cancel) : null,
          h('button', { class: `btn btn-${tone}`, type: 'button', onClick: () => done(true) }, ok))));
    document.body.append(back);
    back.querySelector(`.btn-${tone}`).focus();
  });
}
