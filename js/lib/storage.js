// 기록은 이 폰의 localStorage에, 사진(이미지)은 IndexedDB에 저장한다. 서버로 보내지 않는다.

const NS = 'sp-exp:v1:';

export function getJSON(key, fallback = null) {
  try {
    const s = localStorage.getItem(NS + key);
    return s == null ? fallback : JSON.parse(s);
  } catch {
    return fallback;
  }
}

export function setJSON(key, value) {
  try {
    localStorage.setItem(NS + key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn('저장 실패', e);
    return false;
  }
}

export function removeKey(key) {
  try { localStorage.removeItem(NS + key); } catch { /* 무시 */ }
}

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ---- 측정 기록 ----
export function listRecords(expId) {
  const list = getJSON(`records:${expId}`, []);
  return Array.isArray(list) ? list : [];
}

export function saveRecord(expId, rec) {
  const list = listRecords(expId);
  list.push(rec);
  if (!setJSON(`records:${expId}`, list)) {
    throw new Error('QUOTA');
  }
  return rec;
}

export function updateRecord(expId, id, patch) {
  const list = listRecords(expId);
  const i = list.findIndex((r) => r.id === id);
  if (i < 0) return null;
  list[i] = { ...list[i], ...patch };
  setJSON(`records:${expId}`, list);
  return list[i];
}

export async function deleteRecord(expId, id) {
  const list = listRecords(expId);
  const rec = list.find((r) => r.id === id);
  setJSON(`records:${expId}`, list.filter((r) => r.id !== id));
  if (rec && Array.isArray(rec.blobKeys)) {
    for (const k of rec.blobKeys) {
      try { await blobs.delete(k); } catch { /* 무시 */ }
    }
  }
}

// ---- 모둠명/이름(선택) ----
export function getGroup() {
  return getJSON('group', '') || '';
}
export function setGroup(name) {
  setJSON('group', String(name || '').slice(0, 40));
}

// ---- 생각해 보기 답 ----
export function getAnswers(expId) {
  return getJSON(`answers:${expId}`, {}) || {};
}
export function setAnswers(expId, obj) {
  return setJSON(`answers:${expId}`, obj);
}

// ---- IndexedDB: 사진 같은 큰 데이터 ----
let dbP = null;
function openDB() {
  if (dbP) return dbP;
  dbP = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('IndexedDB 없음')); return; }
    const req = indexedDB.open('sp-exp', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('blobs'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((e) => { dbP = null; throw e; });
  return dbP;
}

function tx(mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction('blobs', mode);
    const store = t.objectStore('blobs');
    const req = fn(store);
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const blobs = {
  put: (key, blob) => tx('readwrite', (s) => s.put(blob, key)),
  get: (key) => tx('readonly', (s) => s.get(key)),
  delete: (key) => tx('readwrite', (s) => s.delete(key)),
};
