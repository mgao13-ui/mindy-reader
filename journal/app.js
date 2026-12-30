(function () {
  'use strict';
  const OWNER = 'mgao13-ui';
  const DATA_REPO = 'mindy-reader-app';
  const JOURNAL_PATH = 'data/journal-data.json';

  function todayKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
  async function loadHandFont(fam, repoPath) {
    const tok = ghToken();
    if (!tok) return;
    try {
      const res = await fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/contents/${encodeURIComponent(repoPath).replace(/%2F/g, '/')}`, {
        headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github.raw' },
      });
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      const ff = new FontFace(fam, buf, { style: 'normal', weight: '400' });
      await ff.load();
      document.fonts.add(ff);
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
    date: todayKey(),
    darkMode: localStorage.getItem('mr_journal_theme') || localStorage.getItem('mr_global_theme') || (localStorage.getItem('mr_journal_dark') === '1' ? 'dark' : 'auto'),
    font: localStorage.getItem('mr_journal_font') || 'weiwandai',
    paper: localStorage.getItem('mr_journal_paper') || 'paper-cream',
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
      weiwandai: `'MRJHandWeiwandai', 'MRJHandMy', 'PingFang SC', serif`,
      my: `'MRJHandMy', 'MRJHandWeiwandai', 'PingFang SC', serif`,
      danren: `'MRJHandDanren', 'MRJHandMy', 'PingFang SC', serif`,
      ziyoushi: `'MRJHandZiyoushi', 'MRJHandMy', 'PingFang SC', serif`,
    };
    document.documentElement.style.setProperty('--hand-font', map[state.font] || map.weiwandai);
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
    const shell = document.createElement('div');
    shell.className = 'mj-shell';
    root.appendChild(shell);

    const top = document.createElement('div');
    top.className = 'mj-top';
    top.innerHTML = `<span class="mj-title">📔 手帐日记</span>`;
    [['📚 读书', '../'], ['🇰🇷 韩语', '../korean/']].forEach(([lbl, href]) => {
      const b = document.createElement('button');
      b.className = 'mj-btn'; b.textContent = lbl;
      b.onclick = () => { location.href = href; };
      top.appendChild(b);
    });
    const darkBtn = document.createElement('button');
    darkBtn.className = 'mj-btn';
    darkBtn.textContent = state.darkMode === 'auto' ? '🖥️ 跟随' : (state.darkMode === 'dark' ? '🌙 夜纸' : '☀️ 日纸');
    darkBtn.onclick = () => {
      state.darkMode = state.darkMode === 'auto' ? 'light' : (state.darkMode === 'light' ? 'dark' : 'auto');
      localStorage.setItem('mr_journal_theme', state.darkMode);
      render();
    };
    top.appendChild(darkBtn);
    const refBtn = document.createElement('button');
    refBtn.className = 'mj-btn';
    refBtn.textContent = '↻ 刷新';
    refBtn.title = '刷新网页并拉取最新版本';
    refBtn.onclick = async () => {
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
    top.appendChild(refBtn);
    shell.appendChild(top);

    const tabs = document.createElement('div');
    tabs.className = 'mj-tabs';
    [['daily', '日记'], ['weekly', '周记'], ['monthly', '月记'], ['quarterly', '季度记'], ['yearly', '年记'], ['ideas', '💡 想法池']].forEach(([k, lbl]) => {
      const b = document.createElement('button');
      b.className = 'mj-btn' + (state.tab === k ? ' on' : ''); b.textContent = lbl;
      b.onclick = () => { state.tab = k; render(); };
      tabs.appendChild(b);
    });
    shell.appendChild(tabs);

    if (state.tab !== 'ideas') {
      const dbar = document.createElement('div');
      dbar.className = 'mj-date-bar';
      const prev = document.createElement('button'); prev.className = 'mj-btn'; prev.textContent = '‹ 前一天';
      prev.onclick = () => { state.date = shiftDay(state.date, -1); render(); };
      const inp = document.createElement('input'); inp.type = 'date'; inp.className = 'mj-date-input'; inp.value = state.date;
      inp.onchange = () => { if (inp.value) { state.date = inp.value; render(); } };
      const next = document.createElement('button'); next.className = 'mj-btn'; next.textContent = '后一天 ›';
      next.onclick = () => { state.date = shiftDay(state.date, 1); render(); };
      const todayB = document.createElement('button'); todayB.className = 'mj-btn'; todayB.textContent = '今天';
      todayB.onclick = () => { state.date = todayKey(); render(); };
      dbar.append(prev, inp, next, todayB);
      shell.appendChild(dbar);
    }

    const paperBar = document.createElement('div');
    paperBar.className = 'mj-paper-bar';
    const pSel = document.createElement('select');
    pSel.className = 'mj-sel';
    PAPERS.forEach(([pid, plbl]) => {
      const opt = document.createElement('option');
      opt.value = pid; opt.textContent = `📄 ${plbl}`;
      if (state.paper === pid) opt.selected = true;
      pSel.appendChild(opt);
    });
    pSel.onchange = async () => {
      const pid = pSel.value;
      const item = PAPERS.find(x => x[0] === pid);
      state.paper = pid; localStorage.setItem('mr_journal_paper', pid);
      if (item && item[2] === 'gh' && !ghPaperUrls[pid]) await loadGhPaper(pid);
      render();
    };
    paperBar.appendChild(pSel);

    const fSel = document.createElement('select');
    fSel.className = 'mj-sel';
    [['weiwandai', '未完待续'], ['my', '默认手写'], ['danren', '淡人'], ['ziyoushi', '自由诗']].forEach(([fid, flbl]) => {
      const opt = document.createElement('option');
      opt.value = fid; opt.textContent = `✍️ ${flbl}`;
      if (state.font === fid) opt.selected = true;
      fSel.appendChild(opt);
    });
    fSel.onchange = async () => {
      state.font = fSel.value; localStorage.setItem('mr_journal_font', state.font);
      await ensureFont(state.font); render();
    };
    paperBar.appendChild(fSel);
    shell.appendChild(paperBar);

    const fullKey = `${state.tab}:${periodKey(state.tab, state.date)}`;
    const curEntry = state.data.entries[fullKey] || { text: '' };

    const curPaper = PAPERS.find(x => x[0] === state.paper) || PAPERS[0];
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

  render();
  ensureFont(state.font).then(() => render());
  syncFromCloud();
})();
