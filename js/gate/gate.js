// 권한 허용 창
// - 화면 전체를 덮는다. 닫기 버튼이 없고, 바깥을 눌러도 닫히지 않는다.
// - 권한마다 [허용하기] 버튼을 따로 두고, 버튼 한 번에 권한 하나만 요청한다.
// - 요청 결과만 믿지 않고 실제 값(동작 센서 값, 트랙 live)으로 확인한다.
// - 거부/실패하면 그대로 남아 [다시 허용하기]를 보여 주고, 두 번째 실패나 즉시 거부 때 해제 방법을 펼친다.
// - 설정 화면에서 돌아오면(visibilitychange, focus) 자동으로 다시 확인한다.
import { h, svg, append } from '../lib/dom.js';
import { ICONS } from '../lib/icons.js';
import * as motion from '../sensors/motion.js';
import * as orientation from '../sensors/orientation.js';
import * as media from '../sensors/media.js';
import { helpFor } from './help.js';

const DEFS = {
  motion: { name: '동작 센서', why: '폰이 얼마나 움직이고 기울어졌는지 재려면 필요해요.' },
  orientation: { name: '방향 센서', why: '폰이 어느 쪽을 향하는지(방위, 기울기) 알려면 필요해요.' },
  camera: { name: '카메라', why: '밝기를 재거나 사진을 찍으려면 필요해요. 영상은 폰 밖으로 보내지 않아요.' },
  mic: { name: '마이크', why: '주변 소리의 세기를 재려면 필요해요. 녹음 파일은 만들지 않아요.' },
};

const SENSOR = { motion, orientation };

// 반드시 버튼 클릭 처리 안에서 '동기적으로' 불러야 한다(iOS는 누른 순간에만 권한을 요청할 수 있다).
function requestOne(key) {
  if (key === 'motion') return motion.requestPermission();
  if (key === 'orientation') return orientation.requestPermission();
  return media.request(key);
}

function reasonText(key, reason) {
  const X = DEFS[key].name;
  switch (reason) {
    case 'denied': return `${X} 사용을 허용하지 않았어요.`;
    case 'error': return `${X} 허용을 요청하지 못했어요. 버튼을 다시 눌러 주세요.`;
    case 'nodata': return `${X} 값이 들어오지 않아요.`;
    case 'unsupported': return `이 브라우저에서는 ${X}를 쓸 수 없어요.`;
    case 'nodevice': return `${X}를 찾을 수 없어요.`;
    case 'busy': return `다른 앱이 ${X}를 쓰고 있어요.`;
    case 'notlive': return `${X}가 켜지지 않았어요.`;
    case 'lost': return `측정하는 동안 ${X} 연결이 끊겼어요.`;
    default: return '';
  }
}

export class PermissionGate {
  /**
   * @param {object} o
   *  items: ['motion' | 'orientation' | 'camera' | 'mic']
   *  context: 창 위에 보일 실험 이름
   *  allowSkip: true면 실패한 항목을 빼고 넘어갈 수 있다(센서 점검 페이지 전용)
   *  onComplete({skipped}): 모두 확인되면 불린다
   */
  constructor({ items, context = '', allowSkip = false, onComplete = () => {}, title = '실험을 시작하려면 허용해 주세요', target = '실험 화면' }) {
    this.items = items.filter((k) => DEFS[k]);
    this.context = context;
    this.title = title;
    this.target = target;
    this.allowSkip = allowSkip;
    this.onComplete = onComplete;
    this.st = {};
    for (const k of this.items) this.st[k] = { status: 'idle', busy: false, checking: false, fails: 0, reason: null, help: false, seq: 0 };
    this.isOpen = false;
    this.lostMsg = null;
    this._recheck = this._recheck.bind(this);
    this._build();
  }

  _build() {
    this.cards = {};
    this.progressText = h('span');
    this.bar = h('i');
    this.lostEl = h('div', { class: 'banner banner-danger lost-banner', role: 'alert', hidden: true });
    this.skipBtn = this.allowSkip
      ? h('button', { class: 'btn btn-block', type: 'button', hidden: true, style: { marginTop: '16px' }, onClick: () => this._finish(true) },
        '허용되지 않은 항목은 빼고 점검하기')
      : null;
    const list = h('div');
    for (const k of this.items) {
      this.cards[k] = h('div', { class: 'perm' });
      list.append(this.cards[k]);
    }
    this.root = h('div', { class: 'gate', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'gate-title', hidden: true },
      h('div', { class: 'gate-inner' },
        this.context ? h('p', { class: 'eyebrow' }, this.context) : null,
        h('h1', { class: 'gate-title', id: 'gate-title' }, this.title),
        h('p', { class: 'muted mt0' }, `아래 [허용하기] 버튼을 위에서부터 하나씩 눌러 주세요. 모두 허용되면 ${this.target}이 열려요.`),
        h('div', { class: 'gate-progress' }, this.progressText, h('div', { class: 'gate-bar' }, this.bar)),
        this.lostEl,
        list,
        this.skipBtn,
        h('p', { class: 'gate-foot' }, '센서 값, 소리, 영상은 이 폰 밖으로 보내지 않아요.')));
    // 창 바깥이 없으므로 클릭으로 닫히지 않는다. Esc도 막는다.
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.preventDefault(); });
    document.body.append(this.root);
  }

  /**
   * 창을 연다. 측정 중 권한을 잃었을 때는 lost에 그 항목을 넣는다.
   */
  open({ lost = [], message = null } = {}) {
    for (const k of lost) {
      const st = this.st[k];
      if (!st) continue;
      st.seq++;
      Object.assign(st, { status: 'fail', reason: 'lost', busy: false, checking: false });
    }
    this.lostMsg = message;
    this._finishing = false;
    if (!this.isOpen) {
      this.isOpen = true;
      this.root.hidden = false;
      const app = document.getElementById('app');
      if (app) { app.inert = true; app.setAttribute('aria-hidden', 'true'); }
      document.documentElement.style.overflow = 'hidden';
      document.addEventListener('visibilitychange', this._recheck);
      window.addEventListener('focus', this._recheck);
      window.addEventListener('pageshow', this._recheck);
    }
    this.root.scrollTop = 0;
    this.render();
    for (const k of this.items) this.autoCheck(k);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.hidden = true;
    const app = document.getElementById('app');
    if (app) { app.inert = false; app.removeAttribute('aria-hidden'); }
    document.documentElement.style.overflow = '';
    document.removeEventListener('visibilitychange', this._recheck);
    window.removeEventListener('focus', this._recheck);
    window.removeEventListener('pageshow', this._recheck);
  }

  _recheck() {
    if (!this.isOpen || document.visibilityState === 'hidden') return;
    clearTimeout(this._rt);
    this._rt = setTimeout(() => {
      for (const k of this.items) this.autoCheck(k);
    }, 300);
  }

  // 버튼을 누르지 않고 할 수 있는 확인(이미 허용된 경우 바로 통과)
  async autoCheck(key) {
    const st = this.st[key];
    if (!st || st.status === 'ok' || st.busy || st.checking) return;
    const seq = ++st.seq;
    st.checking = true;
    this.render();
    let res = null;
    try {
      if (key === 'motion' || key === 'orientation') {
        const mod = SENSOR[key];
        if (!mod.supported()) res = { ok: false, reason: 'unsupported' };
        else {
          const got = await mod.waitForData(mod.needsPermission() ? 1200 : 2000);
          if (got) res = { ok: true };
          else if (!mod.needsPermission()) res = { ok: false, reason: 'nodata' };
          // iOS: 값이 없으면 버튼을 눌러야 한다(실패로 치지 않음)
        }
      } else if (!media.supported()) {
        res = { ok: false, reason: 'unsupported' };
      } else if (media.isLive(key)) {
        res = { ok: true };
      } else {
        const state = await media.queryState(key);
        if (state === 'granted') res = await media.request(key);
        else if (state === 'denied') res = { ok: false, reason: 'denied', blocked: true };
      }
    } catch (e) {
      console.warn(e);
    }
    if (seq !== st.seq) return; // 그사이 버튼을 눌러 새 확인이 시작됐다
    st.checking = false;
    if (res) this.apply(key, res, true);
    else this.render();
  }

  onRequest(key) {
    const st = this.st[key];
    if (st.busy) return;
    const seq = ++st.seq;
    let p;
    try {
      p = Promise.resolve(requestOne(key)); // 누른 순간 바로 요청
    } catch (e) {
      p = Promise.resolve({ ok: false, reason: 'error', detail: e && e.name });
    }
    st.busy = true;
    st.checking = false;
    this.render();
    p.catch((e) => ({ ok: false, reason: 'error', detail: e && e.name })).then((res) => {
      if (seq !== st.seq) return;
      st.busy = false;
      this.apply(key, res, false);
    });
  }

  apply(key, res, auto) {
    const st = this.st[key];
    if (res.ok) {
      Object.assign(st, { status: 'ok', reason: null, help: false, fails: 0 });
    } else {
      st.status = 'fail';
      st.reason = res.reason;
      if (!auto) st.fails += 1;
      const noPrompt = (key === 'motion' || key === 'orientation') && !SENSOR[key].needsPermission();
      if (st.fails >= 2 || res.quick || res.blocked
        || ['unsupported', 'nodevice', 'busy'].includes(res.reason)
        || (noPrompt && res.reason === 'nodata')) {
        st.help = true;
      }
    }
    this.render();
    this._maybeFinish();
  }

  _maybeFinish() {
    if (this.skipBtn) this.skipBtn.hidden = !this.items.some((k) => this.st[k].status === 'fail');
    const all = this.items.every((k) => this.st[k].status === 'ok');
    if (all && this.isOpen && !this._finishing) {
      this._finishing = true;
      setTimeout(() => this._finish(false), 600);
    }
  }

  _finish(skipped) {
    if (!this.isOpen) return;
    if (!skipped && !this.items.every((k) => this.st[k].status === 'ok')) {
      this._finishing = false;
      return;
    }
    const skippedKeys = this.items.filter((k) => this.st[k].status !== 'ok');
    this.close();
    this.lostMsg = null;
    this.onComplete({ skipped: skippedKeys });
  }

  status(key) {
    return this.st[key] ? this.st[key].status : null;
  }

  render() {
    const okCount = this.items.filter((k) => this.st[k].status === 'ok').length;
    this.progressText.textContent = `${this.items.length}개 중 ${okCount}개 허용됨`;
    this.bar.style.width = `${(okCount / Math.max(1, this.items.length)) * 100}%`;
    this.lostEl.hidden = !this.lostMsg;
    this.lostEl.textContent = this.lostMsg || '';
    const nextKey = this.items.find((k) => this.st[k].status !== 'ok');
    for (const k of this.items) this._renderCard(k, k === nextKey);
  }

  _renderCard(key, isNext) {
    const st = this.st[key];
    const def = DEFS[key];
    const card = this.cards[key];
    const hadFocus = card.contains(document.activeElement);
    card.dataset.status = st.status;
    card.dataset.next = String(isNext && st.status !== 'ok');

    let chip;
    if (st.status === 'ok') chip = h('span', { class: 'chip chip-ok' }, svg(ICONS.check), '허용됨');
    else if (st.busy || st.checking) chip = h('span', { class: 'chip chip-busy' }, '확인 중…');
    else if (st.status === 'fail') chip = h('span', { class: 'chip chip-fail' }, '허용 안 됨');
    else chip = h('span', { class: 'chip' }, '허용 필요');

    const parts = [
      h('div', { class: 'perm-head' },
        h('span', { class: 'perm-icon' }, svg(ICONS[key])),
        h('span', { class: 'perm-name' }, def.name),
        chip),
    ];
    if (st.status !== 'ok') {
      parts.push(h('p', { class: 'perm-why' }, def.why));
      if (st.status === 'fail') {
        parts.push(h('p', { class: 'perm-msg' }, '허용해야 실험할 수 있어요.', h('small', null, reasonText(key, st.reason))));
      }
      const label = st.busy ? '확인 중…' : st.status === 'fail' ? '다시 허용하기' : '허용하기';
      parts.push(h('button', {
        class: `btn btn-lg btn-block ${st.status === 'fail' ? 'btn-danger' : 'btn-primary'}`,
        type: 'button',
        disabled: st.busy,
        onClick: () => this.onRequest(key),
      }, label));
      if (st.help) parts.push(helpFor(key, st.reason));
    }
    card.replaceChildren();
    append(card, parts);
    if (hadFocus) {
      const b = card.querySelector('button');
      if (b) b.focus();
    }
  }
}
