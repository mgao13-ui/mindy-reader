(function () {
  'use strict';

  const OWNER = 'mgao13-ui';
  const DATA_REPO = 'mindy-reader-app';
  const DATA_PATH = 'data/reader-data.json';
  const APP_VERSION = 'v382';

  // Browser polyfills for Obsidian DOM helpers
  function applyOpts(el, opts) {
    if (!opts) return el;
    if (typeof opts === 'string') { el.className = opts; return el; }
    if (opts.cls) el.className = opts.cls;
    if (opts.text !== undefined) el.textContent = opts.text;
    if (opts.attr) Object.entries(opts.attr).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  }
  if (!Element.prototype.empty) Element.prototype.empty = function () { this.innerHTML = ''; };
  if (!Element.prototype.createEl) Element.prototype.createEl = function (tag, opts) {
    const el = applyOpts(document.createElement(tag), opts);
    this.appendChild(el);
    return el;
  };
  if (!Element.prototype.createDiv) Element.prototype.createDiv = function (opts) { return this.createEl('div', opts); };
  if (!Element.prototype.createSpan) Element.prototype.createSpan = function (opts) { return this.createEl('span', opts); };

  function Notice(msg, ms = 2400) {
    document.querySelectorAll('.mr-toast').forEach(x => x.remove());
    const t = document.createElement('div');
    t.className = 'mr-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  // IndexedDB cache for heavy assets (fonts, epubs, papers)
  const idb = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((res, rej) => {
        const req = indexedDB.open('mindy-reader-cache', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('files');
        req.onsuccess = () => { this._db = req.result; res(this._db); };
        req.onerror = () => rej(req.error);
      });
    },
    async get(key) {
      try {
        const db = await this.open();
        return await new Promise((res, rej) => {
          const tx = db.transaction('files', 'readonly');
          const r = tx.objectStore('files').get(key);
          r.onsuccess = () => res(r.result || null);
          r.onerror = () => rej(r.error);
        });
      } catch (e) { return null; }
    },
    async set(key, val) {
      try {
        const db = await this.open();
        await new Promise((res, rej) => {
          const tx = db.transaction('files', 'readwrite');
          tx.objectStore('files').put(val, key);
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        });
      } catch (e) {}
    }
  };

  // GitHub API client
  const gh = {
    token() { return localStorage.getItem('mr_gh_token') || ''; },
    setToken(t) { localStorage.setItem('mr_gh_token', (t || '').trim()); },
    clearToken() { localStorage.removeItem('mr_gh_token'); },
    geminiKey() { return localStorage.getItem('mr_gemini_key') || ''; },
    setGeminiKey(k) { localStorage.setItem('mr_gemini_key', (k || '').trim()); },
    aiPersona() { return localStorage.getItem('mr_ai_persona') || ''; },
    setAiPersona(p) { localStorage.setItem('mr_ai_persona', (p || '').trim()); },
    async api(path, opts = {}) {
      const tok = this.token();
      const headers = Object.assign({
        Authorization: `Bearer ${tok}`,
        Accept: 'application/vnd.github+json',
      }, opts.headers || {});
      const url = `https://api.github.com/repos/${OWNER}/${DATA_REPO}/${path}`;
      const res = await fetch(url, Object.assign({}, opts, { headers }));
      return res;
    },
    async fetchRaw(repoPath, useCache = true) {
      if (useCache) {
        const hit = await idb.get(repoPath);
        if (hit) return hit;
      }
      const enc = repoPath.split('/').map(encodeURIComponent).join('/');
      const res = await this.api(`contents/${enc}`, {
        headers: { Accept: 'application/vnd.github.raw+json' },
      });
      if (!res.ok) throw new Error(`GitHub ${res.status}: ${repoPath}`);
      const buf = await res.arrayBuffer();
      if (useCache) await idb.set(repoPath, buf);
      return buf;
    },
    async listDir(dirPath) {
      const enc = dirPath.split('/').map(encodeURIComponent).join('/');
      const res = await this.api(`contents/${enc}`);
      if (!res.ok) return [];
      return await res.json();
    },
    async loadReaderData() {
      const res = await this.api(`contents/${DATA_PATH}?t=${Date.now()}`);
      if (res.status === 404) return { sha: null, data: null };
      if (!res.ok) throw new Error(`读取同步数据失败 (${res.status})`);
      const j = await res.json();
      const b64 = (j.content || '').replace(/\n/g, '');
      const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const txt = new TextDecoder('utf-8').decode(bin);
      return { sha: j.sha, data: JSON.parse(txt) };
    },
    async saveReaderData(data, sha) {
      const txt = JSON.stringify(data, null, 2);
      const bytes = new TextEncoder().encode(txt);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 8192) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }
      const body = {
        message: `sync reader-data ${new Date().toISOString()}`,
        content: btoa(bin),
      };
      if (sha) body.sha = sha;
      const res = await this.api(`contents/${DATA_PATH}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const e = new Error(err.message || `保存失败 (${res.status})`);
        e.status = res.status;
        throw e;
      }
      const j = await res.json();
      return j.content?.sha || null;
    },
    async uploadBinary(repoPath, buf, msg) {
      const enc = repoPath.split('/').map(encodeURIComponent).join('/');
      let sha = null;
      const chk = await this.api(`contents/${enc}`);
      if (chk.ok) { const cj = await chk.json(); sha = cj.sha || null; }
      const b64 = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => {
          const s = String(fr.result || '');
          const idx = s.indexOf(',');
          res(idx >= 0 ? s.slice(idx + 1) : s);
        };
        fr.onerror = () => rej(new Error('文件读取失败'));
        fr.readAsDataURL(new Blob([buf]));
      });
      const body = { message: msg || `upload ${repoPath}`, content: b64 };
      if (sha) body.sha = sha;
      const res = await this.api(`contents/${enc}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`上传失败 (${res.status})`);
      await idb.set(repoPath, buf);
    },
    async deleteFile(repoPath, msg) {
      const enc = repoPath.split('/').map(encodeURIComponent).join('/');
      const chk = await this.api(`contents/${enc}`);
      if (!chk.ok) throw new Error(`找不到文件 (${chk.status})`);
      const cj = await chk.json();
      const res = await this.api(`contents/${enc}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg || `delete ${repoPath}`, sha: cj.sha }),
      });
      if (!res.ok) throw new Error(`删除失败 (${res.status})`);
    }
  };

  function mergeReaderData(local, remote) {
    if (!remote) return local;
    if (!local) return remote;
    const out = JSON.parse(JSON.stringify(remote));
    out.settings = Object.assign({}, remote.settings || {}, local.settings || {});
    out.lastActivePath = local.lastActivePath || remote.lastActivePath || null;
    out.lastStoryMode = local.lastStoryMode ?? remote.lastStoryMode ?? false;
    out.books = out.books || {};
    out.dailyLog = Object.assign({}, remote.dailyLog || {});
    Object.entries(local.dailyLog || {}).forEach(([dk, lv]) => {
      const rv = out.dailyLog[dk];
      if (!rv || (lv.sec || 0) >= (rv.sec || 0)) out.dailyLog[dk] = Object.assign({}, rv || {}, lv);
      else if (rv && !rv.timeline && lv.timeline) out.dailyLog[dk].timeline = lv.timeline;
    });
    const lb = local.books || {};
    const rb = remote.books || {};
    const allPaths = new Set([...Object.keys(lb), ...Object.keys(rb)]);
    for (const bp of allPaths) {
      const a = lb[bp], b = rb[bp];
      if (!a) { out.books[bp] = b; continue; }
      if (!b) { out.books[bp] = a; continue; }
      const m = Object.assign({}, b, a);
      m.readTotalSec = Math.max(a.readTotalSec || 0, b.readTotalSec || 0);
      if ((a.readTodayDate || '') === (b.readTodayDate || '')) {
        m.readTodaySec = Math.max(a.readTodaySec || 0, b.readTodaySec || 0);
      } else if ((a.readTodayDate || '') > (b.readTodayDate || '')) {
        m.readTodayDate = a.readTodayDate; m.readTodaySec = a.readTodaySec || 0;
      } else {
        m.readTodayDate = b.readTodayDate; m.readTodaySec = b.readTodaySec || 0;
      }
      // Merge annotations by id
      const annMap = new Map();
      (b.annotations || []).forEach(x => { if (x && x.id) annMap.set(x.id, x); });
      (a.annotations || []).forEach(x => {
        if (!x || !x.id) return;
        const prev = annMap.get(x.id);
        if (!prev) { annMap.set(x.id, x); return; }
        const aLen = (x.messages || []).length, bLen = (prev.messages || []).length;
        annMap.set(x.id, aLen >= bLen ? x : prev);
      });
      m.annotations = [...annMap.values()];
      m.chapterNotes = Object.assign({}, b.chapterNotes || {}, a.chapterNotes || {});
      m.chapterNoteColors = Object.assign({}, b.chapterNoteColors || {}, a.chapterNoteColors || {});
      m.chapterNoteLayout = Object.assign({}, b.chapterNoteLayout || {}, a.chapterNoteLayout || {});
      const stkMap = new Map();
      (b.stickers || []).forEach(x => { if (x && x.id) stkMap.set(x.id, x); });
      (a.stickers || []).forEach(x => { if (x && x.id) stkMap.set(x.id, x); });
      m.stickers = [...stkMap.values()];
      out.books[bp] = m;
    }
    return out;
  }

  // Shared helpers from mindy-reader
  const PENS = [
    { id: 'highlight', label: '荧光', icon: '🖍' },
    { id: 'underline', label: '下划线', icon: '＿' },
    { id: 'wave', label: '波浪', icon: '〰' },
    { id: 'circle', label: '圆圈', icon: '◯' },
    { id: 'frame', label: '方框', icon: '▢' },
    { id: 'strike', label: '删除线', icon: '̶' },
    { id: 'textcolor', label: '彩字', icon: 'A' },
  ];
  const ANN_COLORS = [
    { id: 'crimson', label: '朱红', value: '#B03A2E' },
    { id: 'orange', label: '橙', value: '#C96A1B' },
    { id: 'amber', label: '姜黄', value: '#A97B12' },
    { id: 'green', label: '绿', value: '#2E7D52' },
    { id: 'teal', label: '青', value: '#1F7A78' },
    { id: 'blue', label: '蓝', value: '#2C5282' },
    { id: 'purple', label: '紫', value: '#6B4FA1' },
    { id: 'pink', label: '粉', value: '#B84A6E' },
    { id: 'ink', label: '墨色', value: '#3B3428' },
  ];
  const STICKY_COLORS = [
    { id: 'none', label: '无（纯手写）', value: '' },
    { id: '#FDF3C8', label: '淡黄', value: '#FDF3C8' },
    { id: '#E3EFFC', label: '淡蓝', value: '#E3EFFC' },
    { id: '#FCE8EE', label: '淡粉', value: '#FCE8EE' },
    { id: '#E6F4EA', label: '淡绿', value: '#E6F4EA' },
    { id: '#EFE4D2', label: '牛皮纸', value: '#EFE4D2' },
    { id: 'grid-pink', label: '粉方格', value: 'linear-gradient(rgba(210,120,145,0.18) 1px, transparent 1px), linear-gradient(90deg, rgba(210,120,145,0.18) 1px, transparent 1px), #FCE6EC' },
    { id: 'grid-blue', label: '蓝方格', value: 'linear-gradient(rgba(105,155,205,0.20) 1px, transparent 1px), linear-gradient(90deg, rgba(105,155,205,0.20) 1px, transparent 1px), #E4F0FC' },
    { id: 'grid-yellow', label: '黄方格', value: 'linear-gradient(rgba(195,165,85,0.20) 1px, transparent 1px), linear-gradient(90deg, rgba(195,165,85,0.20) 1px, transparent 1px), #FDF5D2' },
  ];
  const PAPER_WALLPAPERS = [
    { id: 'system', label: '跟随系统', file: '', bg: '' },
    { id: 'paper-white', label: '白页', file: 'papers/paper-white.jpg', bg: '#F7F5F0' },
    { id: 'paper-cream', label: '米白纸', file: 'papers/paper-cream.jpg', bg: '#F4EFE4' },
    { id: 'paper-oldbook', label: '古籍纸', file: 'papers/paper-oldbook.jpg', bg: '#EDE3CF' },
    { id: 'paper-xuan', label: '宣纸', file: 'papers/paper-xuan.jpg', bg: '#EFECE3' },
    { id: 'paper-kraft', label: '牛皮纸', file: 'papers/paper-kraft.jpg', bg: '#DFCEB2' },
    { id: 'cream', label: '暖白水彩', file: './journal/papers/cream.jpg', bg: '#F7F3EA', local: true },
    { id: 'creased', label: '折痕牛皮', file: './journal/papers/creased.jpg', bg: '#EBE3D3', local: true },
    { id: 'crinkle', label: '皱纹白纸', file: './journal/papers/crinkle.jpg', bg: '#F4F4F4', local: true },
    { id: 'ribbed', label: '竖纹压花', file: './journal/papers/ribbed.jpg', bg: '#F3F3F1', local: true },
  ];
  const NOTE_STICKERS = [
    { id: 'arr-curve-br', label: '↘手绘', svg: '<svg viewBox="0 0 68 36" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9 C 22 4, 44 12, 60 27"/><path d="M51 27 C 55 27, 58 27, 61 28 C 60 24, 60 21, 59 18"/></svg>' },
    { id: 'arr-curve-tr', label: '↗手绘', svg: '<svg viewBox="0 0 68 36" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M4 27 C 21 31, 44 23, 60 9"/><path d="M51 9 C 55 9, 58 9, 61 8 C 60 12, 60 15, 59 18"/></svg>' },
    { id: 'arr-curve-bl', label: '↙手绘', svg: '<svg viewBox="0 0 68 36" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M64 9 C 46 5, 24 13, 8 27"/><path d="M17 27 C 13 27, 10 27, 7 28 C 8 24, 8 21, 9 18"/></svg>' },
    { id: 'arr-dash', label: '┄手绘', svg: '<svg viewBox="0 0 68 28" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15 C 22 10, 42 18, 60 13" stroke-dasharray="3.5 3.5"/><path d="M52 8 C 56 11, 59 12, 61 13 C 58 15, 55 17, 52 19"/></svg>' },
    { id: 'arr-line', label: '➝手绘', svg: '<svg viewBox="0 0 68 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13 C 20 11, 42 13, 60 12"/><path d="M52 7 C 55 10, 58 11, 61 12 C 58 14, 55 16, 52 18"/></svg>' },
    { id: 'arr-loop', label: '➰引出', svg: '<svg viewBox="0 0 68 34" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22 C 18 26, 26 8, 19 8 C 13 8, 18 24, 36 22 C 48 21, 55 16, 61 13"/><path d="M53 10 C 57 12, 59 12, 62 12 C 60 15, 58 17, 56 20"/></svg>' },
    { id: 'arr-elbow', label: '↳手绘', svg: '<svg viewBox="0 0 56 38" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5 C 8 16, 8 26, 12 29 C 16 32, 34 30, 49 29"/><path d="M42 24 C 45 27, 48 28, 50 29 C 47 31, 44 33, 42 35"/></svg>' },
    { id: 'stk-star', label: '★', svg: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4 L 19 12 L 28 12.5 L 21 17.5 L 23.5 26 L 16 21 L 8.5 26 L 11 17.5 L 4 12.5 L 13 12 Z"/></svg>' },
    { id: 'stk-heart', label: '♡', svg: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 26 C 10 21, 5 16, 5 11 C 5 7.5, 8 5.5, 11 5.5 C 13.5 5.5, 15 7, 16 9 C 17 7, 18.5 5.5, 21 5.5 C 24 5.5, 27 7.5, 27 11 C 27 16, 22 21, 16 26 Z"/></svg>' },
    { id: 'stk-excl', label: '!', svg: '<svg viewBox="0 0 24 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 5 C 11.5 12, 12.5 17, 12 21"/><circle cx="12" cy="26.5" r="1.2" fill="currentColor"/></svg>' },
    { id: 'stk-ques', label: '?', svg: '<svg viewBox="0 0 24 32" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M7 10 C 7 6.5, 11 5, 14 5.5 C 17 6, 18 9, 16 11.5 C 14 14, 12 15.5, 12 20"/><circle cx="12" cy="25.5" r="1.2" fill="currentColor"/></svg>' },
    { id: 'stk-pin', label: '📌', text: '📌' },
    { id: 'stk-flower', label: '🌸', text: '🌸' },
    { id: 'stk-leaf', label: '🍃', text: '🍃' },
    { id: 'stk-spark', label: '✨', text: '✨' },
    { id: 'crayon-oval', label: '⭕油画棒', svg: '<svg viewBox="0 0 76 38" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M10 22 C 6 10, 26 4, 44 6 C 63 8, 72 16, 66 26 C 60 35, 34 36, 17 31 C 7 28, 8 16, 20 11" opacity="0.82"/><path d="M14 20 C 12 12, 30 7, 46 8 C 61 10, 68 18, 62 25" stroke-width="1.3" opacity="0.55"/></svg>' },
    { id: 'crayon-wave', label: '〰️油画棒', svg: '<svg viewBox="0 0 76 22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 13 Q 13 5, 22 13 T 40 13 T 58 13 T 72 11" opacity="0.85"/><path d="M6 15 Q 15 8, 24 15 T 42 15 T 59 14" stroke-width="1.1" opacity="0.5"/></svg>' },
    { id: 'kraft-tape', label: '🩹胶带', svg: '<svg viewBox="0 0 76 26" fill="none"><polygon points="5,4 71,2 74,21 3,23" fill="#D4B88C" opacity="0.84"/><rect x="28" y="2" width="18" height="21" fill="#C4A474" opacity="0.55"/></svg>' },
  ];

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h > 0) return `${h}h${m}m${s}s`;
    if (m > 0) return `${m}m${s}s`;
    return `${s}s`;
  }
  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function formatCommentHtml(s) {
    return escHtml(s)
      .replace(/==([^=\n]+?)==/g, '<span class="mr-cm-hl">$1</span>')
      .replace(/__([^_\n]+?)__/g, '<span class="mr-cm-ul">$1</span>')
      .replace(/~~([^~\n]+?)~~/g, '<span class="mr-cm-wave">$1</span>')
      .replace(/\*\*([^*\n]+?)\*\*/g, '<span class="mr-cm-b">$1</span>');
  }
  function autoGrowTa(el, minH = 60, maxH = 260) {
    const grow = () => {
      el.style.height = 'auto';
      el.style.height = Math.min(maxH, Math.max(minH, el.scrollHeight)) + 'px';
    };
    el.style.overflowY = 'auto';
    el.addEventListener('input', grow);
    requestAnimationFrame(grow);
    return grow;
  }
  function createFmtBar(parent, getTa) {
    const bar = parent.createDiv('mr-fmt-bar');
    const resolveTa = () => (typeof getTa === 'function' ? getTa() : getTa);
    const wrap = (open, close, placeholder) => {
      const ta = resolveTa();
      if (!ta) return;
      const s = ta.selectionStart ?? 0, e = ta.selectionEnd ?? 0, v = ta.value || '';
      if (s !== e) {
        const sel = v.slice(s, e);
        if (sel.startsWith(open) && sel.endsWith(close) && sel.length >= open.length + close.length) {
          const inner = sel.slice(open.length, sel.length - close.length);
          ta.value = v.slice(0, s) + inner + v.slice(e);
          ta.focus(); ta.setSelectionRange(s, s + inner.length);
          return;
        }
        ta.value = v.slice(0, s) + open + sel + close + v.slice(e);
        ta.focus(); ta.setSelectionRange(s + open.length, s + open.length + sel.length);
      } else {
        const ins = open + placeholder + close;
        ta.value = v.slice(0, s) + ins + v.slice(e);
        ta.focus(); ta.setSelectionRange(s + open.length, s + open.length + placeholder.length);
      }
    };
    const clearFmt = () => {
      const ta = resolveTa();
      if (!ta) return;
      const s = ta.selectionStart ?? 0, e = ta.selectionEnd ?? 0, v = ta.value || '';
      const strip = str => str.replace(/==([^=\n]+?)==|__([^_\n]+?)__|~~([^~\n]+?)~~|\*\*([^*\n]+?)\*\*/g, '$1$2$3$4');
      if (s !== e) {
        const cleaned = strip(v.slice(s, e));
        ta.value = v.slice(0, s) + cleaned + v.slice(e);
        ta.focus(); ta.setSelectionRange(s, s + cleaned.length);
      } else {
        ta.value = strip(v);
        ta.focus();
      }
    };
    [
      { label: '🖍 高光', title: '荧光高光 ==文字==', fn: () => wrap('==', '==', '重点') },
      { label: '＿ 画线', title: '下划线 __文字__', fn: () => wrap('__', '__', '重点') },
      { label: '〰 波浪', title: '波浪线 ~~文字~~', fn: () => wrap('~~', '~~', '重点') },
      { label: 'B 加粗', title: '加粗 **文字**', fn: () => wrap('**', '**', '重点') },
      { label: '✕ 去格式', title: '清除选中格式', fn: clearFmt },
    ].forEach(item => {
      const b = bar.createEl('button', { cls: 'mr-fmt-btn', text: item.label, attr: { type: 'button', title: item.title } });
      b.onmousedown = ev => ev.preventDefault();
      b.onclick = ev => { ev.preventDefault(); item.fn(); };
    });
    return bar;
  }
  function annHash(ann) {
    const s = String((ann && (ann.id || ann.quote)) || '');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }
  function annCommentColor(ann) {
    if (ann && ann.color) {
      const f = ANN_COLORS.find(c => c.id === ann.color);
      if (f) return f.value;
    }
    return ANN_COLORS[annHash(ann) % ANN_COLORS.length].value;
  }
  function isDarkHex(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return false;
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) < 128;
  }
  function bionicWord(w) {
    if (w.length <= 1) return `<b>${escHtml(w)}</b>`;
    const k = Math.max(1, Math.ceil(w.length * 0.45));
    return `<b>${escHtml(w.slice(0, k))}</b>${escHtml(w.slice(k))}`;
  }
  function bionicHtml(s) {
    const parts = s.split(/([A-Za-z0-9']+)/g);
    let out = '', cjkRun = 0;
    for (const p of parts) {
      if (!p) continue;
      if (/^[A-Za-z0-9']+$/.test(p)) { cjkRun = 0; out += bionicWord(p); continue; }
      for (const ch of p) {
        if (/[\u4e00-\u9fff]/.test(ch)) {
          out += (cjkRun % 3 === 0) ? `<b>${ch}</b>` : ch;
          cjkRun++;
        } else { cjkRun = 0; out += escHtml(ch); }
      }
    }
    return out;
  }
  function speakerOf(t, prevSpeaker) {
    const s = String(t || '').trim();
    if (/^[“「]/.test(s)) {
      if (/福贵|爹|少爷|徐/.test(s) && /家珍/.test(s) && /我/.test(s)) return '福贵';
      return prevSpeaker || null;
    }
    const m = s.match(/([家珍凤霞有庆二喜春生福贵龙二老全队长村长爹娘妈]|我娘|我爹|鞋匠|我丈人|医生|大夫)[：:说问道喊叫笑叹哭]\s*$/);
    if (m) return m[1];
    const m2 = s.match(/^([家珍凤霞有庆二喜春生福贵龙二老全队长村长爹娘妈]|我娘|我爹|鞋匠|我丈人)/);
    if (m2 && /[说道问喊叫笑：:]/.test(s)) return m2[1];
    return null;
  }

  // Native browser ZIP inflate using DecompressionStream('deflate-raw')
  async function inflateRaw(u8) {
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter();
    w.write(u8);
    w.close();
    const res = new Response(ds.readable);
    return new Uint8Array(await res.arrayBuffer());
  }
  async function unzipEpub(buf) {
    const dv = new DataView(buf);
    const bytes = new Uint8Array(buf);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('无效的 EPUB 文件');
    const cdOffset = dv.getUint32(eocd + 16, true);
    const cdCount = dv.getUint16(eocd + 10, true);
    const dec = new TextDecoder('utf-8');
    const files = new Map();
    let p = cdOffset;
    for (let i = 0; i < cdCount && p < eocd; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const cmtLen = dv.getUint16(p + 32, true);
      const lfhOff = dv.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + cmtLen;
      if (name.endsWith('/')) continue;
      const lNameLen = dv.getUint16(lfhOff + 26, true);
      const lExtraLen = dv.getUint16(lfhOff + 28, true);
      const dataStart = lfhOff + 30 + lNameLen + lExtraLen;
      const raw = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) files.set(name, raw);
      else if (method === 8) files.set(name, await inflateRaw(raw));
    }
    return files;
  }
  function resolvePath(base, rel) {
    const dir = base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '';
    const stack = (dir + rel).split('/');
    const out = [];
    for (const seg of stack) {
      if (!seg || seg === '.') continue;
      if (seg === '..') out.pop();
      else out.push(seg);
    }
    return out.join('/');
  }
  async function parseEpub(buf, fallbackTitle) {
    const files = await unzipEpub(buf);
    const dec = new TextDecoder('utf-8');
    const dp = new DOMParser();
    const contRaw = files.get('META-INF/container.xml');
    let opfPath = '';
    if (contRaw) {
      const cdoc = dp.parseFromString(dec.decode(contRaw), 'text/xml');
      opfPath = cdoc.querySelector('rootfile')?.getAttribute('full-path') || '';
    }
    if (!opfPath) {
      for (const k of files.keys()) if (k.endsWith('.opf')) { opfPath = k; break; }
    }
    if (!opfPath || !files.has(opfPath)) throw new Error('找不到 OPF 目录');
    const opf = dp.parseFromString(dec.decode(files.get(opfPath)), 'text/xml');
    const title = opf.querySelector('metadata title, dc\\:title')?.textContent?.trim() || fallbackTitle;
    const manifest = new Map();
    opf.querySelectorAll('manifest > item').forEach(it => {
      manifest.set(it.getAttribute('id'), {
        href: resolvePath(opfPath, it.getAttribute('href') || ''),
        type: it.getAttribute('media-type') || '',
      });
    });
    const spine = [];
    opf.querySelectorAll('spine > itemref').forEach(ir => {
      const m = manifest.get(ir.getAttribute('idref'));
      if (m && files.has(m.href)) spine.push(m.href);
    });
    // Parse parent-child TOC hierarchy from EPUB3 nav or EPUB2 toc.ncx if present
    const tocLevelByHref = new Map();
    let hasTocHierarchy = false;
    try {
      let navHref = '', ncxHref = '';
      opf.querySelectorAll('manifest > item').forEach(it => {
        const props = (it.getAttribute('properties') || '').split(/\s+/);
        const mt = it.getAttribute('media-type') || '';
        const hr = resolvePath(opfPath, it.getAttribute('href') || '');
        if (props.includes('nav') && files.has(hr)) navHref = hr;
        if (mt === 'application/x-dtbncx+xml' && files.has(hr)) ncxHref = hr;
      });
      if (navHref) {
        const ndoc = dp.parseFromString(dec.decode(files.get(navHref)), 'text/html');
        const tocNav = ndoc.querySelector('nav[epub\\:type="toc"], nav[role="doc-toc"], nav');
        const walkOl = (ol, lv) => {
          if (!ol) return;
          Array.from(ol.children).forEach(li => {
            if (li.tagName.toLowerCase() !== 'li') return;
            const a = li.querySelector(':scope > a, :scope > span > a');
            if (a) {
              const hr = resolvePath(navHref, (a.getAttribute('href') || '').split('#')[0]);
              if (hr && !tocLevelByHref.has(hr)) tocLevelByHref.set(hr, lv);
              if (lv > 0) hasTocHierarchy = true;
            }
            const sub = li.querySelector(':scope > ol');
            if (sub) walkOl(sub, lv + 1);
          });
        };
        if (tocNav) walkOl(tocNav.querySelector('ol'), 0);
      } else if (ncxHref) {
        const xdoc = dp.parseFromString(dec.decode(files.get(ncxHref)), 'text/xml');
        const walkNp = (parent, lv) => {
          Array.from(parent.children).forEach(np => {
            if (np.localName !== 'navPoint') return;
            const ct = Array.from(np.children).find(c => c.localName === 'content');
            if (ct) {
              const hr = resolvePath(ncxHref, (ct.getAttribute('src') || '').split('#')[0]);
              if (hr && !tocLevelByHref.has(hr)) tocLevelByHref.set(hr, lv);
              if (lv > 0) hasTocHierarchy = true;
            }
            walkNp(np, lv + 1);
          });
        };
        const navMap = xdoc.querySelector('navMap');
        if (navMap) walkNp(navMap, 0);
      }
    } catch (_) {}
    const chapters = [];
    for (const href of spine) {
      const raw = files.get(href);
      if (!raw) continue;
      const html = dec.decode(raw);
      const doc = dp.parseFromString(html, 'text/html');
      doc.querySelectorAll('script, style').forEach(x => x.remove());
      const hEl = doc.querySelector('h1, h2, h3, title');
      let chTitle = hEl ? hEl.textContent.trim().replace(/\s+/g, ' ') : '';
      const paras = [];
      doc.querySelectorAll('p, div, h1, h2, h3, h4, li, blockquote').forEach(el => {
        if (el.querySelector('p, h1, h2, h3, h4, div')) return;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) paras.push(txt);
      });
      if (!paras.length && doc.body) {
        (doc.body.textContent || '').split(/\n+/).map(s => s.trim()).filter(Boolean).forEach(s => paras.push(s));
      }
      if (!paras.length) continue;
      if (!chTitle) chTitle = paras[0].slice(0, 24);
      const lv = hasTocHierarchy ? (tocLevelByHref.get(href) ?? 0) : 0;
      chapters.push({ title: chTitle, paras, level: lv });
    }
    return { title, chapters, hasTocHierarchy };
  }

  class App {
    constructor(rootEl) {
      this.rootEl = rootEl;
      this.data = {
        settings: {
          bionic: false, focusGuide: 'off', fontSize: 17, fontFamily: 'jinghua',
          bgMode: 'paper', bgPaper: 'paper-white', bgDark: false,
          bubbleEnabled: true, bubbleStyle: 'ios',
          handFontMe: 'my-hand', handFontAi: 'ziyoushi-bold'
        },
        books: {},
        lastActivePath: null,
        lastStoryMode: false
      };
      this.remoteSha = null;
      this.bookEntries = []; // [{ name, repoPath, vaultPath, storyPath }]
      this.paperUrls = {};
      this.coverCache = new Map();
      this.activeBook = null; // { vaultPath, repoPath, title, chapters, storyByTitle }
      this.idx = 0;
      this.storyMode = false;
      this.drawer = '';
      this.annFilter = 'all';
      this.homeTab = 'shelf';
      this.shelfView = 'covers';
      this.shelfSearch = '';
      this.statsMonth = null;
      this.selectedSpinePath = null;
      this.timerPaused = true;
      this.startedAt = Date.now();
      this.syncing = false;
    }

    bookState(vp) {
      this.data.books = this.data.books || {};
      if (!this.data.books[vp]) {
        this.data.books[vp] = { chapterIdx: 0, scrollTop: 0, scrollRatio: 0, readTotalSec: 0, readTodaySec: 0, readTodayDate: todayKey(), annotations: [], chapterNotes: {} };
      }
      return this.data.books[vp];
    }

    async boot() {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
      }
      // Support one-tap #token=... setup URL
      if (location.hash.startsWith('#token=')) {
        const t = decodeURIComponent(location.hash.slice(7));
        if (t) { gh.setToken(t); history.replaceState(null, '', location.pathname); }
      }
      if (!gh.token()) {
        this.renderLogin();
        return;
      }
      await this.initAuthed();
    }

    renderLogin() {
      this.rootEl.empty();
      const wrap = this.rootEl.createDiv('mr-login-wrap');
      const card = wrap.createDiv('mr-login-card');
      card.createDiv({ cls: 'mr-login-title', text: '📚 读书 · Mindy Reader' });
      card.createDiv({ cls: 'mr-login-sub', text: '输入你的 GitHub Token 解锁私人书架（仅保存在本机浏览器里，用于读取私人书库和与 Obsidian 双向同步）。' });
      const inp = card.createEl('input', { cls: 'mr-login-inp', attr: { type: 'password', placeholder: '粘贴 ghp_... Token' } });
      const btn = card.createEl('button', { cls: 'mr-btn on', text: '解锁书架' });
      const go = async () => {
        const v = inp.value.trim();
        if (!v) return;
        gh.setToken(v);
        try {
          await this.initAuthed();
        } catch (e) {
          gh.clearToken();
          Notice('Token 无效或网络失败：' + e.message);
        }
      };
      btn.onclick = go;
      inp.onkeydown = e => { if (e.key === 'Enter') go(); };
    }

    async initAuthed() {
      const cleanBookTitle = (raw) => {
        let s = String(raw || '').replace(/^\s*\(NEW\)\s*/i, '').trim();
        s = s.split(/\s*[+＋]?\s*[（(]/)[0];
        s = s.split(/\s*=\s*/)[0];
        return s.trim() || String(raw || '');
      };
      this._cleanBookTitle = cleanBookTitle;

      // Instant-boot from local cache so there is NO ugly loading screen on open
      let hasCache = false;
      try {
        const ld = localStorage.getItem('mr_local_data');
        const lb = localStorage.getItem('mr_book_entries');
        if (ld) this.data = mergeReaderData(null, JSON.parse(ld));
        if (lb) {
          this.bookEntries = JSON.parse(lb);
          this.bookEntries.forEach(be => { be.title = cleanBookTitle(be.title || (be.name || '').replace(/\.(epub|txt)$/i, '')); });
        }
        if (this.bookEntries && this.bookEntries.length) {
          hasCache = true;
          this.render();
        }
      } catch (_) {}
      if (!hasCache) {
        this.rootEl.empty();
        const lw = this.rootEl.createDiv('mr-login-wrap');
        const box = lw.createDiv('mr-chuba-loader');
        box.createEl('img', { cls: 'mr-chuba-wobble', attr: { src: './journal/chuba-face.jpg', alt: '初八' } });
        const quotes = [
          '“满纸荒唐言，一把辛酸泪。”',
          '“世界上只有一种真正的英雄主义，就是认清生活的真相后依然热爱它。”',
          '“所有的大人都曾经是小孩，虽然只有少数人记得。”',
          '“人生是旷野，今天也慢慢读几页吧。”',
        ];
        box.createDiv({ cls: 'mr-chuba-quote', text: quotes[Math.floor(Math.random() * quotes.length)] });
        const bar = box.createDiv('mr-chuba-bar');
        bar.createDiv('mr-chuba-bar-fill');
      }

      // Load fonts & papers in background
      this.loadFonts();
      this.loadPapers();

      // Silently sync reader-data.json and book list from GitHub
      try {
        const [r, list] = await Promise.all([
          gh.loadReaderData(),
          gh.listDir('books').catch(() => null),
        ]);
        if (r) {
          this.remoteSha = r.sha;
          if (r.data) this.data = mergeReaderData(null, r.data);
          if (this.data.settings?.geminiKey && !gh.geminiKey()) gh.setGeminiKey(this.data.settings.geminiKey);
          if (this.data.settings?.aiPersona && !gh.aiPersona()) gh.setAiPersona(this.data.settings.aiPersona);
          try { localStorage.setItem('mr_local_data', JSON.stringify(this.data)); } catch (_) {}
        }
        if (Array.isArray(list)) {
          const storySet = new Set(list.filter(x => x.name.endsWith('.story.json')).map(x => x.name));
          const charMdSet = new Set(list.filter(x => x.name.endsWith('.characters.md')).map(x => x.name));
          const charImgSet = new Set(list.filter(x => x.name.endsWith('.characters.png')).map(x => x.name));
          const transSet = new Set(list.filter(x => x.name.endsWith('.translation.json')).map(x => x.name));
          this.bookEntries = list
            .filter(x => /\.(epub|txt)$/i.test(x.name))
            .map(x => {
              const base = x.name.replace(/\.(epub|txt)$/i, '');
              return {
                name: x.name,
                title: cleanBookTitle(base),
                repoPath: `books/${x.name}`,
                vaultPath: `04-兴趣/图书/${x.name}`,
                storyPath: storySet.has(`${base}.story.json`) ? `books/${base}.story.json` : null,
                charMdPath: charMdSet.has(`${base}.characters.md`) ? `books/${base}.characters.md` : null,
                charImgPath: charImgSet.has(`${base}.characters.png`) ? `books/${base}.characters.png` : null,
                translationPath: transSet.has(`${base}.translation.json`) ? `books/${base}.translation.json` : null
              };
            });
          localStorage.setItem('mr_book_entries', JSON.stringify(this.bookEntries));
        }
      } catch (e) {
        if (String(e.message).includes('401')) throw e;
        if (!hasCache) Notice('离线模式：使用本地缓存数据');
      }

      setInterval(() => this.persistTime(false), 30000);
      if (!this.activeBook && !this.activeArchive) this.render();
    }

    async loadFonts() {
      this._loadedFonts = this._loadedFonts || new Set();
      const loadFF = async (fam, path) => {
        if (this._loadedFonts.has(fam)) return;
        this._loadedFonts.add(fam);
        try {
          const buf = await gh.fetchRaw(path, true);
          const ff = new FontFace(fam, buf, { style: 'normal', weight: '400' });
          await ff.load();
          document.fonts.add(ff);
          // Also register @font-face data URL so iOS Safari Print/PDF embeds the exact same font
          const dataUrl = await new Promise((res) => {
            const fr = new FileReader();
            fr.onload = () => res(fr.result || '');
            fr.onerror = () => res('');
            fr.readAsDataURL(new Blob([buf], { type: 'font/ttf' }));
          });
          if (dataUrl) {
            const stEl = document.createElement('style');
            stEl.textContent = `@font-face { font-family: '${fam}'; src: url('${dataUrl}') format('truetype'); font-weight: 400; font-style: normal; }`;
            document.head.appendChild(stEl);
          }
        } catch (e) { this._loadedFonts.delete(fam); }
      };
      this._loadFF = loadFF;
      this.applyCommentFont();
      loadFF('MRHandMy', 'fonts/MindyHand-Full-large.ttf');
      loadFF('MindyReaderHand', 'fonts/MindyHand-Full-large.ttf');
      loadFF('KingHwaOldSong-GJ', 'fonts/京華老宋体-GJ古籍表字形.ttf');
      // Load custom fonts cleanly so spines & open book always have distinct fonts
      ['my', 'weiwandai', 'danren', 'ziyoushi'].forEach(id => {
        if (id !== 'my') this.ensureCommentFont(id);
      });
    }

    async ensureCommentFont(id) {
      const map = {
        weiwandai: ['MRHandWeiwandai', 'fonts/我们未完待续手写体.ttf'],
        danren: ['MRHandDanren', 'fonts/淡人的低饱和手写体-1.ttf'],
        ziyoushi: ['MRHandZiyoushi', 'fonts/爱的自由诗手写体-1.ttf'],
      };
      const item = map[id];
      if (item && this._loadFF) await this._loadFF(item[0], item[1]);
    }

    curCommentFont() {
      const st = this.activeBook ? this.bookState(this.activeBook.vaultPath) : null;
      return (st && st.commentFont) || this.data?.settings?.commentFont || 'my';
    }

    applyCommentFont() {
      const famMap = {
        my: `'MRHandMy', 'MindyReaderHand', serif`,
        weiwandai: `'MRHandWeiwandai', 'MRHandMy', serif`,
        danren: `'MRHandDanren', 'MRHandMy', serif`,
        ziyoushi: `'MRHandZiyoushi', 'MRHandMy', serif`,
      };
      const fam = famMap[this.curCommentFont()] || famMap.my;
      document.documentElement.style.setProperty('--mr-hand-me', fam);
      document.documentElement.style.setProperty('--mr-hand-ai', fam);
      const r = document.querySelector('.mr-root');
      if (r) { r.style.setProperty('--mr-hand-me', fam); r.style.setProperty('--mr-hand-ai', fam); }
    }

    normalizePaperId(id) {
      const map = { white: 'paper-white', cream: 'paper-cream', xuan: 'paper-xuan', kraft: 'paper-kraft', aged: 'paper-oldbook', oldbook: 'paper-oldbook' };
      const v = map[id] || id;
      return PAPER_WALLPAPERS.some(p => p.id === v) ? v : 'paper-white';
    }

    async loadPapers() {
      for (const p of PAPER_WALLPAPERS) {
        if (!p.file) continue;
        try {
          if (p.local) {
            this.paperUrls[p.file] = p.file;
          } else {
            const buf = await gh.fetchRaw(p.file, true);
            this.paperUrls[p.file] = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }));
          }
          const curId = this.normalizePaperId(this.data.settings?.bgPaper || this.data.settings?.bgMode || 'paper-white');
          if (curId === p.id) this.applyPaperBg();
        } catch (e) {}
      }
    }

    applyPaperBg() {
      const root = document.querySelector('.mr-root');
      if (!root) return;
      if (!this.activeBook && !this.activeArchive) {
        root.style.backgroundImage = '';
        root.style.backgroundColor = '';
        root.style.removeProperty('--mr-paper-img');
        root.style.removeProperty('--mr-paper-bg');
        return;
      }
      const cfg = this.data.settings || {};
      const isPaper = !cfg.bgMode || cfg.bgMode === 'paper' || cfg.bgMode === 'paper-random' || /^paper-/.test(cfg.bgMode);
      if (isPaper) {
        const pid = this.normalizePaperId(/^paper-(?!random)/.test(cfg.bgMode || '') ? cfg.bgMode : (cfg.bgPaper || cfg.bgPaperCurrent || 'paper-white'));
        const p = PAPER_WALLPAPERS.find(x => x.id === pid) || PAPER_WALLPAPERS[0];
        if (p.id === 'system') {
          root.style.backgroundImage = '';
          root.style.backgroundColor = '';
          root.style.removeProperty('--mr-paper-img');
          root.style.removeProperty('--mr-paper-bg');
          return;
        }
        const u = this.paperUrls[p.file];
        if (u) {
          root.style.backgroundImage = `url("${u}")`;
          root.style.backgroundSize = 'cover';
          root.style.backgroundPosition = 'center';
          root.style.backgroundAttachment = 'fixed';
          root.style.setProperty('--mr-paper-img', `url("${u}")`);
        } else {
          root.style.backgroundImage = '';
          root.style.removeProperty('--mr-paper-img');
        }
        root.style.backgroundColor = p.bg;
        root.style.setProperty('--mr-paper-bg', p.bg);
      } else {
        root.style.backgroundImage = '';
        root.style.backgroundColor = '';
        root.style.removeProperty('--mr-paper-img');
        root.style.removeProperty('--mr-paper-bg');
      }
    }

    async saveAll(syncRemote = true, waitRemote = false) {
      localStorage.setItem('mr_local_data', JSON.stringify(this.data));
      if (!syncRemote || !gh.token()) return;
      const runPush = async () => {
        if (this.syncing) { this._syncPending = true; return; }
        this.syncing = true;
        try {
          try {
            this.remoteSha = await gh.saveReaderData(this.data, this.remoteSha);
          } catch (e) {
            if (e.status === 409 || e.status === 422) {
              const r = await gh.loadReaderData();
              this.data = mergeReaderData(this.data, r.data);
              localStorage.setItem('mr_local_data', JSON.stringify(this.data));
              this.remoteSha = await gh.saveReaderData(this.data, r.sha);
            } else {
              throw e;
            }
          }
        } catch (e) {
          // silent offline save
        } finally {
          this.syncing = false;
          if (this._syncPending) {
            this._syncPending = false;
            runPush();
          }
        }
      };
      if (waitRemote) {
        if (this._syncTimer) { clearTimeout(this._syncTimer); this._syncTimer = null; }
        await runPush();
      } else {
        if (this._syncTimer) clearTimeout(this._syncTimer);
        this._syncTimer = setTimeout(() => { this._syncTimer = null; runPush(); }, 600);
      }
    }

    async manualSync() {
      Notice('正在与 GitHub 双向同步…');
      try {
        const r = await gh.loadReaderData();
        this.data = mergeReaderData(this.data, r.data);
        localStorage.setItem('mr_local_data', JSON.stringify(this.data));
        this.remoteSha = await gh.saveReaderData(this.data, r.sha);
        Notice('同步完成 ✓');
        this.render();
      } catch (e) {
        Notice('同步失败：' + e.message);
      }
    }

    async persistTime(syncRemote = true) {
      if (!this.activeBook) return;
      const st = this.bookState(this.activeBook.vaultPath);
      const wrap = document.querySelector('.mr-body-wrap');
      if (wrap && this._lastRenderedChap === this.idx) {
        st.chapterIdx = this.idx;
        const maxS = Math.max(1, wrap.scrollHeight - wrap.clientHeight);
        st.scrollRatio = wrap.scrollTop / maxS;
      } else {
        st.chapterIdx = this.idx;
      }
      this.data.lastActivePath = this.activeBook.vaultPath;
      this.data.lastStoryMode = !!this.storyMode;
      st.lastReadAt = Date.now();
      const today = todayKey();
      if (st.readTodayDate !== today) { st.readTodayDate = today; st.readTodaySec = 0; }
      const el = this.timerPaused ? 0 : Math.floor((Date.now() - this.startedAt) / 1000);
      this.startedAt = Date.now();
      if (el > 0) {
        st.readTotalSec = (st.readTotalSec || 0) + el;
        st.readTodaySec = (st.readTodaySec || 0) + el;
        this.data.dailyLog = this.data.dailyLog || {};
        const prevD = this.data.dailyLog[today] || { sec: 0, bookPath: this.activeBook.vaultPath };
        this.data.dailyLog[today] = { sec: (prevD.sec || 0) + el, bookPath: this.activeBook.vaultPath };
      }
      await this.saveAll(syncRemote);
    }

    updateTimerEl() {
      const el = document.querySelector('.mr-timer');
      if (!el || !this.activeBook) return;
      const st = this.bookState(this.activeBook.vaultPath);
      const delta = this.timerPaused ? 0 : Math.floor((Date.now() - this.startedAt) / 1000);
      const todayBase = st.readTodayDate === todayKey() ? (st.readTodaySec || 0) : 0;
      const prefix = this.timerPaused ? '⏸ ' : '⏱ ';
      const suffix = this.timerPaused ? '（已暂停）' : '';
      el.textContent = `${prefix}今日 ${fmtTime(todayBase + delta)} · 累计 ${fmtTime((st.readTotalSec || 0) + delta)}${suffix}`;
      el.classList.toggle('is-paused', !!this.timerPaused);
    }

    async openBook(entry) {
      Notice(`正在打开《${entry.title}》…`);
      try {
        const buf = await gh.fetchRaw(entry.repoPath, true);
        let parsed;
        if (/\.txt$/i.test(entry.name)) {
          const txt = new TextDecoder('utf-8').decode(new Uint8Array(buf));
          const paras = txt.split(/\r?\n+/).map(s => s.trim()).filter(Boolean);
          parsed = { title: entry.title, chapters: [{ title: entry.title, paras }] };
        } else {
          parsed = await parseEpub(buf, entry.title);
        }
        let storyByTitle = {}, storyModeType = '', relations = null;
        let translationChapters = [], charMdText = null, charImgUrl = null;
        if (entry.storyPath) {
          try {
            const sBuf = await gh.fetchRaw(entry.storyPath, false);
            const sj = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(sBuf)));
            storyModeType = sj.mode || '';
            relations = sj.relations || null;
            const chs = sj.chapters;
            if (Array.isArray(chs)) {
              chs.forEach(c => { if (c && c.title) storyByTitle[c.title.trim()] = c; });
            } else if (chs && typeof chs === 'object') {
              Object.entries(chs).forEach(([k, c]) => {
                if (!c) return;
                const t = (c.title || k).trim();
                storyByTitle[t] = Object.assign({ title: t }, c);
              });
            }
          } catch (e) {}
        }
        if (entry.translationPath) {
          try {
            const tBuf = await gh.fetchRaw(entry.translationPath, false);
            const tj = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(tBuf)));
            const chs = tj && tj.chapters;
            if (Array.isArray(chs)) {
              translationChapters = chs.filter(Boolean).map((c, i) => ({ key: c.title || `第${i + 1}章`, title: c.title || `第${i + 1}章`, paras: Array.isArray(c.paras) ? c.paras : [] }));
            } else if (chs && typeof chs === 'object') {
              Object.entries(chs).forEach(([k, c]) => {
                if (!c) return;
                translationChapters.push({ key: k, title: (c.title || k).trim(), paras: Array.isArray(c.paras) ? c.paras : [] });
              });
            }
          } catch (e) {}
        }
        if (entry.charMdPath) {
          try {
            const mBuf = await gh.fetchRaw(entry.charMdPath, true);
            charMdText = new TextDecoder('utf-8').decode(new Uint8Array(mBuf));
          } catch (e) {}
        }
        if (entry.charImgPath) {
          try {
            const iBuf = await gh.fetchRaw(entry.charImgPath, true);
            charImgUrl = URL.createObjectURL(new Blob([iBuf], { type: 'image/png' }));
          } catch (e) {}
        }
        const isVernacular = storyModeType === 'vernacular' || /红楼梦/.test(entry.title || '');
        this.activeBook = Object.assign({}, entry, parsed, { storyByTitle, isVernacular, relations, translationChapters, charMdText, charImgUrl });
        const st = this.bookState(entry.vaultPath);
        st.totalChapters = parsed.chapters.length;
        this.idx = Math.min(st.chapterIdx || 0, Math.max(0, parsed.chapters.length - 1));
        this.transIdx = Math.min(this.idx, Math.max(0, translationChapters.length - 1));
        this.data.lastActivePath = entry.vaultPath;
        this.startedAt = Date.now();
        this.timerPaused = true;
        await this.ensureCommentFont(this.curCommentFont());
        this.applyCommentFont();
        this.render();
      } catch (e) {
        Notice('打开失败：' + e.message);
      }
    }

    isChapterBubbleOn(st, chapIdx) {
      const ov = st && st.chapterBubbleEnabled && st.chapterBubbleEnabled[chapIdx];
      return typeof ov === 'boolean' ? ov : !!this.data.settings.bubbleEnabled;
    }

    isMobileFitActive() {
      if (this.data?.settings?.pageMode === 'flow') return true;
      const isPhone = window.innerWidth <= 560;
      if (!isPhone) return false;
      return localStorage.getItem('mr_mobile_fit') !== '0';
    }

    paginateBodyIntoSheets(bodyEl) {
      if (!bodyEl || !bodyEl.isConnected) return;
      if (/活着/.test(this.activeBook?.title || '')) return;
      const inPrint = !!bodyEl.closest('#mr-print-stage');
      if (!inPrint && this.isMobileFitActive() && this.data?.settings?.pageMode !== 'page') return;
      const kids = Array.from(bodyEl.children).filter(el => !el.classList.contains('mr-a4-sheet'));
      if (!kids.length) return;
      const tpMeasure = this.curTypoPrefs(this.idx);
      const textW = Math.max(320, 960 - (tpMeasure.sheetPadX ?? 200) * 2);
      const prevW = bodyEl.style.width, prevMW = bodyEl.style.maxWidth;
      bodyEl.style.width = `${textW}px`;
      bodyEl.style.maxWidth = `${textW}px`;
      const padY = tpMeasure.padY ?? 20;
      const maxContentH = Math.max(400, 1205 - 56 - padY * 2);
      const splitSlot = (el, remH) => {
        const pEl = el.classList?.contains('mr-para-slot') && el.querySelector('p');
        if (!pEl || remH < 44 || el.querySelector('.mr-ann-edge-top, .mr-ann-edge-bottom')) return null;
        const origHtml = pEl.innerHTML;
        const p2 = pEl.cloneNode(false);
        p2.style.textIndent = '0';
        const measureH = () => Math.round(el.getBoundingClientRect().height || el.offsetHeight || 0);
        while (measureH() > remH && pEl.lastChild) {
          const last = pEl.lastChild;
          if (last.nodeType === 3) {
            const full = last.textContent;
            let lo = 0, hi = full.length, best = 0;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              last.textContent = full.slice(0, mid);
              if (measureH() <= remH) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
            }
            if (best <= 0) {
              pEl.removeChild(last);
              p2.insertBefore(document.createTextNode(full), p2.firstChild);
            } else {
              last.textContent = full.slice(0, best);
              const rest = full.slice(best);
              if (rest) p2.insertBefore(document.createTextNode(rest), p2.firstChild);
              break;
            }
          } else {
            pEl.removeChild(last);
            p2.insertBefore(last, p2.firstChild);
          }
        }
        if (pEl.textContent.trim().length < 8 || !p2.textContent.trim()) {
          pEl.innerHTML = origHtml;
          return null;
        }
        const el2 = document.createElement('div');
        el2.className = el.className;
        if (el.dataset.para !== undefined) el2.dataset.para = el.dataset.para;
        el2.appendChild(p2);
        el.querySelectorAll('.mr-inline-thread[data-ann-id]').forEach(box => {
          if (p2.querySelector(`mark[data-ann="${box.dataset.annId}"]`)) el2.appendChild(box);
        });
        el.parentNode.insertBefore(el2, el.nextSibling);
        return el2;
      };
      const groups = [[]];
      let curH = 0;
      const queue = [...kids];
      while (queue.length) {
        const el = queue.shift();
        const h = Math.max(18, Math.round(el.getBoundingClientRect().height || el.offsetHeight || 28));
        if (groups[groups.length - 1].length > 0 && curH + h > maxContentH) {
          const remH = maxContentH - curH;
          const restEl = splitSlot(el, remH);
          if (restEl) {
            groups[groups.length - 1].push(el);
            groups.push([]);
            curH = 0;
            queue.unshift(restEl);
            continue;
          }
          groups.push([el]);
          curH = h;
        } else {
          groups[groups.length - 1].push(el);
          curH += h;
        }
      }
      bodyEl.style.width = prevW;
      bodyEl.style.maxWidth = prevMW;
      bodyEl.classList.add('is-a4-paged');
      groups.forEach((grp, gi) => {
        const sheet = document.createElement('div');
        sheet.className = 'mr-a4-sheet';
        sheet.style.minHeight = '1205px';
        grp.forEach(el => sheet.appendChild(el));
        const num = document.createElement('div');
        num.className = 'mr-sheet-num';
        num.textContent = `第 ${gi + 1} 页 / 共 ${groups.length} 页`;
        sheet.appendChild(num);
        bodyEl.appendChild(sheet);
      });
      bodyEl.querySelectorAll('.mr-inline-thread[data-ann-id]').forEach(box => {
        const mk = box.parentElement && box.parentElement.querySelector(`mark[data-ann="${box.dataset.annId}"]`);
        if (mk) box.style.top = `${mk.offsetTop}px`;
      });
      if (!inPrint && bodyEl.parentElement && this.data?.settings?.pageMode !== 'page') {
        const applyZoom = () => {
          if (!bodyEl.isConnected) return;
          const vpEl = bodyEl.closest('.mr-page-vp');
          const wrapEl = bodyEl.closest('.mr-body-wrap') || bodyEl.parentElement;
          const cs = getComputedStyle(wrapEl);
          const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
          const wrapW = Math.max(280, (wrapEl.clientWidth || window.innerWidth) - padX - 4);
          const z = wrapW < 960 ? Math.floor((wrapW / 960) * 1000) / 1000 : 1;
          if (z < 1) {
            bodyEl.style.transformOrigin = 'top left';
            bodyEl.style.transform = `scale(${z})`;
            if (vpEl) { vpEl.style.width = `${Math.round(960 * z)}px`; vpEl.style.height = `${Math.round(bodyEl.offsetHeight * z)}px`; }
          } else {
            bodyEl.style.transform = ''; bodyEl.style.transformOrigin = '';
            if (vpEl) { vpEl.style.width = '960px'; vpEl.style.height = ''; }
          }
          const rail = document.querySelector('.mr-tab-rail');
          if (rail) {
            const br = bodyEl.getBoundingClientRect();
            rail.style.right = `${Math.max(2, Math.round(window.innerWidth - br.right - 34))}px`;
          }
        };
        applyZoom();
        if (this._a4ZoomHandler) window.removeEventListener('resize', this._a4ZoomHandler);
        this._a4ZoomHandler = applyZoom;
        window.addEventListener('resize', this._a4ZoomHandler);
      }
    }

    paraHtml(t, paraIdx) {
      const st = this.bookState(this.activeBook.vaultPath);
      const findRange = (str, q, occ = 0) => {
        if (!str || !q) return null;
        let pos = 0, s = -1, lastS = -1;
        for (let k = 0; k <= (occ || 0); k++) {
          s = str.indexOf(q, pos);
          if (s < 0) break;
          lastS = s;
          pos = s + 1;
        }
        if (lastS >= 0) return { start: lastS, end: lastS + q.length };
        const stripFn = s => s.replace(/\[\d+\]|〔[一二三四五六七八九十百千\d]+〕/g, '');
        const nq = stripFn(q).replace(/\s+/g, '');
        if (!nq) return null;
        let nt = '';
        const idxMap = [];
        for (let i = 0; i < str.length; i++) {
          const fnM = str.slice(i).match(/^(\[\d+\]|〔[一二三四五六七八九十百千\d]+〕)/);
          if (fnM) { i += fnM[0].length - 1; continue; }
          if (!/\s/.test(str[i])) { nt += str[i]; idxMap.push(i); }
        }
        let npos = 0, ns = -1, lastNs = -1;
        for (let k = 0; k <= (occ || 0); k++) {
          ns = nt.indexOf(nq, npos);
          if (ns < 0) break;
          lastNs = ns;
          npos = ns + 1;
        }
        if (lastNs < 0) return null;
        return { start: idxMap[lastNs], end: idxMap[lastNs + nq.length - 1] + 1 };
      };
      const anns = (st.annotations || []).filter(a => a.chapterIdx === this.idx && a.paraIdx === paraIdx && a.quote && (this.storyMode ? a.mode === 'story' : (!a.mode || a.mode === 'orig')));
      const spans = [];
      for (const a of anns) {
        const rg = findRange(t, a.quote, a.occ || 0);
        if (rg) spans.push({ start: rg.start, end: rg.end, ann: a });
      }
      const linkifyFootnotes = (htmlStr) => {
        const fnMap = this._curFootnotes;
        if (!fnMap || !Object.keys(fnMap).length) return htmlStr;
        if (/^\s*(?:\[\d+\]|〔[一二三四五六七八九十百千\d]+〕)/.test(t)) return htmlStr;
        return htmlStr.replace(/(<[^>]+>)|(\[\d+\]|〔[一二三四五六七八九十百千\d]+〕)/g, (m, tag, ref) => {
          if (tag) return tag;
          return fnMap[ref] ? `<sup class="mr-fn-ref" data-fn="${escHtml(ref)}">${escHtml(ref)}</sup>` : m;
        });
      };
      if (!spans.length) return linkifyFootnotes(this.data.settings.bionic ? bionicHtml(t) : escHtml(t));
      const pts = new Set([0, t.length]);
      spans.forEach(sp => { pts.add(sp.start); pts.add(sp.end); });
      const bounds = Array.from(pts).sort((a, b) => a - b);
      let out = '';
      for (let i = 0; i < bounds.length - 1; i++) {
        const s = bounds[i], e = bounds[i + 1];
        if (s >= e) continue;
        const seg = t.slice(s, e);
        let chunk = this.data.settings.bionic ? bionicHtml(seg) : escHtml(seg);
        const active = spans.filter(sp => sp.start <= s && sp.end >= e).sort((a, b) => (a.end - a.start) - (b.end - b.start));
        for (const sp of active) {
          const col = annCommentColor(sp.ann);
          const rawPen = sp.ann.pen || 'highlight';
          const pen = rawPen === 'hl' ? 'highlight' : rawPen === 'under' ? 'underline' : rawPen;
          let svgStyle = '';
          if (pen === 'underline' || pen === 'wave' || pen === 'strike') {
            const rawSvg = pen === 'wave'
              ? `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="11" viewBox="0 0 140 11"><path d="M1 6.5C4.5 4 7.5 4 11 6.5C14.5 9 17.5 9 21 6.5C24.5 4 27.5 4 31 6.5C34.5 9 37.5 9 41 6.5C44.5 4 47.5 4 51 6.5C54.5 9 57.5 9 61 6.5C64.5 4 67.5 4 71 6.5C74.5 9 77.5 9 81 6.5C84.5 4 87.5 4 91 6.5C94.5 9 97.5 9 101 6.5C104.5 4 107.5 4 111 6.5C114.5 9 117.5 9 121 6.5C124.5 4 127.5 4 131 6.5C134.5 9 137.5 9 139 7" fill="none" stroke="${col}" stroke-width="1.7" stroke-linecap="round"/></svg>`
              : pen === 'underline'
              ? `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="9" viewBox="0 0 140 9"><path d="M2 5.8C14 4.6 26 6.8 40 5.2C54 3.8 70 6.6 84 5C98 3.6 112 6.4 124 5C130 4.4 136 5.6 138 5.2" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round"/></svg>`
              : `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="10" viewBox="0 0 140 10"><path d="M2 5C22 4.4 46 5.6 70 4.8C94 4 116 5.6 138 4.6" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round"/></svg>`;
            svgStyle = `;--mr-svg:url(data:image/svg+xml;base64,${btoa(rawSvg)})`;
          }
          const cmtCnt = Array.isArray(sp.ann.messages) ? sp.ann.messages.length : (sp.ann.note ? 1 : 0);
          const cmtAttr = cmtCnt > 0 ? ` data-cmt-cnt="${cmtCnt}"` : '';
          chunk = `<mark class="mr-pen mr-pen-${pen}" data-ann="${escHtml(sp.ann.id)}"${cmtAttr} style="--mr-ann:${col}${svgStyle}">${chunk}</mark>`;
        }
        out += chunk;
      }
      return linkifyFootnotes(out);
    }

    render() {
      const oldWrap = this.rootEl && this.rootEl.querySelector('.mr-body-wrap');
      const sameChap = !!(oldWrap && this.activeBook && !this.activeArchive && this._lastRenderedBook === this.activeBook.vaultPath && this._lastRenderedChap === this.idx);
      const keepScrollTop = sameChap ? oldWrap.scrollTop : null;
      if (sameChap) {
        const stCur = this.bookState(this.activeBook.vaultPath);
        stCur.scrollRatio = oldWrap.scrollTop / Math.max(1, oldWrap.scrollHeight - oldWrap.clientHeight);
      }
      const cfg = this.data.settings;
      const isDark = this.isDarkEffective();
      document.body.className = isDark ? 'theme-dark' : 'theme-light';
      document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
      document.documentElement.style.backgroundColor = isDark ? '#141416' : '#FFFFFF';
      const mc = document.querySelector('meta[name="theme-color"]');
      if (mc) mc.setAttribute('content', isDark ? '#141416' : '#FFFFFF');
      const accentKey = localStorage.getItem('mr_global_accent') || 'ios-blue';
      const accentMap = {
        'ios-blue': ['#007AFF', '#0A84FF'],
        'oneui-blue': ['#0381FE', '#3E9EFF'],
        'mint': ['#30B0C7', '#40CBE0'],
        'lavender': ['#5E5CE6', '#7D7AFF'],
        'pink': ['#E6678E', '#F08CAE'],
        'graphite': ['#636366', '#98989D'],
        'peach': ['#FF9F0A', '#FFD60A'],
        'brown': ['#636366', '#98989D'],
      };
      const pair = accentMap[accentKey] || accentMap['ios-blue'];
      const actCol = cfg.accentColor || (isDark ? pair[1] : pair[0]);
      document.documentElement.style.setProperty('--interactive-accent', actCol);
      document.documentElement.style.setProperty('--mr-accent', actCol);
      this.rootEl.empty();
      const root = this.rootEl.createDiv('mr-root');
      if (!this.activeBook && !this.activeArchive) {
        root.createDiv({ cls: 'mr-ver-tag', text: APP_VERSION });
      }
      root.classList.toggle('mr-is-dark', isDark);
      root.classList.toggle('mr-is-light', !isDark);
      root.classList.toggle('mr-font-jinghua', cfg.fontFamily === 'jinghua');
      root.classList.toggle('mr-immersive', !!this._immersive);
      this.applyCommentFont();
      const isPhoneFlow = this.isMobileFitActive();
      const isPageMode = cfg.pageMode === 'page' && !isPhoneFlow;
      root.classList.toggle('mr-page-mode', isPageMode);
      root.classList.toggle('mr-phone-flow', isPhoneFlow);
      this._lastPhoneFlow = isPhoneFlow;
      if (!cfg.bgMode) cfg.bgMode = 'paper';
      const useBookPaper = !!(this.activeBook || this.activeArchive) && (cfg.bgMode === 'paper' || cfg.bgMode === 'paper-random' || /^paper-/.test(cfg.bgMode));
      root.classList.toggle('mr-bg-paper', useBookPaper);
      if (useBookPaper) {
        this.applyPaperBg();
      } else {
        root.style.backgroundImage = '';
        root.style.backgroundColor = '';
        root.style.removeProperty('--mr-paper-img');
        root.style.removeProperty('--mr-paper-bg');
      }

      if (this.activeArchive) {
        this.renderArchiveView(root);
        return;
      }

      if (!this.activeBook) {
        this._lastRenderedBook = null; this._lastRenderedChap = null;
        this.renderShelf(root);
        return;
      }
      this._lastRenderedBook = this.activeBook.vaultPath;
      this._lastRenderedChap = this.idx;

      // Top bar (clean single-row reader header inspired by modern mobile readers)
      const top = root.createDiv('mr-topbar');
      const shelfBtn = top.createEl('button', { cls: 'mr-icon-btn mr-topbar-keep', text: '‹' });
      shelfBtn.title = '返回书架';
      shelfBtn.onclick = async () => { await this.persistTime(); this.activeBook = null; window.scrollTo(0, 0); this.render(); };
      const cleanBookTitle = (this.activeBook.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || this.activeBook.title;
      top.createSpan({ cls: 'mr-title', text: cleanBookTitle });
      top.createSpan('mr-spacer');

      if (this.activeBook.isVernacular) {
        const stBtn = top.createEl('button', { cls: 'mr-btn' + (this.storyMode ? ' on' : ''), text: this.storyMode ? '白话' : '原版' });
        stBtn.title = '切换文言原版 / 现代白话文全文';
        stBtn.onclick = async () => { this.translationMode = false; this.storyMode = !this.storyMode; await this.persistTime(); this.render(); };
      } else if (Object.keys(this.activeBook.storyByTitle || {}).length) {
        const stBtn = top.createEl('button', { cls: 'mr-btn' + (this.storyMode ? ' on' : ''), text: this.storyMode ? '剧情' : '原版' });
        stBtn.onclick = async () => { this.translationMode = false; this.storyMode = !this.storyMode; await this.persistTime(); this.render(); };
      }
      if ((this.activeBook.translationChapters || []).length) {
        const trBtn = top.createEl('button', { cls: 'mr-btn mr-topbar-keep' + (this.translationMode ? ' on' : ''), text: this.translationMode ? '英文' : '中译' });
        trBtn.title = '切换英文原版 / 中译版';
        trBtn.onclick = async () => { this.translationMode = !this.translationMode; if (this.translationMode) this.storyMode = false; await this.persistTime(); this.render(); };
      }
      const tocBtn = top.createEl('button', { cls: 'mr-icon-btn' + (this.drawer === 'toc' ? ' on' : ''), text: '☰' });
      tocBtn.title = '目录';
      tocBtn.onclick = () => { this.drawer = this.drawer === 'toc' ? '' : 'toc'; this.render(); };

      const st = this.bookState(this.activeBook.vaultPath);

      const aaBtn = top.createEl('button', { cls: 'mr-btn', text: 'Aa' });
      aaBtn.title = '排版与阅读';
      aaBtn.onclick = () => this.openPrefsModal(root);

      const ttsBtn = top.createEl('button', { cls: 'mr-btn mr-topbar-keep' + (this._ttsActive ? ' on' : ''), text: this._ttsActive ? '听书中' : '听书' });
      ttsBtn.title = '逐句高亮朗读（支持调倍速与自动翻页）';
      ttsBtn.onclick = () => this.toggleTts(root, body);

      const immBtn = top.createEl('button', { cls: 'mr-btn mr-topbar-keep' + (this._immersive ? ' on' : ''), text: '纯读' });
      immBtn.title = '一键进入纯净流式全屏阅读（轻点页面中央退出回笔记版）';
      immBtn.onclick = () => {
        if (!this._immersive) {
          this._prePurePageMode = cfg.pageMode || 'scroll';
          if (window.innerWidth > 560) cfg.pageMode = 'flow';
          this._immersive = true;
          Notice('已进入纯净阅读 · 轻点页面中央退出', 1600);
        } else {
          this._immersive = false;
          if (this._prePurePageMode && window.innerWidth > 560) {
            cfg.pageMode = this._prePurePageMode;
            this._prePurePageMode = null;
          }
        }
        this.render();
      };

      const moreBtn = top.createEl('button', { cls: 'mr-icon-btn mr-topbar-keep' + (this.drawer === 'more' ? ' on' : ''), text: '⋯' });
      moreBtn.title = '更多';
      moreBtn.onclick = () => { this.drawer = this.drawer === 'more' ? '' : 'more'; this.render(); };

      if (this.drawer === 'more') {
        const pop = root.createDiv('mr-more-pop');
        const addItem = (label, fn, mobOnly = false) => {
          const r = pop.createDiv({ cls: 'mr-more-item' + (mobOnly ? ' mr-more-mobile-only' : ''), text: label });
          r.onclick = () => { this.drawer = ''; fn(); };
        };
        if (this.activeBook.isVernacular) {
          addItem(this.storyMode ? '切换原版' : '切换白话', async () => { this.translationMode = false; this.storyMode = !this.storyMode; await this.persistTime(); this.render(); }, true);
        } else {
          addItem(this.storyMode ? '切换原版' : '🎭 切换剧场版', async () => { this.translationMode = false; this.storyMode = !this.storyMode; await this.persistTime(); this.render(); });
        }
        addItem(this.translationMode ? '📖 切回原版' : '🌐 切换中译版', async () => {
          this.translationMode = !this.translationMode;
          if (this.translationMode) this.storyMode = false;
          await this.persistTime(); this.render();
        });
        if (!this.translationMode && !this.storyMode) {
          addItem(this.tapTranslateMode ? '🔤 关闭点段即译' : '🔤 开启点段即译（点段落旁「译」）', () => {
            this.tapTranslateMode = !this.tapTranslateMode;
            this.render();
            Notice(this.tapTranslateMode ? '已开启点段即译：点击段落末尾「译」即可展开中文' : '已关闭点段即译');
          });
        }
        addItem('👥 人物关系', () => { this.render(); this.openRelationsModal(document.querySelector('.mr-root')); });
        addItem('目录', () => { this.drawer = 'toc'; this.render(); }, true);
        addItem(`批注列表 (${(st.annotations || []).length})`, () => { this.drawer = 'anns'; this.render(); });
        addItem('贴纸画板', () => { this.drawer = 'stickers'; this.render(); });
        addItem('贴侧面书签', () => {
          this.render();
          const curP = document.querySelector('.mr-body [data-para]');
          this.openIndexTabModal(document.querySelector('.mr-root'), curP ? Number(curP.dataset.para) : 0, '');
        });
        addItem('排版与阅读 (Aa)', () => { this.render(); this.openPrefsModal(document.querySelector('.mr-root')); }, true);
        addItem('本章阅读笔记 / 便利贴', () => { this.render(); this.openChapterNoteModal(document.querySelector('.mr-root')); });
        addItem('导出 PDF（含批注）', () => { this.render(); this.openPdfExportModal(document.querySelector('.mr-root')); });
        addItem('与 Obsidian 双向同步', () => { this.render(); this.manualSync(); });
        addItem('设置 Gemini Key / Token', () => { this.render(); this.openKeyModal(document.querySelector('.mr-root')); });
      }

      const main = root.createDiv('mr-main');
      if (this.drawer === 'toc') {
        const dr = main.createDiv('mr-drawer mr-toc-drawer');
        dr.createDiv({ cls: 'mr-drawer-head', text: `目录（共 ${this.activeBook.chapters.length} 章）` });
        const hasTree = !!this.activeBook.hasTocHierarchy;
        this.activeBook.chapters.forEach((c, ci) => {
          const lv = hasTree ? Math.min(3, c.level || 0) : 0;
          const it = dr.createDiv({ cls: `mr-toc-item lv-${lv}` + (hasTree && lv === 0 ? ' is-parent' : '') + (ci === this.idx ? ' on' : '') });
          if (lv > 0) it.style.paddingLeft = `${10 + lv * 16}px`;
          const tSpan = it.createSpan({ text: (lv > 0 ? '· ' : '') + c.title });
          tSpan.style.flex = '1';
          const addFlag = it.createEl('button', { cls: 'mr-toc-add-flag', text: '🔖' });
          addFlag.title = '在此章贴一个透明书签';
          addFlag.onclick = ev => { ev.stopPropagation(); this.openIndexTabModal(root, 0, '', ci); };
          it.onclick = async () => { this.idx = ci; this.drawer = ''; st.scrollRatio = 0; st.pageRatio = 0; this._goLastPage = false; await this.persistTime(); this.render(); };

          const chapTabs = (st.indexTabs || []).filter(t => t.chapterIdx === ci);
          chapTabs.forEach((tb, cti) => {
            const sub = dr.createDiv('mr-toc-tab-sub');
            sub.style.paddingLeft = `${22 + lv * 16}px`;
            sub.style.setProperty('--tab-c', tb.color || '#5CE176');
            sub.createSpan({ cls: 'mr-index-tip' });
            const subTitle = tb.customLabel && tb.label ? tb.label : (`第 ${cti + 1} 个` + (tb.quote ? ` · ${tb.quote.slice(0, 12)}` : ''));
            sub.createSpan({ cls: 'mr-toc-tab-title', text: subTitle });
            const subDel = sub.createEl('button', { cls: 'mr-toc-tab-del', text: '×' });
            subDel.onclick = async ev => {
              ev.stopPropagation();
              const gi = (st.indexTabs || []).indexOf(tb);
              if (gi >= 0) st.indexTabs.splice(gi, 1);
              await this.saveAll();
              this.render();
            };
            sub.onclick = async () => {
              this.idx = ci;
              this.drawer = '';
              this._jumpToPara = tb.paraIdx || 0;
              st.scrollRatio = 0;
              await this.persistTime();
              this.render();
            };
          });
        });
      } else if (this.drawer === 'anns') {
        const dr = main.createDiv('mr-drawer');
        dr.createDiv({ cls: 'mr-drawer-head', text: `全部批注（${(st.annotations || []).length}）` });
        (st.annotations || []).slice().reverse().forEach(a => {
          const it = dr.createDiv('mr-ann-item');
          const rowTop = it.createDiv();
          rowTop.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
          rowTop.createDiv({ cls: 'mr-ann-q', text: `第 ${a.chapterIdx + 1} 章 · 「${a.quote}」` }).style.flex = '1';
          const btns = rowTop.createDiv();
          btns.style.cssText = 'display:flex;gap:4px;flex-shrink:0;';
          const edB = btns.createEl('button', { cls: 'mr-btn', text: '✎ 打开' });
          edB.title = '打开这条批注';
          edB.onclick = ev => {
            ev.stopPropagation();
            this.idx = a.chapterIdx;
            this.storyMode = (a.mode === 'story');
            this.drawer = '';
            this.render();
            this.openBubbleModal(document.querySelector('.mr-root'), a, false);
          };
          const rstAB = btns.createEl('button', { cls: 'mr-btn', text: '↺ 归位' });
          rstAB.title = '把批注/便利贴归位到原处';
          rstAB.onclick = async ev => {
            ev.stopPropagation();
            delete a.offset; delete a.offsetCompact; delete a.offsetPage;
            this.idx = a.chapterIdx;
            this.storyMode = (a.mode === 'story');
            this.drawer = '';
            await this.saveAll();
            this.render();
            Notice('已归位到原处 ✓', 1500);
          };
          const delB = btns.createEl('button', { cls: 'mr-btn', text: '🗑 删除' });
          delB.title = '删除这条批注';
          delB.onclick = async ev => {
            ev.stopPropagation();
            st.annotations = (st.annotations || []).filter(x => x.id !== a.id);
            await this.saveAll();
            this.render();
          };
          const txt = (a.messages || []).map(m => m.text).join(' / ');
          if (txt) it.createDiv({ cls: 'mr-ann-n', text: txt });
          it.onclick = () => { this.idx = a.chapterIdx; this.storyMode = (a.mode === 'story'); this.drawer = ''; this.render(); };
        });
        const stkNotes = (st.stickers || []).filter(s => s.kind === 'note' || s.kind === 'sketch');
        if (stkNotes.length) {
          const hd2 = dr.createDiv({ cls: 'mr-drawer-head', text: `🗒 便利贴与手绘（${stkNotes.length}）` });
          hd2.style.marginTop = '14px';
          stkNotes.slice().reverse().forEach(s => {
            const it = dr.createDiv('mr-ann-item');
            const rowTop = it.createDiv();
            rowTop.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
            const preview = s.kind === 'note' ? (s.text || '（空白便利贴）').slice(0, 42) : '🎨 手绘贴纸';
            rowTop.createDiv({ cls: 'mr-ann-q', text: `第 ${(s.chapterIdx || 0) + 1} 章 · ${preview}` }).style.flex = '1';
            const btns = rowTop.createDiv();
            btns.style.cssText = 'display:flex;gap:4px;flex-shrink:0;';
            const rstB = btns.createEl('button', { cls: 'mr-btn', text: '↺ 归位' });
            rstB.onclick = async ev => {
              ev.stopPropagation();
              s.x = 0; s.y = 80;
              this.idx = s.chapterIdx || 0;
              this.storyMode = (s.mode === 'story');
              this.drawer = '';
              await this.saveAll();
              this.render();
              Notice('便利贴已归位到书页中央 ✓', 1600);
            };
            if (s.kind === 'note') {
              const edB = btns.createEl('button', { cls: 'mr-btn', text: '✎ 编辑' });
              edB.onclick = ev => {
                ev.stopPropagation();
                this.idx = s.chapterIdx || 0;
                this.storyMode = (s.mode === 'story');
                this.drawer = '';
                this.render();
                this.openFloatingNoteModal(document.querySelector('.mr-root'), s);
              };
            }
            const delB = btns.createEl('button', { cls: 'mr-btn', text: '🗑' });
            delB.onclick = async ev => {
              ev.stopPropagation();
              st.stickers = (st.stickers || []).filter(x => x.id !== s.id);
              await this.saveAll();
              this.render();
            };
          });
        }
      } else if (this.drawer === 'stickers') {
        const dr = document.createElement('div');
        dr.className = 'mr-sticker-bar';
        root.insertBefore(dr, main);
        this.stickerColor = this.stickerColor || '#B03A2E';
        const cRow = dr.createDiv('mr-stk-colors');
        ANN_COLORS.slice(0, 7).forEach(c => {
          const dot = cRow.createEl('button', { cls: 'mr-color-dot' + (this.stickerColor === c.value ? ' on' : '') });
          dot.style.background = c.value;
          dot.onclick = () => {
            this.stickerColor = c.value;
            cRow.querySelectorAll('.mr-color-dot').forEach(x => x.classList.remove('on'));
            dot.classList.add('on');
          };
        });
        const sRow = dr.createDiv('mr-stk-items');
        const noteStickBtn = sRow.createEl('button', { cls: 'mr-btn', text: '📝 贴便利贴' });
        noteStickBtn.onclick = () => this.openFloatingNoteModal(root, null);
        const sketchStickBtn = sRow.createEl('button', { cls: 'mr-btn', text: '🎨 手写画板' });
        sketchStickBtn.title = '用 Apple Pencil 或手指画涂鸦/手写备忘录，贴到书页上';
        sketchStickBtn.onclick = () => this.openReaderSketchModal(root, null);
        NOTE_STICKERS.forEach(sk => {
          const b = sRow.createEl('button', { cls: 'mr-stk-pick' });
          if (sk.svg) b.innerHTML = sk.svg; else b.textContent = sk.text;
          b.style.color = this.stickerColor;
          b.onclick = async () => {
            const wrapEl = document.querySelector('.mr-body-wrap');
            const targetY = wrapEl ? (wrapEl.getBoundingClientRect().top + 180) : 220;
            const slots = Array.from(document.querySelectorAll('.mr-body .mr-para-slot'));
            let bestIdx = 0, bestDist = Infinity, relY = 16;
            slots.forEach((sl, idx) => {
              const r = sl.getBoundingClientRect();
              const d = targetY < r.top ? r.top - targetY : (targetY > r.bottom ? targetY - r.bottom : 0);
              if (d < bestDist) { bestDist = d; bestIdx = idx; relY = Math.round(Math.max(4, Math.min(r.height || 40, targetY - r.top))); }
            });
            st.stickers = st.stickers || [];
            st.stickers.push({ id: 's' + Date.now().toString(36), chapterIdx: this.idx, paraIdx: slots.length ? bestIdx : undefined, mode: this.storyMode ? 'story' : 'orig', kind: sk.id, color: this.stickerColor, x: 40, y: slots.length ? relY : Math.round((wrapEl ? wrapEl.scrollTop : 0) + 180), rot: 0, scale: 1 });
            await this.saveAll();
            this.render();
          };
        });
      }

      const wrap = main.createDiv('mr-body-wrap');
      wrap.addEventListener('click', ev => {
        if (!this._immersive) return;
        if (ev.target.closest('.mr-inline-thread, .mr-page-sticker, .mr-index-tab, .mr-selbar, .mr-btn, mark, button, a, input, textarea')) return;
        if (window.getSelection()?.toString()?.trim()) return;
        if (Math.abs(ev.clientX - window.innerWidth / 2) > window.innerWidth * 0.32) return;
        this._immersive = false;
        if (this._prePurePageMode && window.innerWidth > 560) {
          cfg.pageMode = this._prePurePageMode;
          this._prePurePageMode = null;
        }
        this.render();
      });
      const tp = this.curTypoPrefs(this.idx);
      wrap.style.setProperty('--mr-padx', `${tp.padX}px`);
      wrap.style.setProperty('--mr-pady', `${tp.padY}px`);
      wrap.style.setProperty('--mr-sheet-padx', `${tp.sheetPadX}px`);
      const vp = wrap.createDiv('mr-page-vp');
      const body = vp.createDiv('mr-body');
      body.style.fontSize = `${tp.fontSize}px`;
      body.style.setProperty('--mr-lh', String(tp.lineHeight));
      body.style.setProperty('--mr-pgap', `${tp.paraGap}px`);
      body.style.setProperty('--mr-sheet-padx', `${tp.sheetPadX}px`);
      if (cfg.fontFamily === 'songti') body.style.fontFamily = '"Songti SC", "STSong", "Noto Serif SC", serif';

      const curChap = this.activeBook.chapters[this.idx] || { title: '', paras: [] };
      const chapKey = (curChap.title || '').trim();
      const storyChap = this.storyMode ? this.activeBook.storyByTitle[chapKey] : null;
      const vParas = (this.activeBook.isVernacular && this.storyMode)
        ? ((storyChap && Array.isArray(storyChap.paras) && storyChap.paras.length ? storyChap.paras : null) || (st.vernacularCache && st.vernacularCache[chapKey]) || null)
        : null;
      this._curFootnotes = {};
      [...(curChap.paras || []), ...(vParas || [])].forEach(p => {
        const m = String(p || '').match(/^\s*(\[\d+\]|〔[一二三四五六七八九十百千\d]+〕)\s*([\s\S]+)$/);
        if (m) this._curFootnotes[m[1]] = m[0].trim();
      });
      body.addEventListener('click', ev => {
        const fnEl = ev.target && ev.target.closest('.mr-fn-ref');
        if (!fnEl) return;
        ev.stopPropagation();
        const fk = fnEl.dataset.fn;
        if (fk && this._curFootnotes && this._curFootnotes[fk]) {
          this.openFootnoteModal(root, fk, this._curFootnotes[fk]);
        }
      });

      const renderParaAnns = (slot, text, pi, totP) => {
        const pAnns = (st.annotations || []).filter(a => a.chapterIdx === this.idx && a.paraIdx === pi && (this.storyMode ? a.mode === 'story' : (!a.mode || a.mode === 'orig')) && ((a.messages && a.messages.length) || a.note));
        const isFirst = pi === 0, isLast = pi === totP - 1;
        pAnns.forEach((a, ai) => {
          const msgs = Array.isArray(a.messages) ? a.messages : (a.note ? [{ author: 'me', text: a.note }] : []);
          const qPos = (text || '').indexOf(a.quote || '');
          const nearSide = (qPos >= 0 && qPos > (text || '').length / 2) ? 'right' : 'left';
          const edgeCls = isFirst ? ' mr-ann-edge-top' : (isLast ? ' mr-ann-edge-bottom' : '');
          msgs.forEach((m, mi) => {
            if (m.hideOnPage) return;
            const isAi = m.author && m.author !== 'me';
            const tgt = mi === 0 ? a : m;
            const side = (mi > 0 && isAi) ? (nearSide === 'left' ? 'right' : 'left') : nearSide;
            const isSticky = a.noteStyle === 'sticky';
            const box = slot.createDiv(`mr-inline-thread mr-ann-near-${side}${edgeCls}${isSticky ? ' is-sticky-note' : ''}`);
            box.dataset.annId = a.id;
            if (isSticky) {
              box.style.setProperty('--mr-sticky-bg', a.stickyBg || '#FFF6C7');
              if (a.stickyFontSize) box.style.setProperty('--mr-sticky-fs', `${a.stickyFontSize}px`);
            }
            if (!isFirst && !isLast && (ai > 0 || mi > 0)) box.style.marginTop = `${(ai + mi) * 48}px`;
            box.style.setProperty('--mr-ann', annCommentColor(a));
            const rot = (typeof tgt.stickyRot === 'number') ? tgt.stickyRot : (((annHash(a) + mi * 5) % 13 - 6) / 10);
            const offObj = tgt.offset || tgt.offsetCompact || tgt.offsetPage;
            const rawOff = (offObj && typeof offObj.x === 'number') ? offObj : { x: 0, y: (mi > 0 && !isAi) ? mi * 46 : 0 };
            const off = { x: Math.max(-240, Math.min(240, rawOff.x || 0)), y: Math.max(-240, Math.min(480, rawOff.y || 0)) };
            if (!isFirst && !isLast) {
              const mkEl = slot.querySelector(`mark[data-ann="${a.id}"]`);
              if (mkEl) box.style.top = `${mkEl.offsetTop}px`;
            }
            box.style.transform = `translate(${off.x}px, ${off.y}px) rotate(${rot}deg)`;
            if (tgt.scale) {
              box.style.fontSize = `${(1.08 * tgt.scale).toFixed(2)}em`;
              if (isSticky) box.style.setProperty('--mr-sticky-scale', String(tgt.scale));
            }
            if (tgt.width) {
              box.style.width = `${tgt.width}px`; box.style.maxWidth = `${tgt.width}px`;
            }
            if (isSticky && tgt.height) {
              box.style.minHeight = `${tgt.height}px`;
              box.style.maxHeight = `${tgt.height}px`;
            }
            const w = box.createDiv('mr-msg-wrap ' + (isAi ? 'ai' : 'me'));
            if (isAi && !isSticky) w.createDiv({ cls: 'mr-msg-sender', text: '↳' });
            w.createDiv('mr-msg-bubble').innerHTML = formatCommentHtml(m.text);
            this.bindDragAndResize(box, tgt, rot, () => this.openBubbleModal(root, a, false));
          });
        });
      };

      let dlgSide = 'right', prevWasPureDlg = false;
      this._openParaTrans = this._openParaTrans || new Set();
      const renderPlainParas = (parasList, allowTapTrans = false) => {
        parasList.forEach((t, pi) => {
          const pWrap = body.createDiv('mr-para-slot');
          const hasQuote = /[“「][^”」]{1,300}[”」]/.test(t);
          let targetP = null;
          if (this.isChapterBubbleOn(st, this.idx) && hasQuote) {
            const parts = t.split(/([“「][^”」]{1,300}[”」])/g).filter(Boolean);
            const isPureDlg = parts.length === 1 && /^[“「]/.test(parts[0]);
            if (!isPureDlg || !prevWasPureDlg) dlgSide = dlgSide === 'left' ? 'right' : 'left';
            prevWasPureDlg = isPureDlg;
            const p = pWrap.createEl('p', `mr-dlg-p mr-style-${cfg.bubbleStyle || 'ios'}`);
            p.dataset.para = String(pi);
            parts.forEach(part => {
              if (/^[“「]/.test(part)) {
                const bw = p.createSpan(`mr-dlg-row ${dlgSide}`);
                const bb = bw.createSpan('mr-dlg-bubble');
                bb.innerHTML = this.paraHtml(part, pi);
              } else {
                const nr = p.createSpan('mr-dlg-narr');
                nr.innerHTML = this.paraHtml(part, pi);
              }
            });
            targetP = p;
          } else {
            prevWasPureDlg = false;
            const p = pWrap.createEl('p');
            p.dataset.para = String(pi);
            p.innerHTML = this.paraHtml(t, pi);
            targetP = p;
          }
          if (allowTapTrans && this.tapTranslateMode && targetP && /[a-zA-Z]{2,}/.test(t)) {
            const cacheKey = `${this.idx}:${pi}`;
            st.paraTransCache = st.paraTransCache || {};
            const isShown = this._openParaTrans.has(cacheKey);
            const tb = targetP.createEl('button', { cls: 'mr-para-trans-btn' + (isShown ? ' on' : ''), text: '译' });
            let trBox = null;
            const showTrans = (txt) => {
              if (!trBox) trBox = pWrap.createDiv({ cls: 'mr-para-trans', text: txt });
              else trBox.textContent = txt;
            };
            if (isShown && st.paraTransCache[cacheKey]) showTrans(st.paraTransCache[cacheKey]);
            tb.onclick = async (ev) => {
              ev.stopPropagation();
              if (this._openParaTrans.has(cacheKey)) {
                this._openParaTrans.delete(cacheKey);
                tb.classList.remove('on');
                if (trBox) { trBox.remove(); trBox = null; }
                return;
              }
              this._openParaTrans.add(cacheKey);
              tb.classList.add('on');
              if (st.paraTransCache[cacheKey]) {
                showTrans(st.paraTransCache[cacheKey]);
                return;
              }
              if (!gh.geminiKey()) {
                showTrans('💡 尚未填写 Gemini API Key，无法实时翻译本段；可点击顶栏「中译」阅读现成中文译本。');
                return;
              }
              showTrans('正在翻译本段…');
              try {
                const tr = await this.translateSinglePara(t);
                st.paraTransCache[cacheKey] = tr;
                this.saveAll();
                if (this._openParaTrans.has(cacheKey)) showTrans(tr);
              } catch (err) {
                if (this._openParaTrans.has(cacheKey)) showTrans('翻译失败：' + err.message);
              }
            };
          }
          renderParaAnns(pWrap, t, pi, parasList.length);
        });
      };
      const transChs = this.activeBook.translationChapters || [];
      if (this.translationMode && !transChs.length) {
        const vBar = body.createDiv('mr-vern-bar');
        vBar.createSpan({ cls: 'mr-dim', text: '🌐 本书暂无中译版（在 books/ 放入同名 .translation.json 即可自动显示）' });
        const vActs = vBar.createDiv('mr-vern-acts');
        const backOrig = vActs.createEl('button', { cls: 'mr-fmt-btn', text: '切回原版' });
        backOrig.onclick = () => { this.translationMode = false; this.render(); };
        renderPlainParas(curChap.paras || [], true);
      } else if (this.translationMode && transChs.length) {
        this.transIdx = Math.max(0, Math.min(this.transIdx || 0, transChs.length - 1));
        const tChap = transChs[this.transIdx];
        const vBar = body.createDiv('mr-vern-bar');
        vBar.createSpan({ cls: 'mr-dim', text: `🌐 中译版（共 ${transChs.length} 章）` });
        const vActs = vBar.createDiv('mr-vern-acts');
        const sel = vActs.createEl('select', { cls: 'mr-fmt-btn' });
        sel.style.maxWidth = '130px';
        transChs.forEach((tc, ti) => {
          const opt = sel.createEl('option', { text: tc.title || `第 ${ti + 1} 章` });
          opt.value = String(ti);
          if (ti === this.transIdx) opt.selected = true;
        });
        sel.onchange = () => { this.transIdx = Number(sel.value) || 0; window.scrollTo(0, 0); this.render(); };
        if (this.activeBook.charMdPath || this.activeBook.charImgPath) {
          const relQuick = vActs.createEl('button', { cls: 'mr-fmt-btn', text: '👥 人物关系' });
          relQuick.onclick = () => this.openRelationsModal(root);
        }
        const backEn = vActs.createEl('button', { cls: 'mr-fmt-btn', text: '切回英文原版' });
        backEn.onclick = () => { this.translationMode = false; this.render(); };
        if (tChap.title) {
          const h2 = body.createEl('h2', { cls: 'mr-story-title' });
          h2.textContent = tChap.title;
        }
        renderPlainParas(tChap.paras || []);
      } else if (this.activeBook.isVernacular && this.storyMode) {
        const vBar = body.createDiv('mr-vern-bar');
        vBar.createSpan({ cls: 'mr-dim', text: '💬 现代白话文全文（不删减直译）' });
        const vActs = vBar.createDiv('mr-vern-acts');
        const relQuick = vActs.createEl('button', { cls: 'mr-fmt-btn', text: '👥 人物关系图' });
        relQuick.onclick = () => this.openRelationsModal(root);
        if (vParas) {
          const reBtn = vActs.createEl('button', { cls: 'mr-fmt-btn', text: '🔄 重译本回' });
          reBtn.onclick = () => {
            if (!gh.geminiKey()) { Notice('请先在右上角 🔑 设置中填写 Gemini API Key'); return; }
            if (window.confirm('确认使用你的 Gemini API Key 重新翻译本回吗？')) {
              this.translateChapterToVernacular(this.idx, null, true);
            }
          };
          if (curChap.title) {
            const h2 = body.createEl('h2', { cls: 'mr-story-title' });
            h2.dataset.para = '-1';
            h2.innerHTML = this.paraHtml(curChap.title, -1);
          }
          renderPlainParas(vParas);
        } else {
          if (curChap.title) {
            const h2 = body.createEl('h2', { cls: 'mr-story-title' });
            h2.dataset.para = '-1';
            h2.innerHTML = this.paraHtml(curChap.title, -1);
          }
          const box = body.createDiv('mr-vern-loading');
          const msg = box.createDiv({ cls: 'mr-vern-status', text: '📄 本回暂无预译白话版（已为你保留原文，不会自动消耗 API Token）' });
          const btn = box.createEl('button', { cls: 'mr-btn', text: '✨ 使用我的 API 翻译本回' });
          btn.onclick = () => {
            if (!gh.geminiKey()) { Notice('请先在右上角 🔑 设置中填写 Gemini API Key'); return; }
            if (window.confirm('确认消耗你的 Gemini API Key 额度翻译本回吗？')) {
              this.translateChapterToVernacular(this.idx, msg, false);
            }
          };
          renderPlainParas(curChap.paras);
        }
      } else if (storyChap) {
        body.createEl('h2', { cls: 'mr-story-title', text: storyChap.title });
        if (Array.isArray(storyChap.summary) && storyChap.summary.length) {
          const sumBox = body.createDiv('mr-story-sum');
          storyChap.summary.forEach(line => sumBox.createDiv({ cls: 'mr-story-sum-line', text: '• ' + line }));
        } else if (storyChap.summary) {
          body.createDiv({ cls: 'mr-story-sum', text: storyChap.summary });
        }
        const beats = storyChap.beats || [];
        beats.forEach((b, bi) => {
          const slot = body.createDiv('mr-para-slot');
          if (b.type === 'nar' || b.type === 'narr') {
            prevWasPureDlg = false;
            const p = slot.createEl('p', 'mr-story-narr'); p.dataset.para = String(bi);
            p.innerHTML = this.paraHtml(b.text, bi);
          } else {
            const side = b.side || (bi % 2 === 0 ? 'left' : 'right');
            const row = slot.createDiv(`mr-dlg-p mr-style-${cfg.bubbleStyle || 'ios'}`);
            row.dataset.para = String(bi);
            const bw = row.createSpan(`mr-dlg-row ${side}`);
            const addAvatar = () => { if (b.speaker) bw.createSpan({ cls: 'mr-avatar', text: b.speaker.slice(0, 1) }); };
            if (side === 'left') addAvatar();
            const msgCol = bw.createSpan('mr-story-msg');
            if (b.speaker) {
              const spkEl = msgCol.createSpan({ cls: 'mr-story-spk', text: b.speaker });
              if (b.emotion) spkEl.createSpan({ cls: 'mr-spk-emo', text: `（${b.emotion}）` });
            }
            const bb = msgCol.createSpan('mr-dlg-bubble');
            bb.innerHTML = this.paraHtml(b.text, bi);
            if (side === 'right') addAvatar();
          }
          renderParaAnns(slot, b.text, bi, beats.length);
        });
      } else if (this.storyMode && !this.activeBook.isVernacular && !storyChap) {
        const vBar = body.createDiv('mr-vern-bar');
        vBar.createSpan({ cls: 'mr-dim', text: '🎭 本章暂无剧场版（在 books/ 放入同名 .story.json 即可自动显示）' });
        const vActs = vBar.createDiv('mr-vern-acts');
        const backOrig = vActs.createEl('button', { cls: 'mr-fmt-btn', text: '切回原版' });
        backOrig.onclick = () => { this.storyMode = false; this.render(); };
        renderPlainParas(curChap.paras || [], true);
      } else {
        renderPlainParas(curChap.paras || [], true);
      }

      // Freehand floating arrows & note stickers on page (paragraph-anchored so they move with text)
      body.style.position = 'relative';
      const paraSlots = Array.from(body.querySelectorAll('.mr-para-slot'));
      const SKETCH_PAPERS = {
        cream: 'journal/papers/cream.jpg',
        ribbed: 'journal/papers/ribbed.jpg',
        creased: 'journal/papers/creased.jpg',
        crinkle: 'journal/papers/crinkle.jpg',
        paperclip: 'journal/papers/paperclip.jpg',
        vellum: 'journal/papers/folded-vellum.jpg',
        spiral: 'journal/papers/spiral-grid.jpg'
      };
      (st.stickers || []).filter(s => s.chapterIdx === this.idx && (this.storyMode ? s.mode === 'story' : (!s.mode || s.mode === 'orig'))).forEach(s => {
        const isNote = s.kind === 'note';
        const isSketch = s.kind === 'sketch' && s.img;
        const def = (isNote || isSketch) ? null : NOTE_STICKERS.find(x => x.id === s.kind);
        if (!isNote && !isSketch && !def) return;
        const host = (typeof s.paraIdx === 'number' && paraSlots[s.paraIdx]) ? paraSlots[s.paraIdx] : body;
        const el = host.createDiv('mr-page-sticker' + (isNote ? ' is-note' : '') + (isSketch ? ' is-sketch' : ''));
        if (isSketch) {
          if (s.bg && SKETCH_PAPERS[s.bg]) {
            el.style.backgroundImage = `url("${SKETCH_PAPERS[s.bg]}")`;
            el.style.backgroundSize = 'cover';
            el.style.backgroundPosition = 'center';
            el.style.borderRadius = '4px';
            el.style.boxShadow = '0 4px 14px rgba(40,28,14,0.12)';
          }
        } else if (isNote) {
          el.style.background = s.bg || '#FFF6C7';
          if ((s.bg || '').includes('linear-gradient')) el.style.backgroundSize = '14px 14px';
          el.style.color = '#2B241D';
          const w = s.width || 176;
          el.style.width = `${w}px`;
          el.style.minHeight = `${Math.max(120, Math.min(200, Math.round(w * 0.94)))}px`;
          el.style.maxHeight = `${Math.max(160, Math.round(w * 1.18))}px`;
          el.style.overflowY = 'auto';
          el.style.maxWidth = 'none';
        } else {
          el.style.color = s.color || '#B03A2E';
        }
        const sxClamped = Math.max(-260, Math.min(260, s.x || 0));
        const syClamped = Math.max(-120, Math.min(520, s.y ?? 16));
        el.style.left = `calc(50% + ${sxClamped}px)`;
        el.style.top = `${syClamped}px`;
        el.style.transform = isNote
          ? `translate(-50%, -50%) rotate(${s.rot || 0}deg)`
          : `translate(-50%, -50%) rotate(${s.rot || 0}deg) scale(${s.scale || 1})`;
        const inner = el.createDiv('mr-stk-body');
        if (isSketch) {
          const im = document.createElement('img');
          im.src = s.img;
          im.style.cssText = 'width:190px;height:auto;display:block;pointer-events:none;border-radius:4px;';
          inner.appendChild(im);
          el.addEventListener('click', ev => {
            if (el.dataset.dragged === '1') { el.dataset.dragged = '0'; return; }
            if (ev.target.closest('.mr-stk-tools, .mr-ann-resize')) return;
            const rc = el.getBoundingClientRect();
            const rx = (ev.clientX - rc.left) / Math.max(1, rc.width);
            const ry = (ev.clientY - rc.top) / Math.max(1, rc.height);
            if (rx < 0.22 || rx > 0.78 || ry < 0.22 || ry > 0.78) {
              document.querySelectorAll('.mr-page-sticker.is-sel').forEach(x => { if (x !== el) x.classList.remove('is-sel'); });
              el.classList.toggle('is-sel');
              return;
            }
            this.openSketchZoomModal(root, s, SKETCH_PAPERS);
          });
        } else if (isNote) {
          inner.style.fontSize = `${(16 * (s.scale || 1)).toFixed(1)}px`;
          inner.innerHTML = formatCommentHtml(s.text || '');
        } else if (def.svg) {
          inner.innerHTML = def.svg;
        } else {
          inner.textContent = def.text;
        }
        const tools = el.createDiv('mr-stk-tools');
        if (s.kind === 'sketch') {
          tools.createEl('button', { cls: 'mr-stk-act' + (isNote ? ' is-tl' : ''), text: '✎' }).onclick = ev => { ev.stopPropagation(); this.openReaderSketchModal(root, s); };
        } else if (isNote) {
          tools.createEl('button', { cls: 'mr-stk-act is-tl', text: '✎' }).onclick = ev => { ev.stopPropagation(); this.openFloatingNoteModal(root, s); };
        }
        const rotBtn = tools.createEl('button', { cls: 'mr-stk-act' + (isNote ? ' is-tc' : ''), text: '↻', attr: { title: '按住拖动自由旋转角度' } });
        rotBtn.style.touchAction = 'none';
        let rotDg = false, rotMv = false, rotStartAng = 0, rotBase = s.rot || 0;
        rotBtn.addEventListener('pointerdown', ev => {
          ev.stopPropagation();
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          rotDg = true; rotMv = false; rotBase = s.rot || 0;
          rotStartAng = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI;
          try { rotBtn.setPointerCapture(ev.pointerId); } catch (e) {}
        });
        rotBtn.addEventListener('pointermove', ev => {
          if (!rotDg) return;
          ev.stopPropagation();
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const ang = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI;
          const delta = ang - rotStartAng;
          if (!rotMv && Math.abs(delta) > 1.5) rotMv = true;
          if (rotMv) {
            s.rot = Math.round((rotBase + delta) * 10) / 10;
            el.style.transform = isNote
              ? `translate(-50%, -50%) rotate(${s.rot}deg)`
              : `translate(-50%, -50%) rotate(${s.rot}deg) scale(${s.scale || 1})`;
          }
        });
        const endRot = async ev => {
          if (!rotDg) return;
          ev.stopPropagation(); rotDg = false;
          if (!rotMv) {
            s.rot = ((s.rot || 0) + 5) % 360;
            el.style.transform = isNote
              ? `translate(-50%, -50%) rotate(${s.rot}deg)`
              : `translate(-50%, -50%) rotate(${s.rot}deg) scale(${s.scale || 1})`;
          }
          await this.saveAll();
        };
        rotBtn.addEventListener('pointerup', endRot);
        rotBtn.addEventListener('pointercancel', endRot);
        tools.createEl('button', { cls: 'mr-stk-act' + (isNote ? ' is-tr' : ''), text: '✕' }).onclick = async ev => { ev.stopPropagation(); st.stickers = (st.stickers || []).filter(k => k.id !== s.id); await this.saveAll(); this.render(); };

        // Bottom-right corner resize handle (same as annotations)
        const rh = el.createDiv('mr-ann-resize');
        let rsz = false, rsx = 0, rsy = 0, rsw = s.width || 190, rss = s.scale || 1;
        const calcStk = ev => {
          const dx = ev.clientX - rsx, dy = ev.clientY - rsy;
          const nw = Math.max(100, Math.min(460, Math.round(rsw + dx)));
          const effDy = Math.abs(dy) > 10 ? (dy > 0 ? dy - 10 : dy + 10) : 0;
          const ns = Math.max(0.65, Math.min(2.2, Math.round((rss + effDy / 140) * 100) / 100));
          return { nw, ns };
        };
        rh.addEventListener('pointerdown', ev => {
          ev.stopPropagation();
          rsz = true; rsx = ev.clientX; rsy = ev.clientY;
          rsw = el.getBoundingClientRect().width || s.width || 190;
          rss = s.scale || 1;
          try { rh.setPointerCapture(ev.pointerId); } catch (e) {}
        });
        rh.addEventListener('pointermove', ev => {
          if (!rsz) return;
          ev.stopPropagation();
          const { nw, ns } = calcStk(ev);
          if (isNote) {
            el.style.width = `${nw}px`;
            inner.style.fontSize = `${(16 * ns).toFixed(1)}px`;
          } else {
            el.style.transform = `translate(-50%, -50%) rotate(${s.rot || 0}deg) scale(${ns})`;
          }
        });
        const endStkRsz = async ev => {
          if (!rsz) return;
          ev.stopPropagation(); rsz = false;
          const { nw, ns } = calcStk(ev);
          if (isNote) s.width = nw;
          s.scale = ns;
          await this.saveAll();
        };
        rh.addEventListener('pointerup', endStkRsz);
        rh.addEventListener('pointercancel', endStkRsz);

        let dg = false, mv = false, sx = 0, sy = 0, ox = s.x || 0, oy = s.y ?? 16;
        el.addEventListener('pointerdown', ev => {
          if (ev.target.closest('.mr-stk-tools') || ev.target.closest('.mr-ann-resize')) return;
          dg = true; mv = false; sx = ev.clientX; sy = ev.clientY; ox = s.x || 0; oy = s.y ?? 16;
          try { el.setPointerCapture(ev.pointerId); } catch (e) {}
        });
        el.addEventListener('pointermove', ev => {
          if (!dg) return;
          const dx = ev.clientX - sx, dy = ev.clientY - sy;
          if (!mv && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) mv = true;
          if (mv) { el.style.left = `calc(50% + ${ox + dx}px)`; el.style.top = `${oy + dy}px`; }
        });
        const endS = async ev => {
          if (!dg) return; dg = false;
          if (mv) {
            const er = el.getBoundingClientRect();
            const cx = er.left + er.width / 2, cy = er.top + er.height / 2;
            let bestIdx = -1, bestDist = Infinity, bestRect = null;
            paraSlots.forEach((sl, idx) => {
              const r = sl.getBoundingClientRect();
              if (!r.width && !r.height) return;
              const d = cy < r.top ? r.top - cy : (cy > r.bottom ? cy - r.bottom : 0);
              if (d < bestDist) { bestDist = d; bestIdx = idx; bestRect = r; }
            });
            if (bestIdx >= 0 && bestRect) {
              s.paraIdx = bestIdx;
              s.x = Math.max(-260, Math.min(260, Math.round(cx - (bestRect.left + bestRect.width / 2))));
              s.y = Math.max(-120, Math.min(520, Math.round(cy - bestRect.top)));
              if (paraSlots[bestIdx] !== el.parentElement) paraSlots[bestIdx].appendChild(el);
              el.style.left = `calc(50% + ${s.x}px)`;
              el.style.top = `${s.y}px`;
            } else {
              s.x = Math.max(-260, Math.min(260, Math.round(ox + ev.clientX - sx)));
              s.y = Math.max(-120, Math.min(520, Math.round(oy + ev.clientY - sy)));
            }
            await this.saveAll();
          } else if (!isSketch) { el.classList.toggle('is-sel'); }
        };
        el.addEventListener('pointerup', endS);
        el.addEventListener('pointercancel', endS);
      });
      if (!window._mrStkClearBound) {
        window._mrStkClearBound = true;
        document.addEventListener('pointerdown', ev => {
          if (!ev.target.closest('.mr-page-sticker')) {
            document.querySelectorAll('.mr-page-sticker.is-sel').forEach(x => x.classList.remove('is-sel'));
          }
        });
      }

      // Chapter sticky notes
      const rawNote = String((st.chapterNotes || {})[this.idx] || '');
      const splitM = rawNote.match(/^(.*?)(?:\n+|^)\s*(?:奶蛋回|🤖)[:：]\s*([\s\S]*)$/);
      const myNote = splitM ? splitM[1].trim() : rawNote.trim();
      const aiReply = splitM ? splitM[2].trim() : '';
      if (myNote || aiReply) {
        const noteCol = (st.chapterNoteColors || {})[this.idx] || '';
        const stickyWrap = body.createDiv('mr-sticky-wrap');
        if (myNote) {
          const isPlain = !noteCol || noteCol === 'none';
          const myS = stickyWrap.createDiv('mr-sticky mr-sticky-me' + (isPlain ? ' mr-sticky-plain' : ''));
          if (!isPlain) { myS.style.background = noteCol; myS.style.color = isDarkHex(noteCol) ? '#F2F2F7' : '#2C2620'; }
          myS.createDiv({ cls: 'mr-sticky-me-text', text: myNote });
          myS.onclick = () => { if (!myS._justDragged) this.openChapterNoteModal(root); };
        }
        if (aiReply) {
          const aiS = stickyWrap.createDiv('mr-sticky mr-sticky-ai');
          aiS.createDiv({ cls: 'mr-sticky-ai-head', text: '↳' });
          aiS.createDiv({ cls: 'mr-sticky-ai-text', text: aiReply });
        }
      }

      // Bottom nav (long press / right click opens chapter note)
      const endNav = body.createDiv('mr-end-nav');
      let lpTimer = null;
      const openNote = ev => { ev.preventDefault(); this.openChapterNoteModal(root); };
      endNav.addEventListener('contextmenu', openNote);
      endNav.addEventListener('touchstart', () => { lpTimer = setTimeout(() => this.openChapterNoteModal(root), 480); }, { passive: true });
      endNav.addEventListener('touchend', () => clearTimeout(lpTimer));
      endNav.addEventListener('touchmove', () => clearTimeout(lpTimer));
      if (this.translationMode && (this.activeBook.translationChapters || []).length) {
        const tTot = this.activeBook.translationChapters.length;
        if (this.transIdx > 0) {
          const ep = endNav.createEl('button', { cls: 'mr-btn mr-end-btn', text: `‹ 上一章` });
          ep.onclick = () => { this.transIdx--; window.scrollTo(0, 0); this.render(); };
        } else endNav.createSpan();
        if (this.transIdx < tTot - 1) {
          const en = endNav.createEl('button', { cls: 'mr-btn on mr-end-btn', text: `下一章 ›` });
          en.onclick = () => { this.transIdx++; window.scrollTo(0, 0); this.render(); };
        }
      } else {
        if (this.idx > 0) {
          const ep = endNav.createEl('button', { cls: 'mr-btn mr-end-btn', text: `‹ 上一章` });
          ep.onclick = async () => { this.idx--; st.scrollRatio = 0; st.pageRatio = 0; this._goLastPage = false; await this.persistTime(); this.render(); };
        } else endNav.createSpan();
        if (this.idx < this.activeBook.chapters.length - 1) {
          const en = endNav.createEl('button', { cls: 'mr-btn on mr-end-btn', text: `下一章 ›` });
          en.onclick = async () => { this.idx++; st.scrollRatio = 0; st.pageRatio = 0; this._goLastPage = false; await this.persistTime(); this.render(); };
        }
      }

      // Text selection popup for highlighting & commenting (works reliably with Android/iOS selection handles)
      body.addEventListener('mouseup', () => setTimeout(() => this.checkSelection(root, body), 30));
      body.addEventListener('touchend', () => setTimeout(() => this.checkSelection(root, body), 160));
      if (this._selHandler) document.removeEventListener('selectionchange', this._selHandler);
      let selT = null;
      this._selHandler = () => {
        if (!body.isConnected) return;
        clearTimeout(selT);
        selT = setTimeout(() => this.checkSelection(root, body), 200);
      };
      document.addEventListener('selectionchange', this._selHandler);
      body.querySelectorAll('mark.mr-pen, mark.mr-mark').forEach(mk => {
        mk.onclick = ev => {
          ev.stopPropagation();
          const ann = (st.annotations || []).find(a => a.id === mk.dataset.ann);
          if (ann) this.openBubbleModal(root, ann, false);
        };
      });

      const foot = root.createDiv('mr-foot');
      this.setupPenCapsule(root, body, st);
      if (this.isMobileFitActive()) {
        const chapAnns = (st.annotations || []).filter(a => a.chapIdx === this.idx);
        const cmtPill = foot.createEl('button', { cls: 'mr-btn' + (this.drawer === 'anns' ? ' on' : ''), text: `💬 ${chapAnns.length}` });
        cmtPill.title = '打开批注侧边栏';
        cmtPill.onclick = () => { this.drawer = this.drawer === 'anns' ? null : 'anns'; this.render(); };
      }
      const fp = foot.createEl('button', { cls: 'mr-btn', text: isPageMode ? '‹ 上一页' : '‹ 上一章' });
      const footInfo = foot.createSpan({ cls: 'mr-dim', text: `${this.idx + 1} / ${this.activeBook.chapters.length} · ${(curChap.title || '').slice(0, 14)}` });
      const fn = foot.createEl('button', { cls: 'mr-btn', text: isPageMode ? '下一页 ›' : '下一章 ›' });

      if (isPageMode) {
        this.setupPagination(root, wrap, vp, body, st, footInfo, fp, fn, curChap);
      } else {
        this._jumpPageToPara = null;
        this.setupFocusGuide(vp, body);
        fp.onclick = async () => { if (this.idx > 0) { this.idx--; st.scrollRatio = 0; await this.persistTime(); this.render(); } };
        fn.onclick = async () => { if (this.idx < this.activeBook.chapters.length - 1) { this.idx++; st.scrollRatio = 0; await this.persistTime(); this.render(); } };
        requestAnimationFrame(() => {
          this.paginateBodyIntoSheets(body);
          if (this._jumpToPara !== undefined) {
            const pEl = body.querySelector(`[data-para="${this._jumpToPara}"]`);
            this._jumpToPara = undefined;
            if (pEl) {
              pEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
              pEl.classList.add('mr-flash');
              setTimeout(() => pEl.classList.remove('mr-flash'), 1500);
              return;
            }
          }
          if (keepScrollTop !== null) wrap.scrollTop = keepScrollTop;
          else if (st.scrollRatio > 0) wrap.scrollTop = st.scrollRatio * Math.max(1, wrap.scrollHeight - wrap.clientHeight);
        });
      }
      if (this._autoStartTts) {
        this._autoStartTts = false;
        setTimeout(() => this.startTts(root, body), 220);
      }
      this.renderIndexTabRail(root, body, st);
    }

    buildTtsSentences(body) {
      if (body.dataset.ttsBuilt === '1') {
        const map = new Map();
        body.querySelectorAll('.mr-tts-sent').forEach(sp => {
          const idx = Number(sp.dataset.ttsIdx);
          if (!map.has(idx)) map.set(idx, { idx, els: [], text: '' });
          const item = map.get(idx);
          item.els.push(sp);
          item.text += sp.textContent;
        });
        return Array.from(map.values()).sort((a, b) => a.idx - b.idx).filter(s => s.text.trim());
      }
      let sentIdx = 0;
      const paras = Array.from(body.querySelectorAll('.mr-para-slot p'));
      paras.forEach(p => {
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, null);
        const textNodes = [];
        let n;
        while ((n = walker.nextNode())) {
          if (n.nodeValue && n.nodeValue.trim()) textNodes.push(n);
        }
        textNodes.forEach(tn => {
          const parts = tn.nodeValue.match(/[^。！？.!?\n]+[。！？.!?\n]*/g) || [tn.nodeValue];
          const frag = document.createDocumentFragment();
          parts.forEach(part => {
            if (!part) return;
            const sp = document.createElement('span');
            sp.className = 'mr-tts-sent';
            sp.dataset.ttsIdx = String(sentIdx);
            sp.textContent = part;
            frag.appendChild(sp);
            if (/[。！？.!?\n]$/.test(part.trim())) sentIdx++;
          });
          tn.parentNode.replaceChild(frag, tn);
        });
        sentIdx++;
      });
      body.dataset.ttsBuilt = '1';
      return this.buildTtsSentences(body);
    }

    stopTts(keepBar = false) {
      this._ttsSeq = (this._ttsSeq || 0) + 1;
      if (typeof window.speechSynthesis !== 'undefined') window.speechSynthesis.cancel();
      document.querySelectorAll('.mr-tts-sent.mr-tts-active').forEach(el => el.classList.remove('mr-tts-active'));
      if (!keepBar) {
        this._ttsActive = false;
        this._ttsPaused = false;
        document.querySelectorAll('.mr-tts-bar').forEach(el => el.remove());
      }
    }

    toggleTts(root, body) {
      if (this._ttsActive) { this.stopTts(false); this.render(); return; }
      this._ttsCur = undefined;
      this.startTts(root, body);
    }

    findFirstVisibleSentIdx(body, sents) {
      if (body.classList.contains('is-a4-paged')) {
        const visSheets = Array.from(body.querySelectorAll('.mr-a4-sheet')).filter(sh => sh.style.display !== 'none');
        if (visSheets.length) {
          const idx = sents.findIndex(s => s.els[0] && visSheets.includes(s.els[0].closest('.mr-a4-sheet')));
          if (idx >= 0) return idx;
        }
      }
      const wrap = body.closest('.mr-body-wrap');
      const topBound = (wrap ? wrap.getBoundingClientRect().top : 0) + 10;
      const idx = sents.findIndex(s => s.els[0] && s.els[0].getBoundingClientRect().bottom > topBound);
      return idx >= 0 ? idx : 0;
    }

    startTts(root, body) {
      if (typeof window.speechSynthesis === 'undefined') { Notice('当前浏览器不支持朗读', 1800); return; }
      const sents = this.buildTtsSentences(body);
      if (!sents.length) { Notice('当前章节没有可朗读的文字', 1500); return; }
      this._ttsActive = true;
      this._ttsPaused = false;
      this._ttsRate = parseFloat(localStorage.getItem('mr_tts_rate') || '1') || 1;
      this._ttsAutoTurn = localStorage.getItem('mr_tts_auto_turn') !== '0';
      this._ttsSents = sents;
      if (typeof this._ttsCur !== 'number' || this._ttsCur >= sents.length) {
        this._ttsCur = this.findFirstVisibleSentIdx(body, sents);
      }

      const renderBar = () => {
        document.querySelectorAll('.mr-tts-bar').forEach(el => el.remove());
        const bar = root.createDiv('mr-tts-bar');
        const prevB = bar.createEl('button', { cls: 'mr-btn', text: '⏮' });
        prevB.onclick = () => { this._ttsCur = Math.max(0, this._ttsCur - 1); this._ttsPaused = false; playIdx(this._ttsCur); renderBar(); };
        const playB = bar.createEl('button', { cls: 'mr-btn on', text: this._ttsPaused ? '▶ 继续' : '⏸ 暂停' });
        playB.onclick = () => {
          if (this._ttsPaused) { this._ttsPaused = false; playIdx(this._ttsCur); }
          else { this._ttsPaused = true; this._ttsSeq = (this._ttsSeq || 0) + 1; window.speechSynthesis.cancel(); }
          renderBar();
        };
        const nextB = bar.createEl('button', { cls: 'mr-btn', text: '⏭' });
        nextB.onclick = () => { this._ttsCur = Math.min(sents.length - 1, this._ttsCur + 1); this._ttsPaused = false; playIdx(this._ttsCur); renderBar(); };
        const rates = [0.8, 1.0, 1.2, 1.5, 1.8, 2.0];
        const rateB = bar.createEl('button', { cls: 'mr-btn', text: `${this._ttsRate}x` });
        rateB.onclick = () => {
          const i = rates.indexOf(this._ttsRate);
          this._ttsRate = rates[(i + 1) % rates.length];
          localStorage.setItem('mr_tts_rate', String(this._ttsRate));
          if (!this._ttsPaused) playIdx(this._ttsCur);
          renderBar();
        };
        const turnB = bar.createEl('button', { cls: 'mr-btn' + (this._ttsAutoTurn ? ' on' : ''), text: this._ttsAutoTurn ? '自动翻' : '不翻页' });
        turnB.title = '开启/关闭朗读自动翻页与跟随滚动';
        turnB.onclick = () => {
          this._ttsAutoTurn = !this._ttsAutoTurn;
          localStorage.setItem('mr_tts_auto_turn', this._ttsAutoTurn ? '1' : '0');
          renderBar();
        };
        const curVoiceSetting = localStorage.getItem('mr_tts_voice_zh') || '__system__';
        const voiceB = bar.createEl('button', { cls: 'mr-btn', text: curVoiceSetting === '__system__' ? '音色·系统' : '音色' });
        voiceB.title = '选择朗读音色（默认跟随系统文字转语音设置）';
        voiceB.onclick = (ev) => {
          ev.stopPropagation();
          document.querySelectorAll('.mr-tts-voice-pop').forEach(x => x.remove());
          const voices = (window.speechSynthesis.getVoices() || []).filter(v => /^zh/i.test(v.lang));
          const pop = document.body.createDiv('mr-more-pop mr-tts-voice-pop');
          pop.style.cssText = 'position:fixed;bottom:74px;left:50%;transform:translateX(-50%);top:auto;right:auto;max-height:52vh;overflow-y:auto;z-index:260;min-width:220px;';
          const curName = localStorage.getItem('mr_tts_voice_zh') || '__system__';
          const addOpt = (val, label) => {
            const r = pop.createDiv({ cls: 'mr-more-item', text: (curName === val ? '✓ ' : '　 ') + label });
            if (curName === val) r.style.fontWeight = '650';
            r.onclick = () => {
              localStorage.setItem('mr_tts_voice_zh', val);
              pop.remove();
              renderBar();
              Notice(`音色：${label}`, 1600);
              if (!this._ttsPaused) playIdx(this._ttsCur);
            };
          };
          addOpt('__system__', '跟随系统默认（推荐）');
          voices.forEach(v => addOpt(v.name, `${v.name}${v.localService ? ' · 本地' : ''}`));
          if (!voices.length) {
            const tip = pop.createDiv({ cls: 'mr-dim', text: '浏览器未暴露额外音色，将使用系统默认引擎' });
            tip.style.cssText = 'padding:6px 10px;font-size:11.5px;';
          }
          const closePop = (e2) => {
            if (!pop.contains(e2.target) && e2.target !== voiceB) {
              pop.remove();
              document.removeEventListener('click', closePop);
            }
          };
          setTimeout(() => document.addEventListener('click', closePop), 0);
        };
        const closeB = bar.createEl('button', { cls: 'mr-btn', text: '✕' });
        closeB.onclick = () => { this.stopTts(false); };
      };

      const playIdx = (idx) => {
        if (!this._ttsActive || this._ttsPaused) return;
        if (idx >= sents.length) {
          if (this._ttsAutoTurn && this.idx < this.activeBook.chapters.length - 1) {
            this.idx++;
            this._ttsCur = 0;
            this._autoStartTts = true;
            this.stopTts(true);
            this.render();
          } else {
            this.stopTts(false);
            Notice('本章已朗读完毕', 1500);
          }
          return;
        }
        this._ttsCur = idx;
        const cur = sents[idx];
        const seq = (this._ttsSeq = (this._ttsSeq || 0) + 1);
        window.speechSynthesis.cancel();
        document.querySelectorAll('.mr-tts-sent.mr-tts-active').forEach(el => el.classList.remove('mr-tts-active'));
        cur.els.forEach(el => el.classList.add('mr-tts-active'));
        const firstEl = cur.els[0];
        if (firstEl && this._ttsAutoTurn) {
          if (this._jumpPageToPara) this._jumpPageToPara(firstEl);
          else firstEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        const u = new SpeechSynthesisUtterance(cur.text.trim());
        const isEn = /[a-zA-Z]{4,}/.test(cur.text) && !/[\u4e00-\u9fa5]/.test(cur.text);
        u.lang = isEn ? 'en-US' : 'zh-CN';
        const savedName = !isEn ? (localStorage.getItem('mr_tts_voice_zh') || '__system__') : '__system__';
        if (savedName !== '__system__') {
          const allVoices = window.speechSynthesis.getVoices() || [];
          const langVoices = allVoices.filter(v => (isEn ? /^en/i : /^zh/i).test(v.lang));
          const picked = langVoices.find(v => v.name === savedName);
          if (picked) u.voice = picked;
        }
        u.rate = this._ttsRate || 1;
        u.onend = () => { if (this._ttsSeq === seq && this._ttsActive && !this._ttsPaused) playIdx(idx + 1); };
        u.onerror = () => { if (this._ttsSeq === seq && this._ttsActive && !this._ttsPaused) playIdx(idx + 1); };
        window.speechSynthesis.speak(u);
      };

      renderBar();
      playIdx(this._ttsCur);
    }

    renderIndexTabRail(root, body, st) {
      root.querySelectorAll('.mr-tab-rail, .mr-inline-index-tab').forEach(x => x.remove());
      const tabs = st.indexTabs || [];
      if (!tabs.length) return;
      const wrapEl = body.closest('.mr-body-wrap') || body.parentElement;
      const isPaged = !!(wrapEl && wrapEl.classList.contains('is-paged'));

      // Sort top-to-bottom by creation time (chronological order of marking)
      const ordered = tabs.map((tb, ti) => ({ tb, ti })).sort((a, b) => {
        const ta = Number(a.tb.createdAt || a.tb.ts || a.tb.id || 0);
        const tb = Number(b.tb.createdAt || b.tb.ts || b.tb.id || 0);
        return (ta && tb && ta !== tb) ? ta - tb : a.ti - b.ti;
      });

      const rail = root.createDiv('mr-tab-rail');
      const stagger = [4, 18, 8, 24, 12, 2, 20, 14];
      ordered.forEach(({ tb, ti }, idx) => {
        const btn = document.createElement('div');
        btn.className = 'mr-index-tab' + (tb.chapterIdx === this.idx ? ' is-here' : '');
        btn.style.setProperty('--tab-c', tb.color || '#5CE176');
        const h = Math.abs(String(tb.id || tb.label || idx).split('').reduce((s, c) => (s * 31 + c.charCodeAt(0)) | 0, 0));
        const outShift = stagger[(h + idx) % stagger.length];
        btn.style.marginRight = `${outShift}px`;
        btn.style.zIndex = String(10 + idx);
        btn.title = `${this.activeBook.chapters[tb.chapterIdx]?.title || ''} · ${tb.label || tb.quote || '书签'}`;
        const tip = document.createElement('span'); tip.className = 'mr-index-tip';
        const lbl = document.createElement('span'); lbl.className = 'mr-index-lbl';
        lbl.textContent = (tb.label || tb.quote || `第${tb.chapterIdx + 1}章`).slice(0, 8);
        const del = document.createElement('button'); del.className = 'mr-index-del'; del.textContent = '×';
        del.title = '撕掉这个书签';
        del.onclick = async ev => {
          ev.stopPropagation();
          st.indexTabs.splice(ti, 1);
          await this.saveAll();
          this.renderIndexTabRail(root, body, st);
        };
        btn.append(tip, lbl, del);
        btn.onclick = async () => {
          if (tb.chapterIdx !== this.idx) {
            this.idx = tb.chapterIdx;
            this._jumpToPara = tb.paraIdx || 0;
            st.scrollRatio = 0; st.pageRatio = 0;
            await this.persistTime();
            this.render();
          } else {
            const pEl = body.querySelector(`[data-para="${tb.paraIdx || 0}"]`);
            if (pEl) {
              if (isPaged && this._jumpPageToPara) this._jumpPageToPara(pEl);
              else pEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
              pEl.classList.add('mr-flash');
              setTimeout(() => pEl.classList.remove('mr-flash'), 1500);
            }
          }
        };
        rail.appendChild(btn);
      });
      requestAnimationFrame(() => {
        if (!body.isConnected || !rail.isConnected) return;
        const br = body.getBoundingClientRect();
        if (br.width > 0) {
          rail.style.right = `${Math.max(2, Math.round(window.innerWidth - br.right - 34))}px`;
          rail.style.top = `${Math.max(66, Math.round(br.top + 18))}px`;
          rail.style.maxHeight = `${Math.max(160, Math.round(br.height - 36))}px`;
        }
      });
    }

    openIndexTabModal(root, paraIdx, quote, targetChapIdx) {
      const chapI = targetChapIdx !== undefined ? targetChapIdx : this.idx;
      const st = this.bookState(this.activeBook.vaultPath);
      const ov = root.createDiv('mr-ov');
      ov.style.cssText = 'align-items:center;justify-content:center;padding:16px;';
      const modal = ov.createDiv('mr-modal');
      modal.style.cssText = 'max-width:400px;width:92%;height:auto;max-height:85vh;border-radius:18px;padding:20px 22px;display:flex;flex-direction:column;gap:14px;';
      modal.createDiv({ cls: 'mr-modal-quote', text: quote ? `🔖「${quote.slice(0, 26)}」` : `🔖 添加侧面透明索引书签（第 ${chapI + 1} 章）` });
      const colors = [
        { c: '#38B6FF', n: '天蓝' },
        { c: '#5CE176', n: '荧光绿' },
        { c: '#F6EE48', n: '柠檬黄' },
        { c: '#FF66B2', n: '桃粉' },
        { c: '#FFA63E', n: '亮橙' }
      ];
      let chosen = colors[1].c;
      const cRow = modal.createDiv('mr-pen-row mr-color-row');
      cRow.style.margin = '10px 0';
      cRow.createSpan({ cls: 'mr-dim', text: '签色' });
      colors.forEach((it, idx) => {
        const b = cRow.createEl('button', { cls: 'mr-color-dot' + (idx === 1 ? ' on' : '') });
        b.style.background = it.c;
        b.title = it.n;
        b.onclick = () => {
          chosen = it.c;
          cRow.querySelectorAll('.mr-color-dot').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
        };
      });
      const inp = modal.createEl('input', { cls: 'mr-inp', attr: { type: 'text', placeholder: '写个小标题（不写则显示 第1个/第2个）', value: (quote || '').slice(0, 6) } });
      inp.style.width = '100%';
      const fRow = modal.createDiv('mr-foot-acts');
      fRow.style.marginTop = '12px';
      const okBtn = fRow.createEl('button', { cls: 'mr-btn on', text: '📌 贴到侧面' });
      okBtn.onclick = async () => {
        st.indexTabs = st.indexTabs || [];
        const chapCount = st.indexTabs.filter(t => t.chapterIdx === chapI).length + 1;
        const typed = inp.value.trim();
        st.indexTabs.push({
          id: 'it' + Date.now().toString(36),
          chapterIdx: chapI,
          paraIdx: paraIdx ?? 0,
          quote: quote || '',
          customLabel: !!typed,
          label: typed || `第${chapCount}个`,
          color: chosen,
          ts: Date.now()
        });
        await this.saveAll();
        ov.remove();
        this.render();
      };
      const cancelBtn = fRow.createEl('button', { cls: 'mr-btn', text: '取消' });
      cancelBtn.onclick = () => ov.remove();
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
    }

    setupPenCapsule(root, body, st) {
      const cap = root.createDiv('mr-pen-capsule');
      const renderCap = () => {
        cap.empty();
        if (!this._penCapOpen) {
          const trig = cap.createEl('button', { cls: 'mr-pen-cap-btn', text: '✏️ 笔盒' });
          trig.onclick = () => { this._penCapOpen = true; renderCap(); };
          return;
        }
        const cfg = this.data?.settings || {};
        const addB = (txt, cls, fn) => {
          const b = cap.createEl('button', { cls: 'mr-pen-cap-btn' + (cls ? ' ' + cls : ''), text: txt });
          b.onclick = fn;
          return b;
        };
        addB('🖍 批注', this.drawer === 'anns' ? 'on' : '', () => {
          this.drawer = this.drawer === 'anns' ? '' : 'anns';
          this.render();
        });
        addB('✍️ 画板', '', () => {
          this.openReaderSketchModal(root, null);
        });
        addB('➴ 贴纸', this.drawer === 'stickers' ? 'on' : '', () => {
          this.drawer = this.drawer === 'stickers' ? '' : 'stickers';
          this.render();
        });
        addB('🔖 书签', '', () => {
          const curP = body.querySelector('[data-para]');
          this.openIndexTabModal(root, curP ? Number(curP.dataset.para) : 0, '');
        });
        const fgMap = { off: '🎯 引导:关', line: '🎯 单行尺', para: '🎯 聚光' };
        const fgOrder = ['off', 'line', 'para'];
        const curFg = cfg.focusGuide || 'off';
        addB(fgMap[curFg], curFg !== 'off' ? 'on' : '', async () => {
          const next = fgOrder[(fgOrder.indexOf(curFg) + 1) % fgOrder.length];
          cfg.focusGuide = next;
          await this.saveAll();
          this.render();
        });
        addB('✕', '', () => { this._penCapOpen = false; renderCap(); });
      };
      renderCap();
    }

    setupFocusGuide(vp, body) {
      const mode = this.data?.settings?.focusGuide || 'off';
      body.classList.toggle('mr-focus-para-mode', mode === 'para');
      if (mode === 'line') {
        const ruler = vp.createDiv('mr-focus-ruler');
        ruler.style.top = '160px';
        const moveRuler = clientY => {
          const r = vp.getBoundingClientRect();
          const y = Math.max(24, Math.min(Math.max(40, r.height - 44), clientY - r.top - 22));
          ruler.style.top = `${Math.round(y)}px`;
        };
        vp.addEventListener('pointermove', ev => { if (ev.pointerType === 'mouse' || ev.pointerType === 'pen') moveRuler(ev.clientY); });
        vp.addEventListener('pointerdown', ev => { if (!ev.target.closest('button, a, .mr-ribbon-bm, .mr-inline-thread, .mr-page-sticker')) moveRuler(ev.clientY); });
      } else if (mode === 'para') {
        const slots = Array.from(body.querySelectorAll('.mr-para-slot'));
        if (slots.length) slots[0].classList.add('is-focus-para');
        body.addEventListener('click', ev => {
          const slot = ev.target.closest('.mr-para-slot');
          if (!slot || ev.target.closest('button, a, .mr-inline-thread, .mr-page-sticker')) return;
          if (window.getSelection()?.toString()?.trim()) return;
          const idx = slots.indexOf(slot);
          const next = slot.classList.contains('is-focus-para') && idx + 1 < slots.length ? slots[idx + 1] : slot;
          slots.forEach(s => s.classList.remove('is-focus-para'));
          next.classList.add('is-focus-para');
        });
      }
    }

    setupPagination(root, wrap, vp, body, st, footInfo, fp, fn, curChap) {
      let pageIdx = 0, totalPages = 1, sheets = [], isTwo = false;
      const applyPage = async (save = true) => {
        if (!sheets.length) return;
        pageIdx = Math.max(0, Math.min(totalPages - 1, pageIdx));
        if (isTwo && pageIdx % 2 === 1 && pageIdx > 0) pageIdx--;
        sheets.forEach((s, i) => {
          const vis = i === pageIdx || (isTwo && i === pageIdx + 1);
          s.style.display = vis ? '' : 'none';
          s.classList.toggle('mr-spread-left', isTwo && i === pageIdx);
          s.classList.toggle('mr-spread-right', isTwo && i === pageIdx + 1);
          if (!isTwo) s.style.marginBottom = '16px';
        });
        wrap.scrollTop = 0;
        const endP = isTwo ? Math.min(totalPages, pageIdx + 2) : (pageIdx + 1);
        const pTxt = isTwo && endP > pageIdx + 1 ? `${pageIdx + 1}-${endP}` : `${pageIdx + 1}`;
        footInfo.textContent = `第 ${pTxt}/${totalPages} 页 · ${(curChap.title || '').slice(0, 10)}`;
        st.pageRatio = pageIdx / Math.max(1, totalPages - 1);
        const totalCh = Math.max(1, this.activeBook?.chapters?.length || 1);
        const bookProg = (this.idx + (pageIdx / Math.max(1, totalPages))) / totalCh;
        body.style.setProperty('--mr-stack-l', `${Math.round(4 + bookProg * 14)}px`);
        body.style.setProperty('--mr-stack-r', `${Math.round(4 + (1 - bookProg) * 14)}px`);
        requestAnimationFrame(() => {
          this.renderIndexTabRail(root, body, st);
          if (body.isConnected && body.style.transform) {
            const zNow = body.getBoundingClientRect().width / (body.offsetWidth || 960);
            if (zNow > 0 && zNow < 0.999) vp.style.height = `${Math.round(body.offsetHeight * zNow)}px`;
          }
        });
        if (save) await this.saveAll();
      };
      const layout = (keepRatio = true) => {
        if (!body.isConnected) return;
        if (!body.classList.contains('is-a4-paged')) this.paginateBodyIntoSheets(body);
        sheets = Array.from(body.querySelectorAll('.mr-a4-sheet'));
        totalPages = Math.max(1, sheets.length);
        const W = wrap.clientWidth || window.innerWidth;
        const H = wrap.clientHeight || (window.innerHeight - 100);
        isTwo = (W >= 820 && W > H);
        body.classList.toggle('is-two-spread', isTwo);
        const targetW = isTwo ? 1920 : 960;
        const cs = getComputedStyle(wrap);
        const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
        const wrapW = Math.max(280, W - padX - 4);
        const zW = wrapW / targetW;
        const z = isTwo ? Math.min(1, zW, Math.max(0.42, (H - padY - 8) / 1205)) : Math.min(1, zW);
        const zClean = z < 1 ? Math.floor(z * 1000) / 1000 : 1;
        body.style.zoom = '';
        if (zClean < 1) {
          body.style.transformOrigin = 'top left';
          body.style.transform = `scale(${zClean})`;
          vp.style.width = `${Math.round(targetW * zClean)}px`;
        } else {
          body.style.transform = '';
          body.style.transformOrigin = '';
          vp.style.width = `${targetW}px`;
        }
        if (this._goLastPage) {
          this._goLastPage = false;
          pageIdx = Math.max(0, totalPages - (isTwo ? 2 : 1));
        } else if (keepRatio && typeof st.pageRatio === 'number') {
          pageIdx = Math.min(Math.max(0, totalPages - 1), Math.round(st.pageRatio * Math.max(1, totalPages - 1)));
        }
        applyPage(false);
        requestAnimationFrame(() => {
          if (body.isConnected && zClean < 1) vp.style.height = `${Math.round(body.offsetHeight * zClean)}px`;
          else vp.style.height = '';
        });
      };
      this._jumpPageToPara = pEl => {
        if (!pEl || !sheets.length) return;
        const sh = pEl.closest('.mr-a4-sheet');
        const ti = sheets.indexOf(sh);
        const span = isTwo ? 2 : 1;
        if (ti >= 0 && (ti < pageIdx || ti >= pageIdx + span)) {
          pageIdx = isTwo ? (ti - (ti % 2)) : ti;
          applyPage(true);
        }
      };
      this.setupFocusGuide(vp, body);
      const goPrev = async () => {
        const delta = isTwo ? 2 : 1;
        if (pageIdx > 0) { pageIdx = Math.max(0, pageIdx - delta); await applyPage(true); }
        else if (this.idx > 0) { this.idx--; st.pageRatio = 1; this._goLastPage = true; await this.persistTime(); this.render(); }
      };
      const goNext = async () => {
        const delta = isTwo ? 2 : 1;
        if (pageIdx + delta < totalPages) { pageIdx += delta; await applyPage(true); }
        else if (this.idx < this.activeBook.chapters.length - 1) { this.idx++; st.pageRatio = 0; st.scrollRatio = 0; await this.persistTime(); this.render(); }
      };
      fp.onclick = goPrev;
      fn.onclick = goNext;

      let sx = 0, sy = 0, lx = 0, ly = 0, stAt = 0, swiping = false, lastSwipeAt = 0;
      const isBlockedTarget = (t) => !t || document.querySelector('.mr-sheet-ov, .mr-ann-drawer')
        || !!t.closest('.mr-inline-thread, .is-sticky-note, .mr-page-sticker, .mr-fnote, .mr-ann-drawer, .mr-sheet, .mr-sheet-ov, .mr-selbar, .mr-index-tab, .mr-ribbon-bm, canvas, input, textarea, select, mark, button, a');
      const onStart = (x, y, target) => {
        swiping = false;
        if (isBlockedTarget(target)) return;
        sx = lx = x; sy = ly = y; stAt = Date.now(); swiping = true;
      };
      const onEnd = (x, y, isTouch = false, isCancel = false) => {
        if (!swiping) return; swiping = false;
        if (Date.now() - lastSwipeAt < 250) return;
        const sel = window.getSelection()?.toString()?.trim();
        if (sel) return;
        const turnMode = cfg.pageTurnMode || 'both';
        const dx = x - sx, dy = y - sy;
        if (turnMode !== 'tap' && Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy) * 1.05) {
          lastSwipeAt = Date.now();
          if (dx < 0) goNext(); else goPrev();
          return;
        }
        if (isTouch && !isCancel && turnMode !== 'swipe' && Math.abs(dx) < 22 && Math.abs(dy) < 22 && Date.now() - stAt < 450) {
          const rc = wrap.getBoundingClientRect();
          if (x < rc.left + rc.width * 0.34) { lastSwipeAt = Date.now(); goPrev(); }
          else if (x > rc.right - rc.width * 0.34) { lastSwipeAt = Date.now(); goNext(); }
        }
      };
      wrap.addEventListener('click', ev => {
        const turnMode = cfg.pageTurnMode || 'both';
        if (turnMode === 'swipe') return;
        if (Date.now() - lastSwipeAt < 350) return;
        if (isBlockedTarget(ev.target)) return;
        const sel = window.getSelection()?.toString()?.trim();
        if (sel) return;
        const rc = wrap.getBoundingClientRect();
        if (ev.clientX < rc.left + rc.width * 0.34) { lastSwipeAt = Date.now(); goPrev(); }
        else if (ev.clientX > rc.right - rc.width * 0.34) { lastSwipeAt = Date.now(); goNext(); }
      });
      wrap.addEventListener('pointerdown', ev => { if (ev.pointerType !== 'touch') onStart(ev.clientX, ev.clientY, ev.target); });
      wrap.addEventListener('pointerup', ev => { if (ev.pointerType !== 'touch') onEnd(ev.clientX, ev.clientY, false, false); });
      wrap.addEventListener('pointercancel', ev => { if (ev.pointerType !== 'touch') swiping = false; });
      wrap.addEventListener('touchstart', ev => {
        if (ev.touches.length === 1) onStart(ev.touches[0].clientX, ev.touches[0].clientY, ev.target);
        else swiping = false;
      }, { passive: true });
      wrap.addEventListener('touchmove', ev => {
        if (swiping && ev.touches.length === 1) { lx = ev.touches[0].clientX; ly = ev.touches[0].clientY; }
      }, { passive: true });
      wrap.addEventListener('touchend', ev => {
        if (ev.changedTouches.length === 1) onEnd(ev.changedTouches[0].clientX, ev.changedTouches[0].clientY, true, false);
      }, { passive: true });
      wrap.addEventListener('touchcancel', () => { onEnd(lx, ly, true, true); });
      if (this._resizeHandler) window.removeEventListener('resize', this._resizeHandler);
      this._resizeHandler = () => layout(true);
      window.addEventListener('resize', this._resizeHandler);
      requestAnimationFrame(() => layout(true));
    }

    bindDragAndResize(box, a, rot, onClick) {
      let dragging = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;
      const getZ = () => {
        const b = box.closest('.mr-body');
        if (!b || !b.offsetWidth) return 1;
        return Math.max(0.2, b.getBoundingClientRect().width / b.offsetWidth);
      };
      box.addEventListener('pointerdown', ev => {
        if (ev.button && ev.button !== 0) return;
        dragging = true; moved = false; sx = ev.clientX; sy = ev.clientY;
        const curOff = a.offset || a.offsetCompact || a.offsetPage;
        ox = (curOff && typeof curOff.x === 'number') ? curOff.x : 0; oy = (curOff && typeof curOff.y === 'number') ? curOff.y : 0;
        try { box.setPointerCapture(ev.pointerId); } catch (e) {}
      });
      box.addEventListener('pointermove', ev => {
        if (!dragging) return;
        const z = getZ();
        const dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z;
        if (!moved && (Math.abs(ev.clientX - sx) > 5 || Math.abs(ev.clientY - sy) > 5)) { moved = true; box.classList.add('mr-dragging'); }
        if (moved) box.style.transform = `translate(${Math.round(ox + dx)}px, ${Math.round(oy + dy)}px) rotate(${rot}deg)`;
      });
      const endDrag = async ev => {
        if (!dragging) return;
        dragging = false; box.classList.remove('mr-dragging');
        if (moved || Math.abs(ev.clientX - sx) > 4 || Math.abs(ev.clientY - sy) > 4) {
          box._dragAt = Date.now();
          const z = getZ();
          const nv = {
            x: Math.max(-240, Math.min(240, Math.round(ox + (ev.clientX - sx) / z))),
            y: Math.max(-240, Math.min(480, Math.round(oy + (ev.clientY - sy) / z))),
          };
          a.offset = nv;
          a.offsetCompact = nv;
          await this.saveAll();
        }
      };
      box.addEventListener('pointerup', endDrag);
      box.addEventListener('pointercancel', endDrag);
      box.onclick = ev => {
        if (Date.now() - (box._dragAt || 0) < 450) return;
        if (box.classList.contains('is-sticky-note')) {
          if (ev.target.closest('.mr-stk-tools, .mr-ann-resize')) return;
          document.querySelectorAll('.mr-inline-thread.is-sticky-note.is-sel, .mr-page-sticker.is-sel').forEach(x => { if (x !== box) x.classList.remove('is-sel'); });
          box.classList.toggle('is-sel');
          return;
        }
        onClick();
      };

      const rh = box.createDiv('mr-ann-resize');
      let rsz = false, rsx = 0, rsy = 0, rsw = 195, rsh = 168, rss = 1;
      const isStickyRsz = box.classList.contains('is-sticky-note');
      const calc = ev => {
        const z = getZ();
        const dx = (ev.clientX - rsx) / z, dy = (ev.clientY - rsy) / z;
        const sheetEl = box.closest('.mr-a4-sheet') || box.closest('.mr-body');
        const maxW = Math.max(460, Math.round((sheetEl ? sheetEl.clientWidth : 920) - 32));
        const nw = Math.max(84, Math.min(maxW, Math.round(rsw + dx)));
        const nh = Math.max(70, Math.min(540, Math.round(rsh + dy)));
        const effDy = Math.abs(dy) > 10 ? (dy > 0 ? dy - 10 : dy + 10) : 0;
        const ns = isStickyRsz ? rss : Math.max(0.7, Math.min(2.0, Math.round((rss + effDy / 140) * 100) / 100));
        return { nw, nh, ns };
      };
      rh.addEventListener('pointerdown', ev => {
        ev.stopPropagation();
        if (ev.button && ev.button !== 0) return;
        rsz = true; rsx = ev.clientX; rsy = ev.clientY;
        rsw = box.offsetWidth || a.width || 195;
        rsh = box.offsetHeight || a.height || 168;
        rss = a.scale || 1;
        box.classList.add('mr-dragging');
        try { rh.setPointerCapture(ev.pointerId); } catch (e) {}
      });
      rh.addEventListener('pointermove', ev => {
        if (!rsz) return;
        ev.stopPropagation();
        const { nw, nh, ns } = calc(ev);
        box.style.width = `${nw}px`; box.style.maxWidth = `${nw}px`;
        if (isStickyRsz) {
          box.style.minHeight = `${nh}px`;
          box.style.maxHeight = `${nh}px`;
        } else {
          box.style.fontSize = `${(1.08 * ns).toFixed(2)}em`;
        }
      });
      const endRsz = async ev => {
        if (!rsz) return;
        ev.stopPropagation(); rsz = false; box._dragAt = Date.now(); box.classList.remove('mr-dragging');
        const { nw, nh, ns } = calc(ev);
        a.width = nw;
        if (isStickyRsz) a.height = nh;
        else a.scale = ns;
        await this.saveAll();
      };
      rh.addEventListener('pointerup', endRsz);
      rh.addEventListener('pointercancel', endRsz);

      if (box.classList.contains('is-sticky-note')) {
        const tools = box.createDiv('mr-stk-tools');
        tools.createEl('button', { cls: 'mr-stk-act is-tl', text: '✎', attr: { title: '编辑便利贴' } }).onclick = ev => {
          ev.stopPropagation();
          box.classList.remove('is-sel');
          onClick();
        };
        const rotH = tools.createEl('button', { cls: 'mr-stk-act is-tc', text: '↻', attr: { title: '按住左右拖动旋转便利贴' } });
        let rtg = false, rtsx = 0, baseRot = rot;
        rotH.addEventListener('pointerdown', ev => {
          ev.stopPropagation();
          if (ev.button && ev.button !== 0) return;
          rtg = true; rtsx = ev.clientX;
          baseRot = (typeof a.stickyRot === 'number') ? a.stickyRot : rot;
          box.classList.add('mr-dragging');
          try { rotH.setPointerCapture(ev.pointerId); } catch (e) {}
        });
        rotH.addEventListener('pointermove', ev => {
          if (!rtg) return;
          ev.stopPropagation();
          const curRot = Math.max(-45, Math.min(45, Math.round(baseRot + (ev.clientX - rtsx) * 0.45)));
          const curOff = a.offset || a.offsetCompact || a.offsetPage || { x: 0, y: 0 };
          box.style.transform = `translate(${curOff.x || 0}px, ${curOff.y || 0}px) rotate(${curRot}deg)`;
          rot = curRot;
          a.stickyRot = curRot;
        });
        const endRot = async ev => {
          if (!rtg) return;
          ev.stopPropagation(); rtg = false; box._dragAt = Date.now(); box.classList.remove('mr-dragging');
          await this.saveAll();
        };
        rotH.addEventListener('pointerup', endRot);
        rotH.addEventListener('pointercancel', endRot);
        tools.createEl('button', { cls: 'mr-stk-act is-tr', text: '✕', attr: { title: '删除便利贴' } }).onclick = async ev => {
          ev.stopPropagation();
          const stCur = this.activeBook ? this.bookState(this.activeBook.vaultPath) : null;
          if (stCur && Array.isArray(stCur.annotations)) {
            stCur.annotations = stCur.annotations.filter(x => x.id !== a.id);
            await this.saveAll();
            this.render();
          }
        };
      }
      rh.onclick = ev => ev.stopPropagation();
    }

    checkSelection(root, body) {
      const sel = window.getSelection();
      const txt = sel ? sel.toString().trim() : '';
      if (!txt || txt.length > 300 || !sel.rangeCount) {
        document.querySelectorAll('.mr-selbar').forEach(x => x.remove());
        return;
      }
      const range = sel.getRangeAt(0);
      if (!body.contains(range.commonAncestorContainer)) return;
      let node = range.startContainer;
      while (node && node !== body && !(node.dataset && node.dataset.para !== undefined)) node = node.parentNode;
      if (!node || !node.dataset) return;
      const paraIdx = Number(node.dataset.para);
      let occ = 0;
      try {
        const textRoot = node.querySelector('p') || node;
        const pre = range.cloneRange();
        pre.selectNodeContents(textRoot);
        pre.setEnd(range.startContainer, range.startOffset);
        const beforeTxt = pre.toString();
        let p = 0;
        while ((p = beforeTxt.indexOf(txt, p)) >= 0) { occ++; p += 1; }
      } catch (_) {}
      const existing = document.querySelector('.mr-selbar');
      if (existing && existing.dataset.txt === txt && existing.dataset.para === String(paraIdx)) return;
      if (existing) existing.remove();
      const rect = range.getBoundingClientRect();
      const bar = root.createDiv('mr-selbar');
      bar.dataset.txt = txt;
      bar.dataset.para = String(paraIdx);
      const isTouch = 'ontouchstart' in window || window.innerWidth < 720;
      if (!isTouch) {
        bar.style.bottom = 'auto';
        bar.style.transform = 'none';
        bar.style.top = `${Math.max(48, rect.top - 46)}px`;
        bar.style.left = `${Math.min(window.innerWidth - 280, Math.max(12, rect.left))}px`;
      }
      bar.addEventListener('mousedown', e => e.preventDefault());
      bar.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
      PENS.forEach(p => {
        const b = bar.createEl('button', { cls: 'mr-btn', text: p.icon + p.label });
        b.onclick = async () => {
          const st = this.bookState(this.activeBook.vaultPath);
          st.annotations = st.annotations || [];
          st.annotations.push({ id: 'a' + Date.now().toString(36), chapterIdx: this.idx, paraIdx, quote: txt, occ, pen: p.id, mode: this.storyMode ? 'story' : 'orig', messages: [], ts: Date.now() });
          sel.removeAllRanges(); bar.remove();
          await this.saveAll(); this.render();
        };
      });
      const cBtn = bar.createEl('button', { cls: 'mr-btn on', text: '💬 批注' });
      cBtn.onclick = () => {
        const ann = { id: 'a' + Date.now().toString(36), chapterIdx: this.idx, paraIdx, quote: txt, occ, pen: 'underline', mode: this.storyMode ? 'story' : 'orig', messages: [], ts: Date.now() };
        sel.removeAllRanges(); bar.remove();
        this.openBubbleModal(root, ann, true);
      };
      const stickyNoteBtn = bar.createEl('button', { cls: 'mr-btn', text: '🗒 便利贴' });
      stickyNoteBtn.onclick = () => {
        const ann = { id: 'a' + Date.now().toString(36), chapterIdx: this.idx, paraIdx, quote: txt, occ, pen: 'highlight', noteStyle: 'sticky', stickyBg: '#FFF6C7', mode: this.storyMode ? 'story' : 'orig', messages: [], ts: Date.now() };
        sel.removeAllRanges(); bar.remove();
        this.openBubbleModal(root, ann, true);
      };
      const fBtn = bar.createEl('button', { cls: 'mr-btn', text: '🔖 索引签' });
      fBtn.onclick = () => {
        sel.removeAllRanges(); bar.remove();
        this.openIndexTabModal(root, paraIdx, txt);
      };
      const stkSelBtn = bar.createEl('button', { cls: 'mr-btn', text: '➴ 贴纸' });
      stkSelBtn.onclick = () => {
        sel.removeAllRanges(); bar.remove();
        this.openReaderSketchModal(root, null);
      };
    }

    openBubbleModal(root, ann, isNew) {
      const st = this.bookState(this.activeBook.vaultPath);
      const ov = root.createDiv('mr-ov');
      const modal = ov.createDiv('mr-modal');
      const head = modal.createDiv('mr-modal-head');
      head.createDiv({ cls: 'mr-modal-quote', text: `「${ann.quote}」` });
      const colorRow = head.createDiv('mr-pen-row mr-color-row');
      colorRow.createSpan({ cls: 'mr-dim', text: '笔色' });
      ANN_COLORS.forEach(c => {
        const b = colorRow.createEl('button', { cls: 'mr-color-dot' + (ann.color === c.id ? ' on' : '') });
        b.style.background = c.value;
        b.onclick = async () => {
          ann.color = c.id;
          colorRow.querySelectorAll('.mr-color-dot').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
          if (!isNew) await this.saveAll();
        };
      });
      const styleRow = head.createDiv('mr-pen-row mr-color-row');
      styleRow.createSpan({ cls: 'mr-dim', text: '样式' });
      const STICKY_BGS = ['#FFF6C7', '#FFE4E8', '#E2F3E7', '#EFE3CE', '#E7F0FA'];
      const normalStyleBtn = styleRow.createEl('button', { cls: 'mr-chip' + (ann.noteStyle !== 'sticky' ? ' on' : ''), text: '💬 评论' });
      const stickyStyleBtn = styleRow.createEl('button', { cls: 'mr-chip' + (ann.noteStyle === 'sticky' ? ' on' : ''), text: '🗒 便利贴' });
      const stickyBgDots = styleRow.createDiv('mr-pen-row');
      stickyBgDots.style.display = ann.noteStyle === 'sticky' ? 'inline-flex' : 'none';
      STICKY_BGS.forEach(bg => {
        const db = stickyBgDots.createEl('button', { cls: 'mr-color-dot' + ((ann.stickyBg || '#FFF6C7') === bg ? ' on' : '') });
        db.style.background = bg;
        db.onclick = async () => {
          ann.stickyBg = bg;
          stickyBgDots.querySelectorAll('.mr-color-dot').forEach(x => x.classList.remove('on'));
          db.classList.add('on');
          if (!isNew) { await this.saveAll(); this.render(); }
        };
      });
      [[10, '极小'], [11.5, '小'], [13, '中'], [15, '大']].forEach(([fs, lbl]) => {
        const fb = stickyBgDots.createEl('button', { cls: 'mr-chip' + ((ann.stickyFontSize || 12.5) === fs ? ' on' : ''), text: lbl });
        fb.style.cssText = 'padding:3px 7px;font-size:11px;';
        fb.onclick = async () => {
          ann.stickyFontSize = fs;
          stickyBgDots.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
          fb.classList.add('on');
          if (!isNew) { await this.saveAll(); this.render(); }
        };
      });
      normalStyleBtn.onclick = async () => {
        delete ann.noteStyle;
        normalStyleBtn.classList.add('on'); stickyStyleBtn.classList.remove('on');
        stickyBgDots.style.display = 'none';
        if (!isNew) { await this.saveAll(); this.render(); }
      };
      stickyStyleBtn.onclick = async () => {
        ann.noteStyle = 'sticky';
        if (!ann.stickyBg) ann.stickyBg = '#FFF6C7';
        stickyStyleBtn.classList.add('on'); normalStyleBtn.classList.remove('on');
        stickyBgDots.style.display = 'inline-flex';
        if (!isNew) { await this.saveAll(); this.render(); }
      };
      if (!Array.isArray(ann.messages)) ann.messages = ann.note ? [{ author: 'me', text: ann.note, ts: ann.ts || Date.now() }] : [];
      let activeTa = null;
      createFmtBar(head, () => activeTa || ta);
      const thread = modal.createDiv('mr-thread mr-style-ios');
      const renderMsgs = () => {
        thread.empty();
        if (!ann.messages.length) thread.createDiv({ cls: 'mr-dim', text: '还没有批注，在下方输入…' });
        ann.messages.forEach((m, mi) => {
          const isAi = m.author && m.author !== 'me';
          const wrap = thread.createDiv('mr-msg-wrap ' + (isAi ? 'ai' : 'me'));
          if (isAi) wrap.createDiv({ cls: 'mr-msg-sender', text: '↳' });
          if (m._editing) {
            wrap.classList.add('is-editing');
            const edTa = wrap.createEl('textarea', { cls: 'mr-ta', attr: { rows: '5' } });
            edTa.value = m.text || '';
            autoGrowTa(edTa, 120, 360);
            activeTa = edTa;
            edTa.onfocus = () => { activeTa = edTa; };
            const ea = wrap.createDiv('mr-msg-acts');
            const sv = ea.createEl('button', { cls: 'mr-btn on', text: '保存' });
            sv.onclick = async () => { const nv = edTa.value.trim(); if (!nv) return; m.text = nv; delete m._editing; activeTa = null; await this.saveAll(); renderMsgs(); this.render(); };
            const cn = ea.createEl('button', { cls: 'mr-btn', text: '取消' });
            cn.onclick = () => { delete m._editing; activeTa = null; renderMsgs(); };
          } else {
            wrap.createDiv('mr-msg-bubble').innerHTML = formatCommentHtml(m.text);
            const ma = wrap.createDiv('mr-msg-acts');
            ma.createEl('button', { cls: 'mr-msg-act', text: m.hideOnPage ? '👁 上页' : '🙈 仅弹窗' }).onclick = async () => { m.hideOnPage = !m.hideOnPage; await this.saveAll(); renderMsgs(); };
            ma.createEl('button', { cls: 'mr-msg-act', text: '✎ 修改' }).onclick = () => { m._editing = true; renderMsgs(); };
            ma.createEl('button', { cls: 'mr-msg-act', text: '🗑 删除' }).onclick = async () => { ann.messages.splice(mi, 1); await this.saveAll(); renderMsgs(); };
          }
        });
      };
      renderMsgs();

      const foot = modal.createDiv('mr-modal-foot');
      const ta = foot.createEl('textarea', { cls: 'mr-ta', attr: { rows: '2', placeholder: '写批注…' } });
      autoGrowTa(ta, 60, 260);
      ta.onfocus = () => { activeTa = ta; };
      const acts = foot.createDiv('mr-foot-acts');
      const sendBtn = acts.createEl('button', { cls: 'mr-btn on', text: '保存' });
      sendBtn.onclick = async () => {
        const v = ta.value.trim();
        if (!ann.pen || ann.pen === 'none') ann.pen = 'underline';
        if (isNew && !st.annotations.some(x => x.id === ann.id)) st.annotations.push(ann);
        if (v) { ann.messages.push({ author: 'me', text: v, ts: Date.now() }); ta.value = ''; }
        await this.saveAll(); ov.remove(); this.render();
      };
      const askAiWithMode = async (hideQuestionOnPage) => {
        const v = ta.value.trim();
        if (!ann.pen || ann.pen === 'none') ann.pen = 'underline';
        if (isNew && !st.annotations.some(x => x.id === ann.id)) st.annotations.push(ann);
        if (v) { ann.messages.push({ author: 'me', text: v, ts: Date.now(), ...(hideQuestionOnPage ? { hideOnPage: true } : {}) }); ta.value = ''; renderMsgs(); }
        if (!ann.messages.length) { Notice('先写一句你的想法吧～'); return; }
        aiBtn.disabled = true; aiOnlyBtn.disabled = true; aiBtn.textContent = '后台思考中…';
        this.saveAll();
        Notice('已转入后台思考，可关闭继续看书 ✨', 1800);
        try {
          const ch = this.activeBook.chapters[this.idx] || {};
          const chapKey = (ch.title || '').trim();
          const vChap = (this.activeBook.isVernacular && this.storyMode) ? ((this.activeBook.storyByTitle?.[chapKey]?.paras) || (st.vernacularCache?.[chapKey])) : null;
          const activeParas = Array.isArray(vChap) && vChap.length ? vChap : (ch.paras || []);
          const para = activeParas[ann.paraIdx] || '';
          const nearby = activeParas.slice(Math.max(0, (ann.paraIdx || 0) - 1), (ann.paraIdx || 0) + 4).join('\n').slice(0, 900);
          const hist = ann.messages.map(m => `${m.author === 'me' ? 'Mindy' : '🤖'}: ${m.text}`).join('\n');
          const persona = gh.aiPersona() || '你是 Mindy 的读书搭子。语气自然真诚、有共情、直接聊书和她的感受，不说教不鸡汤。';
          const prompt = `${persona}
要求：务必紧扣 Mindy 最后一条发言里具体问到或困惑的点直接回答（如果她在梳理人物关系、名词或易混点，直接帮她清晰理顺；不要答非所问或自顾自泛泛剧透无关情节）。回复控制在 1-5 句话。

书名：《${this.activeBook.title}》
章节：${ch.title || ''}
划线句子：「${ann.quote}」
所在段落：${para.slice(0, 350)}
附近上下文：${nearby}
对话记录：
${hist}

请直接给出下一句回复（不要加前缀）：`;
          const reply = await this.askGemini(prompt);
          ann.messages.push({ author: '🤖', text: reply, ts: Date.now(), hideOnPage: true });
          await this.saveAll();
          if (ov.isConnected) renderMsgs();
          else this.render();
          this.showAiToast('🤖 AI 已回复，点击查看 ›', () => {
            const r = document.querySelector('.mr-root');
            if (r) this.openBubbleModal(r, ann, false);
          });
        } catch (e) {
          this.showAiToast(`⚠️ 回复失败：${e.message || '请稍后重试'}（点击查看）`, () => {
            const r = document.querySelector('.mr-root');
            if (r) this.openBubbleModal(r, ann, false);
          }, true);
        } finally {
          if (ov.isConnected) {
            aiBtn.disabled = false; aiOnlyBtn.disabled = false; aiBtn.textContent = '🤖 回复';
          }
        }
      };
      const aiBtn = acts.createEl('button', { cls: 'mr-btn', text: '🤖 回复' });
      aiBtn.onclick = () => askAiWithMode(false);
      const aiOnlyBtn = acts.createEl('button', { cls: 'mr-btn', text: '🤫 仅回复上页' });
      aiOnlyBtn.title = '你的提问只留在弹窗记录，书页上只显示回复';
      aiOnlyBtn.onclick = () => askAiWithMode(true);
      if (!isNew) {
        if ((a => (a.offset && (a.offset.x || a.offset.y)) || (a.offsetCompact && (a.offsetCompact.x || a.offsetCompact.y)))(ann)) {
          const rstBtn = acts.createEl('button', { cls: 'mr-btn', text: '↺ 归位' });
          rstBtn.onclick = async () => { delete ann.offset; delete ann.offsetCompact; await this.saveAll(); ov.remove(); this.render(); };
        }
        const delBtn = acts.createEl('button', { cls: 'mr-btn', text: '🗑 删除整条' });
        delBtn.onclick = async () => { st.annotations = st.annotations.filter(x => x.id !== ann.id); await this.saveAll(); ov.remove(); this.render(); };
      }
      acts.createEl('button', { cls: 'mr-btn', text: '关闭' }).onclick = () => { ov.remove(); this.render(); };
      ov.onclick = e => { if (e.target === ov) { ov.remove(); this.render(); } };
    }

    openPdfExportModal(root) {
      const book = this.activeBook;
      const chaps = book.chapters || [];
      const st = this.bookState(book.vaultPath);
      const cfg = this.data.settings;
      const ov = root.createDiv('mr-ov');
      const modal = ov.createDiv('mr-modal');
      const head = modal.createDiv('mr-modal-head');
      head.createDiv({ cls: 'mr-modal-quote', text: `📄 导出 PDF · 《${book.title}》` });
      const quick = head.createDiv('mr-fmt-bar');
      const selected = new Set();
      for (let i = 0; i <= this.idx && i < chaps.length; i++) selected.add(i);

      const list = modal.createDiv('mr-thread');
      list.style.maxHeight = '44vh';
      const hasNotes = ci => {
        const aCnt = (st.annotations || []).filter(a => a.chapterIdx === ci && (this.storyMode ? a.mode === 'story' : (!a.mode || a.mode === 'orig'))).length;
        const sCnt = (st.stickers || []).filter(s => s.chapterIdx === ci && (this.storyMode ? s.mode === 'story' : (!s.mode || s.mode === 'orig'))).length;
        const cn = String((st.chapterNotes || {})[ci] || '').trim();
        return aCnt + sCnt + (cn ? 1 : 0);
      };
      const renderList = () => {
        list.empty();
        chaps.forEach((c, ci) => {
          const row = list.createEl('label', 'mr-ann-row');
          row.style.cursor = 'pointer';
          const cb = row.createEl('input', { attr: { type: 'checkbox' } });
          cb.checked = selected.has(ci);
          cb.onchange = () => { if (cb.checked) selected.add(ci); else selected.delete(ci); };
          const cnt = hasNotes(ci);
          row.createSpan({ text: `${ci + 1}. ${c.title || '第' + (ci + 1) + '章'}${ci === this.idx ? '（当前）' : ''}` });
          if (cnt > 0) row.createSpan({ cls: 'mr-dim', text: ` ✎${cnt}` });
        });
      };
      renderList();

      [
        { label: '📍 到当前章为止', fn: () => { selected.clear(); for (let i = 0; i <= this.idx; i++) selected.add(i); renderList(); } },
        { label: '☑️ 全选', fn: () => { selected.clear(); chaps.forEach((_, i) => selected.add(i)); renderList(); } },
        { label: '⬜ 取消全选', fn: () => { selected.clear(); renderList(); } },
        { label: '✎ 仅有批注的章', fn: () => { selected.clear(); chaps.forEach((_, i) => { if (hasNotes(i) > 0) selected.add(i); }); renderList(); } },
      ].forEach(b => {
        const btn = quick.createEl('button', { cls: 'mr-fmt-btn', text: b.label });
        btn.onclick = b.fn;
      });

      const foot = modal.createDiv('mr-modal-foot');
      const incStickyLabel = foot.createEl('label', 'mr-dim');
      incStickyLabel.style.display = 'flex'; incStickyLabel.style.alignItems = 'center'; incStickyLabel.style.gap = '6px'; incStickyLabel.style.marginBottom = '8px';
      const incSticky = incStickyLabel.createEl('input', { attr: { type: 'checkbox' } });
      incSticky.checked = true;
      incStickyLabel.appendChild(document.createTextNode('包含章末想法便利贴与贴纸'));

      const acts = foot.createDiv('mr-foot-acts');
      const buildShell = (idxs) => {
        const rootCls = Array.from(root.classList).filter(c => c !== 'mr-page-mode').join(' ');
        const shell = document.createElement('div');
        shell.className = rootCls;
        const hm = root.style.getPropertyValue('--mr-hand-me') || document.documentElement.style.getPropertyValue('--mr-hand-me');
        const ha = root.style.getPropertyValue('--mr-hand-ai') || document.documentElement.style.getPropertyValue('--mr-hand-ai');
        if (hm) shell.style.setProperty('--mr-hand-me', hm);
        if (ha) shell.style.setProperty('--mr-hand-ai', ha);
        const origIdx = this.idx;
        idxs.forEach((ci, pos) => {
          this.idx = ci;
          const sec = shell.createDiv('mr-print-chap');
          if (pos < idxs.length - 1) sec.style.pageBreakAfter = 'always';
          const body = sec.createDiv('mr-body');
          const tp = this.curTypoPrefs(ci);
          body.style.fontSize = `${tp.fontSize}px`;
          body.style.setProperty('--mr-lh', String(tp.lineHeight));
          body.style.setProperty('--mr-pgap', `${tp.paraGap}px`);
          if (cfg.fontFamily === 'songti') body.style.fontFamily = '"Songti SC", "STSong", "Noto Serif SC", serif';
          const curChap = book.chapters[ci] || { title: '', paras: [] };
          const ck = (curChap.title || '').trim();
          const storyChap = this.storyMode ? book.storyByTitle[ck] : null;
          const vParas = (book.isVernacular && this.storyMode)
            ? ((storyChap && Array.isArray(storyChap.paras) && storyChap.paras.length ? storyChap.paras : null) || (st.vernacularCache && st.vernacularCache[ck]) || null)
            : null;
          const renderChapAnns = (slot, text, pi, totP) => {
            const pAnns = (st.annotations || []).filter(a => a.chapterIdx === ci && a.paraIdx === pi && (this.storyMode ? a.mode === 'story' : (!a.mode || a.mode === 'orig')) && ((a.messages && a.messages.length) || a.note));
            const isFirst = pi === 0, isLast = pi === totP - 1;
            const edgeCls = isFirst ? ' mr-ann-edge-top' : (isLast ? ' mr-ann-edge-bottom' : '');
            pAnns.forEach((a, ai) => {
              const msgs = Array.isArray(a.messages) ? a.messages : (a.note ? [{ author: 'me', text: a.note }] : []);
              const qPos = (text || '').indexOf(a.quote || '');
              const nearSide = (qPos >= 0 && qPos > (text || '').length / 2) ? 'right' : 'left';
              msgs.forEach((m, mi) => {
                if (m.hideOnPage) return;
                const isAi = m.author && m.author !== 'me';
                const tgt = mi === 0 ? a : m;
                const side = (mi > 0 && isAi) ? (nearSide === 'left' ? 'right' : 'left') : nearSide;
                const isSticky = a.noteStyle === 'sticky';
                const box = slot.createDiv(`mr-inline-thread mr-ann-near-${side}${edgeCls}${isSticky ? ' is-sticky-note' : ''}`);
                box.dataset.annId = a.id;
                if (isSticky) {
              box.style.setProperty('--mr-sticky-bg', a.stickyBg || '#FFF6C7');
              if (a.stickyFontSize) box.style.setProperty('--mr-sticky-fs', `${a.stickyFontSize}px`);
            }
                if (!isFirst && !isLast && (ai > 0 || mi > 0)) box.style.marginTop = `${(ai + mi) * 44}px`;
                box.style.setProperty('--mr-ann', annCommentColor(a));
                if (!isFirst && !isLast) box.dataset.annId = a.id;
                const rot = (typeof tgt.stickyRot === 'number') ? tgt.stickyRot : (((annHash(a) + mi * 5) % 13 - 6) / 10);
                const offObj = tgt.offset || tgt.offsetCompact || tgt.offsetPage;
                const off = (offObj && typeof offObj.x === 'number') ? offObj : { x: 0, y: (mi > 0 && !isAi) ? mi * 46 : 0 };
                box.style.transform = `translate(${off.x || 0}px, ${off.y || 0}px) rotate(${rot}deg)`;
                if (tgt.scale) {
              box.style.fontSize = `${(1.08 * tgt.scale).toFixed(2)}em`;
              if (isSticky) box.style.setProperty('--mr-sticky-scale', String(tgt.scale));
            }
                if (tgt.width) {
              box.style.width = `${tgt.width}px`; box.style.maxWidth = `${tgt.width}px`;
            }
            if (isSticky && tgt.height) {
              box.style.minHeight = `${tgt.height}px`;
              box.style.maxHeight = `${tgt.height}px`;
            }
                const w = box.createDiv('mr-msg-wrap ' + (isAi ? 'ai' : 'me'));
                if (isAi && !isSticky) w.createDiv({ cls: 'mr-msg-sender', text: '↳' });
                w.createDiv('mr-msg-bubble').innerHTML = formatCommentHtml(m.text);
              });
            });
          };
          if (vParas) {
            if (curChap.title) {
            const h2 = body.createEl('h2', { cls: 'mr-story-title' });
            h2.dataset.para = '-1';
            h2.innerHTML = this.paraHtml(curChap.title, -1);
          }
            vParas.forEach((t, pi) => {
              const slot = body.createDiv('mr-para-slot');
              const p = slot.createEl('p');
              p.innerHTML = this.paraHtml(t, pi);
              renderChapAnns(slot, t, pi, vParas.length);
            });
          } else if (storyChap) {
            body.createEl('h2', { cls: 'mr-story-title', text: storyChap.title });
            (storyChap.beats || []).forEach((b, bi) => {
              const slot = body.createDiv('mr-para-slot');
              if (b.type === 'nar' || b.type === 'narr') {
                const p = slot.createEl('p', 'mr-story-narr');
                p.innerHTML = this.paraHtml(b.text, bi);
              } else {
                const side = b.side || (bi % 2 === 0 ? 'left' : 'right');
                const row = slot.createDiv(`mr-dlg-p mr-style-${cfg.bubbleStyle || 'ios'}`);
                const bw = row.createSpan(`mr-dlg-row ${side}`);
                if (b.speaker && side === 'left') bw.createSpan({ cls: 'mr-avatar', text: b.speaker.slice(0, 1) });
                const bb = bw.createSpan('mr-dlg-bubble');
                bb.innerHTML = this.paraHtml(b.text, bi);
                if (b.speaker && side === 'right') bw.createSpan({ cls: 'mr-avatar', text: b.speaker.slice(0, 1) });
              }
              renderChapAnns(slot, b.text, bi, (storyChap.beats || []).length);
            });
          } else {
            if (curChap.title) {
            const h2 = body.createEl('h2', { cls: 'mr-story-title' });
            h2.dataset.para = '-1';
            h2.innerHTML = this.paraHtml(curChap.title, -1);
          }
            (curChap.paras || []).forEach((t, pi) => {
              const slot = body.createDiv('mr-para-slot');
              const p = slot.createEl('p');
              p.innerHTML = this.paraHtml(t, pi);
              renderChapAnns(slot, t, pi, (curChap.paras || []).length);
            });
          }
          if (incSticky.checked) {
            const SKETCH_PAPERS_P = {
              cream: 'journal/papers/cream.jpg',
              ribbed: 'journal/papers/ribbed.jpg',
              creased: 'journal/papers/creased.jpg',
              crinkle: 'journal/papers/crinkle.jpg',
              paperclip: 'journal/papers/paperclip.jpg',
              vellum: 'journal/papers/folded-vellum.jpg',
              spiral: 'journal/papers/spiral-grid.jpg'
            };
            const slots = Array.from(body.querySelectorAll('.mr-para-slot'));
            (st.stickers || []).filter(s => s.chapterIdx === ci && (this.storyMode ? s.mode === 'story' : (!s.mode || s.mode === 'orig'))).forEach(s => {
              const isNote = s.kind === 'note';
              const isSketch = s.kind === 'sketch' && s.img;
              const def = (isNote || isSketch) ? null : NOTE_STICKERS.find(x => x.id === s.kind);
              if (!isNote && !isSketch && !def) return;
              const host = (typeof s.paraIdx === 'number' && slots[s.paraIdx]) ? slots[s.paraIdx] : body;
              const el = host.createDiv('mr-page-sticker' + (isNote ? ' is-note' : '') + (isSketch ? ' is-sketch' : ''));
              if (isSketch) {
                if (s.bg && SKETCH_PAPERS_P[s.bg]) {
                  el.style.backgroundImage = `url("${SKETCH_PAPERS_P[s.bg]}")`;
                  el.style.backgroundSize = 'cover';
                  el.style.backgroundPosition = 'center';
                  el.style.borderRadius = '4px';
                }
              } else if (isNote) {
                el.style.background = s.bg || '#FFF6C7';
                if ((s.bg || '').includes('linear-gradient')) el.style.backgroundSize = '14px 14px';
                el.style.color = '#2B241D';
                el.style.width = `${s.width || 190}px`;
                el.style.maxWidth = 'none';
              } else {
                el.style.color = s.color || '#B03A2E';
              }
              el.style.left = `calc(50% + ${s.x || 0}px)`;
              el.style.top = `${s.y ?? 16}px`;
              el.style.transform = isNote
                ? `translate(-50%, -50%) rotate(${s.rot || 0}deg)`
                : `translate(-50%, -50%) rotate(${s.rot || 0}deg) scale(${s.scale || 1})`;
              const inner = el.createDiv('mr-stk-body');
              if (isSketch) {
                const im = document.createElement('img');
                im.src = s.img;
                im.style.cssText = 'width:190px;height:auto;display:block;border-radius:4px;';
                inner.appendChild(im);
              } else if (isNote) {
                inner.style.fontSize = `${(16 * (s.scale || 1)).toFixed(1)}px`;
                inner.innerHTML = formatCommentHtml(s.text || '');
              } else if (def.svg) {
                inner.innerHTML = def.svg;
              } else {
                inner.textContent = def.text;
              }
            });
            const rawNote = String((st.chapterNotes || {})[ci] || '');
            const splitM = rawNote.match(/^(.*?)(?:\n+|^)\s*(?:奶蛋回|🤖|↳)[:：]?\s*([\s\S]*)$/);
            const myNote = splitM ? splitM[1].trim() : rawNote.trim();
            const aiReply = splitM ? splitM[2].trim() : '';
            if (myNote || aiReply) {
              const noteCol = (st.chapterNoteColors || {})[ci] || '';
              const sw = body.createDiv('mr-sticky-wrap');
              if (myNote) {
                const isPlain = !noteCol || noteCol === 'none';
                const myS = sw.createDiv('mr-sticky mr-sticky-me' + (isPlain ? ' mr-sticky-plain' : ''));
                if (!isPlain) { myS.style.background = noteCol; myS.style.color = isDarkHex(noteCol) ? '#F2F2F7' : '#2C2620'; }
                myS.createDiv({ cls: 'mr-sticky-me-text', text: myNote });
              }
              if (aiReply) {
                const aiS = sw.createDiv('mr-sticky mr-sticky-ai');
                aiS.createDiv({ cls: 'mr-sticky-ai-head', text: '↳' });
                aiS.createDiv({ cls: 'mr-sticky-ai-text', text: aiReply });
              }
            }
          }
        });
        this.idx = origIdx;
        return shell;
      };

      const goBtn = acts.createEl('button', { cls: 'mr-btn on', text: '🖨 存到本机 PDF' });
      goBtn.onclick = async () => {
        const idxs = Array.from(selected).sort((a, b) => a - b);
        if (!idxs.length) { Notice('请至少勾选一章'); return; }
        const old = document.getElementById('mr-print-stage');
        if (old) old.remove();
        const stage = document.createElement('div');
        stage.id = 'mr-print-stage';
        const shell = buildShell(idxs);
        // If exporting only the currently open paged chapter, clone the exact on-screen sheets 1:1
        const liveBody = document.querySelector('.mr-body.is-a4-paged');
        if (liveBody && idxs.length === 1 && idxs[0] === this.idx) {
          const printBody = shell.querySelector('.mr-body');
          if (printBody) {
            printBody.innerHTML = liveBody.innerHTML;
            printBody.className = liveBody.className;
            printBody.classList.remove('is-two-spread');
            printBody.style.zoom = '';
            printBody.style.transform = '';
            printBody.style.transformOrigin = '';
            printBody.querySelectorAll('.mr-a4-sheet').forEach(s => {
              s.style.display = '';
              s.classList.remove('mr-spread-left', 'mr-spread-right');
            });
          }
        }
        stage.appendChild(shell);
        stage.style.cssText = 'display:block;position:fixed;left:0;top:0;width:960px;height:0;overflow:hidden;opacity:1;pointer-events:none;z-index:-99;';
        document.body.appendChild(stage);
        shell.querySelectorAll('.mr-body:not(.is-a4-paged)').forEach(bEl => this.paginateBodyIntoSheets(bEl));
        stage.querySelectorAll('.mr-inline-thread[data-ann-id]').forEach(box => {
          const mk = box.parentElement && box.parentElement.querySelector(`mark[data-ann="${box.dataset.annId}"]`);
          if (mk) box.style.top = `${mk.offsetTop}px`;
        });
        const sheets = Array.from(stage.querySelectorAll('.mr-a4-sheet'));
        if (sheets.length) {
          try {
            if (!window.html2canvas) {
              goBtn.disabled = true; goBtn.textContent = '⏳ 加载渲染器...';
              await new Promise((res, rej) => {
                const sc = document.createElement('script');
                sc.src = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
                sc.onload = res; sc.onerror = rej;
                document.head.appendChild(sc);
              });
            }
            if (window.html2canvas) {
              goBtn.disabled = true;
              const imgs = [];
              stage.querySelectorAll('.mr-ann-resize, .mr-stk-tools').forEach(el => { el.style.display = 'none'; });
              for (let si = 0; si < sheets.length; si++) {
                goBtn.textContent = `⏳ 生成图片 ${si + 1}/${sheets.length}...`;
                const sh = sheets[si];
                sh.style.background = '#FFFFFF';
                sh.style.backgroundImage = 'none';
                sh.style.boxShadow = 'none';
                sh.style.border = 'none';
                const shR = sh.getBoundingClientRect();
                sh.querySelectorAll('.mr-inline-thread:not(.mr-ann-edge-top):not(.mr-ann-edge-bottom)').forEach(tEl => {
                  const tr = tEl.getBoundingClientRect();
                  if (tr.left < shR.left + 4) tEl.style.left = `${(parseFloat(getComputedStyle(tEl).left) || -184) + (shR.left + 4 - tr.left)}px`;
                  if (tr.right > shR.right - 4) tEl.style.right = `${(parseFloat(getComputedStyle(tEl).right) || -184) + (tr.right - (shR.right - 4))}px`;
                });
                const canvas = await window.html2canvas(sh, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, scrollX: 0, scrollY: 0, windowWidth: 960 });
                const img = document.createElement('img');
                img.className = 'mr-print-img';
                img.src = canvas.toDataURL('image/png');
                imgs.push(img);
              }
              stage.innerHTML = '';
              imgs.forEach(im => stage.appendChild(im));
            }
          } catch (err) {
            console.warn('html2canvas fallback to DOM print:', err);
          } finally {
            goBtn.disabled = false; goBtn.textContent = '🖨 存到本机 PDF';
          }
        }
        stage.style.cssText = '';
        document.body.classList.add('mr-printing');
        ov.remove();
        const cleanup = () => {
          document.body.classList.remove('mr-printing');
          const s = document.getElementById('mr-print-stage');
          if (s) s.remove();
          window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        setTimeout(() => { window.print(); }, 220);
      };

      const webBtn = acts.createEl('button', { cls: 'mr-btn', text: '☁️ 存到网站（随时 Review）' });
      webBtn.onclick = async () => {
        const idxs = Array.from(selected).sort((a, b) => a - b);
        if (!idxs.length) { Notice('请至少勾选一章'); return; }
        const shell = buildShell(idxs);
        this.data.webArchives = this.data.webArchives || [];
        this.data.webArchives.unshift({
          id: 'arc_' + Date.now(),
          title: book.title,
          createdAt: todayKey(),
          chapSummary: idxs.length === chaps.length ? '全书' : `共 ${idxs.length} 章（第 ${idxs[0] + 1}–${idxs[idxs.length - 1] + 1} 章）`,
          html: shell.innerHTML,
        });
        await this.saveAll(true);
        ov.remove();
        Notice('已存到网站书架「批注归档」，随时可点开 Review ✨');
      };

      const imgBtn = acts.createEl('button', { cls: 'mr-btn', text: '🖼️ 导出高清长图' });
      imgBtn.onclick = async () => {
        const idxs = Array.from(selected).sort((a, b) => a - b);
        if (!idxs.length) { Notice('请至少勾选一章'); return; }
        imgBtn.disabled = true; imgBtn.textContent = '生成中…';
        try {
          if (!window.modernScreenshot) {
            await new Promise((res, rej) => {
              const sc = document.createElement('script');
              sc.src = 'https://cdn.jsdelivr.net/npm/modern-screenshot@4.6.6/dist/index.js';
              sc.onload = res; sc.onerror = () => rej(new Error('加载截图引擎失败，请检查网络'));
              document.head.appendChild(sc);
            });
          }
          const results = [];
          const paperUrl = root.style.backgroundImage;
          const paperBg = root.style.backgroundColor || (cfg.bgDark ? '#141416' : '#FAF8F4');
          for (const ci of idxs) {
            const box = document.createElement('div');
            box.style.cssText = `position:fixed;left:0;top:0;z-index:-1;opacity:0.001;pointer-events:none;width:1040px;padding:36px 24px;box-sizing:border-box;background-color:${paperBg};`;
            if (paperUrl) { box.style.backgroundImage = paperUrl; box.style.backgroundSize = 'cover'; box.style.backgroundPosition = 'center'; }
            const shell = buildShell([ci]);
            shell.style.height = 'auto'; shell.style.overflow = 'visible'; shell.style.background = 'transparent';
            const bEl = shell.querySelector('.mr-body');
            if (bEl) { bEl.style.maxWidth = '560px'; bEl.style.margin = '0 auto'; }
            shell.querySelectorAll('.mr-inline-thread:not(.mr-ann-edge-top):not(.mr-ann-edge-bottom)').forEach(tEl => {
              tEl.style.width = '195px'; tEl.style.maxWidth = '200px';
              if (tEl.classList.contains('mr-ann-near-left')) tEl.style.left = '-214px';
              if (tEl.classList.contains('mr-ann-near-right')) tEl.style.right = '-214px';
            });
            box.appendChild(shell);
            document.body.appendChild(box);
            box.querySelectorAll('.mr-inline-thread[data-ann-id]').forEach(tEl => {
              const mk = tEl.parentElement && tEl.parentElement.querySelector(`mark[data-ann="${tEl.dataset.annId}"]`);
              if (mk) tEl.style.top = `${mk.offsetTop}px`;
            });
            const dataUrl = await window.modernScreenshot.domToPng(box, { scale: 1.4, backgroundColor: paperBg });
            box.remove();
            const chTitle = (chaps[ci]?.title || `第${ci + 1}章`).replace(/[\\/:*?"<>|]/g, '_');
            results.push({ title: `${book.title}-${chTitle}.png`, url: dataUrl });
          }
          ov.remove();
          const pv = root.createDiv('mr-ov');
          const pm = pv.createDiv('mr-modal');
          const ph = pm.createDiv('mr-modal-head');
          ph.createDiv({ cls: 'mr-modal-quote', text: `🖼️ 已生成 ${results.length} 张长图（长按图片存相册或点下载）` });
          const pList = pm.createDiv('mr-thread');
          pList.style.maxHeight = '65vh';
          results.forEach(item => {
            const card = pList.createDiv();
            card.style.marginBottom = '16px';
            const topR = card.createDiv();
            topR.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
            topR.createSpan({ cls: 'mr-dim', text: item.title });
            const dl = topR.createEl('a', { cls: 'mr-btn on', text: '⬇ 下载', attr: { href: item.url, download: item.title } });
            dl.style.textDecoration = 'none';
            const im = card.createEl('img', { attr: { src: item.url } });
            im.style.cssText = 'width:100%;border-radius:10px;border:1px solid var(--background-modifier-border);';
          });
          const pFoot = pm.createDiv('mr-modal-foot');
          pFoot.createEl('button', { cls: 'mr-btn', text: '关闭' }).onclick = () => pv.remove();
          pv.onclick = e => { if (e.target === pv) pv.remove(); };
        } catch (err) {
          Notice(err.message || '长图生成失败');
          imgBtn.disabled = false; imgBtn.textContent = '🖼️ 导出高清长图';
        }
      };

      acts.createEl('button', { cls: 'mr-btn', text: '取消' }).onclick = () => ov.remove();
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
    }

    renderArchiveView(root) {
      const arc = this.activeArchive;
      const top = root.createDiv('mr-topbar');
      const backBtn = top.createEl('button', { cls: 'mr-icon-btn', text: '‹' });
      backBtn.onclick = () => { this.activeArchive = null; this.render(); };
      top.createSpan({ cls: 'mr-title', text: `🗂 ${arc.title}（${arc.chapSummary}）` });
      top.createSpan('mr-spacer');
      const prBtn = top.createEl('button', { cls: 'mr-btn on', text: '🖨 存到本机 PDF' });
      prBtn.onclick = () => {
        const old = document.getElementById('mr-print-stage');
        if (old) old.remove();
        const stage = document.createElement('div');
        stage.id = 'mr-print-stage';
        const shell = stage.createDiv(Array.from(root.classList).filter(c => c !== 'mr-page-mode').join(' '));
        shell.innerHTML = arc.html;
        document.body.appendChild(stage);
        document.body.classList.add('mr-printing');
        const cleanup = () => {
          document.body.classList.remove('mr-printing');
          const s = document.getElementById('mr-print-stage');
          if (s) s.remove();
          window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        setTimeout(() => { window.print(); }, 180);
      };
      const wrap = root.createDiv('mr-body-wrap');
      const holder = wrap.createDiv();
      holder.innerHTML = arc.html;
    }

    openSketchZoomModal(root, s, paperMap) {
      const ov = (root || document.body).createDiv('mr-ov');
      ov.style.cssText = 'align-items:center;justify-content:center;padding:16px;';
      const modal = ov.createDiv('mr-modal');
      modal.style.cssText = 'width:min(760px,94vw);max-width:760px;height:auto;max-height:90vh;border-radius:18px;padding:18px 20px;display:flex;flex-direction:column;gap:12px;';
      const hd = modal.createDiv();
      hd.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
      hd.createDiv({ cls: 'mr-modal-quote', text: '🔍 手写笔记放大查看' });
      const actRow = hd.createDiv();
      actRow.style.cssText = 'display:flex;gap:8px;';
      const edBtn = actRow.createEl('button', { cls: 'mr-btn on', text: '✎ 编辑' });
      edBtn.onclick = () => { ov.remove(); this.openReaderSketchModal(root, s); };
      const clsBtn = actRow.createEl('button', { cls: 'mr-btn', text: '关闭' });
      clsBtn.onclick = () => ov.remove();
      const box = modal.createDiv();
      box.style.cssText = 'border-radius:12px;overflow:hidden;border:1px solid rgba(140,126,109,0.25);background-size:320px;';
      if (s.bg && paperMap && paperMap[s.bg]) box.style.backgroundImage = `url("${paperMap[s.bg]}")`;
      else box.style.background = '#FAF6EE';
      const im = document.createElement('img');
      im.src = s.img;
      im.style.cssText = 'width:100%;height:auto;display:block;';
      box.appendChild(im);
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
    }

    openReaderSketchModal(root, existing) {
      const st = this.bookState(this.activeBook.vaultPath);
      const ov = (root || document.body).createDiv('mr-ov');
      ov.style.cssText = 'align-items:flex-end;justify-content:center;padding:16px;background:rgba(0,0,0,0.10);backdrop-filter:none;';
      const modal = ov.createDiv('mr-modal');
      const baseModalCss = 'width:min(720px,92vw);max-width:720px;height:auto;max-height:90vh;border-radius:18px;padding:20px 22px;display:flex;flex-direction:column;gap:12px;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;';
      modal.style.cssText = baseModalCss;
      const headRow = modal.createDiv();
      headRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
      headRow.createDiv({ cls: 'mr-modal-quote', text: '🎨 手写画板（支持 Apple Pencil / 手写贴纸）' });
      let isFull = false;
      const fullBtn = headRow.createEl('button', { cls: 'mr-btn', text: '⛶ 全屏' });

      let penCol = '#24201C';
      let penW = 3;
      let erasing = false;
      let pencilOnly = ('ontouchstart' in window);
      let bgMode = (existing && existing.bg) || 'transparent';
      const history = [];

      const bar1 = modal.createDiv('mr-pen-row');
      bar1.style.margin = '8px 0';
      [['#24201C', '墨'], ['#1D4E89', '蓝'], ['#B9382E', '红'], ['#2E6F40', '绿'], ['#6B4C7A', '紫']].forEach(([c, lbl]) => {
        const b = bar1.createEl('button', { cls: 'mr-btn', text: lbl });
        b.style.cssText = `border-color:${c};color:${c};font-weight:700;`;
        b.onclick = () => { erasing = false; penCol = c; };
      });
      [['细', 2], ['中', 3.5], ['粗', 6]].forEach(([lbl, w]) => {
        const b = bar1.createEl('button', { cls: 'mr-btn', text: lbl });
        b.onclick = () => { erasing = false; penW = w; };
      });
      const erBtn = bar1.createEl('button', { cls: 'mr-btn', text: '橡皮' });
      erBtn.onclick = () => { erasing = !erasing; erBtn.classList.toggle('on', erasing); };
      const pOnlyBtn = bar1.createEl('button', { cls: 'mr-btn' + (pencilOnly ? ' on' : ''), text: pencilOnly ? '✏️ 仅Pencil' : '👆 含手指' });
      pOnlyBtn.title = '开启后手掌和手指不会误触画布';
      pOnlyBtn.onclick = () => {
        pencilOnly = !pencilOnly;
        pOnlyBtn.classList.toggle('on', pencilOnly);
        pOnlyBtn.textContent = pencilOnly ? '✏️ 仅Pencil' : '👆 含手指';
      };
      const undoBtn = bar1.createEl('button', { cls: 'mr-btn', text: '↩ 撤销' });
      const clrBtn = bar1.createEl('button', { cls: 'mr-btn', text: '清空' });

      const bgBar = modal.createDiv('mr-pen-row');
      bgBar.style.marginBottom = '8px';
      bgBar.createSpan({ cls: 'mr-dim', text: '贴纸底' });
      const canvasWrap = modal.createDiv();
      canvasWrap.style.cssText = 'position:relative;border:1px dashed rgba(140,126,109,0.45);border-radius:10px;overflow:hidden;resize:vertical;min-height:200px;';
      const cv = document.createElement('canvas');
      cv.width = 1440; cv.height = 840;
      cv.style.cssText = 'width:100%;height:340px;display:block;touch-action:none;cursor:crosshair;';
      canvasWrap.appendChild(cv);
      fullBtn.onclick = () => {
        isFull = !isFull;
        fullBtn.textContent = isFull ? '🗗 还原' : '⛶ 全屏';
        if (isFull) {
          modal.style.cssText = 'width:96vw;max-width:96vw;height:92vh;max-height:92vh;border-radius:16px;padding:18px 20px;display:flex;flex-direction:column;gap:10px;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;';
          canvasWrap.style.flex = '1';
          cv.style.height = '100%';
        } else {
          modal.style.cssText = baseModalCss;
          canvasWrap.style.flex = 'none';
          cv.style.height = '340px';
        }
      };
      const ctx = cv.getContext('2d');
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';

      const updateBgPreview = () => {
        const P_URL = {
          cream: 'journal/papers/cream.jpg',
          ribbed: 'journal/papers/ribbed.jpg',
          creased: 'journal/papers/creased.jpg',
          crinkle: 'journal/papers/crinkle.jpg',
          paperclip: 'journal/papers/paperclip.jpg',
          vellum: 'journal/papers/folded-vellum.jpg',
          spiral: 'journal/papers/spiral-grid.jpg'
        };
        if (bgMode === 'transparent') {
          canvasWrap.style.background = 'repeating-conic-gradient(rgba(0,0,0,0.03) 0% 25%, transparent 0% 50%) 50% / 16px 16px';
        } else if (P_URL[bgMode]) {
          canvasWrap.style.background = `url("${P_URL[bgMode]}") center / cover no-repeat`;
        } else {
          canvasWrap.style.background = 'repeating-conic-gradient(rgba(0,0,0,0.03) 0% 25%, transparent 0% 50%) 50% / 16px 16px';
        }
      };
      [['transparent', '透明底'], ['cream', '暖白纸'], ['ribbed', '竖纹纸'], ['creased', '牛皮纸'], ['crinkle', '皱纹纸'], ['paperclip', '回形针'], ['vellum', '硫酸纸'], ['spiral', '方格活页']].forEach(([id, lbl]) => {
        const b = bgBar.createEl('button', { cls: 'mr-btn' + (bgMode === id ? ' on' : ''), text: lbl });
        b.onclick = () => {
          bgMode = id;
          bgBar.querySelectorAll('button').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
          updateBgPreview();
        };
      });
      updateBgPreview();

      if (existing && existing.img) {
        const im = new Image();
        im.onload = () => {
          const sc = Math.min(cv.width / im.width, cv.height / im.height, 1);
          const dw = im.width * sc, dh = im.height * sc;
          const dx = (cv.width - dw) / 2, dy = (cv.height - dh) / 2;
          ctx.drawImage(im, dx, dy, dw, dh);
          // 若旧版贴纸把米黄/方格底色烘进图片里，自动剥离浅色底只保留笔迹，方便随时换任何纸底
          const p0 = ctx.getImageData(Math.round(dx + 2), Math.round(dy + 2), 1, 1).data;
          if (p0[3] > 200 && p0[0] > 220 && p0[1] > 210 && p0[2] > 180) {
            const id = ctx.getImageData(0, 0, cv.width, cv.height);
            const a = id.data;
            for (let i = 0; i < a.length; i += 4) {
              if (a[i + 3] > 0 && a[i] > 215 && a[i + 1] > 205 && a[i + 2] > 175) {
                a[i + 3] = 0;
              }
            }
            ctx.putImageData(id, 0, 0);
          }
        };
        im.src = existing.img;
      }

      const pushHist = () => {
        if (history.length > 20) history.shift();
        history.push(ctx.getImageData(0, 0, cv.width, cv.height));
      };
      undoBtn.onclick = () => {
        const prev = history.pop();
        if (prev) ctx.putImageData(prev, 0, 0);
      };
      clrBtn.onclick = () => { pushHist(); ctx.clearRect(0, 0, cv.width, cv.height); };

      let drawing = false, lx = 0, ly = 0, mx = 0, my = 0;
      const getPt = ev => {
        const r = cv.getBoundingClientRect();
        return {
          x: (ev.clientX - r.left) * (cv.width / r.width),
          y: (ev.clientY - r.top) * (cv.height / r.height),
          p: ev.pressure && ev.pressure > 0 ? ev.pressure : 0.5
        };
      };
      cv.addEventListener('touchstart', ev => ev.preventDefault(), { passive: false });
      cv.addEventListener('touchmove', ev => ev.preventDefault(), { passive: false });
      cv.addEventListener('pointerdown', ev => {
        if (pencilOnly && ev.pointerType === 'touch') return;
        ev.preventDefault();
        cv.setPointerCapture(ev.pointerId);
        pushHist();
        drawing = true;
        const pt = getPt(ev);
        lx = pt.x; ly = pt.y; mx = pt.x; my = pt.y;
      });
      cv.addEventListener('pointermove', ev => {
        if (!drawing || (pencilOnly && ev.pointerType === 'touch')) return;
        ev.preventDefault();
        const pt = getPt(ev);
        const midX = (lx + pt.x) / 2, midY = (ly + pt.y) / 2;
        ctx.save();
        if (erasing) {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.lineWidth = penW * 7;
        } else {
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = penCol;
          const scale = ev.pointerType === 'pen' ? (0.65 + pt.p * 1.1) : 1;
          ctx.lineWidth = penW * 2 * scale;
        }
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.quadraticCurveTo(lx, ly, midX, midY);
        ctx.stroke();
        ctx.restore();
        lx = pt.x; ly = pt.y; mx = midX; my = midY;
      });
      const endDraw = () => { drawing = false; };
      cv.addEventListener('pointerup', endDraw);
      cv.addEventListener('pointercancel', endDraw);

      const foot = modal.createDiv('mr-foot-acts');
      foot.style.marginTop = '10px';
      const saveBtn = foot.createEl('button', { cls: 'mr-btn on', text: '📌 贴到书页' });
      saveBtn.onclick = async () => {
        const imgD = ctx.getImageData(0, 0, cv.width, cv.height);
        const dArr = imgD.data;
        let minX = cv.width, minY = cv.height, maxX = -1, maxY = -1;
        for (let y = 0; y < cv.height; y += 2) {
          for (let x = 0; x < cv.width; x += 2) {
            if (dArr[(y * cv.width + x) * 4 + 3] > 8) {
              if (x < minX) minX = x; if (x > maxX) maxX = x;
              if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
          }
        }
        let dataUrl;
        if (maxX >= minX && maxY >= minY) {
          const pad = 28;
          const sx = Math.max(0, minX - pad), sy = Math.max(0, minY - pad);
          const sw = Math.min(cv.width - sx, (maxX - minX) + pad * 2);
          const sh = Math.min(cv.height - sy, (maxY - minY) + pad * 2);
          const trimCv = document.createElement('canvas');
          trimCv.width = Math.max(64, sw); trimCv.height = Math.max(48, sh);
          trimCv.getContext('2d').drawImage(cv, sx, sy, sw, sh, 0, 0, trimCv.width, trimCv.height);
          dataUrl = trimCv.toDataURL('image/png');
        } else {
          dataUrl = cv.toDataURL('image/png');
        }
        if (existing) {
          existing.img = dataUrl;
          existing.bg = bgMode;
        } else {
          const wrapEl = document.querySelector('.mr-body-wrap');
          const vpEl = document.querySelector('.mr-vp') || wrapEl;
          const vr = vpEl ? vpEl.getBoundingClientRect() : null;
          const targetY = wrapEl ? (wrapEl.getBoundingClientRect().top + 180) : 220;
          const allSlots = Array.from(document.querySelectorAll('.mr-body .mr-para-slot'));
          const visibleSlots = vr ? allSlots.filter(sl => {
            const r = sl.getBoundingClientRect();
            return r.right > vr.left + 4 && r.left < vr.right - 4;
          }) : allSlots;
          const slots = visibleSlots.length ? visibleSlots : allSlots;
          let bestIdx = 0, bestDist = Infinity, relY = 24;
          slots.forEach(sl => {
            const r = sl.getBoundingClientRect();
            const d = targetY < r.top ? r.top - targetY : (targetY > r.bottom ? targetY - r.bottom : 0);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = Number(sl.dataset.para ?? allSlots.indexOf(sl));
              relY = Math.round(Math.max(8, Math.min(r.height || 40, targetY - r.top)));
            }
          });
          st.stickers = st.stickers || [];
          st.stickers.push({
            id: 's' + Date.now().toString(36),
            chapterIdx: this.idx,
            paraIdx: slots.length ? bestIdx : undefined,
            mode: this.storyMode ? 'story' : 'orig',
            kind: 'sketch',
            img: dataUrl,
            bg: bgMode,
            x: 36,
            y: slots.length ? relY : Math.round((wrapEl ? wrapEl.scrollTop : 0) + 180),
            rot: 0,
            scale: 1
          });
        }
        await this.saveAll();
        ov.remove();
        this.render();
      };
      const clsBtn = foot.createEl('button', { cls: 'mr-btn', text: '取消' });
      clsBtn.onclick = () => ov.remove();
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
    }

    openFloatingNoteModal(root, existing) {
      const st = this.bookState(this.activeBook.vaultPath);
      const ov = (root || document.body).createDiv('mr-ov');
      const modal = ov.createDiv('mr-modal');
      const head = modal.createDiv('mr-modal-head');
      head.createDiv({ cls: 'mr-modal-quote', text: '📝 立体便签贴纸（可拖到字上或原文下）' });
      let chosenBg = (existing && existing.bg) || '#FFF6C7';
      const cRow = head.createDiv('mr-color-row');
      cRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap;';
      cRow.createSpan({ cls: 'mr-dim', text: '底色' });
      STICKY_COLORS.filter(c => c.value).forEach(c => {
        const dot = cRow.createEl('button', { cls: 'mr-color-dot' + (chosenBg === c.value ? ' on' : '') });
        dot.title = c.label;
        dot.style.background = c.value;
        dot.onclick = () => {
          chosenBg = c.value;
          cRow.querySelectorAll('.mr-color-dot').forEach(x => x.classList.remove('on'));
          dot.classList.add('on');
        };
      });
      const bodyWrap = modal.createDiv('mr-modal-foot');
      const ta = bodyWrap.createEl('textarea', { cls: 'mr-ta', attr: { rows: '3', placeholder: '写一句便签，贴到页上可自由拖动盖在字上…' } });
      ta.value = (existing && existing.text) || '';
      autoGrowTa(ta, 72, 220);
      createFmtBar(bodyWrap, ta);
      const acts = bodyWrap.createDiv('mr-foot-acts');
      const saveBtn = acts.createEl('button', { cls: 'mr-btn on', text: existing ? '保存修改' : '📌 贴到页上' });
      saveBtn.onclick = async () => {
        const txt = ta.value.trim();
        if (!txt) { Notice('请先写点内容'); return; }
        st.stickers = st.stickers || [];
        if (existing) {
          existing.text = txt;
          existing.bg = chosenBg;
        } else {
          const wrapEl = document.querySelector('.mr-body-wrap');
          const targetY = wrapEl ? (wrapEl.getBoundingClientRect().top + 180) : 220;
          const slots = Array.from(document.querySelectorAll('.mr-body .mr-para-slot'));
          let bestIdx = 0, bestDist = Infinity, relY = 16;
          slots.forEach((sl, idx) => {
            const r = sl.getBoundingClientRect();
            const d = targetY < r.top ? r.top - targetY : (targetY > r.bottom ? targetY - r.bottom : 0);
            if (d < bestDist) { bestDist = d; bestIdx = idx; relY = Math.round(Math.max(4, Math.min(r.height || 40, targetY - r.top))); }
          });
          st.stickers.push({
            id: 's' + Date.now().toString(36),
            chapterIdx: this.idx,
            paraIdx: slots.length ? bestIdx : undefined,
            mode: this.storyMode ? 'story' : 'orig',
            kind: 'note',
            text: txt,
            bg: chosenBg,
            x: 0,
            y: slots.length ? relY : Math.round((wrapEl ? wrapEl.scrollTop : 0) + 180),
            rot: -1.5,
            scale: 1
          });
        }
        ov.remove();
        await this.saveAll();
        this.render();
      };
      if (existing) {
        const delBtn = acts.createEl('button', { cls: 'mr-btn', text: '🗑 删除' });
        delBtn.onclick = async () => {
          st.stickers = (st.stickers || []).filter(k => k.id !== existing.id);
          ov.remove();
          await this.saveAll();
          this.render();
        };
      }
      acts.createEl('button', { cls: 'mr-btn', text: '关闭' }).onclick = () => ov.remove();
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
      setTimeout(() => ta.focus(), 40);
    }

    openChapterNoteModal(root) {
      const st = this.bookState(this.activeBook.vaultPath);
      st.chapterNotes = st.chapterNotes || {};
      st.chapterNoteColors = st.chapterNoteColors || {};
      const raw = String(st.chapterNotes[this.idx] || '');
      const splitM = raw.match(/^(.*?)(?:\n+|^)\s*(?:奶蛋回|🤖)[:：]\s*([\s\S]*)$/);
      const myNote = splitM ? splitM[1].trim() : raw.trim();
      const aiReply = splitM ? splitM[2].trim() : '';
      let chosenCol = st.chapterNoteColors[this.idx] || '';

      const ov = root.createDiv('mr-ov');
      const modal = ov.createDiv('mr-modal');
      const head = modal.createDiv('mr-modal-head');
      head.createDiv({ cls: 'mr-modal-quote', text: `✎ 第 ${this.idx + 1} 章批注` });
      const colRow = head.createDiv('mr-pen-row mr-color-row');
      colRow.createSpan({ cls: 'mr-dim', text: '便利贴' });
      STICKY_COLORS.forEach(c => {
        const b = colRow.createEl('button', { cls: 'mr-color-dot' + (chosenCol === c.value ? ' on' : '') + (!c.value ? ' is-none' : '') });
        if (c.value) b.style.background = c.value; else b.textContent = '无';
        b.onclick = () => { chosenCol = c.value; colRow.querySelectorAll('.mr-color-dot').forEach(x => x.classList.remove('on')); b.classList.add('on'); };
      });
      const ta = modal.createEl('textarea', { cls: 'mr-ta', attr: { rows: '5', placeholder: '写下这一章的想法…' } });
      autoGrowTa(ta, 120, 320);
      ta.style.margin = '12px 14px'; ta.style.width = 'calc(100% - 28px)'; ta.value = myNote;
      const foot = modal.createDiv('mr-modal-foot');
      const acts = foot.createDiv('mr-foot-acts');
      acts.createEl('button', { cls: 'mr-btn on', text: '保存' }).onclick = async () => {
        const val = ta.value.trim();
        st.chapterNotes[this.idx] = val + (aiReply ? `\n\n🤖：${aiReply}` : '');
        st.chapterNoteColors[this.idx] = chosenCol;
        await this.saveAll(); ov.remove(); this.render();
      };
      const chAiBtn = acts.createEl('button', { cls: 'mr-btn', text: '🤖 回复' });
      chAiBtn.onclick = async () => {
        const val = ta.value.trim();
        if (!val) { Notice('先写一点这一章的感想吧～'); return; }
        chAiBtn.disabled = true; chAiBtn.textContent = '后台思考中…';
        Notice('已转入后台思考，可关闭继续看书 ✨', 1800);
        try {
          const ch = this.activeBook.chapters[this.idx] || {};
          const excerpt = (ch.paras || []).slice(0, 6).join('\n').slice(0, 500);
          const persona = gh.aiPersona() || '你是 Mindy 的读书搭子。语气自然真诚、有共情、直接聊内容和她的感想，不说教不鸡汤。';
          const prompt = `${persona} 回复控制在 2-4 句话。\n\n书名：《${this.activeBook.title}》\n第 ${this.idx + 1} 章：${ch.title || ''}\n章节片段：${excerpt}\nMindy 的章末感想：${val}\n\n请直接给出回复（不要加任何前缀）：`;
          const reply = await this.askGemini(prompt);
          st.chapterNotes[this.idx] = `${val}\n\n🤖：${reply}`;
          st.chapterNoteColors[this.idx] = chosenCol;
          await this.saveAll();
          if (ov.isConnected) ov.remove();
          this.render();
          this.showAiToast('🤖 章末 AI 已回复，点击查看 ›', () => {
            const r = document.querySelector('.mr-root');
            if (r) this.openChapterNoteModal(r);
          });
        } catch (e) {
          this.showAiToast(`⚠️ 回复失败：${e.message || '请稍后重试'}`, null, true);
        } finally {
          chAiBtn.disabled = false; chAiBtn.textContent = '🤖 回复';
        }
      };
      if (myNote) {
        acts.createEl('button', { cls: 'mr-btn', text: '删除' }).onclick = async () => {
          st.chapterNotes[this.idx] = aiReply ? `🤖：${aiReply}` : '';
          await this.saveAll(); ov.remove(); this.render();
        };
      }
      acts.createEl('button', { cls: 'mr-btn', text: '取消' }).onclick = () => ov.remove();
    }

    openPrefsModal(root) {
      const cfg = this.data.settings;
      if (cfg.bgPaper === 'aged') cfg.bgPaper = 'paper-oldbook';
      if (!PAPER_WALLPAPERS.some(p => p.id === cfg.bgPaper)) cfg.bgPaper = 'paper-white';
      const ov = document.body.createDiv('mr-sheet-ov');
      ov.classList.toggle('mr-is-dark', this.isDarkEffective());
      const sheet = ov.createDiv('mr-sheet mr-prefs-sheet');
      const hd = sheet.createDiv('mr-sheet-hd');
      hd.createDiv({ cls: 'mr-sheet-title', text: '排版与阅读' });
      const clsBtn = hd.createEl('button', { cls: 'mr-sheet-x', text: '✕' });

      const mkSec = (title, initVal, openDef = false) => {
        const det = sheet.createEl('details', { cls: 'mr-pref-sec' });
        if (openDef) det.open = true;
        const sum = det.createEl('summary', { cls: 'mr-pref-sum' });
        sum.createSpan({ text: title });
        const valEl = sum.createSpan({ cls: 'mr-pref-val', text: initVal });
        const body = det.createDiv('mr-pref-body');
        return { det, valEl, body };
      };

      // 0. 阅读模式（A4 笔记版默认 / 手机纯读不分页 / 仿真翻页）
      const modes = [['a4', '📄 A4 笔记版'], ['flow', '📱 纯净流式（App 版）'], ['page', '📖 仿真翻页']];
      const curMode = cfg.pageMode === 'page' ? 'page' : (this.isMobileFitActive() ? 'flow' : 'a4');
      const secMode = mkSec('阅读模式', (modes.find(m => m[0] === curMode) || modes[0])[1], false);
      const pmRow = secMode.body.createDiv('mr-chip-row');
      pmRow.style.marginTop = '10px';
      modes.forEach(([val, lbl]) => {
        const b = pmRow.createEl('button', { cls: 'mr-chip' + (curMode === val ? ' on' : ''), text: lbl });
        b.onclick = () => {
          cfg.pageMode = val === 'page' ? 'page' : (val === 'flow' ? 'flow' : 'scroll');
          if (window.innerWidth <= 560) {
            localStorage.setItem('mr_mobile_fit', val === 'flow' ? '1' : '0');
          }
          pmRow.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
          secMode.valEl.textContent = lbl;
        };
      });
      secMode.body.createDiv({ cls: 'mr-pref-lbl', text: '翻页方式（仿真翻页）' });
      const ptRow = secMode.body.createDiv('mr-chip-row');
      const curPt = cfg.pageTurnMode || 'both';
      [['tap', '👆 点击左右翻页'], ['swipe', '👉 滑动翻页'], ['both', '👆👉 点击 + 滑动']].forEach(([val, lbl]) => {
        const b = ptRow.createEl('button', { cls: 'mr-chip' + (curPt === val ? ' on' : ''), text: lbl });
        b.onclick = () => {
          cfg.pageTurnMode = val;
          ptRow.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
        };
      });

      // 1. 字体与手写体
      const mainFonts = [
        { id: 'jinghua', label: '京華老宋体' },
        { id: 'songti', label: '宋体衬线' },
        { id: 'default', label: '跟随系统' },
      ];
      const curMainFont = (mainFonts.find(f => f.id === cfg.fontFamily) || mainFonts[0]).label;
      const secFont = mkSec('字体与手写体', curMainFont, false);
      secFont.body.createDiv({ cls: 'mr-pref-lbl', text: '正文字体' });
      const fRow = secFont.body.createDiv('mr-chip-row');
      mainFonts.forEach(f => {
        const b = fRow.createEl('button', { cls: 'mr-chip' + (cfg.fontFamily === f.id ? ' on' : ''), text: f.label });
        b.onclick = () => {
          cfg.fontFamily = f.id;
          fRow.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
          secFont.valEl.textContent = f.label;
          this.applyLivePrefs();
        };
      });

      secFont.body.createDiv({ cls: 'mr-pref-lbl', text: this.activeBook ? '评论 / 批注手写字体（仅针对本书）' : '评论 / 批注手写字体' });
      const cfRow = secFont.body.createDiv('mr-chip-row');
      const curCf = this.curCommentFont();
      [['my', '✍️ 默认手写'], ['weiwandai', '🖋️ 我们未完待续'], ['danren', '✏️ 淡人的低饱和'], ['ziyoushi', '🌸 爱的自由诗']].forEach(([val, lbl]) => {
        const b = cfRow.createEl('button', { cls: 'mr-chip' + (curCf === val ? ' on' : ''), text: lbl });
        b.onclick = async () => {
          if (this.activeBook) this.bookState(this.activeBook.vaultPath).commentFont = val;
          else cfg.commentFont = val;
          cfRow.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
          if (val !== 'my') { Notice('正在加载字体…'); await this.ensureCommentFont(val); }
          this.applyCommentFont();
        };
      });

      // 2. 明暗与纸纹背景（黑/白模式都可选）
      const themeTxt = () => cfg.themeMode === 'auto' ? '跟随系统' : (cfg.bgDark ? '夜读' : '日读');
      const paperTxt = () => (PAPER_WALLPAPERS.find(p => p.id === cfg.bgPaper) || PAPER_WALLPAPERS[0]).label;
      const secBg = mkSec('背景与纸纹', `${themeTxt()} · ${paperTxt()}`, false);
      secBg.body.createDiv({ cls: 'mr-pref-lbl', text: '日读 / 夜读' });
      const bgRow = secBg.body.createDiv('mr-chip-row');
      const autoBtn = bgRow.createEl('button', { cls: 'mr-chip' + (cfg.themeMode === 'auto' ? ' on' : ''), text: '🖥️ 跟随系统' });
      const lightBtn = bgRow.createEl('button', { cls: 'mr-chip' + (cfg.themeMode !== 'auto' && !cfg.bgDark ? ' on' : ''), text: '☀️ 日读' });
      const darkBtn = bgRow.createEl('button', { cls: 'mr-chip' + (cfg.themeMode !== 'auto' && cfg.bgDark ? ' on' : ''), text: '🌙 夜读' });
      autoBtn.onclick = () => { cfg.themeMode = 'auto'; autoBtn.classList.add('on'); lightBtn.classList.remove('on'); darkBtn.classList.remove('on'); secBg.valEl.textContent = `${themeTxt()} · ${paperTxt()}`; this.applyLivePrefs(); this.saveAll(false); };
      lightBtn.onclick = () => { cfg.themeMode = 'light'; cfg.bgDark = false; lightBtn.classList.add('on'); darkBtn.classList.remove('on'); autoBtn.classList.remove('on'); secBg.valEl.textContent = `${themeTxt()} · ${paperTxt()}`; this.applyLivePrefs(); this.saveAll(false); };
      darkBtn.onclick = () => { cfg.themeMode = 'dark'; cfg.bgDark = true; darkBtn.classList.add('on'); lightBtn.classList.remove('on'); autoBtn.classList.remove('on'); secBg.valEl.textContent = `${themeTxt()} · ${paperTxt()}`; this.applyLivePrefs(); this.saveAll(false); };

      secBg.body.createDiv({ cls: 'mr-pref-lbl', text: '纸张纹理' });
      const pRow = secBg.body.createDiv('mr-paper-row');
      PAPER_WALLPAPERS.forEach(p => {
        const sw = pRow.createEl('button', { cls: 'mr-paper-sw' + (cfg.bgPaper === p.id ? ' on' : '') });
        const dot = sw.createSpan('mr-paper-dot');
        dot.style.background = p.id === 'system' ? 'linear-gradient(135deg, #FFFFFF 50%, #1C1C1E 50%)' : p.bg;
        if (p.file && this.paperUrls[p.file]) dot.style.backgroundImage = `url("${this.paperUrls[p.file]}")`;
        sw.createSpan({ text: p.label });
        sw.onclick = () => {
          cfg.bgMode = 'paper'; cfg.bgPaper = p.id;
          pRow.querySelectorAll('.mr-paper-sw').forEach(x => x.classList.remove('on'));
          sw.classList.add('on');
          secBg.valEl.textContent = `${themeTxt()} · ${p.label}`;
          this.applyLivePrefs();
        };
      });

      // 3. 对话气泡与阅读辅助
      const bubOpts = [['color', '🖋️ 彩字对话'], ['ios', '💬 iOS 短信'], ['paper', '🖋️ 纸面批注'], ['card', '💬 极简卡片'], ['note', '💬 便利贴'], ['off', '关闭气泡']];
      const curBubVal = cfg.bubbleEnabled ? (cfg.bubbleStyle || 'ios') : 'off';
      const secAssist = mkSec('对话气泡与阅读辅助', (bubOpts.find(x => x[0] === curBubVal) || bubOpts[1])[1], false);
      secAssist.body.createDiv({ cls: 'mr-pref-lbl', text: '批注气泡样式' });
      const bubRow = secAssist.body.createDiv('mr-chip-row');
      bubOpts.forEach(([val, lbl]) => {
        const b = bubRow.createEl('button', { cls: 'mr-chip' + (curBubVal === val ? ' on' : ''), text: lbl });
        b.onclick = () => {
          if (val === 'off') cfg.bubbleEnabled = false;
          else { cfg.bubbleEnabled = true; cfg.bubbleStyle = val; }
          bubRow.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
          secAssist.valEl.textContent = lbl;
        };
      });
      if (this.activeBook) {
        const st = this.bookState(this.activeBook.vaultPath);
        st.chapterBubbleEnabled = st.chapterBubbleEnabled || {};
        const chOv = st.chapterBubbleEnabled[this.idx];
        const ovRow = secAssist.body.createDiv('mr-chip-row');
        ovRow.style.marginTop = '8px';
        const curModeB = typeof chOv === 'boolean' ? (chOv ? 'on' : 'off') : 'auto';
        [['auto', `第${this.idx + 1}章：跟随全书`], ['on', '仅本章开气泡'], ['off', '仅本章关气泡']].forEach(([val, lbl]) => {
          const b = ovRow.createEl('button', { cls: 'mr-chip' + (curModeB === val ? ' on' : ''), text: lbl });
          b.onclick = () => {
            if (val === 'auto') delete st.chapterBubbleEnabled[this.idx];
            else st.chapterBubbleEnabled[this.idx] = (val === 'on');
            ovRow.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
            b.classList.add('on');
          };
        });
      }
      const featRow = secAssist.body.createDiv('mr-chip-row');
      featRow.style.marginTop = '10px';
      const bioBtn = featRow.createEl('button', { cls: 'mr-chip' + (cfg.bionic ? ' on' : ''), text: `仿生阅读 ${cfg.bionic ? '开' : '关'}` });
      bioBtn.onclick = () => { cfg.bionic = !cfg.bionic; bioBtn.classList.toggle('on', !!cfg.bionic); bioBtn.textContent = `仿生阅读 ${cfg.bionic ? '开' : '关'}`; };
      const fgLabels = { off: '专注引导：关', line: '专注引导：单行尺', para: '专注引导：段落聚光' };
      const fgOrder = ['off', 'line', 'para'];
      const fgBtn = featRow.createEl('button', { cls: 'mr-chip' + (cfg.focusGuide && cfg.focusGuide !== 'off' ? ' on' : ''), text: fgLabels[cfg.focusGuide || 'off'] });
      fgBtn.onclick = () => {
        const cur = cfg.focusGuide || 'off';
        const next = fgOrder[(fgOrder.indexOf(cur) + 1) % fgOrder.length];
        cfg.focusGuide = next;
        fgBtn.classList.toggle('on', next !== 'off');
        fgBtn.textContent = fgLabels[next];
      };

      // 4. 排版滑块（默认仅针对本回，可切换、一键应用到全局或恢复默认）
      const stTypo = this.activeBook ? this.bookState(this.activeBook.vaultPath) : null;
      if (stTypo) stTypo.chapterTypo = stTypo.chapterTypo || {};
      const savedScope = (stTypo && stTypo.lastTypoScope && stTypo.lastTypoScope.chap === this.idx)
        ? stTypo.lastTypoScope.scope : null;
      let typoScope = this.activeBook
        ? (['chap', 'fromHere', 'global'].includes(savedScope) ? savedScope : 'chap')
        : 'global';
      const isA4Book = !!(this.activeBook && !/活着/.test(this.activeBook.title || '') && (cfg.pageMode === 'page' || !this.isMobileFitActive()));
      const sliders = [];
      const getScopeTypo = () => (this.activeBook && (typoScope === 'chap' || typoScope === 'fromHere'))
        ? this.curTypoPrefs(this.idx)
        : {
          fontSize: cfg.fontSize || 17, lineHeight: cfg.lineHeight || 1.85,
          paraGap: cfg.paraGap ?? 16, padY: cfg.padY ?? 20, padX: cfg.padX ?? 28,
          sheetPadX: cfg.sheetPadX ?? 200
        };
      const tpSummary = getScopeTypo();
      const secTypo = mkSec('字号与间距', `${tpSummary.fontSize}px · ${tpSummary.lineHeight}`, true);
      const syncSliders = () => {
        const tpCur = getScopeTypo();
        sliders.forEach(([k, inp, vEl, unit]) => {
          inp.value = String(tpCur[k]);
          vEl.textContent = `${tpCur[k]}${unit}`;
        });
        secTypo.valEl.textContent = `${tpCur.fontSize}px · ${tpCur.lineHeight}`;
      };
      if (this.activeBook) {
        secTypo.body.createDiv({ cls: 'mr-pref-lbl', text: '生效范围' });
        const scRow = secTypo.body.createDiv('mr-chip-row');
        const chapChip = scRow.createEl('button', { cls: 'mr-chip', text: `📍 仅本回（第 ${this.idx + 1} 章）` });
        const fromHereChip = scRow.createEl('button', { cls: 'mr-chip', text: '⏩ 本章到结尾' });
        const globChip = scRow.createEl('button', { cls: 'mr-chip', text: '🌐 应用到全书' });
        const applyAllBtn = scRow.createEl('button', { cls: 'mr-chip', text: '✨ 同步本回到全书' });
        const resetBtn = scRow.createEl('button', { cls: 'mr-chip', text: '↺ 恢复默认' });
        const setScopeActive = (sc, persist = true) => {
          typoScope = sc;
          chapChip.classList.toggle('on', sc === 'chap');
          fromHereChip.classList.toggle('on', sc === 'fromHere');
          globChip.classList.toggle('on', sc === 'global');
          if (persist && stTypo) {
            stTypo.lastTypoScope = { chap: this.idx, scope: sc };
            this.saveAll();
          }
        };
        setScopeActive(typoScope, false);
        chapChip.onclick = () => {
          setScopeActive('chap');
          syncSliders();
        };
        fromHereChip.onclick = () => {
          const cur = this.curTypoPrefs(this.idx);
          const tot = this.activeBook.chapters.length;
          for (let ci = this.idx; ci < tot; ci++) {
            stTypo.chapterTypo[ci] = Object.assign({}, stTypo.chapterTypo[ci] || {}, cur);
          }
          setScopeActive('fromHere');
          syncSliders();
          this.applyLivePrefs();
          this.saveAll();
          Notice(`已将本回排版应用到第 ${this.idx + 1} 章至结尾 ✓`);
        };
        globChip.onclick = () => {
          setScopeActive('global');
          syncSliders();
        };
        applyAllBtn.onclick = () => {
          const cur = this.curTypoPrefs(this.idx);
          cfg.fontSize = cur.fontSize;
          cfg.lineHeight = cur.lineHeight;
          cfg.paraGap = cur.paraGap;
          cfg.padY = cur.padY;
          cfg.padX = cur.padX;
          cfg.sheetPadX = cur.sheetPadX;
          if (stTypo && stTypo.chapterTypo) delete stTypo.chapterTypo[this.idx];
          setScopeActive('global');
          this.applyLivePrefs();
          Notice('已将本回字号与间距应用到全书 ✓');
        };
        resetBtn.onclick = () => {
          if (typoScope === 'chap' && stTypo && stTypo.chapterTypo) {
            delete stTypo.chapterTypo[this.idx];
          } else if (typoScope === 'fromHere' && stTypo && stTypo.chapterTypo) {
            for (let ci = this.idx; ci < this.activeBook.chapters.length; ci++) delete stTypo.chapterTypo[ci];
          } else {
            cfg.fontSize = 17; cfg.lineHeight = 1.85; cfg.paraGap = 16;
            cfg.padY = 20; cfg.padX = 28; cfg.sheetPadX = 200;
            if (stTypo && stTypo.chapterTypo) delete stTypo.chapterTypo[this.idx];
          }
          syncSliders();
          this.applyLivePrefs();
          Notice('已恢复默认排版 ✓');
        };
      }
      const tpInit = getScopeTypo();
      const setTypoKey = (key, v) => {
        if (typoScope === 'chap' && stTypo) {
          stTypo.chapterTypo[this.idx] = stTypo.chapterTypo[this.idx] || {};
          stTypo.chapterTypo[this.idx][key] = v;
        } else if (typoScope === 'fromHere' && stTypo && this.activeBook) {
          for (let ci = this.idx; ci < this.activeBook.chapters.length; ci++) {
            stTypo.chapterTypo[ci] = stTypo.chapterTypo[ci] || {};
            stTypo.chapterTypo[ci][key] = v;
          }
        } else {
          cfg[key] = v;
          if (stTypo && stTypo.chapterTypo && stTypo.chapterTypo[this.idx]) {
            delete stTypo.chapterTypo[this.idx][key];
          }
        }
      };
      const addSlider = (key, label, val, min, max, step, unit) => {
        const box = secTypo.body.createDiv('mr-slider-box');
        const top = box.createDiv('mr-slider-top');
        top.createSpan({ text: label });
        const vEl = top.createSpan({ cls: 'mr-slider-val', text: `${val}${unit}` });
        const inp = box.createEl('input', { cls: 'mr-slider', attr: { type: 'range', min: String(min), max: String(max), step: String(step), value: String(val) } });
        inp.oninput = () => {
          const n = Number(inp.value);
          vEl.textContent = `${n}${unit}`;
          setTypoKey(key, n);
          this.applyLivePrefs();
        };
        sliders.push([key, inp, vEl, unit]);
      };
      addSlider('fontSize', '字号', tpInit.fontSize, 13, 28, 1, 'px');
      addSlider('lineHeight', '行间距', tpInit.lineHeight, 1.3, 2.4, 0.05, '');
      addSlider('paraGap', '段间距', tpInit.paraGap, 0, 28, 2, 'px');
      addSlider('padY', '上下边距', tpInit.padY, 8, 96, 2, 'px');
      if (isA4Book) addSlider('sheetPadX', '左右边距', tpInit.sheetPadX, 40, 240, 10, 'px');
      else addSlider('padX', '左右边距', tpInit.padX, 12, 56, 2, 'px');

      const doneBtn = sheet.createEl('button', { cls: 'mr-sheet-done', text: '完成' });
      const close = async () => { clearTimeout(this._liveRepagTimer); ov.remove(); await this.saveAll(); this.render(); };
      doneBtn.onclick = close;
      clsBtn.onclick = close;
      ov.onclick = e => { if (e.target === ov) close(); };
    }

    isDarkEffective() {
      const cfg = this.data?.settings || {};
      const m = localStorage.getItem('mr_reader_theme') || cfg.themeMode || localStorage.getItem('mr_global_theme');
      if (m === 'auto') return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
      if (m === 'dark') return true;
      if (m === 'light') return false;
      return !!cfg.bgDark;
    }

    curTypoPrefs(chapIdx = this.idx) {
      const cfg = this.data.settings || {};
      const base = {
        fontSize: cfg.fontSize || 17,
        lineHeight: cfg.lineHeight || 1.85,
        paraGap: cfg.paraGap ?? 16,
        padY: cfg.padY ?? 20,
        padX: cfg.padX ?? 28,
        sheetPadX: cfg.sheetPadX ?? 200,
      };
      if (!this.activeBook) return base;
      const st = this.bookState(this.activeBook.vaultPath);
      const ov = (st.chapterTypo || {})[chapIdx];
      return ov ? { ...base, ...ov } : base;
    }

    applyLivePrefs() {
      const cfg = this.data.settings;
      const tp = this.curTypoPrefs(this.idx);
      const isDark = this.isDarkEffective();
      document.body.className = isDark ? 'theme-dark' : 'theme-light';
      document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
      document.documentElement.style.backgroundColor = isDark ? '#141416' : '#FFFFFF';
      const mc = document.querySelector('meta[name="theme-color"]');
      if (mc) mc.setAttribute('content', isDark ? '#141416' : '#FFFFFF');
      const accentKey = localStorage.getItem('mr_global_accent') || 'ios-blue';
      const accentMap = {
        'ios-blue': ['#007AFF', '#0A84FF'],
        'oneui-blue': ['#0381FE', '#3E9EFF'],
        'mint': ['#30B0C7', '#40CBE0'],
        'lavender': ['#5E5CE6', '#7D7AFF'],
        'pink': ['#E6678E', '#F08CAE'],
        'graphite': ['#636366', '#98989D'],
        'peach': ['#FF9F0A', '#FFD60A'],
        'brown': ['#636366', '#98989D'],
      };
      const pair = accentMap[accentKey] || accentMap['ios-blue'];
      const actCol = cfg.accentColor || (isDark ? pair[1] : pair[0]);
      document.documentElement.style.setProperty('--interactive-accent', actCol);
      document.documentElement.style.setProperty('--mr-accent', actCol);
      const root = document.querySelector('.mr-root');
      if (root) {
        root.classList.toggle('mr-is-dark', isDark);
        root.classList.toggle('mr-is-light', !isDark);
        root.classList.toggle('mr-font-jinghua', cfg.fontFamily === 'jinghua');
        root.classList.toggle('mr-immersive', !!this._immersive);
        this.applyPaperBg();
      }
      const wrap = document.querySelector('.mr-body-wrap');
      if (wrap) {
        wrap.style.setProperty('--mr-padx', `${tp.padX}px`);
        wrap.style.setProperty('--mr-pady', `${tp.padY}px`);
        wrap.style.setProperty('--mr-sheet-padx', `${tp.sheetPadX}px`);
      }
      const body = document.querySelector('.mr-body');
      if (body) {
        body.style.fontSize = `${tp.fontSize}px`;
        body.style.setProperty('--mr-fs', `${tp.fontSize}px`);
        body.style.setProperty('--mr-lh', String(tp.lineHeight));
        body.style.setProperty('--mr-pgap', `${tp.paraGap}px`);
        body.style.setProperty('--mr-sheet-padx', `${tp.sheetPadX}px`);
        body.style.fontFamily = cfg.fontFamily === 'songti' ? '"Songti SC", "STSong", "Noto Serif SC", serif' : '';
      }
      if (cfg.pageMode === 'page') {
        window.dispatchEvent(new Event('resize'));
        if (this.activeBook) {
          clearTimeout(this._liveRepagTimer);
          this._liveRepagTimer = setTimeout(() => {
            if (this.data?.settings?.pageMode === 'page' && this.activeBook) {
              this._lastRenderedBook = null;
              this.render();
            }
          }, 140);
        }
      }
    }

    async extractCover(entry) {
      if (!entry || !/\.epub$/i.test(entry.name || entry.repoPath || '')) return '';
      if (this.coverCache.has(entry.repoPath)) return this.coverCache.get(entry.repoPath);
      const cacheKey = 'cover:' + entry.repoPath;
      try {
        const cached = await idb.get(cacheKey);
        if (cached && cached.buf) {
          const url = URL.createObjectURL(new Blob([cached.buf], { type: cached.mime || 'image/jpeg' }));
          this.coverCache.set(entry.repoPath, url);
          return url;
        }
      } catch (e) {}
      try {
        const buf = await gh.fetchRaw(entry.repoPath, true);
        const files = await unzipEpub(buf);
        const names = [...files.keys()];
        const coverName = names.find(n => /(^|\/)cover[^/]*\.(jpe?g|png|webp)$/i.test(n))
          || names.find(n => /\.(jpe?g|png|webp)$/i.test(n) && !/icon|logo/i.test(n));
        if (!coverName) { this.coverCache.set(entry.repoPath, ''); return ''; }
        const u8 = files.get(coverName);
        const mime = /\.png$/i.test(coverName) ? 'image/png' : /\.webp$/i.test(coverName) ? 'image/webp' : 'image/jpeg';
        const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
        idb.set(cacheKey, { buf: ab, mime }).catch(() => {});
        const url = URL.createObjectURL(new Blob([ab], { type: mime }));
        this.coverCache.set(entry.repoPath, url);
        return url;
      } catch (e) {
        this.coverCache.set(entry.repoPath, '');
        return '';
      }
    }

    async translateChapterToVernacular(chapIdx, statusEl, force) {
      if (!this.activeBook) return;
      const chap = this.activeBook.chapters[chapIdx];
      if (!chap || !chap.paras || !chap.paras.length) return;
      const key = `${this.activeBook.vaultPath}:${chapIdx}`;
      if (this._translatingKey === key) return;
      const st = this.bookState(this.activeBook.vaultPath);
      const chapKey = (chap.title || '').trim();
      if (!force && st.vernacularCache && st.vernacularCache[chapKey]) return;
      this._translatingKey = key;
      try {
        const paras = chap.paras;
        const chunks = [];
        let cur = [], curLen = 0;
        for (const p of paras) {
          if (cur.length >= 8 || (cur.length > 0 && curLen + p.length > 2600)) {
            chunks.push(cur); cur = []; curLen = 0;
          }
          cur.push(p); curLen += p.length;
        }
        if (cur.length) chunks.push(cur);
        const out = [];
        for (let i = 0; i < chunks.length; i++) {
          const msg = `✨ 正在逐段翻译本回为现代白话文（不删减）… ${i + 1}/${chunks.length} 组`;
          if (statusEl && statusEl.isConnected) statusEl.textContent = msg;
          else Notice(msg, 2200);
          const batch = chunks[i];
          const prompt = `请把下面《${this.activeBook.title}》（${chapKey}）的原文逐段翻译成自然流畅的现代白话文（现代人日常说话、阅读的方式）。\n严格要求：\n1. 绝对不要删减、总结或跳过任何细节，输入有 ${batch.length} 段，输出必须也是严格长度等于 ${batch.length} 的 JSON 字符串数组。\n2. 保留人名与称谓（如宝玉、黛玉、老太太、凤姐儿），把文言虚词、旧式官话和生僻表达换成现代人一眼看懂的自然白话。\n3. 遇到诗词歌赋时，保留原句并在后面括号里附一句大白话意思。\n4. 只返回纯 JSON 数组（例如 ["第一段...", "第二段..."]），不要加任何解释或 markdown 代码块。\n\n原文 JSON 数组：\n${JSON.stringify(batch)}`;
          const raw = await this.askGemini(prompt);
          const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
          let arr = null;
          try {
            arr = JSON.parse(cleaned);
          } catch (_) {
            const m = cleaned.match(/\[[\s\S]*\]/);
            if (m) arr = JSON.parse(m[0]);
          }
          if (!Array.isArray(arr) || !arr.length) throw new Error('翻译返回格式异常，请重试');
          for (let j = 0; j < batch.length; j++) out.push(String(arr[j] || batch[j]));
        }
        st.vernacularCache = st.vernacularCache || {};
        st.vernacularCache[chapKey] = out;
        await this.saveAll();
        Notice('白话文翻译已完成并保存 ✓');
        this.render();
      } catch (e) {
        if (statusEl && statusEl.isConnected) statusEl.textContent = `⚠️ 翻译失败：${e.message || '请稍后重试'}`;
        else Notice(`翻译失败：${e.message || '请稍后重试'}`);
      } finally {
        this._translatingKey = '';
      }
    }

    openFootnoteModal(root, fnKey, text) {
      const ov = (root || document.body).createDiv('mr-sheet-ov');
      const sheet = ov.createDiv('mr-sheet');
      const hd = sheet.createDiv('mr-sheet-hd');
      hd.createDiv({ cls: 'mr-sheet-title', text: `📖 注释 ${fnKey}` });
      hd.createEl('button', { cls: 'mr-sheet-x', text: '✕' }).onclick = () => ov.remove();
      const body = sheet.createDiv('mr-fn-body');
      body.textContent = text;
      const done = sheet.createEl('button', { cls: 'mr-sheet-done', text: '知道了' });
      done.onclick = () => ov.remove();
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
    }

    async translateSinglePara(text) {
      const prompt = `请把下面这段英文小说内容翻译成自然流畅的现代中文（保留人物名、情绪和语境，直接输出中文译文，不要加任何解释或引号）：\n\n${text}`;
      return (await this.askGemini(prompt)).trim();
    }

    async openRelationsModal(root, entryOverride = null) {
      const target = entryOverride || this.activeBook || {};
      const ov = (root || document.body).createDiv('mr-sheet-ov');
      const sheet = ov.createDiv('mr-sheet');
      const hd = sheet.createDiv('mr-sheet-hd');
      hd.createDiv({ cls: 'mr-sheet-title', text: `👥 《${target.title || '红楼梦'}》人物关系` });
      hd.createEl('button', { cls: 'mr-sheet-x', text: '✕' }).onclick = () => ov.remove();

      const isHlm = /红楼/.test(target.title || '');
      let imgSrc = target.charImgUrl || (isHlm ? './hlm-relations.jpg' : null);
      if (!imgSrc && target.charImgPath) {
        try {
          const iBuf = await gh.fetchRaw(target.charImgPath, true);
          imgSrc = URL.createObjectURL(new Blob([iBuf], { type: 'image/png' }));
          if (target === this.activeBook) target.charImgUrl = imgSrc;
        } catch (e) {}
      }
      if (imgSrc) {
        const chartWrap = sheet.createDiv();
        chartWrap.style.cssText = 'margin:4px 0 14px;border-radius:12px;overflow:hidden;border:1px solid var(--background-modifier-border);background:#FAF5E8;cursor:zoom-in;position:relative;';
        const chartImg = chartWrap.createEl('img', { attr: { src: imgSrc, alt: `《${target.title || ''}》人物关系图` } });
        chartImg.style.cssText = 'width:100%;height:auto;display:block;';
        const tip = chartWrap.createDiv({ text: '🔍 点击大图放大查看连线' });
        tip.style.cssText = 'position:absolute;right:8px;bottom:8px;background:rgba(28,28,30,0.72);color:#fff;font-size:11px;padding:3px 8px;border-radius:999px;backdrop-filter:blur(6px);pointer-events:none;';
        chartWrap.onclick = () => {
          const zOv = document.body.createDiv();
          zOv.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.92);overflow:auto;display:flex;align-items:flex-start;justify-content:center;padding:calc(16px + env(safe-area-inset-top,0px)) 12px 24px;-webkit-overflow-scrolling:touch;touch-action:pinch-zoom pan-x pan-y;';
          const zImg = zOv.createEl('img', { attr: { src: imgSrc, alt: `《${target.title || ''}》人物关系图` } });
          zImg.style.cssText = 'max-width:100%;height:auto;border-radius:10px;box-shadow:0 8px 32px rgba(0,0,0,0.5);';
          zOv.onclick = () => zOv.remove();
        };
      }

      let mdText = target.charMdText || null;
      if (!mdText && target.charMdPath) {
        try {
          const mBuf = await gh.fetchRaw(target.charMdPath, true);
          mdText = new TextDecoder('utf-8').decode(new Uint8Array(mBuf));
          if (target === this.activeBook) target.charMdText = mdText;
        } catch (e) {}
      }
      if (mdText) {
        const mdBox = sheet.createDiv('mr-char-md');
        const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const fmt = s => esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        const lines = mdText.split(/\r?\n/);
        let html = '', inUl = false;
        lines.forEach(raw => {
          const l = raw.trim();
          if (!l) { if (inUl) { html += '</ul>'; inUl = false; } return; }
          if (l.startsWith('### ')) { if (inUl) { html += '</ul>'; inUl = false; } html += `<h3>${fmt(l.slice(4))}</h3>`; }
          else if (l.startsWith('## ')) { if (inUl) { html += '</ul>'; inUl = false; } html += `<h2>${fmt(l.slice(3))}</h2>`; }
          else if (l.startsWith('# ')) { if (inUl) { html += '</ul>'; inUl = false; } html += `<h1>${fmt(l.slice(2))}</h1>`; }
          else if (l.startsWith('> ')) { if (inUl) { html += '</ul>'; inUl = false; } html += `<blockquote>${fmt(l.slice(2))}</blockquote>`; }
          else if (l.startsWith('- ')) { if (!inUl) { html += '<ul>'; inUl = true; } html += `<li>${fmt(l.slice(2))}</li>`; }
          else { if (inUl) { html += '</ul>'; inUl = false; } html += `<p>${fmt(l)}</p>`; }
        });
        if (inUl) html += '</ul>';
        mdBox.innerHTML = html;
        ov.onclick = e => { if (e.target === ov) ov.remove(); };
        return;
      }

      if (!isHlm && !(target && target.relations)) {
        if (!imgSrc) {
          const emptyBox = sheet.createDiv({ cls: 'mr-dim', text: `暂无《${target.title || ''}》人物关系说明（在仓库 books/ 放入同名 .characters.md 或 .characters.png 即可自动显示）。` });
          emptyBox.style.cssText = 'padding:18px 4px;text-align:center;line-height:1.7;';
        }
        ov.onclick = e => { if (e.target === ov) ov.remove(); };
        return;
      }

      const groups = (target && target.relations) || [
        {
          group: '荣国府（二房 · 核心主线）',
          items: [
            { name: '贾母（史太君）', role: '最高长辈', desc: '贾代善之妻，贾赦、贾政、贾敏的母亲，最疼爱宝玉与黛玉。' },
            { name: '贾赦 / 邢夫人', role: '荣府大房', desc: '贾母长子，袭一等将军；子贾琏，女贾迎春。' },
            { name: '贾琏 / 王熙凤', role: '荣府管家夫妻', desc: '贾赦之子；王熙凤是王夫人内侄女，掌管荣府内务，女巧姐，贴身大丫鬟平儿。' },
            { name: '贾政 / 王夫人', role: '荣府二房（掌家）', desc: '贾母次子，工部员外郎；嫡子贾珠（早逝）、贾宝玉，嫡女贾元春；妾赵姨娘（生探春、贾环）。' },
            { name: '贾宝玉', role: '男主角（神瑛侍者）', desc: '含玉而生，住怡红院，厌恶仕途经济，知己为林黛玉。' },
            { name: '李纨 / 贾兰', role: '大嫂子', desc: '贾珠遗孀，住稻香村，抚养儿子贾兰。' },
            { name: '元春 / 迎春 / 探春 / 惜春', role: '贾府四春', desc: '元春入宫为贤德妃；迎春（二姑娘）懦弱；探春（三姑娘）精明；惜春（四姑娘，宁府贾敬之女）喜画画后出家。' }
          ]
        },
        {
          group: '宁国府（长房）',
          items: [
            { name: '贾敬', role: '宁府老太爷', desc: '一心修道炼丹，把爵位与家事交给儿子贾珍。' },
            { name: '贾珍 / 尤氏', role: '宁府族长', desc: '掌管宁国府与贾氏宗族；子贾蓉。' },
            { name: '贾蓉 / 秦可卿', role: '宁府小夫妻', desc: '秦可卿兼美貌与病弱，金陵十二钗之一，早逝后胡氏续弦。' }
          ]
        },
        {
          group: '姑苏林家 & 薛家 & 史家（四大家族联姻）',
          items: [
            { name: '林黛玉（林如海、贾敏之女）', role: '女主角（绛珠仙草）', desc: '贾母外孙女，父母双亡后寄居贾府潇湘馆，才情极高、敏感痴情，与宝玉有木石前盟。' },
            { name: '薛宝钗（薛姨妈之女）', role: '女主角（金玉良缘）', desc: '王夫人外甥女，住蘅芜苑，戴金锁、吃冷香丸，端庄通达。' },
            { name: '薛蟠 / 香菱（甄英莲）', role: '薛家兄妹周边', desc: '薛蟠（呆霸王）是宝钗哥哥；香菱原名甄英莲（甄士隐之女），幼时走失后被拐卖给薛蟠做妾，跟黛玉学诗。' },
            { name: '史湘云', role: '史家小姐', desc: '贾母娘家侄孙女，父母早逝，性格豪爽直率、才思敏捷。' },
            { name: '妙玉', role: '栊翠庵', desc: '苏州带发修行的才女，孤高洁癖，住在大观园栊翠庵。' }
          ]
        },
        {
          group: '核心丫鬟 & 管家 & 开篇人物',
          items: [
            { name: '袭人 / 晴雯', role: '怡红院大丫鬟', desc: '袭人温柔稳重；晴雯率真美貌（似黛玉）。' },
            { name: '紫鹃 / 莺儿 / 平儿 / 鸳鸯', role: '各大房得力丫鬟', desc: '紫鹃（黛玉）、莺儿（宝钗）、平儿（王熙凤通房）、鸳鸯（贾母大丫鬟）。' },
            { name: '甄士隐 / 贾雨村', role: '开篇双线人物', desc: '甄士隐（“真事隐”）资助落魄书生贾雨村（“假语村言”）；贾雨村后因林如海推荐攀附贾府，娶甄家丫鬟娇杏。' }
          ]
        }
      ];

      const searchInp = sheet.createEl('input', { cls: 'mr-login-inp', attr: { type: 'search', placeholder: '🔍 搜人名或关系（如：凤姐、香菱、晴雯…）' } });
      searchInp.style.marginBottom = '10px';
      const tabs = sheet.createDiv('mr-chip-row');
      tabs.style.marginBottom = '10px';
      let activeGrp = '全部';
      const box = sheet.createDiv();
      const renderRel = () => {
        const q = searchInp.value.trim();
        box.empty();
        groups.forEach(g => {
          if (activeGrp !== '全部' && g.group !== activeGrp) return;
          const hits = (g.items || []).filter(it => !q || it.name.includes(q) || it.role.includes(q) || it.desc.includes(q));
          if (!hits.length) return;
          box.createDiv({ cls: 'mr-pref-lbl', text: g.group });
          hits.forEach(it => {
            const card = box.createDiv('mr-rel-card');
            const topRow = card.createDiv('mr-rel-top');
            topRow.createSpan({ cls: 'mr-rel-name', text: it.name });
            topRow.createSpan({ cls: 'mr-rel-role', text: it.role });
            card.createDiv({ cls: 'mr-rel-desc', text: it.desc });
          });
        });
      };
      ['全部', ...groups.map(g => g.group)].forEach(gName => {
        const shortName = gName.replace(/（[^）]*）/g, '');
        const b = tabs.createEl('button', { cls: 'mr-chip' + (activeGrp === gName ? ' on' : ''), text: shortName });
        b.onclick = () => {
          activeGrp = gName;
          tabs.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
          renderRel();
        };
      });
      searchInp.oninput = renderRel;
      renderRel();
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
    }

    async loadPosterImg(url) {
      if (!url) return null;
      return new Promise(res => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => res(im);
        im.onerror = () => res(null);
        im.src = url;
      });
    }

    showPosterModal(root, canvas, title, filename) {
      const dataUrl = canvas.toDataURL('image/png');
      const ov = root.createDiv('mr-poster-ov');
      const card = ov.createDiv('mr-poster-card');
      card.createDiv({ cls: 'mr-sec-title', text: title });
      card.createEl('img', { cls: 'mr-poster-img', attr: { src: dataUrl, alt: title } });
      const row = card.createDiv();
      row.style.cssText = 'display:flex;justify-content:center;gap:10px;';
      const saveB = row.createEl('button', { cls: 'mr-btn on', text: '💾 保存到相册 / 下载' });
      saveB.onclick = async () => {
        try {
          const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
          if (blob && navigator.canShare) {
            const file = new File([blob], filename, { type: 'image/png' });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({ files: [file], title });
              return;
            }
          }
          const a = document.createElement('a');
          a.href = dataUrl; a.download = filename;
          document.body.appendChild(a); a.click(); a.remove();
          Notice('已生成图片');
        } catch (e) {
          if (e.name !== 'AbortError') Notice('保存失败：' + e.message);
        }
      };
      const closeB = row.createEl('button', { cls: 'mr-btn', text: '关闭' });
      closeB.onclick = () => ov.remove();
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
    }

    async exportYearPoster(root, yr, monthBooks, totalBooks, totalSec) {
      const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const W = 760, pad = 34, labelW = 66, covW = 46, covH = 64, gap = 8;
      const perRow = Math.floor((W - pad * 2 - labelW) / (covW + gap));
      const rowHeights = MONTHS.map((_, mi) => {
        const cnt = (monthBooks[mi] || []).length;
        const lines = Math.max(1, Math.ceil(cnt / perRow));
        return lines * covH + (lines - 1) * gap + 18;
      });
      const H = 110 + rowHeights.reduce((a, b) => a + b, 0) + 56;
      const dpr = 2;
      const canvas = document.createElement('canvas');
      canvas.width = W * dpr; canvas.height = H * dpr;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#FAF6EE';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#2B2620';
      ctx.font = 'bold 26px "PingFang SC", -apple-system, sans-serif';
      ctx.fillText(`${yr} 阅读记录`, pad, 56);
      ctx.fillStyle = '#8C7E6D';
      ctx.font = '13px "PingFang SC", -apple-system, sans-serif';
      ctx.fillText(`共读 ${totalBooks} 本 · 累计 ${fmtTime(totalSec)}`, pad, 82);

      let y = 104;
      for (let mi = 0; mi < 12; mi++) {
        ctx.fillStyle = '#6E6254';
        ctx.font = 'bold 14px "PingFang SC", -apple-system, sans-serif';
        ctx.fillText(MONTHS[mi], pad, y + 24);
        ctx.fillStyle = '#A69A8A';
        ctx.font = '11px "PingFang SC", -apple-system, sans-serif';
        ctx.fillText(String(yr), pad, y + 40);

        const list = monthBooks[mi] || [];
        if (!list.length) {
          ctx.fillStyle = '#CCC3B5';
          ctx.fillText('—', pad + labelW, y + 28);
        } else {
          for (let i = 0; i < list.length; i++) {
            const be = list[i];
            const col = i % perRow, row = Math.floor(i / perRow);
            const x = pad + labelW + col * (covW + gap);
            const cy = y + row * (covH + gap);
            const url = await this.extractCover(be);
            const img = await this.loadPosterImg(url);
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(x, cy, covW, covH, 5);
            ctx.clip();
            if (img) {
              ctx.drawImage(img, x, cy, covW, covH);
            } else {
              ctx.fillStyle = this.spineColor(be.title);
              ctx.fillRect(x, cy, covW, covH);
              ctx.fillStyle = '#fff';
              ctx.font = '9px "PingFang SC", sans-serif';
              const ct = (be.title || '').slice(0, 6);
              ctx.fillText(ct, x + 4, cy + 20);
            }
            ctx.restore();
          }
        }
        y += rowHeights[mi];
      }
      ctx.fillStyle = '#A69A8A';
      ctx.font = '12px "PingFang SC", sans-serif';
      ctx.fillText('图片由 Mindy Reader 生成', pad, H - 22);
      this.showPosterModal(root, canvas, `${yr} 阅读记录`, `reading-${yr}.png`);
    }

    async exportReviewCard(root, entry, st) {
      const W = 680, pad = 36;
      const cleanT = (entry.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || entry.title;
      const review = (st.review || '').trim() || '（暂无书评）';
      const dpr = 2;
      const tmp = document.createElement('canvas').getContext('2d');
      tmp.font = '16px "PingFang SC", -apple-system, sans-serif';
      const maxW = W - pad * 2;
      const lines = [];
      let line = '';
      for (const ch of review) {
        if (ch === '\n') { lines.push(line); line = ''; continue; }
        if (tmp.measureText(line + ch).width > maxW) { lines.push(line); line = ch; }
        else line += ch;
      }
      if (line) lines.push(line);
      const H = Math.max(460, 270 + lines.length * 28 + 64);

      const canvas = document.createElement('canvas');
      canvas.width = W * dpr; canvas.height = H * dpr;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#FAF6EE';
      ctx.fillRect(0, 0, W, H);

      const url = await this.extractCover(entry);
      const img = await this.loadPosterImg(url);
      const covW = 92, covH = 130;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pad, pad, covW, covH, 8);
      ctx.clip();
      if (img) ctx.drawImage(img, pad, pad, covW, covH);
      else { ctx.fillStyle = this.spineColor(entry.title); ctx.fillRect(pad, pad, covW, covH); }
      ctx.restore();

      const tx = pad + covW + 22;
      ctx.fillStyle = '#2B2620';
      ctx.font = 'bold 22px "PingFang SC", -apple-system, sans-serif';
      ctx.fillText(cleanT.slice(0, 18), tx, pad + 34);

      const r = Number(st.rating || 0);
      ctx.fillStyle = '#D9822B';
      ctx.font = '20px "PingFang SC", sans-serif';
      const stars = '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r));
      ctx.fillText(`${stars}  ${r ? r.toFixed(1) + '/5' : '未评分'}`, tx, pad + 72);

      ctx.fillStyle = '#8C7E6D';
      ctx.font = '13px "PingFang SC", sans-serif';
      const fin = st.finishedDate ? `${st.finishedDate.replace(/-/g, '.')} 读完` : '阅读中';
      ctx.fillText(`${fin}${st.readTotalSec ? ' · 累计 ' + fmtTime(st.readTotalSec) : ''}`, tx, pad + 104);

      ctx.strokeStyle = '#E6DEC8';
      ctx.beginPath();
      ctx.moveTo(pad, pad + covH + 24);
      ctx.lineTo(W - pad, pad + covH + 24);
      ctx.stroke();

      ctx.fillStyle = '#6E6254';
      ctx.font = 'bold 13px "PingFang SC", sans-serif';
      ctx.fillText('我的书评', pad, pad + covH + 54);

      ctx.fillStyle = '#3A332B';
      ctx.font = '16px "PingFang SC", -apple-system, sans-serif';
      let ry = pad + covH + 86;
      lines.forEach(ln => { ctx.fillText(ln, pad, ry); ry += 28; });

      ctx.fillStyle = '#A69A8A';
      ctx.font = '12px "PingFang SC", sans-serif';
      ctx.fillText('Mindy Reader · 书评卡片', pad, H - 24);
      this.showPosterModal(root, canvas, `书评卡 · ${cleanT}`, `review-${cleanT}.png`);
    }

    openBookSheet(root, entry) {
      const st = this.bookState(entry.vaultPath);
      const curC = (st.chapterIdx || 0) + 1, totC = st.totalChapters || 0;
      const pct = totC ? Math.min(100, Math.round((curC / totC) * 100)) : 0;
      const ov = root.createDiv('mr-book-pop-ov');
      const card = ov.createDiv('mr-book-pop-card');

      // Enlarged 3D cover popping out in the center (tap cover directly to read!)
      const cov = card.createDiv('mr-book-pop-cov');
      cov.style.background = this.spineColor(entry.title);
      cov.createDiv({ cls: 'mr-book-pop-cov-t', text: entry.title });
      this.extractCover(entry).then(url => {
        if (!url || !cov.isConnected) return;
        cov.empty(); cov.style.padding = '0';
        const img = cov.createEl('img', { attr: { src: url, alt: entry.title } });
        img.className = 'mr-book-cover-img';
      });
      cov.onclick = () => { ov.remove(); this.storyMode = false; this.translationMode = false; this.openBook(entry); };

      const meta = card.createDiv('mr-book-pop-meta');
      meta.createDiv({ cls: 'mr-bs-title', text: entry.title });
      const subTxt = `${totC ? `已读 ${pct}% · 第 ${curC}/${totC} 章` : '未开始'}${(st.annotations || []).length ? ` · 🖍 ${st.annotations.length}` : ''}${st.readTotalSec ? ` · ${fmtTime(st.readTotalSec)}` : ''}`;
      meta.createDiv({ cls: 'mr-dim', text: subTxt });

      // 读档与书评（星级评分 + 读完日期 + 我的书评 + 书评卡片导出）
      const revBox = card.createDiv('mr-review-box');
      const revTop = revBox.createDiv();
      revTop.style.cssText = 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;';
      const starRow = revTop.createDiv('mr-stars');
      let curRating = Number(st.rating || 0);
      const starLbl = revTop.createSpan({ cls: 'mr-dim', text: curRating ? `${curRating.toFixed(1)}/5` : '未评分' });
      const starBtns = [];
      const paintStars = (val) => {
        starBtns.forEach((b, idx) => b.classList.toggle('on', idx < val));
        starLbl.textContent = val ? `${val.toFixed(1)}/5` : '未评分';
      };
      for (let s = 1; s <= 5; s++) {
        const sb = starRow.createEl('button', { cls: 'mr-star', text: '★' });
        sb.onclick = () => {
          curRating = curRating === s ? 0 : s;
          st.rating = curRating;
          paintStars(curRating);
          this.saveAll(true);
        };
        starBtns.push(sb);
      }
      paintStars(curRating);
      const dateRow = revBox.createDiv();
      dateRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12px;';
      dateRow.createSpan({ cls: 'mr-dim', text: '读完日期' });
      const dateInp = dateRow.createEl('input', { attr: { type: 'date', value: st.finishedDate || '' } });
      dateInp.style.cssText = 'border:1px solid var(--background-modifier-border);border-radius:8px;padding:3px 8px;background:var(--background-primary);color:var(--text-normal);font-size:12px;';
      dateInp.onchange = () => { st.finishedDate = dateInp.value; this.saveAll(true); };
      const revTa = revBox.createEl('textarea', { cls: 'mr-review-ta', attr: { placeholder: '写下你的书评或读后感…' } });
      revTa.value = st.review || '';
      const revActs = revBox.createDiv();
      revActs.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:8px;';
      const saveRevBtn = revActs.createEl('button', { cls: 'mr-btn', text: '💾 保存书评' });
      saveRevBtn.onclick = async () => {
        st.review = revTa.value.trim();
        st.finishedDate = dateInp.value;
        await this.saveAll(true);
        Notice('已保存书评与评分');
      };
      const cardBtn = revActs.createEl('button', { cls: 'mr-btn on', text: '🖼 生成书评卡' });
      cardBtn.onclick = async () => {
        st.review = revTa.value.trim();
        st.finishedDate = dateInp.value;
        await this.saveAll(true);
        await this.exportReviewCard(root, entry, st);
      };

      // Frosted glass action pill below the enlarged book
      const bar = card.createDiv('mr-book-pop-bar');
      const goBtn = bar.createEl('button', { cls: 'mr-btn on', text: totC ? '继续阅读 ↗' : '开始阅读 ↗' });
      goBtn.onclick = () => { ov.remove(); this.storyMode = false; this.translationMode = false; this.openBook(entry); };
      const isV = /红楼梦/.test(entry.title || '');
      const stBtn = bar.createEl('button', { cls: 'mr-btn', text: isV ? '💬 白话版' : '🎭 剧场版' });
      stBtn.onclick = () => { ov.remove(); this.translationMode = false; this.storyMode = true; this.openBook(entry); };
      const trBtn = bar.createEl('button', { cls: 'mr-btn', text: '🌐 中译版' });
      trBtn.onclick = () => { ov.remove(); this.storyMode = false; this.translationMode = true; this.openBook(entry); };
      const relBtn = bar.createEl('button', { cls: 'mr-btn', text: '👥 人物关系' });
      relBtn.onclick = () => this.openRelationsModal(root, entry);
      const delBtn = bar.createEl('button', { cls: 'mr-btn', text: '🗑' });
      delBtn.title = '从书库删除';
      delBtn.style.color = '#C0392B';
      delBtn.onclick = async () => {
        if (!window.confirm(`确定要从书库删除《${entry.title}》吗？`)) return;
        delBtn.disabled = true;
        try {
          await gh.deleteFile(entry.repoPath, `delete ${entry.name} from PWA`);
          this.bookEntries = this.bookEntries.filter(e => e.repoPath !== entry.repoPath);
          if (this.data.lastActivePath === entry.vaultPath) {
            this.data.lastActivePath = this.bookEntries[0]?.vaultPath || null;
            await this.saveAll();
          }
          ov.remove();
          Notice(`已删除《${entry.title}》`);
          this.render();
        } catch (e) {
          delBtn.disabled = false;
          Notice(`删除失败：${e.message}`);
        }
      };
      const xBtn = bar.createEl('button', { cls: 'mr-sheet-x', text: '✕' });
      xBtn.onclick = () => ov.remove();
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
    }

    importBooks() {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.epub,.txt,application/epub+zip,text/plain';
      inp.multiple = true;
      inp.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(inp);
      const cleanup = () => { try { inp.remove(); } catch (_) {} };
      inp.onchange = async () => {
        const files = [...(inp.files || [])];
        cleanup();
        if (!files.length) return;
        let ok = 0;
        for (const f of files) {
          if (!/\.(epub|txt)$/i.test(f.name)) {
            Notice(`暂仅支持 EPUB / TXT：${f.name}`);
            continue;
          }
          try {
            Notice(`正在上传《${f.name}》到书库…`, 4000);
            const buf = await f.arrayBuffer();
            const repoPath = `books/${f.name}`;
            await gh.uploadBinary(repoPath, buf, `import ${f.name} from PWA`);
            const title = f.name.replace(/\.(epub|txt)$/i, '');
            const vaultPath = `04-兴趣/图书/${f.name}`;
            if (!this.bookEntries.some(e => e.repoPath === repoPath)) {
              this.bookEntries.push({ name: f.name, title: this._cleanBookTitle ? this._cleanBookTitle(title) : title, repoPath, vaultPath, storyPath: null });
            }
            ok++;
          } catch (e) {
            Notice(`导入 ${f.name} 失败：${e.message}`);
          }
        }
        if (ok) { Notice(`已导入 ${ok} 本书 ✓`); this.render(); }
      };
      inp.oncancel = cleanup;
      inp.click();
    }

    showAiToast(msg, onClick, isErr = false) {
      document.querySelectorAll('.mr-ai-toast').forEach(x => x.remove());
      const t = document.createElement('div');
      t.className = 'mr-ai-toast';
      t.style.cssText = `position:fixed;top:calc(16px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:10px;padding:9px 14px;border-radius:999px;font-size:13px;font-weight:500;max-width:88vw;box-shadow:0 8px 28px rgba(0,0,0,0.22);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);cursor:${onClick ? 'pointer' : 'default'};background:${isErr ? 'rgba(195,45,45,0.94)' : 'rgba(28,28,30,0.92)'};color:#fff;`;
      const lbl = document.createElement('span');
      lbl.textContent = msg;
      lbl.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      t.appendChild(lbl);
      const x = document.createElement('span');
      x.textContent = '✕';
      x.style.cssText = 'opacity:0.7;font-size:12px;padding:0 2px;cursor:pointer;flex-shrink:0;';
      x.onclick = (e) => { e.stopPropagation(); t.remove(); };
      t.appendChild(x);
      if (onClick) {
        t.onclick = () => { t.remove(); onClick(); };
      }
      document.body.appendChild(t);
      setTimeout(() => { if (t.isConnected) t.remove(); }, 30000);
    }

    async askGemini(prompt) {
      let key = gh.geminiKey();
      if (!key) {
        this.openKeyModal(document.querySelector('.mr-root'));
        throw new Error('请先在设置里填入 Gemini API Key');
      }
      const picked = localStorage.getItem('mr_reader_gemini_model') || localStorage.getItem('mr_kr_ai_model') || 'gemini-3.5-flash-lite';
      const baseList = [picked, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest'];
      const models = [...new Set(baseList.filter(Boolean))];
      let lastErr = '请求失败';
      const tryModel = async (m) => {
        const ctrl = new AbortController();
        const tm = setTimeout(() => ctrl.abort(), 30000);
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }),
          });
          if (res.ok) {
            const j = await res.json();
            const txt = j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
            if (txt) return { ok: true, txt };
            return { ok: false, err: '空回复', retry: true };
          } else {
            const err = await res.json().catch(() => ({}));
            const rawMsg = err?.error?.message || `HTTP ${res.status}`;
            if (res.status === 429 || /quota|exhausted/i.test(rawMsg)) {
              return { ok: false, err: '⚠️ Gemini API 额度已用完或触发限流，请稍后再试或更换 Key', retry: true };
            }
            return { ok: false, err: rawMsg, retry: true };
          }
        } catch (e) {
          const msg = e && e.name === 'AbortError' ? '请求超时（30秒），请检查网络后重试' : (e?.message || '网络请求失败');
          return { ok: false, err: msg, retry: true };
        } finally {
          clearTimeout(tm);
        }
      };
      for (const m of models) {
        const r = await tryModel(m);
        if (r.ok) return r.txt;
        lastErr = r.err;
      }
      // Live discovery fallback from /v1beta/models
      try {
        const lr = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
        if (lr.ok) {
          const lj = await lr.json();
          const cands = (lj.models || [])
            .filter(x => (x.supportedGenerationMethods || []).includes('generateContent'))
            .map(x => (x.name || '').replace(/^models\//, ''))
            .filter(n => /gemini/i.test(n) && !/embedding|tts|image|2\.0|2\.5-flash-lite/i.test(n) && !models.includes(n));
          for (const m of cands.slice(0, 3)) {
            const r = await tryModel(m);
            if (r.ok) return r.txt;
            lastErr = r.err;
          }
        }
      } catch (_) {}
      throw new Error(lastErr);
    }

    openKeyModal(root) {
      const ov = (root || document.body).createDiv('mr-sheet-ov');
      const sheet = ov.createDiv('mr-sheet');
      const hd = sheet.createDiv('mr-sheet-hd');
      hd.createDiv({ cls: 'mr-sheet-title', text: '🔑 API 与同步设置' });
      hd.createEl('button', { cls: 'mr-sheet-x', text: '✕' }).onclick = () => ov.remove();

      sheet.createDiv({ cls: 'mr-pref-lbl', text: 'Gemini API Key（仅存本机浏览器，用于“🤖 回复”当场批复）' });
      const gInp = sheet.createEl('input', { cls: 'mr-login-inp', attr: { type: 'password', placeholder: '粘贴 Gemini API Key…', value: gh.geminiKey() } });

      sheet.createDiv({ cls: 'mr-pref-lbl', text: 'Gemini 模型版本（默认 3.5-flash-lite）' });
      const mRow = sheet.createDiv('mr-chip-row');
      mRow.style.marginBottom = '8px';
      let chosenModel = localStorage.getItem('mr_reader_gemini_model') || 'gemini-3.5-flash-lite';
      [
        ['gemini-3.5-flash-lite', '3.5-flash-lite（推荐）'],
        ['gemini-3.5-flash', '3.5-flash'],
        ['gemini-flash-lite-latest', 'flash-lite-latest'],
        ['gemini-flash-latest', 'flash-latest'],
      ].forEach(([mId, mLbl]) => {
        const b = mRow.createEl('button', { cls: 'mr-chip' + (chosenModel === mId ? ' on' : ''), text: mLbl });
        b.onclick = () => {
          chosenModel = mId;
          localStorage.setItem('mr_reader_gemini_model', mId);
          mRow.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
        };
      });

      sheet.createDiv({ cls: 'mr-pref-lbl', text: '🤖 回复人设 Prompt（可一键选，也可自定义）' });
      const pChips = sheet.createDiv('mr-chip-row');
      pChips.style.marginBottom = '8px';
      const pTa = sheet.createEl('textarea', { cls: 'mr-ta', attr: { rows: '3', placeholder: '留空为默认读书搭子，也可写：请用红学家的语气帮我拆解人物关系与典故…' } });
      pTa.value = gh.aiPersona();
      [
        { label: '默认搭子', val: '' },
        { label: '红学家说书', val: '请站在“给零基础读者做读书批注”的角度来回复：1）用干净的现代书面大白话，不要堆四字成语、文言词或红学术语（不要出现“草灰蛇线”“判词”“勘破红尘”这类词）；2）如果原文有典故、佛道话、谐音或伏笔，直接帮我拆成“这句话其实是在说谁/铺垫后面的什么事”；3）顺手点出涉及的人物关系，让完全没背景知识的人一眼就能看懂。' },
        { label: '林黛玉视角', val: '请用《红楼梦》里林黛玉第一人称的口吻来回复，细腻敏感、略带诗意与孤傲，讲讲你自己对这件事和身边人的心境。' },
        { label: '王熙凤视角', val: '请用《红楼梦》里王熙凤第一人称的口吻来回复，爽利泼辣、精明通透，一眼看穿人情世故。' },
        { label: '主角自述生平', val: '请直接化身当前段落提到的核心角色，用第一人称跟我讲你自己的身世、苦衷和这一刻的真实想法。' },
      ].forEach(pr => {
        const b = pChips.createEl('button', { cls: 'mr-chip' + (pTa.value === pr.val ? ' on' : ''), text: pr.label });
        b.onclick = () => {
          pTa.value = pr.val;
          pChips.querySelectorAll('.mr-chip').forEach(x => x.classList.remove('on'));
          b.classList.add('on');
        };
      });

      sheet.createDiv({ cls: 'mr-pref-lbl', text: 'GitHub Token（用于读写私有书库，留空则保持当前）' });
      const tInp = sheet.createEl('input', { cls: 'mr-login-inp', attr: { type: 'password', placeholder: '如需更换 GitHub Token 可粘贴到这里…' } });

      const saveBtn = sheet.createEl('button', { cls: 'mr-sheet-done', text: '保存' });
      saveBtn.onclick = async () => {
        gh.setGeminiKey(gInp.value);
        gh.setAiPersona(pTa.value);
        this.data.settings.geminiKey = gInp.value.trim();
        this.data.settings.aiPersona = pTa.value.trim();
        if (tInp.value.trim()) gh.setToken(tInp.value);
        ov.remove();
        await this.saveAll();
        Notice('已保存并同步 ✓');
      };
      ov.onclick = e => { if (e.target === ov) ov.remove(); };
    }

    async sampleCoverTheme(url) {
      this._coverThemeCache = this._coverThemeCache || new Map();
      if (this._coverThemeCache.has(url)) return this._coverThemeCache.get(url);
      try {
        const img = await new Promise((res, rej) => {
          const im = new Image();
          im.onload = () => res(im);
          im.onerror = rej;
          im.src = url;
        });
        const cv = document.createElement('canvas');
        cv.width = 12; cv.height = 16;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, 12, 16);
        const data = ctx.getImageData(0, 0, 4, 16).data; // sample left/spine edge of cover
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < data.length; i += 4) {
          r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
        }
        r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const fg = lum < 135 ? '#F6F1E6' : '#241F19';
        const out = { bg: `rgb(${r}, ${g}, ${b})`, fg, isDark: lum < 135 };
        this._coverThemeCache.set(url, out);
        return out;
      } catch (_) {
        return null;
      }
    }

    async getChapterSnippet(entry, chapIdx) {
      this._heroSnippetCache = this._heroSnippetCache || new Map();
      const k = `${entry.repoPath}:${chapIdx}`;
      if (this._heroSnippetCache.has(k)) return this._heroSnippetCache.get(k);
      try {
        const buf = await gh.fetchRaw(entry.repoPath, true);
        let parsed;
        if (/\.txt$/i.test(entry.name)) {
          const txt = new TextDecoder('utf-8').decode(new Uint8Array(buf));
          const paras = txt.split(/\r?\n+/).map(s => s.trim()).filter(Boolean);
          parsed = { chapters: [{ title: entry.title, paras }] };
        } else {
          parsed = await parseEpub(buf, entry.title);
        }
        const ch = (parsed.chapters || [])[chapIdx] || (parsed.chapters || [])[0] || { title: '', paras: [] };
        const bodyParas = (ch.paras || []).filter(p => p && p !== ch.title);
        const snippet = bodyParas.slice(0, 3).join(' ').slice(0, 150);
        const res = { chapTitle: ch.title || '', text: snippet };
        this._heroSnippetCache.set(k, res);
        return res;
      } catch (_) {
        return null;
      }
    }

    spineColor(title) {
      const palette = ['#C4D1C6', '#C98F62', '#B7C4D4', '#D4B8AE', '#C5BEA8', '#B8B0C8'];
      let h = 0;
      for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) | 0;
      return palette[Math.abs(h) % palette.length];
    }

    getDailyQuoteList() {
      const pool = [];
      const seen = new Set();
      const add = (bookName, text) => {
        const t = String(text || '').trim();
        if (!t || t.length < 6 || seen.has(t)) return;
        seen.add(t);
        pool.push({ bookName, text: t });
      };
      (this.bookEntries || []).forEach(e => {
        const st = this.bookState(e.vaultPath);
        (st.annotations || []).forEach(a => { if (a.quote && a.quote.length >= 8) add(e.title, a.quote); });
      });
      [
        ['红楼梦', '满纸荒唐言，一把辛酸泪。都云作者痴，谁解其中味？'],
        ['红楼梦', '世事洞明皆学问，人情练达即文章。'],
        ['小王子', '真正重要的东西，用眼睛是看不见的，只有用心才能看清。'],
        ['小王子', '你在你的玫瑰花身上耗费的时间，使得你的玫瑰花变得如此重要。'],
        ['月亮与六便士', '满地都是六便士，他却抬头看见了月亮。'],
        ['边城', '这个人也许永远不回来了，也许明天回来！'],
        ['围城', '婚姻是一座围城，城外的人想进去，城里的人想出来。'],
        ['活着', '人是为了活着本身而活着的，而不是为了活着之外的任何事物所活着。'],
        ['人生十二法则', '把自己当成你需要照顾的人去善待。']
      ].forEach(([b, q]) => add(b, q));
      if (this.data.dailyQuote && this.data.dailyQuote.text) {
        add(this.data.dailyQuote.bookName || '书摘', this.data.dailyQuote.text);
      }
      return pool;
    }

    renderDailyQuoteCard(wrap) {
      const pool = this.getDailyQuoteList();
      if (!pool.length) return;
      const daySeed = Math.floor(Date.now() / 86400000);
      if (this._dqOffset === undefined) this._dqOffset = 0;
      const dq = pool[(daySeed + this._dqOffset) % pool.length];
      const qCard = wrap.createDiv('mr-quote-card');
      const qTop = qCard.createDiv();
      qTop.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
      qTop.createDiv({ cls: 'mr-dim', text: `每日一句 · 《${dq.bookName}》` });
      const nxt = qTop.createEl('button', { cls: 'mr-ann-link', text: '↻ 换一句' });
      nxt.style.cssText = 'font-size:11.5px;color:var(--text-muted);width:auto;';
      nxt.onclick = e => { e.stopPropagation(); this._dqOffset = (this._dqOffset + 1) % pool.length; this.render(); };
      qCard.createDiv({ cls: 'mr-quote-text', text: `“${dq.text}”` });
    }

    renderShelf(root) {
      const wrap = root.createDiv('mr-shelf');
      const tabTitles = { reading: '阅读', shelf: '书库', stats: '统计' };
      if (this.homeTab === 'theme') this.homeTab = 'shelf';
      const head = wrap.createDiv('mr-shelf-head');
      const subSeg = head.createDiv('mr-seg-tabs');
      subSeg.style.cssText = 'flex:1;display:grid;grid-template-columns:repeat(4,1fr);margin-bottom:0;';
      [
        { id: 'reading', label: '阅读' },
        { id: 'shelf', label: '书库' },
        { id: 'stats', label: '统计' },
      ].forEach(t => {
        const b = subSeg.createEl('button', { cls: 'mr-seg-tab' + (this.homeTab === t.id ? ' on' : ''), text: t.label });
        b.style.textAlign = 'center';
        b.onclick = () => { this.homeTab = t.id; this.render(); };
      });
      const homeMoreBtn = subSeg.createEl('button', { cls: 'mr-seg-tab', text: '⋯' });
      homeMoreBtn.style.textAlign = 'center';
      homeMoreBtn.title = '更多选项';
      homeMoreBtn.onclick = (ev) => {
        ev.stopPropagation();
        document.querySelectorAll('.mr-home-more-pop').forEach(x => x.remove());
        const pop = root.createDiv('mr-more-pop mr-home-more-pop');
        const addItem = (lbl, fn) => {
          const r = pop.createDiv({ cls: 'mr-more-item', text: lbl });
          r.onclick = () => { pop.remove(); fn(); };
        };
        addItem('导入 EPUB / TXT 书籍', () => this.importBooks());
        addItem('Z-Library 找书', () => window.open('https://zh.z-library.sk/', '_blank'));
        const tm = localStorage.getItem('mr_reader_theme') || (this.data.settings || {}).themeMode || localStorage.getItem('mr_global_theme') || ((this.data.settings || {}).bgDark ? 'dark' : 'light');
        addItem(`主题：${tm === 'auto' ? '跟随系统' : (tm === 'dark' ? '深色' : '浅色')}`, async () => {
          const cfg = this.data.settings || (this.data.settings = {});
          const next = tm === 'auto' ? 'light' : (tm === 'light' ? 'dark' : 'auto');
          cfg.themeMode = next;
          localStorage.setItem('mr_reader_theme', next);
          localStorage.setItem('mr_global_theme', next);
          if (next !== 'auto') cfg.bgDark = next === 'dark';
          await this.saveAll(true);
          this.render();
        });
        const acBox = pop.createDiv();
        acBox.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 12px;';
        acBox.createSpan({ cls: 'mr-dim', text: '高亮色' }).style.fontSize = '12px';
        const acDots = acBox.createDiv();
        acDots.style.cssText = 'display:flex;align-items:center;gap:6px;';
        const curAc = localStorage.getItem('mr_global_accent') || 'ios-blue';
        [
          ['ios-blue', 'iOS 蓝', '#007AFF'],
          ['oneui-blue', '三星 One UI 蓝', '#0381FE'],
          ['mint', 'iOS 青薄荷', '#30B0C7'],
          ['lavender', 'iOS 靛紫', '#5E5CE6'],
          ['pink', 'iOS 柔樱粉', '#E6678E'],
          ['graphite', 'iOS 钛金灰', '#636366'],
        ].forEach(([aId, aLbl, aHex]) => {
          const d = acDots.createEl('button', { attr: { title: aLbl } });
          const isOn = curAc === aId;
          d.style.cssText = `width:16px;height:16px;border-radius:50%;border:2px solid ${isOn ? 'var(--text-normal)' : 'transparent'};background:${aHex};cursor:pointer;padding:0;box-sizing:border-box;`;
          d.onclick = async (e2) => {
            e2.stopPropagation();
            localStorage.setItem('mr_global_accent', aId);
            if (this.data?.settings) delete this.data.settings.accentColor;
            pop.remove();
            await this.saveAll(false);
            this.render();
          };
        });
        addItem('刷新最新版本', async () => {
          Notice('正在刷新最新版本…');
          try { await this.saveAll(true, true); } catch (e) {}
          try {
            if ('serviceWorker' in navigator) {
              const regs = await navigator.serviceWorker.getRegistrations();
              await Promise.all(regs.map(r => r.update().catch(() => {})));
            }
            if ('caches' in window) {
              const ks = await caches.keys();
              await Promise.all(ks.map(k => caches.delete(k)));
            }
          } catch (e) {}
          const u = new URL(location.href);
          u.searchParams.set('_r', String(Date.now()));
          location.replace(u.toString());
        });
        addItem('API 与同步设置', () => this.openKeyModal(root));
        const verRow = pop.createDiv({ cls: 'mr-dim', text: `当前版本 ${APP_VERSION}` });
        verRow.style.cssText = 'padding:6px 12px 4px;font-size:11.5px;border-top:1px solid var(--background-modifier-border);margin-top:4px;opacity:0.75;';
        const closePop = (e2) => {
          if (!pop.contains(e2.target) && e2.target !== homeMoreBtn) {
            pop.remove();
            document.removeEventListener('click', closePop);
          }
        };
        setTimeout(() => document.addEventListener('click', closePop), 0);
      };

      const heroEntry = this.bookEntries.find(e => e.vaultPath === this.data.lastActivePath) || this.bookEntries[0];
      let todaySec = 0, totalSec = 0;
      Object.values(this.data.books || {}).forEach(s => {
        if (s.readTodayDate === todayKey()) todaySec += (s.readTodaySec || 0);
        totalSec += (s.readTotalSec || 0);
      });

      if (this.homeTab === 'reading') {
        if (heroEntry) {
          const hst = this.bookState(heroEntry.vaultPath);
          const curC = (hst.chapterIdx || 0) + 1, totC = hst.totalChapters || 0;
          const pct = totC ? Math.min(100, Math.round((curC / totC) * 100)) : 0;
          const cleanT = (heroEntry.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || heroEntry.title;

          const openBook = wrap.createDiv('mr-open-book');
          let curPaper = PAPER_WALLPAPERS.find(p => p.id === this.normalizePaperId(this.data.settings.bgPaper)) || PAPER_WALLPAPERS[3];
          if (curPaper.id === 'system') curPaper = PAPER_WALLPAPERS[3] || PAPER_WALLPAPERS[1];
          const paperUrl = curPaper.local ? curPaper.file : '';
          const applyPaper = (el) => {
            el.style.backgroundColor = curPaper.bg || '#FAF5E8';
            if (paperUrl) { el.style.backgroundImage = `url("${paperUrl}")`; el.style.backgroundSize = 'cover'; }
            else if (!curPaper.local && curPaper.file) {
              gh.fetchRaw(curPaper.file, true).then(b => {
                if (!el.isConnected) return;
                const u = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }));
                el.style.backgroundImage = `url("${u}")`; el.style.backgroundSize = 'cover';
              }).catch(() => {});
            }
          };
          const leftP = openBook.createDiv('mr-ob-page left');
          applyPaper(leftP);
          leftP.createDiv({ cls: 'mr-ob-title', text: cleanT });
          leftP.createDiv({ cls: 'mr-ob-sep' });
          leftP.createDiv({ cls: 'mr-dim', text: totC ? `第 ${curC}/${totC} 章 · ${pct}%` : '未开始' });

          const rightP = openBook.createDiv('mr-ob-page right');
          applyPaper(rightP);
          const capEl = rightP.createDiv({ cls: 'mr-ob-cap', text: totC ? `当前进度 · ${pct}%` : '点击开始阅读' });
          const snip = rightP.createDiv({ cls: 'mr-ob-snip', text: '正在翻开书页…' });
          rightP.createDiv({ cls: 'mr-ob-go', text: '继续阅读 ›' });
          openBook.onclick = () => this.openBookSheet(root, heroEntry);
          this.getChapterSnippet(heroEntry, hst.chapterIdx || 0).then(res => {
            if (!res || !snip.isConnected) return;
            if (res.chapTitle) capEl.textContent = res.chapTitle;
            if (res.text) snip.textContent = res.text;
          });

          const goalMin = this.data.settings.dailyGoalMin || 15;
          const todayMin = Math.floor(todaySec / 60);
          const ringPct = Math.min(1, todaySec / (goalMin * 60));
          const dash = 100.5;
          const goalCard = wrap.createDiv('mr-goal-card');
          const ringSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          ringSvg.setAttribute('viewBox', '0 0 40 40');
          ringSvg.setAttribute('class', 'mr-goal-ring');
          ringSvg.innerHTML = `<circle cx="20" cy="20" r="16" fill="none" stroke="var(--background-modifier-border)" stroke-width="3.5"/><circle cx="20" cy="20" r="16" fill="none" stroke="var(--interactive-accent)" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${dash}" stroke-dashoffset="${(dash * (1 - ringPct)).toFixed(1)}" transform="rotate(-90 20 20)"/>`;
          goalCard.appendChild(ringSvg);
          const gInfo = goalCard.createDiv('mr-goal-info');
          gInfo.createDiv({ cls: 'mr-goal-t', text: todaySec > 0 ? `今日已读 ${fmtTime(todaySec)}（${todayMin}/${goalMin} 分钟）` : '今日尚未阅读' });
          gInfo.createDiv({ cls: 'mr-dim', text: `每日目标 ${goalMin} 分钟 · 累计 ${fmtTime(totalSec)}` });
          gInfo.onclick = () => {
            const v = window.prompt('设置每日阅读目标（分钟）：', String(goalMin));
            const n = parseInt(v || '', 10);
            if (n > 0 && n <= 600) { this.data.settings.dailyGoalMin = n; this.saveAll(); this.render(); }
          };
        }

        this.renderDailyQuoteCard(wrap);

        const recHead = wrap.createDiv('mr-sec-head');
        recHead.createSpan({ cls: 'mr-sec-title', text: '最近读过' });
        const allLink = recHead.createEl('button', { cls: 'mr-ann-link', text: '全部书库 ›' });
        allLink.style.cssText = 'text-align:right;font-size:12.5px;color:var(--interactive-accent);';
        allLink.onclick = () => { this.homeTab = 'shelf'; this.render(); };
        const recRow = wrap.createDiv('mr-rec-row');
        const bookRecency = (e) => {
          if (e.vaultPath === this.data.lastActivePath) return Number.MAX_SAFE_INTEGER;
          const st = this.bookState(e.vaultPath);
          let maxTs = st.lastReadAt || 0;
          (st.annotations || []).forEach(a => {
            if ((a.ts || 0) > maxTs) maxTs = a.ts;
            (a.messages || []).forEach(m => { if ((m.ts || 0) > maxTs) maxTs = m.ts; });
          });
          if (!maxTs && (st.readTotalSec || 0) > 0) maxTs = st.readTotalSec;
          return maxTs;
        };
        const sortedRec = [...this.bookEntries].sort((a, b) => bookRecency(b) - bookRecency(a));
        sortedRec.slice(0, 6).forEach(entry => {
          const st = this.bookState(entry.vaultPath);
          const curC = (st.chapterIdx || 0) + 1, totC = st.totalChapters || 0;
          const pct = totC ? Math.round((curC / totC) * 100) : 0;
          const cleanTitle = (entry.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || entry.title;
          const sp = recRow.createDiv('mr-spine');
          sp.style.background = this.spineColor(entry.title);
          const face = sp.createDiv('mr-book-face');
          face.createDiv({ cls: 'mr-spine-title', text: cleanTitle });
          sp.createDiv({ cls: 'mr-spine-sub', text: `${pct}%` });
          this.extractCover(entry).then(url => {
            if (!url || !sp.isConnected) return;
            sp.classList.add('has-cover'); face.empty();
            const img = face.createEl('img', { attr: { src: url, alt: cleanTitle } });
            img.className = 'mr-book-cover-img';
          });
          sp.onclick = () => this.openBookSheet(root, entry);
        });

        // Recent annotations feed to make Reading Home rich & useful
        const allAnns = [];
        this.bookEntries.forEach(be => {
          const bst = this.bookState(be.vaultPath);
          (bst.annotations || []).forEach(a => {
            const msgTxt = (a.messages || []).map(m => m.text).filter(Boolean).join(' / ') || a.note || '';
            if (a.quote || msgTxt) allAnns.push({ entry: be, ann: a, msgTxt, ts: a.ts || 0 });
          });
        });
        allAnns.sort((a, b) => (b.ts || 0) - (a.ts || 0));
        if (allAnns.length) {
          const anHead = wrap.createDiv('mr-sec-head');
          anHead.style.marginTop = '12px';
          anHead.createSpan({ cls: 'mr-sec-title', text: '🖍 最近批注' });
          anHead.createSpan({ cls: 'mr-dim', text: `共 ${allAnns.length} 条` });
          allAnns.slice(0, 5).forEach(item => {
            const card = wrap.createDiv('mr-recent-ann');
            const cleanB = (item.entry.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || item.entry.title;
            card.createDiv({ cls: 'mr-dim', text: `《${cleanB}》 · 第 ${(item.ann.chapterIdx || 0) + 1} 章` });
            if (item.ann.quote) card.createDiv({ cls: 'mr-ra-q', text: `“${item.ann.quote.slice(0, 80)}${item.ann.quote.length > 80 ? '…' : ''}”` });
            if (item.msgTxt) card.createDiv({ cls: 'mr-ra-n', text: item.msgTxt.slice(0, 100) + (item.msgTxt.length > 100 ? '…' : '') });
            card.onclick = () => {
              const st = this.bookState(item.entry.vaultPath);
              st.chapterIdx = item.ann.chapterIdx || 0;
              this.storyMode = item.ann.mode === 'story';
              this.openBook(item.entry);
            };
          });
        }
      } else if (this.homeTab === 'stats') {
        const now = new Date();
        if (!this.statsScope) this.statsScope = 'month';
        if (!this.statsMonthMode) this.statsMonthMode = 'cover';
        if (!this.statsMonth) this.statsMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        if (!this.statsYear) this.statsYear = now.getFullYear();

        const scopeSeg = wrap.createDiv('mr-scope-seg');
        [['month', '月视图'], ['year', '年视图']].forEach(([id, lbl]) => {
          const b = scopeSeg.createEl('button', { cls: 'mr-scope-btn' + (this.statsScope === id ? ' on' : ''), text: lbl });
          b.onclick = () => { this.statsScope = id; this.render(); };
        });

        const daily = Object.assign({}, this.data.dailyLog || {});
        const dayBooks = {};
        const addDayBook = (dk, bp) => {
          if (!dk || !bp) return;
          if (!dayBooks[dk]) dayBooks[dk] = new Set();
          dayBooks[dk].add(bp);
        };
        Object.entries(daily).forEach(([dk, rec]) => { if (rec?.bookPath) addDayBook(dk, rec.bookPath); });
        const fmtDate = (ts) => {
          const d = new Date(ts);
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };
        Object.entries(this.data.books || {}).forEach(([bp, st]) => {
          if (st.readTodayDate && (st.readTodaySec || 0) > 0) {
            addDayBook(st.readTodayDate, bp);
            if (!daily[st.readTodayDate]) daily[st.readTodayDate] = { sec: st.readTodaySec, bookPath: bp };
          }
          if (st.finishedDate) addDayBook(st.finishedDate, bp);
          (st.annotations || []).forEach(a => {
            if (a.ts) { const dk = fmtDate(a.ts); addDayBook(dk, bp); if (!daily[dk]) daily[dk] = { sec: 0, bookPath: bp }; }
            (a.messages || []).forEach(m => { if (m.ts) { const dk = fmtDate(m.ts); addDayBook(dk, bp); if (!daily[dk]) daily[dk] = { sec: 0, bookPath: bp }; } });
          });
        });
        if (todaySec > 0 && heroEntry) {
          addDayBook(todayKey(), heroEntry.vaultPath);
          daily[todayKey()] = Object.assign({}, daily[todayKey()] || {}, { sec: Math.max(todaySec, daily[todayKey()]?.sec || 0), bookPath: daily[todayKey()]?.bookPath || heroEntry.vaultPath });
        }

        if (this.statsScope === 'year') {
          const yr = this.statsYear;
          const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          const monthBooks = Array.from({ length: 12 }, () => []);
          const yearSeen = new Set();
          let yearTotalSec = 0;
          Object.entries(daily).forEach(([dk, rec]) => {
            if (dk.startsWith(`${yr}-`)) yearTotalSec += (rec.sec || 0);
          });
          for (let mi = 0; mi < 12; mi++) {
            const pfx = `${yr}-${String(mi + 1).padStart(2, '0')}-`;
            const mSet = new Set();
            Object.entries(dayBooks).forEach(([dk, set]) => {
              if (dk.startsWith(pfx)) set.forEach(bp => mSet.add(bp));
            });
            mSet.forEach(bp => {
              const be = this.bookEntries.find(e => e.vaultPath === bp);
              if (be) { monthBooks[mi].push(be); yearSeen.add(bp); }
            });
          }

          const yrCard = wrap.createDiv('mr-stat-card');
          const yrHd = yrCard.createDiv('mr-cal-hd');
          const prevY = yrHd.createEl('button', { cls: 'mr-btn', text: '‹' });
          prevY.onclick = () => { this.statsYear -= 1; this.render(); };
          yrHd.createSpan({ cls: 'mr-sec-title', text: `${yr} 年阅读总览` });
          const nextY = yrHd.createEl('button', { cls: 'mr-btn', text: '›' });
          nextY.onclick = () => { this.statsYear += 1; this.render(); };

          const wall = yrCard.createDiv('mr-year-wall');
          MONTHS.forEach((mLbl, mi) => {
            const row = wall.createDiv('mr-year-row');
            const lbl = row.createDiv('mr-year-lbl');
            lbl.innerHTML = `<div>${mLbl}</div><div style="font-size:10px;opacity:0.7;">${yr}</div>`;
            const covs = row.createDiv('mr-year-covers');
            const list = monthBooks[mi];
            if (!list.length) {
              covs.createSpan({ cls: 'mr-dim', text: '—' });
            } else {
              list.forEach(be => {
                const cleanT = (be.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || be.title;
                const box = covs.createDiv('mr-year-cov');
                box.style.background = this.spineColor(be.title);
                box.title = cleanT;
                box.createSpan({ text: cleanT.slice(0, 6) });
                box.onclick = () => this.openBookSheet(root, be);
                this.extractCover(be).then(url => {
                  if (!url || !box.isConnected) return;
                  box.empty(); box.style.padding = '0';
                  const im = box.createEl('img', { attr: { src: url, alt: cleanT } });
                  im.className = 'mr-book-cover-img';
                });
              });
            }
          });

          const expBtn = yrCard.createEl('button', { cls: 'mr-btn on', text: `📸 生成 ${yr} 阅读记录图` });
          expBtn.style.cssText = 'width:100%;margin-top:14px;padding:10px;';
          expBtn.onclick = () => this.exportYearPoster(root, yr, monthBooks, yearSeen.size, yearTotalSec);
        } else {
          const [yr, mo] = this.statsMonth.split('-').map(Number);
          const calCard = wrap.createDiv('mr-stat-card');
          const calHd = calCard.createDiv('mr-cal-hd');
          const prevM = calHd.createEl('button', { cls: 'mr-btn', text: '‹' });
          prevM.onclick = () => {
            const d = new Date(yr, mo - 2, 1);
            this.statsMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            this.render();
          };
          calHd.createSpan({ cls: 'mr-sec-title', text: `${yr} 年 ${mo} 月` });
          const hdRight = calHd.createDiv();
          hdRight.style.cssText = 'display:flex;align-items:center;gap:6px;';
          const modeBtn = hdRight.createEl('button', { cls: 'mr-btn', text: this.statsMonthMode === 'cover' ? '📊 甘特视图' : '🖼 封面视图' });
          modeBtn.onclick = () => { this.statsMonthMode = this.statsMonthMode === 'cover' ? 'gantt' : 'cover'; this.render(); };
          const nextM = hdRight.createEl('button', { cls: 'mr-btn', text: '›' });
          nextM.onclick = () => {
            const d = new Date(yr, mo, 1);
            this.statsMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            this.render();
          };

          const wkRow = calCard.createDiv('mr-cal-grid mr-cal-wk');
          ['一', '二', '三', '四', '五', '六', '日'].forEach(w => wkRow.createDiv({ cls: 'mr-dim', text: w }));
          const firstDay = (new Date(yr, mo - 1, 1).getDay() + 6) % 7;
          const daysInMonth = new Date(yr, mo, 0).getDate();
          if (!this.statsSelectedDay) this.statsSelectedDay = todayKey();

          if (this.statsMonthMode === 'cover') {
            const grid = calCard.createDiv('mr-cal-grid');
            for (let i = 0; i < firstDay; i++) grid.createDiv('mr-cal-cell empty');
            for (let d = 1; d <= daysInMonth; d++) {
              const dk = `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
              const rec = daily[dk];
              const sec = rec ? (rec.sec || 0) : 0;
              const cell = grid.createDiv('mr-cal-cell' + (dk === todayKey() ? ' today' : '') + (dk === this.statsSelectedDay ? ' sel' : ''));
              cell.style.cursor = 'pointer';
              cell.onclick = () => { this.statsSelectedDay = dk; this.render(); };
              cell.createDiv({ cls: 'mr-cal-num', text: String(d) });
              const bp = rec?.bookPath || (dayBooks[dk] ? [...dayBooks[dk]][0] : null);
              if (bp) {
                const be = this.bookEntries.find(e => e.vaultPath === bp) || heroEntry;
                if (be) {
                  const badge = cell.createDiv('mr-cal-cov');
                  badge.style.background = this.spineColor(be.title);
                  badge.title = `${be.title} · ${fmtTime(sec)}`;
                  this.extractCover(be).then(url => {
                    if (!url || !badge.isConnected) return;
                    badge.empty();
                    const im = badge.createEl('img', { attr: { src: url, alt: be.title } });
                    im.className = 'mr-book-cover-img';
                  });
                }
              }
            }
          } else {
            const ganttWrap = calCard.createDiv('mr-gantt-wrap');
            const totalSlots = firstDay + daysInMonth;
            const numWeeks = Math.ceil(totalSlots / 7);
            for (let w = 0; w < numWeeks; w++) {
              const wkBox = ganttWrap.createDiv('mr-gantt-wk');
              const numRow = wkBox.createDiv('mr-gantt-nums');
              const slotDks = [];
              for (let c = 0; c < 7; c++) {
                const dayNum = w * 7 + c - firstDay + 1;
                if (dayNum < 1 || dayNum > daysInMonth) {
                  numRow.createDiv('mr-gantt-num');
                  slotDks.push(null);
                } else {
                  const dk = `${yr}-${String(mo).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                  slotDks.push(dk);
                  const nb = numRow.createDiv({ cls: 'mr-gantt-num' + (dk === todayKey() ? ' today' : '') + (dk === this.statsSelectedDay ? ' sel' : ''), text: String(dayNum) });
                  nb.onclick = () => { this.statsSelectedDay = dk; this.render(); };
                }
              }
              const wkBooks = new Set();
              slotDks.forEach(dk => { if (dk && dayBooks[dk]) dayBooks[dk].forEach(bp => wkBooks.add(bp)); });
              if (wkBooks.size) {
                const barsGrid = wkBox.createDiv('mr-gantt-bars');
                wkBooks.forEach(bp => {
                  const be = this.bookEntries.find(e => e.vaultPath === bp);
                  const cleanT = be ? ((be.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || be.title) : bp;
                  let runStart = -1;
                  for (let c = 0; c <= 7; c++) {
                    const has = c < 7 && slotDks[c] && dayBooks[slotDks[c]]?.has(bp);
                    if (has && runStart === -1) runStart = c;
                    if (!has && runStart !== -1) {
                      const bar = barsGrid.createDiv({ cls: 'mr-gantt-bar', text: cleanT });
                      bar.style.gridColumn = `${runStart + 1} / ${c + 1}`;
                      bar.style.background = this.spineColor(be ? be.title : bp);
                      bar.title = cleanT;
                      const targetDk = slotDks[runStart];
                      bar.onclick = () => {
                        if (targetDk) { this.statsSelectedDay = targetDk; this.render(); }
                      };
                      runStart = -1;
                    }
                  }
                });
              }
            }
          }

          // 本月小结
          const mPfx = `${yr}-${String(mo).padStart(2, '0')}-`;
          const prevD = new Date(yr, mo - 2, 1);
          const pmPfx = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}-`;
          let mDays = 0, mSec = 0, pmSec = 0, mAnnCount = 0;
          const mBookSet = new Set();
          Object.entries(daily).forEach(([dk, rec]) => {
            if (dk.startsWith(mPfx)) { if ((rec.sec || 0) > 0 || rec.bookPath) mDays++; mSec += (rec.sec || 0); }
            if (dk.startsWith(pmPfx)) pmSec += (rec.sec || 0);
          });
          Object.entries(dayBooks).forEach(([dk, set]) => { if (dk.startsWith(mPfx)) set.forEach(bp => mBookSet.add(bp)); });
          this.bookEntries.forEach(be => {
            (this.bookState(be.vaultPath).annotations || []).forEach(a => { if (a.ts && fmtDate(a.ts).startsWith(mPfx)) mAnnCount++; });
          });
          const diffSec = mSec - pmSec;
          const diffTxt = pmSec ? (diffSec >= 0 ? `较上月 +${fmtTime(diffSec)}` : `较上月 -${fmtTime(-diffSec)}`) : '本月累计';
          const sumBox = calCard.createDiv('mr-month-summary');
          [
            ['本月阅读天数', `${mDays} 天`],
            ['累计阅读时长', `${fmtTime(mSec)} (${diffTxt})`],
            ['涉猎书目', `${mBookSet.size} 本`],
            ['新增划线批注', `${mAnnCount} 条`],
          ].forEach(([k, v]) => {
            const it = sumBox.createDiv('mr-ms-item');
            it.createDiv({ cls: 'mr-dim', text: k });
            it.createDiv({ cls: 'mr-ms-val', text: v });
          });

          const selDay = this.statsSelectedDay;
          const daySlice = wrap.createDiv('mr-stat-card');
          const selRec = daily[selDay];
          const dayHead = daySlice.createDiv();
          dayHead.style.cssText = 'display:flex;align-items:baseline;justify-content:space-between;margin-bottom:10px;';
          dayHead.createSpan({ cls: 'mr-sec-title', text: `📅 ${selDay} 阅读切片` });
          if (selRec && selRec.sec) dayHead.createSpan({ cls: 'mr-dim', text: `共阅读 ${fmtTime(selRec.sec)}` });
          if (selRec && Array.isArray(selRec.timeline) && selRec.timeline.length) {
            const tlRow = daySlice.createDiv('mr-tl-row');
            selRec.timeline.forEach(seg => tlRow.createSpan({ cls: 'mr-tl-pill', text: `⏱ ${seg}` }));
          }

          const dayAnns = [];
          this.bookEntries.forEach(be => {
            const bst = this.bookState(be.vaultPath);
            (bst.annotations || []).forEach(a => {
              const aDate = a.ts ? fmtDate(a.ts) : '';
              const mDates = (a.messages || []).map(m => (m.ts ? fmtDate(m.ts) : ''));
              if (aDate === selDay || mDates.includes(selDay)) {
                const msgs = (a.messages || []).map(m => (m.author && m.author !== 'me' ? `↳ ${m.text}` : m.text)).filter(Boolean);
                dayAnns.push({ entry: be, ann: a, msgs, ts: a.ts || 0 });
              }
            });
          });
          dayAnns.sort((a, b) => b.ts - a.ts);

          if (!dayAnns.length && !(selRec && selRec.bookPath)) {
            daySlice.createDiv({ cls: 'mr-dim', text: '这一天暂无阅读与批注记录。' });
          } else {
            if (selRec && selRec.bookPath && !dayAnns.length) {
              const be = this.bookEntries.find(e => e.vaultPath === selRec.bookPath);
              if (be) daySlice.createDiv({ cls: 'mr-dim', text: `读过《${be.title}》，暂无划线批注。` });
            }
            dayAnns.forEach(item => {
              const card = daySlice.createDiv('mr-recent-ann');
              const cleanB = (item.entry.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || item.entry.title;
              const metaRow = card.createDiv();
              metaRow.style.cssText = 'display:flex;align-items:center;gap:6px;';
              const dot = metaRow.createSpan();
              dot.style.cssText = `width:8px;height:8px;border-radius:999px;background:${annCommentColor(item.ann)};display:inline-block;`;
              metaRow.createSpan({ cls: 'mr-dim', text: `《${cleanB}》 · 第 ${(item.ann.chapterIdx || 0) + 1} 章` });
              if (item.ann.quote) card.createDiv({ cls: 'mr-ra-q', text: `“${item.ann.quote}”` });
              item.msgs.forEach(mt => card.createDiv({ cls: 'mr-ra-n', text: mt }));
              card.onclick = () => {
                const st = this.bookState(item.entry.vaultPath);
                st.chapterIdx = item.ann.chapterIdx || 0;
                this.storyMode = item.ann.mode === 'story';
                this.openBook(item.entry);
              };
            });
          }
        }
      } else {
        // 'shelf' tab: show all currently-reading books (exclude finished books)
        const isBookDone = (st) => !!(st.finished || st.finishedDate || (st.totalChapters > 0 && (st.chapterIdx || 0) + 1 >= st.totalChapters));
        const readingBooks = this.bookEntries.filter(e => {
          const st = this.bookState(e.vaultPath);
          if (isBookDone(st)) return false;
          return e.vaultPath === this.data.lastActivePath
            || (st.readTotalSec || 0) > 0
            || (st.readTodaySec || 0) > 0
            || (st.chapterIdx || 0) > 0
            || (st.lastReadAt || 0) > 0;
        }).sort((a, b) => {
          if (a.vaultPath === this.data.lastActivePath) return -1;
          if (b.vaultPath === this.data.lastActivePath) return 1;
          const sa = this.bookState(a.vaultPath), sb = this.bookState(b.vaultPath);
          return ((sb.lastReadAt || 0) - (sa.lastReadAt || 0)) || ((sb.readTotalSec || 0) - (sa.readTotalSec || 0));
        });
        if (!readingBooks.length && heroEntry && !isBookDone(this.bookState(heroEntry.vaultPath))) {
          readingBooks.push(heroEntry);
        }
        if (readingBooks.length) {
          const heroGrid = wrap.createDiv();
          heroGrid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px;margin-bottom:14px;';
          readingBooks.forEach(entry => {
            const hst = this.bookState(entry.vaultPath);
            const curC = (hst.chapterIdx || 0) + 1, totC = hst.totalChapters || 0;
            const pct = totC ? Math.min(100, Math.round((curC / totC) * 100)) : 0;
            const bTodaySec = hst.readTodayDate === todayKey() ? (hst.readTodaySec || 0) : 0;
            const bTotalSec = hst.readTotalSec || 0;
            const hero = heroGrid.createDiv('mr-hero');
            hero.style.marginBottom = '0';
            const cov = hero.createDiv('mr-hero-cov');
            cov.style.background = this.spineColor(entry.title);
            cov.createDiv({ cls: 'mr-hero-cov-t', text: entry.title.slice(0, 10) });
            this.extractCover(entry).then(url => {
              if (!url || !cov.isConnected) return;
              cov.empty(); cov.style.padding = '0';
              const img = cov.createEl('img', { attr: { src: url, alt: entry.title } });
              img.className = 'mr-book-cover-img';
            });
            const hInfo = hero.createDiv('mr-hero-info');
            hInfo.createDiv({ cls: 'mr-hero-title', text: entry.title });
            hInfo.createDiv({ cls: 'mr-dim', text: `今日 ${fmtTime(bTodaySec)} · 累计 ${fmtTime(bTotalSec)}` });
            const progRow = hInfo.createDiv('mr-prog-row');
            const bar = progRow.createDiv('mr-prog-bar');
            const fill = bar.createDiv('mr-prog-fill');
            fill.style.width = `${pct}%`;
            progRow.createSpan({ cls: 'mr-dim', text: `${pct}%` });
            hero.onclick = () => this.openBookSheet(root, entry);
          });
        }

        this.renderDailyQuoteCard(wrap);

        const secHead = wrap.createDiv('mr-sec-head');
        secHead.createSpan({ cls: 'mr-sec-title', text: '全部藏书' });
        secHead.createSpan({ cls: 'mr-dim', text: `${this.bookEntries.length} 本` });
        const vSw = secHead.createDiv('mr-seg-tabs');
        vSw.style.marginLeft = 'auto';
        vSw.style.marginBottom = '0';
        [['covers', '⊞ 封面'], ['spines', '📕 书脊']].forEach(([vid, vlbl]) => {
          const vb = vSw.createEl('button', { cls: 'mr-seg-tab' + (this.shelfView === vid ? ' on' : ''), text: vlbl });
          vb.onclick = () => { this.shelfView = vid; this.selectedSpinePath = null; this.render(); };
        });

        const ctrlRow = wrap.createDiv();
        ctrlRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px;';
        const tabs = ctrlRow.createDiv('mr-seg-tabs');
        tabs.style.marginBottom = '0';
        [
          { id: 'all', label: '全部' },
          { id: 'story', label: '剧场版' },
          { id: 'ann', label: '有批注' },
          { id: 'done', label: '已读完' },
        ].forEach(t => {
          const b = tabs.createEl('button', { cls: 'mr-seg-tab' + (this.shelfFilter === t.id ? ' on' : ''), text: t.label });
          b.onclick = () => { this.shelfFilter = t.id; this.render(); };
        });
        const sInp = ctrlRow.createEl('input', { cls: 'mr-shelf-search', attr: { type: 'search', placeholder: '搜书名…', value: this.shelfSearch || '' } });
        let sComposing = false;
        const commitShelfSearch = () => {
          this.shelfSearch = sInp.value;
          const pos = sInp.selectionStart ?? sInp.value.length;
          this.render();
          const s2 = document.querySelector('.mr-shelf-search');
          if (s2) {
            s2.focus();
            try { s2.setSelectionRange(pos, pos); } catch (_) {}
          }
        };
        sInp.addEventListener('compositionstart', () => { sComposing = true; });
        sInp.addEventListener('compositionend', () => { sComposing = false; commitShelfSearch(); });
        sInp.oninput = (ev) => {
          if (sComposing || (ev && ev.isComposing)) return;
          commitShelfSearch();
        };

        const qStr = (this.shelfSearch || '').trim().toLowerCase();
        const list = this.bookEntries.filter(e => {
          if (qStr && !(e.title || '').toLowerCase().includes(qStr)) return false;
          if (this.shelfFilter === 'story') return !!e.storyPath;
          if (this.shelfFilter === 'ann') return ((this.bookState(e.vaultPath).annotations || []).length > 0);
          if (this.shelfFilter === 'done') {
            const st = this.bookState(e.vaultPath);
            return (st.totalChapters > 0 && (st.chapterIdx || 0) + 1 >= st.totalChapters);
          }
          return true;
        });

        const shelfBox = wrap.createDiv('mr-spine-shelf');
        if (!list.length) {
          shelfBox.createDiv({ cls: 'mr-dim', text: '该分类下暂无书籍。' });
        } else if (this.shelfView === 'spines') {
          const availW = Math.min(1280, Math.max(300, (wrap.clientWidth || window.innerWidth) - 28));
          const rows = [];
          let curRow = [], curW = 0, hasFlatInRow = false;
          list.forEach((entry, gi) => {
            const st = this.bookState(entry.vaultPath);
            const totC = st.totalChapters || 0;
            const pct = totC ? Math.round((((st.chapterIdx || 0) + 1) / totC) * 100) : 0;
            const isFlat = (pct >= 100 || !!st.finishedDate) && list.length > 2;
            const thick = totC >= 80 ? 54 : totC >= 30 ? 46 : totC >= 12 ? 38 : (32 + ((gi * 5) % 10));
            const needW = isFlat ? (hasFlatInRow ? 0 : 148) : (thick + 4);
            if (curRow.length && curW + needW > availW) {
              rows.push(curRow);
              curRow = []; curW = 0; hasFlatInRow = false;
            }
            curRow.push({ entry, isFlat, thick });
            curW += isFlat ? (hasFlatInRow ? 0 : 148) : (thick + 4);
            if (isFlat) hasFlatInRow = true;
          });
          if (curRow.length) rows.push(curRow);
          rows.forEach(chunk => {
            const row = shelfBox.createDiv('mr-spine-row mr-spines-mode');
            const standing = [];
            const stacked = [];
            chunk.forEach(it => {
              if (it.isFlat) stacked.push(it.entry);
              else standing.push(it.entry);
            });
            const renderSpineItem = (parent, entry, idx, isFlat) => {
              const st = this.bookState(entry.vaultPath);
              const totC = st.totalChapters || 0;
              const cleanTitle = (entry.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || entry.title;
              const isSel = this.selectedSpinePath === entry.vaultPath;
              const isCur = entry.vaultPath === this.data.lastActivePath;
              const cls = 'mr-real-spine' + (isFlat ? ' is-flat' : '') + (isCur && !isFlat ? ' is-leaning' : '') + (isSel ? ' is-pulled' : '');
              const sp = parent.createDiv(cls);
              sp.title = entry.title;
              sp.style.backgroundColor = this.spineColor(entry.title);
              const thick = totC >= 80 ? 54 : totC >= 30 ? 46 : totC >= 12 ? 38 : (32 + ((idx * 5) % 10));
              if (isFlat) {
                sp.style.width = `${138 + ((idx * 9) % 24)}px`;
                sp.style.height = `${Math.max(28, Math.round(thick * 0.72))}px`;
              } else {
                sp.style.width = `${thick}px`;
                sp.style.height = `${152 + ((idx * 7) % 22)}px`;
              }
              const tEl = sp.createDiv({ cls: 'mr-real-spine-t', text: cleanTitle });
              tEl.style.fontFamily = `'KingHwaOldSong-GJ', "Songti SC", serif`;
              this.extractCover(entry).then(async url => {
                if (!url || !sp.isConnected) return;
                const theme = await this.sampleCoverTheme(url);
                if (!theme || !sp.isConnected) return;
                sp.style.backgroundColor = theme.bg;
                sp.style.color = theme.fg;
              });
              sp.onclick = () => {
                if (isSel) this.openBookSheet(root, entry);
                else { this.selectedSpinePath = entry.vaultPath; this.render(); }
              };
            };
            standing.forEach((entry, idx) => renderSpineItem(row, entry, idx, false));
            if (stacked.length) {
              const stackBox = row.createDiv('mr-spine-stack');
              stacked.forEach((entry, idx) => renderSpineItem(stackBox, entry, idx, true));
            }
            shelfBox.createDiv('mr-shelf-ledge');
          });
          if (this.selectedSpinePath) {
            const selEntry = list.find(e => e.vaultPath === this.selectedSpinePath);
            if (selEntry) {
              const pop = wrap.createDiv('mr-spine-pop');
              const pcov = pop.createDiv('mr-bs-cov');
              pcov.style.cssText = `width:44px;height:60px;background:${this.spineColor(selEntry.title)};`;
              pcov.createDiv({ cls: 'mr-bs-cov-t', text: selEntry.title.slice(0, 6) });
              this.extractCover(selEntry).then(url => {
                if (!url || !pcov.isConnected) return;
                pcov.empty(); pcov.style.padding = '0';
                const im = pcov.createEl('img', { attr: { src: url, alt: selEntry.title } });
                im.className = 'mr-book-cover-img';
              });
              const pInfo = pop.createDiv();
              pInfo.style.cssText = 'flex:1;min-width:0;';
              pInfo.createDiv({ cls: 'mr-hero-title', text: selEntry.title });
              const st = this.bookState(selEntry.vaultPath);
              const pct = st.totalChapters ? Math.round((((st.chapterIdx || 0) + 1) / st.totalChapters) * 100) : 0;
              pInfo.createDiv({ cls: 'mr-dim', text: `已读 ${pct}%` });
              const goB = pop.createEl('button', { cls: 'mr-btn on', text: '开始阅读' });
              goB.onclick = () => { this.storyMode = false; this.openBook(selEntry); };
              const moreB = pop.createEl('button', { cls: 'mr-btn', text: '详情' });
              moreB.onclick = () => this.openBookSheet(root, selEntry);
              const xB = pop.createEl('button', { cls: 'mr-sheet-x', text: '✕' });
              xB.onclick = () => { this.selectedSpinePath = null; this.render(); };
            }
          }
        } else {
          const shelfW = Math.max(300, (wrap.clientWidth || window.innerWidth || 390) - 24);
          const perRow = Math.max(4, Math.min(8, Math.floor((shelfW + 10) / 92)));
          for (let r = 0; r < list.length; r += perRow) {
            const row = shelfBox.createDiv('mr-spine-row mr-covers-grid');
            row.style.setProperty('--mr-cols', String(perRow));
            list.slice(r, r + perRow).forEach((entry) => {
              const st = this.bookState(entry.vaultPath);
              const isCur = entry.vaultPath === this.data.lastActivePath;
              const cleanTitle = (entry.title || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim() || entry.title;
              const sp = row.createDiv('mr-spine' + (isCur ? ' is-cur' : ''));
              sp.title = entry.title;
              sp.style.background = this.spineColor(entry.title);
              if (isCur) sp.createDiv('mr-spine-ribbon');
              const face = sp.createDiv('mr-book-face');
              face.createDiv({ cls: 'mr-spine-title', text: cleanTitle });
              const curC = (st.chapterIdx || 0) + 1, totC = st.totalChapters || 0;
              const pct = totC ? Math.round((curC / totC) * 100) : 0;
              sp.createDiv({ cls: 'mr-spine-sub', text: `${pct}%` });
              const hasBookReview = !!(st.review && st.review.trim());
              if (hasBookReview) {
                let h = 2166136261;
                const key = entry.vaultPath || entry.title || '';
                for (let ci = 0; ci < key.length; ci++) { h ^= key.charCodeAt(ci); h = Math.imul(h, 16777619); }
                const u = Math.abs(h);
                const palettes = [
                  'linear-gradient(165deg, #FFF4A3 0%, #F8E16C 100%)',
                  'linear-gradient(165deg, #DDF5DB 0%, #BFE7BC 100%)',
                  'linear-gradient(165deg, #FFDCE5 0%, #F7C0CE 100%)',
                  'linear-gradient(165deg, #D8EEFF 0%, #B7DBFA 100%)',
                  'linear-gradient(165deg, #FFE7C7 0%, #F7CF9E 100%)',
                ];
                const sz = 44 + (u % 8);
                const topPct = 14 + ((u >> 3) % 34);
                const leftPct = 12 + ((u >> 7) % 36);
                const ang = ((u % 2 === 0 ? 1 : -1) * (4 + ((u >> 5) % 9)));
                const pi = sp.createDiv('mr-cover-postit');
                pi.style.cssText = `width:${sz}px;height:${sz - 2}px;top:${topPct}%;left:${leftPct}%;transform:rotate(${ang}deg);background:${palettes[u % palettes.length]};`;
                const pool = '风吹纸页心事微澜旧梦难寻人间烟火山海可平月落星沉念念不忘书声静好光阴似水草木知秋';
                const linesCnt = 4 + (u % 2);
                for (let li = 0; li < linesCnt; li++) {
                  const len = 3 + ((u >> (li * 3 + 1)) % 5);
                  const start = (u + li * 11) % (pool.length - 8);
                  const ln = pi.createDiv({ cls: 'mr-postit-txt', text: pool.slice(start, start + len) });
                  ln.style.paddingLeft = `${((u >> (li * 2)) % 4)}px`;
                }
              }
              this.extractCover(entry).then(url => {
                if (!url || !sp.isConnected) return;
                sp.classList.add('has-cover');
                face.empty();
                const img = face.createEl('img', { attr: { src: url, alt: cleanTitle } });
                img.className = 'mr-book-cover-img';
              });
              sp.onclick = () => this.openBookSheet(root, entry);
            });
            shelfBox.createDiv('mr-shelf-ledge');
          }
        }

        const arcs = this.data.webArchives || [];
        if (arcs.length) {
          const aHead = wrap.createDiv('mr-sec-head');
          aHead.style.marginTop = '18px';
          aHead.createSpan({ cls: 'mr-sec-title', text: '🗂 批注归档' });
          aHead.createSpan({ cls: 'mr-dim', text: `${arcs.length} 份` });
          arcs.forEach((arc, ai) => {
            const row = wrap.createDiv('mr-ann-row');
            row.style.background = 'var(--background-secondary)';
            row.style.borderRadius = '10px';
            row.style.padding = '8px 12px';
            row.style.marginBottom = '6px';
            row.style.borderBottom = 'none';
            const link = row.createEl('button', { cls: 'mr-ann-link', text: `📖 《${arc.title}》 · ${arc.chapSummary} · ${arc.createdAt || ''}` });
            link.onclick = () => { this.activeArchive = arc; this.render(); };
            const del = row.createEl('button', { cls: 'mr-btn', text: '🗑' });
            del.onclick = async () => { arcs.splice(ai, 1); await this.saveAll(true); this.render(); };
          });
        }
      }

      // Global bottom tab dock (3 major channels: 读书 | 韩语 | 文档)
      const dock = root.createDiv('mr-glass-dock');
      const DOCK_SVG = {
        read: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
        kr: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
        docs: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
      };
      [
        { id: 'read', svg: DOCK_SVG.read, label: '读书', active: true, fn: () => {} },
        { id: 'kr', svg: DOCK_SVG.kr, label: '韩语', active: false, fn: () => { location.href = './korean/'; } },
        { id: 'docs', svg: DOCK_SVG.docs, label: '文档', active: false, fn: () => { location.href = './docs/'; } },
      ].forEach(t => {
        const b = dock.createEl('button', { cls: 'mr-dock-tab' + (t.active ? ' on' : '') });
        const ic = b.createDiv('mr-dock-ic');
        ic.innerHTML = t.svg;
        b.createDiv({ cls: 'mr-dock-lb', text: t.label });
        b.onclick = t.fn;
      });
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    const app = new App(document.getElementById('app'));
    app.boot();
    let foldT = null;
    window.addEventListener('resize', () => {
      clearTimeout(foldT);
      foldT = setTimeout(() => {
        if (app.activeBook && app.isMobileFitActive() !== app._lastPhoneFlow) {
          app.render();
        }
      }, 150);
    });
  });
})();
