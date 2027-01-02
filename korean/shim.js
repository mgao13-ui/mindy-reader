(() => {
  const OWNER = 'mgao13-ui';
  const DATA_REPO = 'mindy-reader-app';
  const DATA_PATH = 'data/duolingo-data.json';

  // DOM helpers matching Obsidian API
  if (!Element.prototype.empty) {
    Element.prototype.empty = function () { this.innerHTML = ''; return this; };
  }
  if (!Element.prototype.addClass) {
    Element.prototype.addClass = function (...cls) { cls.forEach(c => c && String(c).split(/\s+/).filter(Boolean).forEach(x => this.classList.add(x))); return this; };
  }
  if (!Element.prototype.removeClass) {
    Element.prototype.removeClass = function (...cls) { cls.forEach(c => c && String(c).split(/\s+/).filter(Boolean).forEach(x => this.classList.remove(x))); return this; };
  }
  if (!Element.prototype.toggleClass) {
    Element.prototype.toggleClass = function (c, v) { this.classList.toggle(c, !!v); return this; };
  }
  if (!Element.prototype.setText) {
    Element.prototype.setText = function (t) { this.textContent = t; return this; };
  }
  if (!Element.prototype.setAttr) {
    Element.prototype.setAttr = function (k, v) { this.setAttribute(k, v); return this; };
  }
  if (!Element.prototype.createEl) {
    Element.prototype.createEl = function (tag, opts) {
      const el = document.createElement(tag);
      if (typeof opts === 'string') el.className = opts;
      else if (opts && typeof opts === 'object') {
        if (opts.cls) el.className = opts.cls;
        if (opts.text !== undefined) el.textContent = opts.text;
        if (opts.type) el.type = opts.type;
        if (opts.value !== undefined) el.value = opts.value;
        if (opts.placeholder) el.placeholder = opts.placeholder;
        if (opts.attr) Object.entries(opts.attr).forEach(([k, v]) => el.setAttribute(k, v));
      }
      this.appendChild(el);
      return el;
    };
  }
  if (!Element.prototype.createDiv) {
    Element.prototype.createDiv = function (opts) { return this.createEl('div', opts); };
  }
  if (!Element.prototype.createSpan) {
    Element.prototype.createSpan = function (opts) { return this.createEl('span', opts); };
  }

  function Notice(msg, ms = 2600) {
    const old = document.querySelector('.mdl-toast');
    if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'mdl-toast';
    d.textContent = msg;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), ms);
  }

  // IndexedDB cache for library.json & font
  const idb = {
    dbp: null,
    open() {
      if (this.dbp) return this.dbp;
      this.dbp = new Promise((res, rej) => {
        const req = indexedDB.open('mindy_korean_cache', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('files');
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
      return this.dbp;
    },
    async get(k) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const tx = db.transaction('files', 'readonly').objectStore('files').get(k);
        tx.onsuccess = () => res(tx.result || null);
        tx.onerror = () => rej(tx.error);
      });
    },
    async set(k, v) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const tx = db.transaction('files', 'readwrite').objectStore('files').put(v, k);
        tx.onsuccess = () => res();
        tx.onerror = () => rej(tx.error);
      });
    }
  };

  const gh = {
    token() { return localStorage.getItem('mr_gh_token') || ''; },
    setToken(t) { localStorage.setItem('mr_gh_token', (t || '').trim()); },
    geminiKey() { return localStorage.getItem('mr_gemini_key') || ''; },
    setGeminiKey(k) { localStorage.setItem('mr_gemini_key', (k || '').trim()); },
    async api(path, opts = {}) {
      const headers = Object.assign({
        Authorization: `Bearer ${this.token()}`,
        Accept: 'application/vnd.github+json',
      }, opts.headers || {});
      return fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/${path}`, Object.assign({}, opts, { headers }));
    },
    async fetchRaw(repoPath, useCache = true) {
      if (useCache) {
        const hit = await idb.get(repoPath);
        if (hit) return hit;
      }
      const enc = repoPath.split('/').map(encodeURIComponent).join('/');
      const res = await this.api(`contents/${enc}`, { headers: { Accept: 'application/vnd.github.raw+json' } });
      if (!res.ok) throw new Error(`GitHub ${res.status}`);
      const buf = await res.arrayBuffer();
      if (useCache) await idb.set(repoPath, buf);
      return buf;
    },
    async loadJson(repoPath) {
      const res = await this.api(`contents/${repoPath}?t=${Date.now()}`);
      if (res.status === 404) return { sha: null, data: null };
      if (!res.ok) throw new Error(`读取失败 (${res.status})`);
      const j = await res.json();
      const b64 = (j.content || '').replace(/\n/g, '');
      const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      return { sha: j.sha, data: JSON.parse(new TextDecoder('utf-8').decode(bin)) };
    },
    async saveJson(repoPath, data, sha) {
      const bytes = new TextEncoder().encode(JSON.stringify(data, null, 2));
      let bin = '';
      for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const body = { message: `sync ${repoPath} ${new Date().toISOString()}`, content: btoa(bin) };
      if (sha) body.sha = sha;
      const res = await this.api(`contents/${repoPath}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const e = new Error(`保存失败 (${res.status})`);
        e.status = res.status;
        throw e;
      }
      const j = await res.json();
      return j.content?.sha || null;
    },
    async saveBinary(repoPath, buf) {
      if (!this.token()) return null;
      const bytes = new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer || buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      let sha = null;
      try {
        const cur = await this.api(`contents/${repoPath}`);
        if (cur.ok) { const cj = await cur.json(); sha = cj.sha || null; }
      } catch (e) {}
      const body = { message: `sync ${repoPath} ${new Date().toISOString()}`, content: btoa(bin) };
      if (sha) body.sha = sha;
      const res = await this.api(`contents/${repoPath}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`上传失败 (${res.status})`);
      const j = await res.json();
      return j.content?.sha || null;
    }
  };

  let remoteSha = null;
  let syncing = false;

  const MarkdownRenderer = {
    async render(_app, md, el) {
      const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
      const lines = String(md || '').split(/\r?\n/);
      const out = [];
      let i = 0;
      while (i < lines.length) {
        const ln = lines[i];
        if (/^\s*\|.*\|\s*$/.test(ln) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
          const splitCells = r => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => inline(c.trim()));
          const ths = splitCells(ln);
          i += 2;
          const rows = [];
          while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
            rows.push(splitCells(lines[i]));
            i++;
          }
          out.push('<table><thead><tr>' + ths.map(c => `<th>${c}</th>`).join('') + '</tr></thead><tbody>'
            + rows.map(r => '<tr>' + r.map(c => `<td>${c}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
          continue;
        }
        if (/^#{1,5}\s+/.test(ln)) {
          const m = ln.match(/^(#{1,5})\s+(.*)$/);
          const lvl = m[1].length;
          out.push(`<h${lvl}>${inline(m[2])}</h${lvl}>`);
        } else if (/^\s*[-*]\s+/.test(ln)) {
          const items = [];
          while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
            items.push(`<li>${inline(lines[i].replace(/^\s*[-*]\s+/, ''))}</li>`);
            i++;
          }
          out.push('<ul>' + items.join('') + '</ul>');
          continue;
        } else if (/^>\s?/.test(ln)) {
          out.push(`<blockquote>${inline(ln.replace(/^>\s?/, ''))}</blockquote>`);
        } else if (/^---+$/.test(ln.trim())) {
          out.push('<hr/>');
        } else if (ln.trim()) {
          out.push(`<p>${inline(ln)}</p>`);
        }
        i++;
      }
      el.innerHTML = out.join('');
    }
  };

  async function requestUrl({ url, method = 'GET' }) {
    const res = await fetch(url, { method });
    const arrayBuffer = await res.arrayBuffer();
    return { status: res.status, arrayBuffer };
  }

  class ItemView {
    constructor(leaf) { this.leaf = leaf; this.app = app; this.contentEl = document.getElementById('kr-app'); }
    register() {}
  }
  class PluginSettingTab {
    constructor(app, plugin) { this.app = app; this.plugin = plugin; this.containerEl = document.createElement('div'); }
  }
  class Setting {
    constructor(el) { this.el = el; }
    setName() { return this; }
    setDesc() { return this; }
    addDropdown() { return this; }
    addText() { return this; }
    addToggle() { return this; }
  }
  class Plugin {
    constructor(app, manifest) { this.app = app; this.manifest = manifest; this._cleanups = []; }
    register(fn) { this._cleanups.push(fn); }
    addSettingTab() {}
    registerView(_type, factory) { window.__krViewFactory = factory; }
    addRibbonIcon() {}
    addCommand() {}
    async loadData() {
      const loc = localStorage.getItem('mdl_local_data');
      let local = loc ? JSON.parse(loc) : null;
      if (gh.token()) {
        try {
          const r = await gh.loadJson(DATA_PATH);
          remoteSha = r.sha;
          if (r.data) {
            local = r.data;
            localStorage.setItem('mdl_local_data', JSON.stringify(local));
          }
          if (!gh.geminiKey()) {
            const rr = await gh.loadJson('data/reader-data.json').catch(() => null);
            if (rr?.data?.settings?.geminiKey) gh.setGeminiKey(rr.data.settings.geminiKey);
          }
        } catch (e) {}
      }
      return local;
    }
    async saveData(data) {
      localStorage.setItem('mdl_local_data', JSON.stringify(data));
      if (!gh.token() || syncing) return;
      syncing = true;
      try {
        try {
          remoteSha = await gh.saveJson(DATA_PATH, data, remoteSha);
        } catch (e) {
          if (e.status === 409 || e.status === 422) {
            const r = await gh.loadJson(DATA_PATH);
            remoteSha = await gh.saveJson(DATA_PATH, data, r.sha);
          }
        }
      } catch (e) {
      } finally {
        syncing = false;
      }
    }
  }

  window.require = function (name) {
    if (name === 'obsidian') return { Plugin, ItemView, Notice, MarkdownRenderer, requestUrl, PluginSettingTab, Setting };
    return {};
  };
  window.module = { exports: null };

  const app = {
    vault: {
      adapter: {
        async exists(p) {
          if (p.includes('library.json') || p.includes('master.md')) return true;
          if (await idb.get(p)) return true;
          if (p.includes('recordings/')) {
            try {
              const name = p.split('/').pop();
              const buf = await gh.fetchRaw(`data/recordings/${name}`, false);
              if (buf && buf.byteLength > 0) { await idb.set(p, buf); return true; }
            } catch (e) {}
          }
          return false;
        },
        async read(p) {
          if (p.includes('library.json')) {
            const buf = await gh.fetchRaw('data/duolingo-library.json', true);
            return new TextDecoder('utf-8').decode(buf);
          }
          if (p.includes('master.md')) {
            const buf = await gh.fetchRaw('data/duolingo-master.md', true);
            return new TextDecoder('utf-8').decode(buf);
          }
          const buf = await idb.get(p);
          return buf ? new TextDecoder('utf-8').decode(buf) : '';
        },
        async readBinary(p) {
          if (p === 'Fonts/MindyMyHandwriting.ttf') {
            const hit = await idb.get('fonts/MindyHand-Full-large.ttf');
            if (hit) return hit;
            gh.fetchRaw('fonts/MindyHand-Full-large.ttf', true).then(async buf => {
              try {
                const ff = new FontFace('MDLHandMy', buf, { style: 'normal', weight: '400' });
                await ff.load();
                document.fonts.add(ff);
              } catch (e) {}
            }).catch(() => {});
            throw new Error('loading font in background');
          }
          const local = await idb.get(p);
          if (local) return local;
          if (p.includes('recordings/')) {
            const name = p.split('/').pop();
            const buf = await gh.fetchRaw(`data/recordings/${name}`, false);
            if (buf && buf.byteLength > 0) { await idb.set(p, buf); return buf; }
          }
          return null;
        },
        async writeBinary(p, buf) {
          await idb.set(p, buf);
          if (p.includes('recordings/') && gh.token()) {
            const name = p.split('/').pop();
            gh.saveBinary(`data/recordings/${name}`, buf).catch(() => {});
          }
        },
        async mkdir() {},
        getResourcePath(p) {
          if (p === 'Fonts/MindyMyHandwriting.ttf') return '';
          return '';
        }
      }
    },
    workspace: { getLeavesOfType() { return window.__krLeaf ? [window.__krLeaf] : []; } }
  };

  async function askGemini(prompt) {
    const key = gh.geminiKey();
    if (!key) { openKeyModal(); throw new Error('请先在 🔑 设置里填入 Gemini API Key'); }
    const chosen = localStorage.getItem('mr_gemini_model') || 'auto';
    let cached = [];
    try { cached = JSON.parse(localStorage.getItem('mr_gemini_models') || '[]'); } catch (_) {}
    const defaults = ['gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite'];
    const models = chosen !== 'auto' ? [chosen] : [...new Set([...cached, ...defaults])];
    let lastErr = '请求失败';
    for (const m of models) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }),
      });
      if (res.ok) {
        const j = await res.json();
        const txt = j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
        if (txt) return txt;
      } else {
        const e = await res.json().catch(() => ({}));
        lastErr = `${m}: ${e?.error?.message || ('HTTP ' + res.status)}`;
        if (res.status !== 503 && res.status !== 404 && chosen !== 'auto') throw new Error(lastErr);
      }
    }
    throw new Error(lastErr);
  }

  function openKeyModal() {
    const ov = document.body.createDiv('mdl-ov');
    const sh = ov.createDiv('mdl-sheet');
    sh.createDiv({ text: '🔑 韩语中心 · API 与同步设置' }).style.cssText = 'font-weight:700;font-size:16px;margin-bottom:12px;';
    sh.createDiv({ text: 'Gemini API Key（仅存本机，用于“🤖 AI 老师”答疑与批改）' }).style.cssText = 'font-size:12px;color:#786E62;margin:8px 0 6px;';
    const gInp = sh.createEl('input', { cls: 'mdl-inp', type: 'password', placeholder: '粘贴 Gemini API Key…', value: gh.geminiKey() });
    sh.createDiv({ text: 'Gemini 模型（可随时切换，或点刷新拉取你 Key 下的全部模型）' }).style.cssText = 'font-size:12px;color:#786E62;margin:12px 0 6px;';
    const mRow = sh.createDiv(); mRow.style.cssText = 'display:flex;gap:8px;align-items:center;';
    const mSel = mRow.createEl('select', { cls: 'mdl-inp' }); mSel.style.flex = '1';
    const fillModels = () => {
      mSel.innerHTML = '';
      let cached = [];
      try { cached = JSON.parse(localStorage.getItem('mr_gemini_models') || '[]'); } catch (_) {}
      const list = [...new Set(['auto', ...cached, 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'])];
      const curM = localStorage.getItem('mr_gemini_model') || 'auto';
      list.forEach(m => {
        const o = document.createElement('option');
        o.value = m; o.textContent = m === 'auto' ? '自动轮询' : m;
        if (m === curM) o.selected = true;
        mSel.appendChild(o);
      });
    };
    fillModels();
    const refBtn = mRow.createEl('button', { cls: 'mdl-pwa-btn', text: '🔄 拉取模型' });
    refBtn.onclick = async () => {
      const k = gInp.value.trim() || gh.geminiKey();
      if (!k) { Notice('请先填入 Gemini API Key'); return; }
      refBtn.disabled = true; refBtn.textContent = '拉取中…';
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(k)}`);
        const j = await r.json();
        const list = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => String(m.name || '').replace(/^models\//, '')).filter(Boolean);
        if (list.length) { localStorage.setItem('mr_gemini_models', JSON.stringify(list)); fillModels(); Notice(`已获取 ${list.length} 个可用模型`); }
        else Notice(j?.error?.message || '未获取到可用模型');
      } catch (e) { Notice('拉取失败：' + e.message); }
      finally { refBtn.disabled = false; refBtn.textContent = '🔄 拉取模型'; }
    };
    sh.createDiv({ text: 'GitHub Token（与读书共用，留空保持当前）' }).style.cssText = 'font-size:12px;color:#786E62;margin:12px 0 6px;';
    const tInp = sh.createEl('input', { cls: 'mdl-inp', type: 'password', placeholder: '如需更换可粘贴…' });
    const btn = sh.createEl('button', { cls: 'mdl-pwa-btn on', text: '保存' });
    btn.style.cssText = 'width:100%;margin-top:16px;padding:10px;font-size:14px;';
    btn.onclick = () => {
      gh.setGeminiKey(gInp.value);
      localStorage.setItem('mr_gemini_model', mSel.value || 'auto');
      if (tInp.value.trim()) gh.setToken(tInp.value);
      ov.remove(); Notice('已保存 ✓');
    };
    ov.onclick = e => { if (e.target === ov) ov.remove(); };
  }

  function openAiModal() {
    const ov = document.body.createDiv('mdl-ov');
    const sh = ov.createDiv('mdl-sheet');
    sh.createDiv({ text: '🤖 韩语 AI 老师（Gemini）' }).style.cssText = 'font-weight:700;font-size:16px;margin-bottom:10px;';
    const out = sh.createDiv();
    out.style.cssText = 'background:#fff;border:1px solid rgba(60,50,38,0.14);border-radius:12px;padding:10px;min-height:110px;max-height:42vh;overflow-y:auto;font-size:13.5px;line-height:1.6;white-space:pre-wrap;margin-bottom:10px;';
    out.textContent = '把你想问的韩语句子、单词变形、或你写的韩语造句贴在下面，我直接给你拆解或批改～';
    const ta = sh.createEl('textarea', { cls: 'mdl-inp', placeholder: '输入韩语句子 / 造句 / 语法问题…' });
    ta.rows = 3;
    const go = sh.createEl('button', { cls: 'mdl-pwa-btn on', text: '发送给 AI 老师' });
    go.style.cssText = 'width:100%;margin-top:10px;padding:10px;font-size:14px;';
    go.onclick = async () => {
      const q = ta.value.trim();
      if (!q) return;
      go.disabled = true; go.textContent = '思考中…';
      try {
        const ans = await askGemini(`你是 Mindy 的韩语老师（她正在学 Topik 初中级/多邻国第5阶段）。请简明直接地回答或批改下面的韩语问题/造句（标注词干/变形/自然表达）：\n\n${q}`);
        out.textContent = ans;
      } catch (e) {
        Notice(e.message);
      } finally {
        go.disabled = false; go.textContent = '发送给 AI 老师';
      }
    };
    ov.onclick = e => { if (e.target === ov) ov.remove(); };
  }

  window.__bootKoreanCenter = async function () {
    if (navigator.serviceWorker) {
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!reloaded) { reloaded = true; location.reload(); }
      });
    }
    document.getElementById('btn-to-reader').onclick = () => { location.href = '../'; };
    const jBtn = document.getElementById('btn-to-journal');
    if (jBtn) jBtn.onclick = () => { location.href = '../journal/'; };
    const themeBtn = document.getElementById('btn-kr-theme');
    const applyKrTheme = () => {
      const m = localStorage.getItem('mr_global_theme') || localStorage.getItem('mr_kr_theme') || 'auto';
      const isDark = m === 'dark' || (m === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.body.className = isDark ? 'theme-dark' : 'theme-light';
      document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
      document.documentElement.style.background = isDark ? '#141416' : '#FFFFFF';
      const mc = document.querySelector('meta[name="theme-color"]');
      if (mc) mc.setAttribute('content', isDark ? '#141416' : '#FFFFFF');
      const ak = localStorage.getItem('mr_global_accent') || 'ios-blue';
      const am = {
        'ios-blue': ['#007AFF', '#0A84FF'],
        'oneui-blue': ['#0381FE', '#3E9EFF'],
        'mint': ['#30B0C7', '#40CBE0'],
        'lavender': ['#5E5CE6', '#7D7AFF'],
        'pink': ['#E6678E', '#F08CAE'],
        'graphite': ['#636366', '#98989D'],
        'peach': ['#FF9F0A', '#FFD60A'],
        'brown': ['#636366', '#98989D'],
      };
      const ap = am[ak] || am['ios-blue'];
      const ac = isDark ? ap[1] : ap[0];
      document.documentElement.style.setProperty('--mr-accent', ac);
      document.documentElement.style.setProperty('--interactive-accent', ac);
      if (themeBtn) themeBtn.textContent = m === 'auto' ? '🖥️' : (m === 'dark' ? '🌙' : '☀️');
      if (window.__krLeaf?.view?.render) window.__krLeaf.view.render();
    };
    applyKrTheme();
    if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyKrTheme);
    if (themeBtn) themeBtn.onclick = () => {
      const cur = localStorage.getItem('mr_global_theme') || localStorage.getItem('mr_kr_theme') || 'auto';
      const next = cur === 'auto' ? 'light' : (cur === 'light' ? 'dark' : 'auto');
      localStorage.setItem('mr_global_theme', next);
      localStorage.setItem('mr_kr_theme', next);
      applyKrTheme();
    };
    const krAcRow = document.getElementById('kr-accent-row');
    if (krAcRow) {
      const renderKrAc = () => {
        krAcRow.innerHTML = '';
        const cur = localStorage.getItem('mr_global_accent') || 'ios-blue';
        [['ios-blue', '#007AFF', 'iOS 蓝'], ['oneui-blue', '#0381FE', '三星 One UI 蓝'], ['mint', '#30B0C7', 'iOS 青薄荷'], ['lavender', '#5E5CE6', 'iOS 靛紫'], ['pink', '#E6678E', 'iOS 柔樱粉'], ['graphite', '#636366', 'iOS 钛金灰']].forEach(([id, hex, lbl]) => {
          const b = document.createElement('button');
          b.title = lbl;
          b.style.cssText = `width:15px;height:15px;border-radius:50%;border:2px solid ${cur === id ? 'var(--text-normal)' : 'transparent'};background:${hex};cursor:pointer;padding:0;`;
          b.onclick = () => { localStorage.setItem('mr_global_accent', id); renderKrAc(); applyKrTheme(); };
          krAcRow.appendChild(b);
        });
      };
      renderKrAc();
    }
    document.getElementById('btn-kr-key').onclick = openKeyModal;
    document.getElementById('btn-kr-ai').onclick = openAiModal;
    document.getElementById('btn-kr-sync').onclick = async () => {
      Notice('正在刷新最新版本…');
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
    };

    if (!gh.token()) {
      const host = document.getElementById('kr-app');
      host.innerHTML = '<div style="padding:24px;max-width:380px;margin:40px auto;background:#F2EFE9;border-radius:16px;"><div style="font-weight:700;font-size:17px;margin-bottom:8px;">🇰🇷 韩语学习中心</div><div style="font-size:13px;color:#786E62;margin-bottom:12px;">请先输入 GitHub Token（输入后与读书页面共用）。</div><input id="kr-tok" class="mdl-inp" type="password" placeholder="ghp_..."/><button id="kr-go" class="mdl-pwa-btn on" style="width:100%;margin-top:10px;padding:10px;">进入</button></div>';
      document.getElementById('kr-go').onclick = () => {
        const v = document.getElementById('kr-tok').value.trim();
        if (!v) return;
        gh.setToken(v);
        location.reload();
      };
      return;
    }

    try {
      document.getElementById('kr-app').innerHTML = '<div style="padding:24px;text-align:center;color:#786E62;">正在加载韩语学习中心…</div>';
      const PluginCls = window.module.exports;
      if (!PluginCls) throw new Error('插件脚本未加载');
      const plugin = new PluginCls(app, { id: 'mindy-duolingo' });
      window.__krPlugin = plugin;
      await plugin.onload();
      const view = window.__krViewFactory({ view: null });
      window.__krView = view;
      window.__krLeaf = { view };
      await view.onOpen();
      // Background-load extra Korean/Chinese handwriting fonts with IndexedDB cache
      [
        ['MDLHandKR', 'fonts/NanumPenScript-Regular.ttf', 'U+1100-11FF, U+3130-318F, U+A960-A97F, U+AC00-D7AF, U+D7B0-D7FF'],
        ['MDLHandKRHi', 'fonts/HiMelody-Regular.ttf', 'U+1100-11FF, U+3130-318F, U+A960-A97F, U+AC00-D7AF, U+D7B0-D7FF'],
        ['MDLHandKRGaegu', 'fonts/Gaegu-Bold.ttf', 'U+1100-11FF, U+3130-318F, U+A960-A97F, U+AC00-D7AF, U+D7B0-D7FF'],
        ['MDLHandCNZiyouBold', 'fonts/爱的自由诗手写体-1.ttf', ''],
        ['MDLHandCNDanrenBold', 'fonts/淡人的低饱和手写体-1.ttf', ''],
      ].forEach(([fam, path, range]) => {
        gh.fetchRaw(path, true).then(async buf => {
          const opts = { style: 'normal', weight: '400' };
          if (range) opts.unicodeRange = range;
          const ff = new FontFace(fam, buf, opts);
          await ff.load();
          document.fonts.add(ff);
        }).catch(() => {});
      });
    } catch (e) {
      document.getElementById('kr-app').innerHTML = `<div style="padding:20px;color:#b03a2e;">加载失败：${e.message || e}</div>`;
    }
  };
})();
