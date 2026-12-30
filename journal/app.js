(function () {
  'use strict';
  const OWNER = 'mgao13-ui';
  const DATA_REPO = 'mindy-reader-app';
  const JOURNAL_PATH = 'data/journal-data.json';

  async function compressImageFile(fileOrBlob, maxDim = 560, quality = 0.7) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(fileOrBlob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        let w = img.naturalWidth || 400, h = img.naturalHeight || 400;
        if (w > maxDim || h > maxDim) {
          const r = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * r); h = Math.round(h * r);
        }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL('image/jpeg', quality));
      };
      img.onerror = e => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }

  function openCircleCropModal(img, onCleanup) {
    const ov = document.createElement('div');
    ov.className = 'mj-crop-ov';
    const card = document.createElement('div');
    card.className = 'mj-crop-card';
    card.appendChild(Object.assign(document.createElement('div'), { className: 'mj-crop-title', textContent: '裁剪圆形头像（拖动调整位置）' }));

    const stage = document.createElement('div');
    stage.className = 'mj-crop-stage';
    const cv = document.createElement('canvas');
    cv.width = 240; cv.height = 240;
    const mask = document.createElement('div');
    mask.className = 'mj-crop-mask';
    stage.append(cv, mask);
    card.appendChild(stage);

    const iw = img.naturalWidth || 240, ih = img.naturalHeight || 240;
    const baseScale = Math.max(240 / iw, 240 / ih);
    let zoom = 1, ox = 0, oy = 0;

    const draw = () => {
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, 240, 240);
      const sc = baseScale * zoom;
      const dw = iw * sc, dh = ih * sc;
      const maxX = Math.max(0, (dw - 240) / 2), maxY = Math.max(0, (dh - 240) / 2);
      ox = Math.max(-maxX, Math.min(maxX, ox));
      oy = Math.max(-maxY, Math.min(maxY, oy));
      ctx.drawImage(img, 120 - dw / 2 + ox, 120 - dh / 2 + oy, dw, dh);
    };
    draw();

    let drag = false, sx = 0, sy = 0, sox = 0, soy = 0;
    stage.onpointerdown = e => { drag = true; stage.setPointerCapture(e.pointerId); sx = e.clientX; sy = e.clientY; sox = ox; soy = oy; };
    stage.onpointermove = e => { if (!drag) return; ox = sox + (e.clientX - sx); oy = soy + (e.clientY - sy); draw(); };
    stage.onpointerup = e => { drag = false; try { stage.releasePointerCapture(e.pointerId); } catch (_) {} };

    const zInp = document.createElement('input');
    zInp.type = 'range'; zInp.min = '1'; zInp.max = '3'; zInp.step = '0.02'; zInp.value = '1';
    zInp.className = 'mj-crop-range';
    zInp.oninput = () => { zoom = Number(zInp.value) || 1; draw(); };
    card.appendChild(zInp);

    const acts = document.createElement('div');
    acts.className = 'mj-crop-acts';
    const resetB = document.createElement('button');
    resetB.className = 'mj-btn'; resetB.textContent = '恢复初八';
    resetB.onclick = () => {
      state.contactAvatarImg = './chuba-avatar.jpg';
      localStorage.removeItem('mr_journal_contact_avatar_img');
      if (onCleanup) onCleanup();
      ov.remove(); render();
    };
    const cancelB = document.createElement('button');
    cancelB.className = 'mj-btn'; cancelB.textContent = '取消';
    cancelB.onclick = () => { if (onCleanup) onCleanup(); ov.remove(); };
    const okB = document.createElement('button');
    okB.className = 'mj-btn on'; okB.textContent = '确定使用';
    okB.onclick = () => {
      const dataUrl = cv.toDataURL('image/jpeg', 0.8);
      state.contactAvatarImg = dataUrl;
      localStorage.setItem('mr_journal_contact_avatar_img', dataUrl);
      if (onCleanup) onCleanup();
      ov.remove(); render();
    };
    acts.append(resetB, cancelB, okB);
    card.appendChild(acts);
    ov.appendChild(card);
    document.body.appendChild(ov);
  }

  function todayKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function activeAwakeDayKey() {
    const now = new Date();
    // 凌晨 00:00-04:59 视为未下线，默认归入前一天清醒日
    if (now.getHours() < 5) now.setDate(now.getDate() - 1);
    return todayKey(now);
  }
  function nowHm() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  function shiftDay(dk, delta) {
    const d = new Date(dk + 'T12:00:00');
    d.setDate(d.getDate() + delta);
    return todayKey(d);
  }
  function isoWeekKey(dk) {
    const d = new Date(dk + 'T12:00:00');
    const day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day + 3);
    const firstThu = new Date(d.getFullYear(), 0, 4);
    const wk = 1 + Math.round(((d - firstThu) / 86400000 - 3 + ((firstThu.getDay() + 6) % 7)) / 7);
    return `${d.getFullYear()}-W${String(wk).padStart(2, '0')}`;
  }
  function periodKey(tab, dk) {
    if (tab === 'daily') return dk;
    if (tab === 'weekly') return isoWeekKey(dk);
    if (tab === 'monthly') return dk.slice(0, 7);
    if (tab === 'quarterly') return `${dk.slice(0, 4)}-Q${Math.floor((Number(dk.slice(5, 7)) - 1) / 3) + 1}`;
    return dk.slice(0, 4);
  }
  function b64Encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64Decode(b64) {
    const bin = atob(String(b64 || '').replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  const ghToken = () => localStorage.getItem('mr_gh_token') || '';
  async function ghGetJson(path) {
    const tok = ghToken();
    if (!tok) return null;
    const res = await fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/contents/${path}?t=${Date.now()}`, {
      headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json' },
    });
    if (res.status === 404) return { sha: null, data: null };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    return { sha: j.sha, data: JSON.parse(b64Decode(j.content)) };
  }
  async function ghPutJson(path, data, sha) {
    const tok = ghToken();
    if (!tok) return null;
    const body = { message: `Sync journal ${todayKey()}`, content: b64Encode(JSON.stringify(data, null, 2)) };
    if (sha) body.sha = sha;
    const res = await fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/contents/${path}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    return j?.content?.sha || sha;
  }
  const jFontIdb = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((res, rej) => {
        const req = indexedDB.open('mr-journal-fonts', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onsuccess = () => { this._db = req.result; res(this._db); };
        req.onerror = () => rej(req.error);
      });
    },
    async get(k) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const r = db.transaction('kv', 'readonly').objectStore('kv').get(k);
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    },
    async set(k, v) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, k);
        tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
      });
    }
  };
  const loadedFonts = new Set();
  async function loadHandFont(fam, repoPath) {
    if (loadedFonts.has(fam)) return;
    try {
      let buf = await jFontIdb.get(repoPath).catch(() => null);
      if (!buf) {
        const tok = ghToken();
        if (!tok) return;
        const res = await fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/contents/${encodeURIComponent(repoPath).replace(/%2F/g, '/')}`, {
          headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github.raw' },
        });
        if (!res.ok) return;
        buf = await res.arrayBuffer();
        jFontIdb.set(repoPath, buf).catch(() => {});
      }
      const ff = new FontFace(fam, buf, { style: 'normal', weight: '400' });
      await ff.load();
      document.fonts.add(ff);
      loadedFonts.add(fam);
    } catch (e) {}
  }

  const PAPERS = [
    ['paper-white', '白页', 'gh'],
    ['paper-cream', '米白纸', 'gh'],
    ['paper-oldbook', '古籍纸', 'gh'],
    ['paper-xuan', '宣纸', 'gh'],
    ['paper-kraft', '牛皮纸', 'gh'],
    ['cream', '暖白水彩'],
    ['spiral-blank', '活页空白'],
    ['creased', '折痕牛皮'],
    ['crinkle', '皱纹白纸'],
    ['ribbed', '竖纹压花'],
    ['paperclip', '回形针纸'],
    ['binder-4ring', '四孔活页'],
    ['stitched', '线装毛边'],
    ['folded-vellum', '折纸硫酸'],
  ];
  const ghPaperUrls = {};
  async function loadGhPaper(pid) {
    if (ghPaperUrls[pid]) return ghPaperUrls[pid];
    const tok = ghToken();
    if (!tok) return null;
    try {
      const res = await fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/contents/papers/${pid}.jpg`, {
        headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github.raw' },
      });
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      ghPaperUrls[pid] = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }));
      return ghPaperUrls[pid];
    } catch (e) { return null; }
  }

  const state = {
    tab: 'daily',
    date: activeAwakeDayKey(),
    darkMode: localStorage.getItem('mr_journal_theme') || localStorage.getItem('mr_global_theme') || (localStorage.getItem('mr_journal_dark') === '1' ? 'dark' : 'auto'),
    font: localStorage.getItem('mr_journal_font') || 'weiwandai',
    fontSize: Number(localStorage.getItem('mr_journal_font_size') || 16),
    paper: localStorage.getItem('mr_journal_paper') || 'paper-cream',
    msgTheme: localStorage.getItem('mr_journal_msg_theme') || 'imsg-blue',
    msgInk: localStorage.getItem('mr_journal_msg_ink') || 'auto',
    msgBg: localStorage.getItem('mr_journal_msg_bg') || 'ios-white',
    msgCustomBg: localStorage.getItem('mr_journal_msg_custom_bg') || '',
    contactName: localStorage.getItem('mr_journal_contact_name') || '初八',
    contactAvatarImg: localStorage.getItem('mr_journal_contact_avatar_img') || './chuba-avatar.jpg',
    sha: null,
    data: (() => {
      try { return JSON.parse(localStorage.getItem('mr_journal_local') || '{}'); } catch (e) { return {}; }
    })(),
    status: '',
  };
  if (!state.data.entries) state.data = { entries: {} };

  function isDarkNow() {
    if (state.darkMode === 'auto') return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    return state.darkMode === 'dark';
  }
  function applyThemeAndFont() {
    const dk = isDarkNow();
    state.dark = dk;
    document.documentElement.classList.toggle('is-dark', dk);
    document.body.classList.toggle('is-dark', dk);
    const map = {
      system: `-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif`,
      weiwandai: `'MRJHandWeiwandai', 'MRJHandMy', 'PingFang SC', serif`,
      my: `'MRJHandMy', 'MRJHandWeiwandai', 'PingFang SC', serif`,
      danren: `'MRJHandDanren', 'MRJHandMy', 'PingFang SC', serif`,
      ziyoushi: `'MRJHandZiyoushi', 'MRJHandMy', 'PingFang SC', serif`,
    };
    document.documentElement.style.setProperty('--hand-font', map[state.font] || map.weiwandai);
    document.documentElement.style.setProperty('--msg-font-size', `${state.fontSize || 16}px`);
  }

  async function ensureFont(id) {
    if (id === 'weiwandai') await loadHandFont('MRJHandWeiwandai', 'fonts/我们未完待续手写体.ttf');
    else if (id === 'my') await loadHandFont('MRJHandMy', 'fonts/MindyHand-Full-large.ttf');
    else if (id === 'danren') await loadHandFont('MRJHandDanren', 'fonts/淡人的低饱和手写体-1.ttf');
    else if (id === 'ziyoushi') await loadHandFont('MRJHandZiyoushi', 'fonts/爱的自由诗手写体-1.ttf');
  }

  function mergeIdeas(a = [], b = []) {
    const map = new Map();
    [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].forEach(it => {
      if (!it || !it.id) return;
      const prev = map.get(it.id);
      if (!prev || (it.updatedAt || 0) >= (prev.updatedAt || 0)) map.set(it.id, it);
    });
    return [...map.values()].sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  }

  async function syncFromCloud() {
    if (!ghToken()) return;
    try {
      state.status = '同步中…'; renderStatus();
      const res = await ghGetJson(JOURNAL_PATH);
      if (res && res.data) {
        state.sha = res.sha;
        if (res.data.entries) {
          Object.entries(res.data.entries).forEach(([k, v]) => {
            const cur = state.data.entries[k];
            if (!cur || (v.updatedAt || 0) > (cur.updatedAt || 0)) state.data.entries[k] = v;
          });
        }
        if (Array.isArray(res.data.ideas)) {
          state.data.ideas = mergeIdeas(state.data.ideas, res.data.ideas);
        }
        localStorage.setItem('mr_journal_local', JSON.stringify(state.data));
      }
      state.status = '已同步'; render();
    } catch (e) {
      state.status = '离线本地保存'; renderStatus();
    }
  }

  async function pushToCloud() {
    localStorage.setItem('mr_journal_local', JSON.stringify(state.data));
    if (!ghToken()) { state.status = '已存本机（未设 Token）'; renderStatus(); return; }
    try {
      state.status = '云端保存中…'; renderStatus();
      const remote = await ghGetJson(JOURNAL_PATH);
      const merged = {
        entries: Object.assign({}, remote?.data?.entries || {}, state.data.entries),
        ideas: mergeIdeas(remote?.data?.ideas || [], state.data.ideas || []),
      };
      state.sha = await ghPutJson(JOURNAL_PATH, merged, remote?.sha || state.sha);
      state.data = merged;
      localStorage.setItem('mr_journal_local', JSON.stringify(state.data));
      state.status = '☁️ 已同步'; renderStatus();
    } catch (e) {
      state.status = '本地已存（云端稍后重试）'; renderStatus();
    }
  }

  function scheduleSave() {
    localStorage.setItem('mr_journal_local', JSON.stringify(state.data));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(pushToCloud, 1200);
  }

  function renderStatus() {
    const el = document.querySelector('.mj-status');
    if (el) el.textContent = state.status;
  }

  let saveTimer = null;
  function render() {
    applyThemeAndFont();
    const root = document.getElementById('journal-app');
    root.innerHTML = '';
    const isWide = window.innerWidth >= 760;
    const outer = document.createElement('div');
    outer.className = 'mj-app-frame' + (isWide ? ' is-wide' : '');
    root.appendChild(outer);

    if (isWide) {
      const side = document.createElement('aside');
      side.className = 'mj-sidebar';
      const sHead = document.createElement('div');
      sHead.className = 'mj-sb-head';
      const sBack = document.createElement('button');
      sBack.className = 'mj-gm-icon';
      sBack.textContent = '←';
      sBack.title = '返回读书主页';
      sBack.onclick = () => { location.href = '../'; };
      const sTitle = document.createElement('span');
      sTitle.className = 'mj-sb-title';
      sTitle.textContent = '消息与手帐';
      sHead.append(sBack, sTitle);
      side.appendChild(sHead);

      // 计算最新一条日记预览
      let lastPreview = '随时记一句…', lastTime = '';
      const dEntries = Object.entries(state.data.entries || {}).filter(([k, v]) => k.startsWith('daily:') && v);
      const allM = [];
      dEntries.forEach(([k, v]) => {
        if (Array.isArray(v.msgs)) v.msgs.forEach(m => allM.push(m));
        else if ((v.text || '').trim()) allM.push({ text: v.text.trim(), ts: v.updatedAt || 0, time: '' });
      });
      allM.sort((a, b) => (a.ts || 0) - (b.ts || 0));
      if (allM.length) {
        const last = allM[allM.length - 1];
        lastPreview = (last.text || '[图片]').slice(0, 24);
        lastTime = last.time || '';
      }

      const ideasCnt = (state.data.ideas || []).filter(x => x.status !== 'done').length;
      const sbList = document.createElement('div');
      sbList.className = 'mj-sb-list';

      const chatItem = document.createElement('button');
      chatItem.className = 'mj-sb-item' + (state.tab === 'daily' ? ' on' : '');
      const cav = document.createElement('img');
      cav.className = 'mj-sb-avatar';
      cav.src = state.contactAvatarImg || './chuba-avatar.jpg';
      const cMeta = document.createElement('div');
      cMeta.className = 'mj-sb-meta';
      const cTop = document.createElement('div');
      cTop.className = 'mj-sb-top';
      cTop.append(Object.assign(document.createElement('strong'), { textContent: state.contactName || '初八' }), Object.assign(document.createElement('span'), { textContent: lastTime }));
      const cSub = document.createElement('div');
      cSub.className = 'mj-sb-sub';
      cSub.textContent = lastPreview;
      cMeta.append(cTop, cSub);
      chatItem.append(cav, cMeta);
      chatItem.onclick = () => { state.tab = 'daily'; render(); };
      sbList.appendChild(chatItem);

      [
        ['ideas', '💡', '想法池', `${ideasCnt} 条进行中`],
        ['weekly', '📅', '周记', '按周回顾'],
        ['monthly', '🗓', '月记', '按月总结'],
        ['quarterly', '🗂', '季度记', '季度复盘'],
        ['yearly', '📖', '年记', '年度归档'],
      ].forEach(([k, ico, lbl, sub]) => {
        const b = document.createElement('button');
        b.className = 'mj-sb-item' + (state.tab === k ? ' on' : '');
        b.innerHTML = `<span class="mj-sb-ico">${ico}</span><div class="mj-sb-meta"><div class="mj-sb-top"><strong>${lbl}</strong></div><div class="mj-sb-sub">${sub}</div></div>`;
        b.onclick = () => { state.tab = k; render(); };
        sbList.appendChild(b);
      });
      side.appendChild(sbList);
      outer.appendChild(side);
    }

    const shell = document.createElement('div');
    shell.className = 'mj-shell' + (state.tab === 'daily' ? ' is-daily' : '');
    outer.appendChild(shell);

    const top = document.createElement('div');
    top.className = 'mj-top mj-gm-top';

    const backBtn = document.createElement('button');
    backBtn.className = 'mj-gm-icon';
    backBtn.textContent = '←';
    backBtn.title = '返回读书主页';
    backBtn.onclick = () => { location.href = '../'; };
    top.appendChild(backBtn);

    if (state.tab === 'daily') {
      const mid = document.createElement('div');
      mid.className = 'mj-gm-contact is-center';
      const avBtn = document.createElement('button');
      avBtn.className = 'mj-imsg-avatar';
      const avImg = document.createElement('img');
      avImg.className = 'mj-imsg-avatar-img';
      avImg.src = state.contactAvatarImg || './chuba-avatar.jpg';
      avBtn.appendChild(avImg);
      avBtn.title = '点击上传并裁剪圆形头像';
      avBtn.onclick = () => {
        const fi = document.createElement('input');
        fi.type = 'file'; fi.accept = 'image/*';
        fi.onchange = () => {
          const f = fi.files?.[0];
          if (!f) return;
          const u = URL.createObjectURL(f);
          const img = new Image();
          img.onload = () => openCircleCropModal(img, () => URL.revokeObjectURL(u));
          img.onerror = () => URL.revokeObjectURL(u);
          img.src = u;
        };
        fi.click();
      };
      const nameBtn = document.createElement('div');
      nameBtn.className = 'mj-gm-name';
      nameBtn.textContent = state.contactName || '初八';
      nameBtn.title = '点击修改名称';
      nameBtn.onclick = () => {
        const nv = prompt('设置对话对象名称（如：初八、小树洞）：', state.contactName || '初八');
        if (nv && nv.trim()) {
          state.contactName = nv.trim();
          localStorage.setItem('mr_journal_contact_name', state.contactName);
          render();
        }
      };
      mid.append(avBtn, nameBtn);
      top.appendChild(mid);
    } else {
      const tabTitles = { weekly: '周记', monthly: '月记', quarterly: '季度记', yearly: '年记', ideas: '💡 想法池' };
      const mid = document.createElement('div');
      mid.className = 'mj-gm-contact is-center';
      const n = document.createElement('div');
      n.className = 'mj-gm-name';
      n.textContent = tabTitles[state.tab] || '日记';
      mid.appendChild(n);
      top.appendChild(mid);
    }

    const moreWrap = document.createElement('div');
    moreWrap.className = 'mj-gm-more-wrap';
    const moreBtn = document.createElement('button');
    moreBtn.className = 'mj-gm-icon';
    moreBtn.textContent = '⋮';
    moreBtn.title = '更多设置';
    moreBtn.onclick = e => { e.stopPropagation(); state.menuOpen = !state.menuOpen; render(); };
    moreWrap.appendChild(moreBtn);

    if (state.menuOpen) {
      const pop = document.createElement('div');
      pop.className = 'mj-gm-menu';
      pop.onclick = e => e.stopPropagation();

      const tabGrid = document.createElement('div');
      tabGrid.className = 'mj-gm-tab-grid';
      [['daily', '日记'], ['weekly', '周记'], ['monthly', '月记'], ['quarterly', '季度记'], ['yearly', '年记'], ['ideas', '💡 想法池']].forEach(([k, lbl]) => {
        const tb = document.createElement('button');
        tb.className = 'mj-gm-tab-chip' + (state.tab === k ? ' on' : '');
        tb.textContent = lbl;
        tb.onclick = () => { state.tab = k; state.menuOpen = false; render(); };
        tabGrid.appendChild(tb);
      });
      pop.appendChild(tabGrid);

      const addItem = (lbl, fn) => {
        const b = document.createElement('button');
        b.className = 'mj-gm-menu-item';
        b.textContent = lbl;
        b.onclick = () => { state.menuOpen = false; fn(); };
        pop.appendChild(b);
      };
      const addSelRow = (lbl, opts, curVal, onChg) => {
        const row = document.createElement('div');
        row.className = 'mj-gm-menu-row';
        row.appendChild(Object.assign(document.createElement('span'), { textContent: lbl }));
        const sel = document.createElement('select');
        sel.className = 'mj-gm-menu-sel';
        opts.forEach(([v, t]) => {
          const o = document.createElement('option');
          o.value = v; o.textContent = t;
          if (curVal === v) o.selected = true;
          sel.appendChild(o);
        });
        sel.onchange = () => onChg(sel.value);
        row.appendChild(sel);
        pop.appendChild(row);
      };

      if (state.tab === 'daily') {
        addItem(state._aiReplying ? '💬 回复中…' : '💬 回我一句 (可选)', () => {
          if (state._triggerAiReply) state._triggerAiReply();
        });
      }
      const themeLbl = state.darkMode === 'auto' ? '🖥️ 主题：跟随系统' : (state.darkMode === 'dark' ? '🌙 主题：夜纸' : '☀️ 主题：日纸');
      addItem(themeLbl, () => {
        state.darkMode = state.darkMode === 'auto' ? 'light' : (state.darkMode === 'light' ? 'dark' : 'auto');
        localStorage.setItem('mr_journal_theme', state.darkMode);
        render();
      });
      addSelRow('✍️ 字体', [['system', '系统正楷(非手写)'], ['weiwandai', '未完待续'], ['my', '默认手写'], ['danren', '淡人'], ['ziyoushi', '自由诗']], state.font, async v => {
        state.font = v; localStorage.setItem('mr_journal_font', v); await ensureFont(v); render();
      });
      {
        const szRow = document.createElement('div');
        szRow.className = 'mj-gm-menu-row mj-gm-sz-row';
        const szLbl = document.createElement('span');
        szLbl.textContent = `🔠 字号 ${state.fontSize || 16}`;
        const szInp = document.createElement('input');
        szInp.type = 'range'; szInp.min = '12'; szInp.max = '24'; szInp.step = '1';
        szInp.value = String(state.fontSize || 16);
        szInp.className = 'mj-gm-range';
        szInp.oninput = () => {
          state.fontSize = Number(szInp.value) || 16;
          localStorage.setItem('mr_journal_font_size', String(state.fontSize));
          szLbl.textContent = `🔠 字号 ${state.fontSize}`;
          document.documentElement.style.setProperty('--msg-font-size', `${state.fontSize}px`);
        };
        szRow.append(szLbl, szInp);
        pop.appendChild(szRow);
      }
      if (state.tab === 'daily') {
        addSelRow('💬 气泡', [['imsg-blue', 'iMessage 蓝'], ['imsg-glass', '苹果磨砂白'], ['imsg-warm', '暖纸棕'], ['imsg-sage', '鼠尾草绿'], ['imsg-rose', '淡玫瑰']], state.msgTheme, v => {
          state.msgTheme = v; localStorage.setItem('mr_journal_msg_theme', v); render();
        });
        addSelRow('🎨 字色', [['auto', '自动'], ['#1C1C1E', '炭黑'], ['#FFFFFF', '纯白'], ['#2E4A62', '墨蓝'], ['#5B4636', '咖啡'], ['#7D3C4E', '酒红']], state.msgInk, v => {
          state.msgInk = v; localStorage.setItem('mr_journal_msg_ink', v); render();
        });
        addSelRow('🖼️ 背景', [['ios-white', '苹果白'], ['ios-ocean', '雾蓝渐变'], ['ios-blush', '柔粉晨曦'], ['ios-mint', '薄荷渐变'], ['ios-midnight', '午夜深蓝'], ['custom', '自定义图片']], state.msgBg, v => {
          if (v === 'custom') {
            const fi = document.createElement('input');
            fi.type = 'file'; fi.accept = 'image/*';
            fi.onchange = async () => {
              const f = fi.files?.[0];
              if (!f) return;
              try {
                const dataUrl = await compressImageFile(f, 960, 0.72);
                state.msgCustomBg = dataUrl;
                state.msgBg = 'custom';
                localStorage.setItem('mr_journal_msg_custom_bg', dataUrl);
                localStorage.setItem('mr_journal_msg_bg', 'custom');
                state.menuOpen = false;
                render();
              } catch (err) { alert('图片读取失败'); }
            };
            fi.click();
            return;
          }
          state.msgBg = v; localStorage.setItem('mr_journal_msg_bg', v); render();
        });
      } else {
        addSelRow('📄 纸张', PAPERS.map(([pid, plbl]) => [pid, plbl]), state.paper, async v => {
          const item = PAPERS.find(x => x[0] === v);
          state.paper = v; localStorage.setItem('mr_journal_paper', v);
          if (item && item[2] === 'gh' && !ghPaperUrls[v]) await loadGhPaper(v);
          render();
        });
      }
      addItem('🇰🇷 去韩语主页', () => { location.href = '../korean/'; });
      addItem(`🔄 立即同步 (${state.status || '云端'})`, () => pushToCloud());
      addItem('↻ 刷新最新版本', async () => {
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
      moreWrap.appendChild(pop);
      setTimeout(() => {
        const closeMenu = () => { state.menuOpen = false; document.removeEventListener('click', closeMenu); render(); };
        document.addEventListener('click', closeMenu, { once: true });
      }, 0);
    }
    top.appendChild(moreWrap);
    shell.appendChild(top);

    if (state.tab !== 'ideas' && state.tab !== 'daily') {
      const dbar = document.createElement('div');
      dbar.className = 'mj-date-bar';
      const prev = document.createElement('button'); prev.className = 'mj-btn'; prev.textContent = '‹ 前一天';
      prev.onclick = () => { state.date = shiftDay(state.date, -1); render(); };
      const inp = document.createElement('input'); inp.type = 'date'; inp.className = 'mj-date-input'; inp.value = state.date;
      inp.onchange = () => { if (inp.value) { state.date = inp.value; render(); } };
      const next = document.createElement('button'); next.className = 'mj-btn'; next.textContent = '后一天 ›';
      next.onclick = () => { state.date = shiftDay(state.date, 1); render(); };
      const todayB = document.createElement('button'); todayB.className = 'mj-btn'; todayB.textContent = '今天(清醒日)';
      todayB.onclick = () => { state.date = activeAwakeDayKey(); render(); };
      dbar.append(prev, inp, next, todayB);
      shell.appendChild(dbar);
    }

    const fullKey = `${state.tab}:${periodKey(state.tab, state.date)}`;
    const curEntry = state.data.entries[fullKey] || { text: '' };
    const curPaper = PAPERS.find(x => x[0] === state.paper) || PAPERS[0];

    if (state.tab === 'daily') {
      const fmtHmFromTs = ts => {
        if (!ts) return '';
        const d = new Date(ts);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      };
      const fmtDateDivider = (dk, hm) => {
        const today = todayKey();
        const yest = shiftDay(today, -1);
        const prefix = dk === today ? '今天' : (dk === yest ? '昨天' : `${Number(dk.slice(5, 7))}月${Number(dk.slice(8, 10))}日`);
        return hm ? `${prefix} ${hm}` : prefix;
      };
      // 合并所有 daily:* 为一条连续时间流（像微信/iMessage一样无限长）
      const allDaily = [];
      Object.entries(state.data.entries || {}).forEach(([ek, ev]) => {
        if (!ek.startsWith('daily:') || !ev) return;
        const dk = ek.slice(6);
        if (Array.isArray(ev.msgs)) {
          ev.msgs.forEach((m, idx) => {
            allDaily.push({ key: ek, dk, idx, m });
          });
        } else if ((ev.text || '').trim()) {
          const ts = ev.updatedAt || new Date(dk + 'T23:55:00').getTime();
          const hm = fmtHmFromTs(ts) || '23:55';
          ev.msgs = [{ id: 'm_' + dk, role: 'me', date: dk, time: hm, text: ev.text.trim(), ts }];
          allDaily.push({ key: ek, dk, idx: 0, m: ev.msgs[0] });
        }
      });
      allDaily.sort((a, b) => (a.m.ts || 0) - (b.m.ts || 0));

      const glass = document.createElement('div');
      glass.className = `mj-imsg-glass theme-${state.msgTheme || 'imsg-blue'} bg-${state.msgBg || 'ios-white'}`;
      if (state.msgBg === 'custom' && state.msgCustomBg) {
        glass.style.backgroundImage = `url("${state.msgCustomBg}")`;
      }

      const stream = document.createElement('div');
      stream.className = 'mj-imsg-stream';
      if (!allDaily.length) {
        const emp = document.createElement('div');
        emp.className = 'mj-imsg-empty';
        emp.textContent = '想到什么随时发一条，就像发 iMessage 一样，不用按天翻页。';
        stream.appendChild(emp);
      } else {
        let lastDk = '', lastTs = 0;
        allDaily.forEach(({ key: ek, dk, idx: mi, m }) => {
          const entryObj = state.data.entries[ek];
          const msgDk = m.date || dk;
          const msgTs = m.ts || 0;
          if (msgDk !== lastDk || (msgTs && lastTs && msgTs - lastTs > 30 * 60 * 1000)) {
            const divEl = document.createElement('div');
            divEl.className = 'mj-imsg-time-sep';
            divEl.textContent = fmtDateDivider(msgDk, m.time || fmtHmFromTs(msgTs));
            stream.appendChild(divEl);
          }
          lastDk = msgDk;
          if (msgTs) lastTs = msgTs;

          const isMe = m.role !== 'ai';
          const row = document.createElement('div');
          row.className = 'mj-imsg-row ' + (isMe ? 'me' : 'ai');
          if (m.id) row.dataset.msgId = m.id;
          const bbl = document.createElement('div');
          bbl.className = 'mj-imsg-bubble';
          if (isMe && state.msgInk && state.msgInk !== 'auto') bbl.style.color = state.msgInk;

          if (m._editing) {
            const ed = document.createElement('textarea');
            ed.className = 'mj-imsg-ed';
            ed.value = m.text || '';
            const act = document.createElement('div');
            act.className = 'mj-imsg-ed-acts';
            const sv = document.createElement('button'); sv.className = 'mj-btn on'; sv.textContent = '保存';
            sv.onclick = () => {
              m.text = ed.value.trim();
              delete m._editing;
              entryObj.text = (entryObj.msgs || []).filter(x => x.role !== 'ai').map(x => `[${x.time || ''}] ${x.text || '[图片]'}`).join('\n');
              entryObj.updatedAt = Date.now();
              scheduleSave(); render();
            };
            const cn = document.createElement('button'); cn.className = 'mj-btn'; cn.textContent = '取消';
            cn.onclick = () => { delete m._editing; render(); };
            act.append(sv, cn);
            bbl.append(ed, act);
          } else {
            if (m.quote && m.quote.text) {
              const qBox = document.createElement('div');
              qBox.className = 'mj-imsg-quote';
              const qWho = m.quote.role === 'ai' ? (state.contactName || '初八') : '我';
              qBox.textContent = `${qWho}：${String(m.quote.text).slice(0, 60)}`;
              qBox.onclick = e => {
                e.stopPropagation();
                if (!m.quote.id) return;
                const targetRow = stream.querySelector(`[data-msg-id="${CSS.escape(m.quote.id)}"]`);
                if (targetRow) {
                  targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  targetRow.classList.add('is-flash');
                  setTimeout(() => targetRow.classList.remove('is-flash'), 1200);
                }
              };
              bbl.appendChild(qBox);
            }
            if (m.img) {
              const im = document.createElement('img');
              im.className = 'mj-imsg-img';
              im.src = m.img;
              bbl.appendChild(im);
            }
            if (m.text) {
              const txtEl = document.createElement('div');
              txtEl.className = 'mj-imsg-text';
              txtEl.textContent = m.text;
              bbl.appendChild(txtEl);
            }
            if (m.react) {
              const rx = document.createElement('span');
              rx.className = 'mj-imsg-react';
              rx.textContent = m.react;
              bbl.appendChild(rx);
            }
            const openLongMenu = () => {
              const ov = document.createElement('div');
              ov.className = 'mj-lp-ov';
              ov.onclick = () => ov.remove();

              const stack = document.createElement('div');
              stack.className = 'mj-lp-stack ' + (isMe ? 'me' : 'ai');
              stack.onclick = e => e.stopPropagation();

              const rxBar = document.createElement('div');
              rxBar.className = 'mj-lp-rxbar';
              ['👍', '❤️', '😂', '😮', '😢', '🐾'].forEach(em => {
                const rb = document.createElement('button');
                rb.className = 'mj-lp-rxbtn' + (m.react === em ? ' on' : '');
                rb.textContent = em;
                rb.onclick = () => {
                  m.react = m.react === em ? '' : em;
                  entryObj.updatedAt = Date.now();
                  scheduleSave(); ov.remove(); render();
                };
                rxBar.appendChild(rb);
              });
              stack.appendChild(rxBar);

              const preview = bbl.cloneNode(true);
              preview.className += ' mj-lp-preview';
              stack.appendChild(preview);

              const pop = document.createElement('div');
              pop.className = 'mj-lp-pop';

              const addAct = (lbl, fn, danger) => {
                const ab = document.createElement('button');
                ab.className = 'mj-lp-act' + (danger ? ' danger' : '');
                ab.textContent = lbl;
                ab.onclick = () => { ov.remove(); fn(); };
                pop.appendChild(ab);
              };
              addAct('↩️ 引用回复', () => {
                state.replyQuote = {
                  id: m.id || '',
                  role: m.role || 'me',
                  text: String(m.text || '[图片]').slice(0, 60),
                };
                render();
                setTimeout(() => document.querySelector('.mj-imsg-input')?.focus(), 20);
              });
              if (m.text) {
                addAct('📋 复制文字', () => { navigator.clipboard?.writeText(m.text).catch(() => {}); });
              }
              if (!m.ideaId) {
                addAct('💡 存进想法池', () => {
                  const now = Date.now();
                  const lines = String(m.text || '图片想法').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
                  state.data.ideas = state.data.ideas || [];
                  const iid = 'i' + now.toString(36);
                  state.data.ideas.unshift({ id: iid, title: lines[0] || '图片想法', notes: lines.slice(1).join('\n'), ...(m.img ? { img: m.img } : {}), steps: [], status: 'seed', createdAt: now, updatedAt: now });
                  m.ideaId = iid;
                  entryObj.updatedAt = now;
                  scheduleSave(); render();
                });
              }
              addAct('✎ 修改', () => { m._editing = true; render(); });
              addAct('🗑 删除', () => {
                entryObj.msgs = (entryObj.msgs || []).filter((_, idx) => idx !== mi);
                entryObj.text = entryObj.msgs.filter(x => x.role !== 'ai').map(x => `[${x.time || ''}] ${x.text || '[图片]'}`).join('\n');
                entryObj.updatedAt = Date.now();
                scheduleSave(); render();
              }, true);

              stack.appendChild(pop);
              ov.appendChild(stack);
              document.body.appendChild(ov);
            };
            let lpTimer = null;
            bbl.addEventListener('pointerdown', e => {
              if (e.button === 2) return;
              lpTimer = setTimeout(() => { lpTimer = null; openLongMenu(); }, 420);
            });
            const cancelLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
            bbl.addEventListener('pointerup', cancelLp);
            bbl.addEventListener('pointercancel', cancelLp);
            bbl.addEventListener('pointermove', cancelLp);
            bbl.addEventListener('contextmenu', e => { e.preventDefault(); cancelLp(); openLongMenu(); });
          }
          row.appendChild(bbl);

          if (m.ideaId) {
            const meta = document.createElement('div');
            meta.className = 'mj-imsg-meta';
            const tag = document.createElement('span');
            tag.className = 'mj-imsg-idea-tag';
            tag.textContent = '💡 已入想法池';
            tag.onclick = e => { e.stopPropagation(); state.tab = 'ideas'; state.openIdeaId = m.ideaId; render(); };
            meta.appendChild(tag);
            row.appendChild(meta);
          }
          stream.appendChild(row);
        });
      }
      glass.appendChild(stream);

      if (state.replyQuote) {
        const rqBar = document.createElement('div');
        rqBar.className = 'mj-imsg-reply-bar';
        const qWho = state.replyQuote.role === 'ai' ? (state.contactName || '初八') : '我';
        const rqTxt = document.createElement('span');
        rqTxt.className = 'mj-imsg-reply-txt';
        rqTxt.textContent = `↩️ 回复 ${qWho}：${state.replyQuote.text}`;
        const rqCls = document.createElement('button');
        rqCls.className = 'mj-imsg-reply-cls';
        rqCls.textContent = '×';
        rqCls.onclick = () => { state.replyQuote = null; render(); };
        rqBar.append(rqTxt, rqCls);
        glass.appendChild(rqBar);
      }

      const comp = document.createElement('div');
      comp.className = 'mj-imsg-compose';
      const plusWrap = document.createElement('div');
      plusWrap.className = 'mj-imsg-plus-wrap';
      const imgPickBtn = document.createElement('button');
      imgPickBtn.className = 'mj-imsg-plus' + (state.ideaComposeMode ? ' is-idea' : '');
      imgPickBtn.textContent = state.ideaComposeMode ? '💡' : '+';
      imgPickBtn.title = '选择照片或记成想法';
      plusWrap.appendChild(imgPickBtn);

      if (state.plusMenuOpen) {
        const pPop = document.createElement('div');
        pPop.className = 'mj-imsg-plus-menu';
        pPop.onclick = e => e.stopPropagation();
        const pickImgItem = document.createElement('button');
        pickImgItem.className = 'mj-gm-menu-item';
        pickImgItem.textContent = '🖼️ 照片 / 图片';
        pickImgItem.onclick = () => {
          state.plusMenuOpen = false;
          const fi = document.createElement('input');
          fi.type = 'file'; fi.accept = 'image/*';
          fi.onchange = async () => {
            const f = fi.files?.[0];
            if (!f) return;
            try { sendMsg(await compressImageFile(f, 560, 0.7)); } catch (e) { alert('图片处理失败'); }
          };
          fi.click();
        };
        const ideaItem = document.createElement('button');
        ideaItem.className = 'mj-gm-menu-item';
        ideaItem.textContent = state.ideaComposeMode ? '💬 切回普通消息' : '💡 记进想法池（免打 #）';
        ideaItem.onclick = () => {
          state.plusMenuOpen = false;
          state.ideaComposeMode = !state.ideaComposeMode;
          render();
        };
        pPop.append(pickImgItem, ideaItem);
        plusWrap.appendChild(pPop);
        setTimeout(() => {
          const closePlus = () => { state.plusMenuOpen = false; document.removeEventListener('click', closePlus); render(); };
          document.addEventListener('click', closePlus, { once: true });
        }, 0);
      }

      const cInp = document.createElement('textarea');
      cInp.className = 'mj-imsg-input';
      cInp.rows = 1;
      cInp.placeholder = state.ideaComposeMode ? '💡' : '';
      cInp.oninput = () => { cInp.style.height = 'auto'; cInp.style.height = Math.min(120, cInp.scrollHeight) + 'px'; };
      const sendMsg = (imgDataUrl = '') => {
        const v = cInp.value.trim();
        if (!v && !imgDataUrl) return;
        cInp.value = '';
        const now = Date.now();
        const dk = todayKey();
        const ek = `daily:${dk}`;
        const targetEntry = state.data.entries[ek] || (state.data.entries[ek] = { text: '', msgs: [] });
        if (!Array.isArray(targetEntry.msgs)) targetEntry.msgs = [];
        let ideaId = null;
        const asIdea = state.ideaComposeMode || (v && /#(想法|idea|计划|以后再做)/i.test(v));
        if (asIdea) {
          const cleaned = v.replace(/#(想法|idea|计划|以后再做)\s*/gi, '').trim();
          const lines = cleaned ? cleaned.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : [];
          const title = lines[0] || (imgDataUrl ? '图片想法' : '');
          if (title) {
            const notes = lines.slice(1).join('\n');
            state.data.ideas = state.data.ideas || [];
            ideaId = 'i' + now.toString(36);
            state.data.ideas.unshift({ id: ideaId, title, notes, ...(imgDataUrl ? { img: imgDataUrl } : {}), steps: [], status: 'seed', createdAt: now, updatedAt: now });
          }
          state.ideaComposeMode = false;
        }
        const qObj = state.replyQuote ? Object.assign({}, state.replyQuote) : null;
        state.replyQuote = null;
        targetEntry.msgs.push({ id: 'm' + now.toString(36), role: 'me', date: dk, time: nowHm(), text: v, ...(imgDataUrl ? { img: imgDataUrl } : {}), ...(qObj ? { quote: qObj } : {}), ts: now, ...(ideaId ? { ideaId } : {}) });
        targetEntry.text = targetEntry.msgs.filter(x => x.role !== 'ai').map(x => `[${x.time || ''}] ${x.text || '[图片]'}`).join('\n');
        targetEntry.updatedAt = now;
        scheduleSave();
        render();
        setTimeout(() => {
          const stBox = document.querySelector('.mj-imsg-stream');
          if (stBox) stBox.scrollTop = stBox.scrollHeight;
        }, 20);
      };
      imgPickBtn.onclick = e => {
        e.stopPropagation();
        state.plusMenuOpen = !state.plusMenuOpen;
        render();
      };
      cInp.onpaste = async ev => {
        const items = ev.clipboardData?.items || [];
        for (const it of items) {
          if (it.type && it.type.startsWith('image/')) {
            ev.preventDefault();
            const f = it.getAsFile();
            if (f) {
              try { sendMsg(await compressImageFile(f, 560, 0.7)); } catch (e) {}
            }
            return;
          }
        }
      };
      cInp.onkeydown = e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMsg(); }
      };
      const sendBtn = document.createElement('button');
      sendBtn.className = 'mj-imsg-send';
      sendBtn.textContent = '↑';
      sendBtn.title = '发送';
      sendBtn.onclick = () => sendMsg();
      comp.append(plusWrap, cInp, sendBtn);
      glass.appendChild(comp);

      state._triggerAiReply = async () => {
        const key = localStorage.getItem('mr_gemini_key') || '';
        if (!key) { alert('请先在读书或韩语页填入 Gemini Key'); return; }
        if (!allDaily.length) return;
        state._aiReplying = true; render();
        try {
          const recent = allDaily.slice(-8).map(x => `${x.m.role === 'ai' ? '朋友' : '我'}(${x.m.time || ''}): ${x.m.text || '[图片]'}`).join('\n');
          const m = localStorage.getItem('mr_gemini_last_ok') || 'gemini-2.5-flash';
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: `你是 Mindy 微信群里的熟人死党，按真实微信聊天习惯回复她刚发的内容：
规则：
1. 每条都极短（3~15个字），分 1~3 条发送，每条占一行（用换行符隔开）。
2. 纯大白话、带点吐槽或站她这边，绝对不要句号、不要分点总结、不要说教建议、不要"我理解你/加油/希望明天更好"这种 AI 腔。
3. 偶尔可以单独发一个表情（如 🥹 / 😭 / 🤣 / 🫂 / 🐾）占一条。

她刚发的内容：
${recent}` }] }],
              generationConfig: { temperature: 0.85 }
            })
          });
          const j = await res.json();
          const reply = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
          if (reply) {
            const now = Date.now();
            const dk = todayKey();
            const ek = `daily:${dk}`;
            const targetEntry = state.data.entries[ek] || (state.data.entries[ek] = { text: '', msgs: [] });
            if (!Array.isArray(targetEntry.msgs)) targetEntry.msgs = [];
            const lines = reply.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 3);
            lines.forEach((ln, idx) => {
              targetEntry.msgs.push({ id: 'm' + (now + idx).toString(36), role: 'ai', date: dk, time: nowHm(), text: ln, ts: now + idx });
            });
            targetEntry.updatedAt = now;
            scheduleSave();
          }
        } catch (err) {
          alert('回复失败：' + (err.message || err));
        } finally {
          state._aiReplying = false; render();
        }
      };

      shell.appendChild(glass);
      requestAnimationFrame(() => {
        const stBox = document.querySelector('.mj-imsg-stream');
        if (stBox) stBox.scrollTop = stBox.scrollHeight;
      });
      return;
    }
    const card = document.createElement('div');
    card.className = 'mj-paper-wrap' + (state.paper !== 'default' ? ' has-img' : '') + ((state.paper.startsWith('spiral-') || state.paper === 'binder-4ring' || state.paper === 'stitched') ? ' is-spiral' : '');
    if (state.paper !== 'default') {
      if (curPaper[2] === 'gh') {
        if (ghPaperUrls[state.paper]) card.style.backgroundImage = `url("${ghPaperUrls[state.paper]}")`;
        else loadGhPaper(state.paper).then(u => { if (u && card.isConnected) card.style.backgroundImage = `url("${u}")`; });
      } else {
        card.style.backgroundImage = `url('./papers/${state.paper}.jpg')`;
      }
    }
    const head = document.createElement('div');
    head.className = 'mj-paper-head';
    if (state.tab === 'ideas') {
      const ideas = state.data.ideas = state.data.ideas || [];
      head.innerHTML = `<span>💡 想法池 · 以后再说（${ideas.filter(x => x.status !== 'done').length} 条进行中）</span><span>随时丢念头 · 点开细化步骤</span>`;
      card.appendChild(head);

      const addRow = document.createElement('div');
      addRow.className = 'mj-idea-add';
      const addInp = document.createElement('input');
      addInp.className = 'mj-idea-inp';
      addInp.placeholder = '丢一个模糊想法（如：等雨停了想做的事…），回车先存着';
      const addBtn = document.createElement('button');
      addBtn.className = 'mj-btn on';
      addBtn.textContent = '+ 记下';
      const submitIdea = () => {
        const title = addInp.value.trim();
        if (!title) return;
        addInp.value = '';
        const now = Date.now();
        ideas.unshift({ id: 'i' + now.toString(36), title, notes: '', steps: [], status: 'seed', createdAt: now, updatedAt: now });
        scheduleSave();
        render();
      };
      addInp.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) submitIdea(); };
      addBtn.onclick = submitIdea;
      addRow.append(addInp, addBtn);
      card.appendChild(addRow);

      const statusMeta = { seed: ['🌱 刚冒头', 'seed'], plan: ['📝 细化中', 'plan'], done: ['✅ 已完成', 'done'] };
      const activeIdeas = ideas.filter(x => x.status !== 'done');
      const doneIdeas = ideas.filter(x => x.status === 'done');

      const renderIdeaCard = it => {
        const box = document.createElement('div');
        box.className = 'mj-idea-card' + (it.status === 'done' ? ' is-done' : '') + (state.openIdeaId === it.id ? ' is-open' : '');
        const row = document.createElement('div');
        row.className = 'mj-idea-row';
        const stLbl = statusMeta[it.status || 'seed'][0];
        const badge = document.createElement('span');
        badge.className = 'mj-idea-badge';
        badge.textContent = stLbl;
        const ttl = document.createElement('span');
        ttl.className = 'mj-idea-title';
        ttl.textContent = it.title || '未命名想法';
        const steps = Array.isArray(it.steps) ? it.steps : [];
        row.append(badge, ttl);
        if (steps.length) {
          const prog = document.createElement('span');
          prog.className = 'mj-idea-prog';
          prog.textContent = `${steps.filter(s => s.done).length}/${steps.length}`;
          row.appendChild(prog);
        }
        row.onclick = () => {
          state.openIdeaId = state.openIdeaId === it.id ? null : it.id;
          render();
        };
        box.appendChild(row);

        if (state.openIdeaId === it.id) {
          const body = document.createElement('div');
          body.className = 'mj-idea-body';

          const titleEd = document.createElement('input');
          titleEd.className = 'mj-idea-title-ed';
          titleEd.value = it.title || '';
          titleEd.oninput = () => { it.title = titleEd.value; it.updatedAt = Date.now(); scheduleSave(); };
          body.appendChild(titleEd);

          const stBar = document.createElement('div');
          stBar.className = 'mj-idea-stbar';
          [['seed', '🌱 刚冒头'], ['plan', '📝 细化中'], ['done', '✅ 已完成']].forEach(([sk, sl]) => {
            const sb = document.createElement('button');
            sb.className = 'mj-btn' + ((it.status || 'seed') === sk ? ' on' : '');
            sb.textContent = sl;
            sb.onclick = () => { it.status = sk; it.updatedAt = Date.now(); scheduleSave(); render(); };
            stBar.appendChild(sb);
          });
          const aiBtn = document.createElement('button');
          aiBtn.className = 'mj-btn';
          aiBtn.textContent = it._aiLoading ? '✨ 拆解中…' : '✨ AI 拆步骤';
          aiBtn.onclick = async () => {
            const key = localStorage.getItem('mr_gemini_key') || '';
            if (!key) { alert('请先在读书或韩语页右上角填入 Gemini Key'); return; }
            it._aiLoading = true; render();
            try {
              const prompt = `把下面这个模糊想法拆成 3~5 个具体、低门槛的行动小步骤（每步一句话，不要序号前缀，每行一条）：\n想法：${it.title}\n补充备忘：${it.notes || '无'}`;
              const m = localStorage.getItem('mr_gemini_last_ok') || 'gemini-2.5-flash';
              const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.4 } })
              });
              const j = await res.json();
              const txt = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('\n').trim();
              const lines = txt.split(/\r?\n/).map(s => s.replace(/^[\d.\-*•、\s]+/, '').trim()).filter(Boolean).slice(0, 6);
              if (lines.length) {
                it.steps = it.steps || [];
                lines.forEach((ln, idx) => it.steps.push({ id: 's' + (Date.now() + idx).toString(36), text: ln, done: false }));
                if (it.status === 'seed') it.status = 'plan';
                it.updatedAt = Date.now();
                scheduleSave();
              }
            } catch (err) {
              alert('拆解失败：' + (err.message || err));
            } finally {
              delete it._aiLoading; render();
            }
          };
          const delBtn = document.createElement('button');
          delBtn.className = 'mj-btn';
          delBtn.style.color = '#B9382E';
          delBtn.textContent = '🗑';
          delBtn.onclick = () => {
            state.data.ideas = ideas.filter(x => x.id !== it.id);
            state.openIdeaId = null;
            scheduleSave();
            render();
          };
          stBar.append(aiBtn, delBtn);
          body.appendChild(stBar);

          const memo = document.createElement('textarea');
          memo.className = 'mj-idea-memo';
          memo.placeholder = '写点随想、前提条件、灵感碎片（不写也完全没关系）…';
          memo.value = it.notes || '';
          memo.oninput = () => {
            it.notes = memo.value;
            if (it.notes.trim() && it.status === 'seed') it.status = 'plan';
            it.updatedAt = Date.now();
            scheduleSave();
          };
          body.appendChild(memo);

          const stepsBox = document.createElement('div');
          stepsBox.className = 'mj-idea-steps';
          (it.steps || []).forEach(st => {
            const sr = document.createElement('div');
            sr.className = 'mj-step-row' + (st.done ? ' is-done' : '');
            const chk = document.createElement('input');
            chk.type = 'checkbox'; chk.checked = !!st.done;
            chk.onchange = () => { st.done = chk.checked; it.updatedAt = Date.now(); scheduleSave(); render(); };
            const sTxt = document.createElement('input');
            sTxt.className = 'mj-step-txt'; sTxt.value = st.text || '';
            sTxt.oninput = () => { st.text = sTxt.value; it.updatedAt = Date.now(); scheduleSave(); };
            const sDel = document.createElement('button');
            sDel.className = 'mj-btn'; sDel.textContent = '×';
            sDel.onclick = () => { it.steps = it.steps.filter(x => x.id !== st.id); it.updatedAt = Date.now(); scheduleSave(); render(); };
            sr.append(chk, sTxt, sDel);
            stepsBox.appendChild(sr);
          });
          const stepAdd = document.createElement('div');
          stepAdd.className = 'mj-step-add';
          const stepInp = document.createElement('input');
          stepInp.className = 'mj-step-inp';
          stepInp.placeholder = '+ 加一小步（回车添加）…';
          const addStepFn = () => {
            const v = stepInp.value.trim();
            if (!v) return;
            stepInp.value = '';
            it.steps = it.steps || [];
            it.steps.push({ id: 's' + Date.now().toString(36), text: v, done: false });
            if (it.status === 'seed') it.status = 'plan';
            it.updatedAt = Date.now();
            scheduleSave();
            render();
          };
          stepInp.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) addStepFn(); };
          const stepBtn = document.createElement('button'); stepBtn.className = 'mj-btn'; stepBtn.textContent = '+ 一步';
          stepBtn.onclick = addStepFn;
          stepAdd.append(stepInp, stepBtn);
          stepsBox.appendChild(stepAdd);
          body.appendChild(stepsBox);

          box.appendChild(body);
        }
        return box;
      };

      if (!ideas.length) {
        const emp = document.createElement('div');
        emp.className = 'mj-idea-empty';
        emp.textContent = '现在还没有囤想法，上面敲一句话就能先存住。';
        card.appendChild(emp);
      } else {
        activeIdeas.forEach(it => card.appendChild(renderIdeaCard(it)));
        if (doneIdeas.length) {
          const doneTog = document.createElement('button');
          doneTog.className = 'mj-btn';
          doneTog.style.marginTop = '10px';
          doneTog.textContent = `${state.showDoneIdeas ? '▾' : '▸'} 已完成（${doneIdeas.length}）`;
          doneTog.onclick = () => { state.showDoneIdeas = !state.showDoneIdeas; render(); };
          card.appendChild(doneTog);
          if (state.showDoneIdeas) doneIdeas.forEach(it => card.appendChild(renderIdeaCard(it)));
        }
      }

      const foot = document.createElement('div');
      foot.className = 'mj-foot';
      const syncB = document.createElement('button'); syncB.className = 'mj-btn'; syncB.textContent = '🔄 立即同步';
      syncB.onclick = pushToCloud;
      const stEl = document.createElement('span'); stEl.className = 'mj-status'; stEl.textContent = state.status;
      foot.append(syncB, stEl);
      card.appendChild(foot);
      shell.appendChild(card);
      return;
    }

    head.innerHTML = `<span>${periodKey(state.tab, state.date)}</span><span>手帐同步 · 与 Obsidian 互通</span>`;
    card.appendChild(head);

    const ta = document.createElement('textarea');
    ta.className = 'mj-ta';
    ta.placeholder = '写下今天的想法、心情或小碎片…（会自动保存并同步到 Obsidian）';
    ta.value = curEntry.text || '';
    ta.oninput = () => {
      state.data.entries[fullKey] = { text: ta.value, updatedAt: Date.now() };
      localStorage.setItem('mr_journal_local', JSON.stringify(state.data));
      state.status = '保存中…'; renderStatus();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => pushToCloud(), 900);
    };
    card.appendChild(ta);

    const foot = document.createElement('div');
    foot.className = 'mj-foot';
    const syncB = document.createElement('button'); syncB.className = 'mj-btn'; syncB.textContent = '🔄 立即同步';
    syncB.onclick = () => pushToCloud();
    foot.appendChild(syncB);
    const stEl = document.createElement('span'); stEl.className = 'mj-status'; stEl.textContent = state.status;
    foot.appendChild(stEl);
    card.appendChild(foot);
    shell.appendChild(card);

    const recentKeys = Object.keys(state.data.entries).filter(k => k.startsWith(state.tab + ':') && (state.data.entries[k].text || '').trim()).sort().reverse().slice(0, 12);
    if (recentKeys.length) {
      const rec = document.createElement('div');
      rec.className = 'mj-recent';
      recentKeys.forEach(k => {
        const pk = k.split(':')[1];
        const p = document.createElement('button');
        p.className = 'mj-pill' + (k === fullKey ? ' on' : '');
        p.textContent = pk;
        p.onclick = () => { if (state.tab === 'daily') { state.date = pk; render(); } };
        rec.appendChild(p);
      });
      shell.appendChild(rec);
    }
  }

  let lastWide = window.innerWidth >= 760;
  window.addEventListener('resize', () => {
    const nowWide = window.innerWidth >= 760;
    if (nowWide !== lastWide) { lastWide = nowWide; render(); }
  });
  render();
  ensureFont(state.font).then(() => render());
  syncFromCloud();
})();
