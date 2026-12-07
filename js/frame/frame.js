// 실험 화면 공통 틀: 머리말 + 탭 4개(안내 / 측정 / 결과 / 생각해 보기)
// 실험마다 다른 부분은 '실험 모듈'이 채운다(js/experiments/*.js).
//
// 실험 모듈 형식: export default function create(ctx) { return {
//   mountMeasure(el),            // 측정 탭 그리기(필수)
//   renderResult(el, sel, all),  // 결과 탭 그리기(없으면 기본 화면). 정리 함수를 돌려준다.
//   renderDetail(rec, all),      // 기록 다시 보기(없으면 기본). { body, cleanup }
//   onEnter(),                   // 권한이 모두 확인되어 실험 화면에 들어올 때마다
//   onLost(kinds),               // 측정 중 권한/센서를 잃었을 때(측정을 멈춘다)
//   onTab(name), destroy(),
// } }
import { h, append, toast, modal, openSheet, copyText } from '../lib/dom.js';
import { getUnit, PERMISSIONS } from '../data/experiments.js';
import { badges } from '../lib/ui.js';
import { download } from '../lib/csv.js';
import * as store from '../lib/storage.js';
import * as wake from '../lib/wakelock.js';
import * as motion from '../sensors/motion.js';
import * as orientation from '../sensors/orientation.js';
import * as media from '../sensors/media.js';
import {
  renderRecordList, renderGenericResult, renderRecordDetail, recordToCSV, recordsToCSV, csvName, recordTitle,
} from './records.js';

const TABS = [['guide', '안내'], ['measure', '측정'], ['result', '결과'], ['think', '생각해 보기']];
const MEDIA = ['camera', 'mic'];
const LOST_AFTER_MS = 3000;

function section(title, ...body) {
  return h('div', { class: 'section' }, h('h2', null, title), ...body);
}

export class ExperimentFrame {
  constructor(root, exp) {
    this.root = root;
    this.exp = exp;
    this.mod = null;
    this.gate = null;
    this.session = null;
    this.selected = null;
    this.entered = false;
    this.tab = 'guide';
    this._resultCleanup = null;
    this._onVisible = this._onVisible.bind(this);
  }

  // ---------- 화면 ----------
  render() {
    const exp = this.exp;
    const unit = getUnit(exp.unit);
    this.tabBtns = {};
    this.panels = {};
    this.head = h('header', { class: 'exp-head' },
      h('div', { class: 'wrap' },
        h('div', { class: 'exp-topline' },
          h('span', { class: 'exp-unit' }, `${unit.no}. ${unit.name}`),
          h('a', { class: 'btn btn-sm btn-ghost', href: 'index.html' }, '목록')),
        h('h1', { class: 'exp-title' }, `실험 ${exp.id}. ${exp.title}`),
        badges(exp.sensors)));
    const tabs = h('nav', { class: 'tabs', 'aria-label': '실험 단계' },
      h('div', { class: 'tabs-inner', role: 'tablist' },
        TABS.map(([k, label]) => {
          this.tabBtns[k] = h('button', {
            class: 'tab', role: 'tab', type: 'button', id: `tab-${k}`,
            'aria-controls': `panel-${k}`, 'aria-selected': 'false',
            onClick: () => this.showTab(k),
          }, label);
          return this.tabBtns[k];
        })));
    const main = h('main', { class: 'wrap' },
      TABS.map(([k]) => {
        this.panels[k] = h('section', { class: 'panel', role: 'tabpanel', id: `panel-${k}`, 'aria-labelledby': `tab-${k}` });
        return this.panels[k];
      }));
    this.root.replaceChildren(this.head, tabs, main);
    this._renderGuide();
    this._renderMeasureShell();
    this._renderResultShell();
    this._renderThink();
    let saved = null;
    try { saved = sessionStorage.getItem(`sp-exp:tab:${exp.id}`); } catch { /* 무시 */ }
    this.showTab(TABS.some(([k]) => k === saved) ? saved : 'guide', false);
    document.addEventListener('visibilitychange', this._onVisible);
  }

  showTab(k, scroll = true) {
    this.tab = k;
    for (const [key] of TABS) {
      const on = key === k;
      this.tabBtns[key].setAttribute('aria-selected', String(on));
      this.panels[key].classList.toggle('active', on);
    }
    try { sessionStorage.setItem(`sp-exp:tab:${this.exp.id}`, k); } catch { /* 무시 */ }
    if (k === 'result') this.refreshResult();
    if (this.mod && this.mod.onTab) this.mod.onTab(k);
    if (scroll && this.head) {
      const top = this.head.offsetHeight;
      if (window.scrollY > top) window.scrollTo({ top });
    }
  }

  _renderGuide() {
    const e = this.exp;
    append(this.panels.guide, [
      e.notice ? h('div', { class: 'banner banner-info' }, e.notice) : null,
      section('실험 목표', h('ul', null, e.goals.map((g) => h('li', null, g)))),
      section('준비물', h('ul', null, e.materials.map((m) => h('li', null, m)))),
      section('실험 방법', h('ol', null, e.steps.map((s) => h('li', null, s)))),
      h('div', { class: 'section', style: { borderColor: '#f0c36d', background: '#fffaf0' } },
        h('h2', null, '안전 수칙'),
        h('ul', null, e.safety.map((s) => h('li', null, s)))),
      h('button', {
        class: 'btn btn-primary btn-lg btn-block', type: 'button', style: { marginTop: '16px' },
        onClick: () => this.showTab('measure'),
      }, '측정하러 가기'),
    ]);
  }

  _renderMeasureShell() {
    const groupInput = h('input', {
      class: 'input', id: 'group-name', type: 'text', maxlength: '40', autocomplete: 'off',
      placeholder: '예) 3모둠 김과학', value: store.getGroup(),
      onInput: (ev) => store.setGroup(ev.target.value),
    });
    this.wakeBanner = h('div', { class: 'banner banner-warn', hidden: wake.supported },
      h('strong', null, '측정 중에는 화면을 끄지 마세요. '),
      '이 브라우저는 화면 꺼짐 방지 기능을 지원하지 않아요.');
    this.measureBody = h('div', null, h('p', { class: 'empty' }, '측정 화면을 불러오는 중…'));
    append(this.panels.measure, [
      h('div', { class: 'group-bar' },
        h('label', { for: 'group-name' }, '모둠/이름', h('small', null, '(선택)')),
        groupInput),
      this.wakeBanner,
      this.measureBody,
    ]);
  }

  _renderResultShell() {
    this.resultBody = h('div');
    this.recListEl = h('div');
    this.allCsvBtn = h('button', { class: 'btn btn-sm', type: 'button', onClick: () => this.downloadAll() }, '전체 CSV');
    append(this.panels.result, [
      this.resultBody,
      h('div', { class: 'section' },
        h('div', { class: 'row', style: { justifyContent: 'space-between' } },
          h('h2', { style: { margin: 0 } }, '측정 기록'),
          this.allCsvBtn),
        h('p', { class: 'muted small', style: { margin: '6px 0 0' } }, '체크한 기록이 위의 표와 그래프에 나와요. 기록은 이 폰에만 저장돼요.'),
        this.recListEl),
    ]);
  }

  _renderThink() {
    const e = this.exp;
    const answers = store.getAnswers(e.id);
    const state = h('p', { class: 'save-state', 'aria-live': 'polite' });
    let timer = 0;
    const save = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.textContent = store.setAnswers(e.id, answers) ? '자동 저장됨 ✓' : '저장하지 못했어요(저장 공간 부족)';
      }, 400);
    };
    const copyAll = async () => {
      const group = store.getGroup();
      const lines = [`[실험 ${e.id}. ${e.title}]${group ? ` ${group}` : ''}`];
      e.questions.forEach((q, i) => {
        lines.push('', `${i + 1}. ${q}`, `답: ${(answers[`q${i + 1}`] || '').trim()}`);
      });
      toast((await copyText(lines.join('\n'))) ? '답을 복사했어요' : '복사하지 못했어요');
    };
    append(this.panels.think, [
      h('div', { class: 'section' },
        h('h2', null, '생각해 보기'),
        h('p', { class: 'muted mt0' }, '측정 결과를 보며 답을 써 보세요. 쓴 내용은 이 폰에 자동으로 저장돼요.'),
        e.questions.map((q, i) => {
          const key = `q${i + 1}`;
          return h('div', { class: 'q field' },
            h('label', { for: `ans-${key}` }, h('span', { class: 'q-no' }, String(i + 1)), q),
            h('textarea', {
              class: 'textarea', id: `ans-${key}`, value: answers[key] || '', placeholder: '내 생각을 써 보세요',
              onInput: (ev) => { answers[key] = ev.target.value; state.textContent = '저장 중…'; save(); },
            }));
        }),
        state,
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onClick: copyAll }, '답 모두 복사하기'))),
    ]);
  }

  // ---------- 실험 모듈 ----------
  ctx() {
    return {
      exp: this.exp,
      frame: this,
      group: () => store.getGroup(),
      records: () => store.listRecords(this.exp.id),
      save: (partial) => this.save(partial),
      update: (id, patch) => this.update(id, patch),
      startSession: (opts) => this.startSession(opts),
      endSession: () => this.endSession(),
      showTab: (k) => this.showTab(k),
      refreshResult: () => this.refreshResult(),
      stream: (kind) => media.getStream(kind),
      lost: (kinds) => this.lost(kinds),
      toast,
    };
  }

  setModule(factory) {
    this.mod = factory(this.ctx());
    this.measureBody.replaceChildren();
    this.mod.mountMeasure(this.measureBody);
    if (this.tab === 'result') this.refreshResult();
    if (this.entered && this.mod.onEnter) this.mod.onEnter();
  }

  showModuleError() {
    this.measureBody.replaceChildren(h('div', { class: 'banner banner-danger' },
      '측정 화면을 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.'));
  }

  // 권한 창이 닫히고 실험 화면에 들어올 때마다
  async enter() {
    const c = this.exp.confirmOnEnter;
    if (c) await modal({ title: c.title, message: c.message, ok: c.ok || '확인', tone: 'danger' });
    this.entered = true;
    if (this.mod && this.mod.onEnter) this.mod.onEnter();
  }

  // ---------- 기록 ----------
  save(partial) {
    const rec = {
      id: store.newId(), expId: this.exp.id, createdAt: Date.now(), group: store.getGroup(), label: '',
      ...partial,
    };
    try {
      store.saveRecord(this.exp.id, rec);
    } catch {
      toast('저장 공간이 부족해요. [결과] 탭에서 오래된 기록을 지워 주세요.', 4500);
      return null;
    }
    if (this.selected) this.selected.add(rec.id);
    if (this.tab === 'result') this.refreshResult();
    toast('측정 기록을 저장했어요');
    return rec;
  }

  update(id, patch) {
    const rec = store.updateRecord(this.exp.id, id, patch);
    if (rec && this.tab === 'result') this.refreshResult();
    return rec;
  }

  refreshResult() {
    const recs = store.listRecords(this.exp.id);
    if (!this.selected) {
      const def = (this.mod && this.mod.defaultSelect) ? this.mod.defaultSelect(recs) : recs.slice(-5);
      this.selected = new Set(def.map((r) => r.id));
    }
    for (const id of [...this.selected]) if (!recs.some((r) => r.id === id)) this.selected.delete(id);
    const sel = recs.filter((r) => this.selected.has(r.id));
    if (this._resultCleanup) { try { this._resultCleanup(); } catch { /* 무시 */ } }
    this.resultBody.replaceChildren();
    const render = (this.mod && this.mod.renderResult) ? this.mod.renderResult.bind(this.mod) : renderGenericResult;
    this._resultCleanup = render(this.resultBody, sel, recs) || null;
    renderRecordList(this.recListEl, recs, {
      selected: this.selected,
      onToggle: (id, on) => { if (on) this.selected.add(id); else this.selected.delete(id); this.refreshResult(); },
      onView: (rec) => this.viewRecord(rec),
      onCsv: (rec) => download(csvName(this.exp, rec), recordToCSV(rec)),
      onDelete: (rec) => this.deleteRecord(rec),
    });
    this.allCsvBtn.disabled = !recs.length;
  }

  viewRecord(rec) {
    const recs = store.listRecords(this.exp.id);
    const detail = (this.mod && this.mod.renderDetail) ? this.mod.renderDetail(rec, recs) : renderRecordDetail(rec, recs);
    const body = h('div', null, detail.body,
      h('div', { class: 'row', style: { marginTop: '12px' } },
        h('button', { class: 'btn btn-primary', type: 'button', onClick: () => download(csvName(this.exp, rec), recordToCSV(rec)) }, 'CSV 내려받기')));
    openSheet(recordTitle(rec, recs), body, detail.cleanup);
  }

  async deleteRecord(rec) {
    const recs = store.listRecords(this.exp.id);
    const ok = await modal({
      title: '기록을 지울까요?',
      message: `"${recordTitle(rec, recs)}" 기록을 지우면 되살릴 수 없어요.`,
      ok: '지우기', cancel: '취소', tone: 'danger',
    });
    if (!ok) return;
    await store.deleteRecord(this.exp.id, rec.id);
    this.refreshResult();
    toast('기록을 지웠어요');
  }

  downloadAll() {
    const recs = store.listRecords(this.exp.id);
    if (!recs.length) return;
    download(csvName(this.exp, null), recordsToCSV(recs));
  }

  // ---------- 측정 중 감시(센서 끊김, 트랙 종료) ----------
  startSession({ kinds = this.exp.permissions } = {}) {
    this.endSession();
    const s = { kinds: new Set(kinds), t0: performance.now() };
    this.session = s;
    wake.keepAwake().then((ok) => {
      if (this.session === s && !ok) {
        this.wakeBanner.hidden = false;
        toast('측정 중에는 화면을 끄지 마세요', 3000);
      }
    });
    s.unEnded = media.onEnded((kind) => {
      if (this.session === s && s.kinds.has(kind)) this.lost([kind]);
    });
    s.timer = setInterval(() => {
      if (this.session !== s || document.hidden) return; // 다른 앱에 가 있는 동안은 센서가 쉬는 것이 정상
      const now = performance.now();
      const silent = (lastAt) => now - Math.max(lastAt || 0, s.t0) > LOST_AFTER_MS;
      const lost = [];
      if (s.kinds.has('motion') && silent(motion.lastEventAt())) lost.push('motion');
      if (s.kinds.has('orientation') && silent(orientation.lastEventAt())) lost.push('orientation');
      for (const k of MEDIA) if (s.kinds.has(k) && !media.isLive(k)) lost.push(k);
      if (lost.length) this.lost(lost);
    }, 500);
  }

  endSession() {
    const s = this.session;
    if (!s) return;
    this.session = null;
    clearInterval(s.timer);
    if (s.unEnded) s.unEnded();
    wake.releaseAwake();
  }

  // 권한이나 센서를 잃었다: 측정을 멈추고 권한 허용 창을 다시 띄운다.
  lost(kinds) {
    this.endSession();
    try { if (this.mod && this.mod.onLost) this.mod.onLost(kinds); } catch (e) { console.error(e); }
    for (const k of kinds) if (MEDIA.includes(k)) media.release(k);
    const names = kinds.map((k) => PERMISSIONS[k] || k).join(', ');
    if (this.gate) {
      this.gate.open({
        lost: kinds,
        message: `${names} 연결이 끊겨서 측정을 멈췄어요. 다시 허용하면 이어서 실험할 수 있어요.`,
      });
    }
  }

  // 다른 앱에 다녀왔을 때 카메라/마이크가 꺼져 있으면 권한 창을 다시 띄운다.
  _onVisible() {
    if (document.visibilityState !== 'visible') return;
    // 측정 중에 돌아왔다면 센서 값이 다시 들어올 때까지 3초를 기다려 준다.
    if (this.session) { this.session.t0 = performance.now(); return; }
    if (!this.entered || !this.gate || this.gate.isOpen) return;
    const need = this.exp.permissions.filter((k) => MEDIA.includes(k) && !media.isLive(k));
    if (need.length) this.lost(need);
  }

  destroy() {
    document.removeEventListener('visibilitychange', this._onVisible);
    try { if (this.mod && this.mod.destroy) this.mod.destroy(); } catch (e) { console.error(e); }
    this.endSession();
    motion.stopAll();
    orientation.stopAll();
    media.releaseAll();
    wake.releaseAwake();
  }
}
