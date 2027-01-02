(function () {
  'use strict';
  const OWNER = 'mgao13-ui';
  const DATA_REPO = 'mindy-reader-app';
  const DOCS_PATH = 'data/docs-data.json';

  const ghToken = () => localStorage.getItem('mr_gh_token') || '';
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

  const state = {
    docs: [],
    activeId: null,
    view: 'home',
    editMode: false,
    lang: localStorage.getItem('mr_docs_lang') || 'zh',
    activeFolder: 'ALL',
    customFolders: (() => {
      try {
        const arr = JSON.parse(localStorage.getItem('mr_docs_folders') || '[]');
        return Array.isArray(arr) && arr.length ? arr : ['5042 ABA', 'Session Notes'];
      } catch { return ['5042 ABA', 'Session Notes']; }
    })(),
    rawMode: false,
    query: '',
    sideOpen: window.innerWidth >= 900,
    collapsed: {},
    openMenu: null,
    sha: null,
    status: '就绪',
    dark: localStorage.getItem('mr_global_theme') === 'dark' ||
      (localStorage.getItem('mr_global_theme') !== 'light' && window.matchMedia?.('(prefers-color-scheme: dark)').matches),
  };

  const t = (zh, en) => (state.lang === 'en' ? en : zh);
  const defaultEditFor = () => false;

  function getAllFolders() {
    const s = new Set(state.customFolders);
    for (const d of state.docs) if (d.folder) s.add(d.folder);
    return Array.from(s);
  }

  const FONT_MAP = {
    sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif',
    times: '"Times New Roman", "Noto Serif SC", Times, serif',
    arial: 'Arial, "Helvetica Neue", "PingFang SC", sans-serif',
    georgia: 'Georgia, "Noto Serif SC", serif',
    inter: '"Inter", "PingFang SC", sans-serif',
    roboto: '"Roboto", "PingFang SC", sans-serif',
    opensans: '"Open Sans", "PingFang SC", sans-serif',
    lato: '"Lato", "PingFang SC", sans-serif',
    montserrat: '"Montserrat", "PingFang SC", sans-serif',
    merriweather: '"Merriweather", "Noto Serif SC", serif',
    lora: '"Lora", "Noto Serif SC", serif',
    playfair: '"Playfair Display", "Noto Serif SC", serif',
    serif: '"Songti SC", "Noto Serif SC", Georgia, serif',
    mono: '"JetBrains Mono", ui-monospace, "Courier New", monospace',
  };

  const FONT_OPTIONS = [
    ['sans', '默认黑体', 'Default Sans'],
    ['times', 'Times New Roman (学术)', 'Times New Roman'],
    ['arial', 'Arial', 'Arial'],
    ['georgia', 'Georgia', 'Georgia'],
    ['inter', 'Inter', 'Inter'],
    ['roboto', 'Roboto', 'Roboto'],
    ['opensans', 'Open Sans', 'Open Sans'],
    ['lato', 'Lato', 'Lato'],
    ['montserrat', 'Montserrat', 'Montserrat'],
    ['merriweather', 'Merriweather', 'Merriweather'],
    ['lora', 'Lora', 'Lora'],
    ['playfair', 'Playfair Display', 'Playfair Display'],
    ['serif', '宋体 / Noto Serif', 'Songti / Serif'],
    ['mono', 'JetBrains Mono / 等宽', 'JetBrains Mono'],
  ];

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function inlineMdToHtml(s) {
    let h = esc(s);
    // Preserve explicit <u> and <mark> tags if saved inside md
    h = h.replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, '<u>$1</u>');
    h = h.replace(/&lt;mark((?:\s+(?:class|style)=&quot;[^&"]*?&quot;)*)\s*&gt;([\s\S]*?)&lt;\/mark&gt;/g, (_, attrs, txt) => {
      const cleanAttrs = attrs.replace(/&quot;/g, '"');
      return `<mark${cleanAttrs}>${txt}</mark>`;
    });
    h = h.replace(/==(.+?)==/g, '<mark>$1</mark>');
    h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/\*(.+?)\*/g, '<em>$1</em>');
    h = h.replace(/~~(.+?)~~/g, '<del>$1</del>');
    h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
    h = h.replace(/\[\[([^\]]+)\]\]/g, '<span class="md-wikilink" contenteditable="false" data-wikilink="$1">🔗 $1</span>');
    return h;
  }

  function mdToHtml(md) {
    const lines = String(md || '').split(/\r?\n/);
    const out = [];
    let i = 0;

    const parseTable = () => {
      const splitC = r => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => inlineMdToHtml(c.trim()));
      const ths = splitC(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        rows.push(splitC(lines[i]));
        i++;
      }
      return `<table><thead><tr>${ths.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    };

    const parseList = () => {
      const stack = []; // { type: 'ul'|'ol', indent: number }
      let html = '';
      const closeTo = (indent) => {
        while (stack.length && stack[stack.length - 1].indent > indent) {
          html += `</${stack.pop().type}>`;
        }
      };
      while (i < lines.length) {
        const mTask = lines[i].match(/^(\s*)[-*]\s+\[([ xX])\]\s*(.*)$/);
        const mUl = !mTask && lines[i].match(/^(\s*)[-*]\s+(.*)$/);
        const mOl = !mTask && !mUl && lines[i].match(/^(\s*)\d+\.\s+(.*)$/);
        if (!mTask && !mUl && !mOl) break;
        const indent = (mTask || mUl || mOl)[1].length;
        const type = mOl ? 'ol' : 'ul';
        closeTo(indent);
        if (!stack.length || stack[stack.length - 1].indent < indent || stack[stack.length - 1].type !== type) {
          if (stack.length && stack[stack.length - 1].indent === indent && stack[stack.length - 1].type !== type) {
            html += `</${stack.pop().type}>`;
          }
          stack.push({ type, indent });
          html += `<${type}>`;
        }
        if (mTask) {
          const checked = mTask[2].toLowerCase() === 'x' ? ' checked' : '';
          html += `<li class="md-task-li"><input type="checkbox"${checked} /><span>${inlineMdToHtml(mTask[3]) || '<br>'}</span></li>`;
        } else {
          const txt = (mUl || mOl)[2];
          html += `<li>${inlineMdToHtml(txt) || '<br>'}</li>`;
        }
        i++;
      }
      while (stack.length) html += `</${stack.pop().type}>`;
      return html;
    };

    while (i < lines.length) {
      const ln = lines[i];
      if (/^\s*\|.*\|\s*$/.test(ln) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        out.push(parseTable());
        continue;
      }
      if (/^\s*(?:[-*]\s+(?:\[[ xX]\]\s*)?|\d+\.\s+)/.test(ln)) {
        out.push(parseList());
        continue;
      }
      if (/^#{1,3}\s+/.test(ln)) {
        const lv = ln.match(/^(#{1,3})/)[1].length;
        out.push(`<h${lv}>${inlineMdToHtml(ln.replace(/^#{1,3}\s+/, ''))}</h${lv}>`);
      } else if (/^---+$/.test(ln.trim())) {
        out.push('<hr />');
      } else if (/^>\s*/.test(ln)) {
        const bqLines = [];
        while (i < lines.length && /^>\s*/.test(lines[i])) {
          bqLines.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        const first = (bqLines[0] || '').trim();
        const mCall = first.match(/^\[!([A-Za-z]+)\]\s*(.*)$/);
        if (mCall) {
          const kind = mCall[1].toLowerCase();
          const label = mCall[2] || mCall[1].toUpperCase();
          const bodyHtml = bqLines.length > 1 ? mdToHtml(bqLines.slice(1).join('\n')) : '';
          out.push(`<blockquote class="md-callout md-callout-${kind}" data-callout="${mCall[1]}"><div class="md-callout-title">${esc(label)}</div>${bodyHtml}</blockquote>`);
        } else {
          out.push(`<blockquote>${mdToHtml(bqLines.join('\n'))}</blockquote>`);
        }
        continue;
      } else if (!ln.trim()) {
        out.push('<p><br></p>');
      } else {
        out.push(`<p>${inlineMdToHtml(ln)}</p>`);
      }
      i++;
    }
    return out.join('') || '<p><br></p>';
  }

  function inlineDomToMd(node) {
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (tag === 'br') return '';
    if (node.dataset && node.dataset.wikilink) return `[[${node.dataset.wikilink}]]`;
    let inner = '';
    for (const ch of node.childNodes) inner += inlineDomToMd(ch);
    if (tag === 'strong' || tag === 'b') return inner ? `**${inner}**` : '';
    if (tag === 'em' || tag === 'i') return inner ? `*${inner}*` : '';
    if (tag === 'del' || tag === 's' || tag === 'strike') return inner ? `~~${inner}~~` : '';
    if (tag === 'u') return inner ? `<u>${inner}</u>` : '';
    if (tag === 'code') return inner ? `\`${inner}\`` : '';
    if (tag === 'mark') {
      const cls = node.getAttribute('class') || '';
      const bg = node.style?.backgroundColor || node.style?.background;
      if (cls) return `<mark class="${cls}">${inner}</mark>`;
      if (bg && bg !== 'rgb(255, 243, 163)' && bg !== '#FFF3A3') return `<mark style="background:${bg}">${inner}</mark>`;
      return inner ? `==${inner}==` : '';
    }
    if (tag === 'span') {
      const bg = node.style?.backgroundColor;
      if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
        return `<mark style="background:${bg}">${inner}</mark>`;
      }
    }
    return inner;
  }

  function listDomToMd(listEl, depth) {
    const pad = '  '.repeat(depth);
    const isOl = listEl.tagName.toLowerCase() === 'ol';
    const out = [];
    let idx = 1;
    for (const child of listEl.children) {
      const tag = child.tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') {
        out.push(listDomToMd(child, depth + 1));
        continue;
      }
      if (tag !== 'li') continue;
      const cb = child.querySelector(':scope > input[type="checkbox"]');
      let textParts = [];
      let subLists = [];
      for (const n of child.childNodes) {
        if (n.nodeType === 1 && (n.tagName.toLowerCase() === 'ul' || n.tagName.toLowerCase() === 'ol')) {
          subLists.push(listDomToMd(n, depth + 1));
        } else if (n.nodeType === 1 && n.tagName.toLowerCase() === 'input') {
          continue;
        } else {
          textParts.push(inlineDomToMd(n));
        }
      }
      const lineTxt = textParts.join('').trim();
      if (cb) {
        out.push(`${pad}- [${cb.checked ? 'x' : ' '}] ${lineTxt}`);
      } else if (isOl) {
        out.push(`${pad}${idx}. ${lineTxt}`);
        idx++;
      } else {
        out.push(`${pad}- ${lineTxt}`);
      }
      for (const sub of subLists) if (sub) out.push(sub);
    }
    return out.join('\n');
  }

  function tableDomToMd(tbl) {
    const rows = Array.from(tbl.querySelectorAll('tr'));
    if (!rows.length) return '';
    const serializeRow = tr => '| ' + Array.from(tr.children).map(c => inlineDomToMd(c).replace(/\|/g, '\\|').trim()).join(' | ') + ' |';
    const head = serializeRow(rows[0]);
    const colCount = Math.max(1, rows[0].children.length);
    const sep = '| ' + Array(colCount).fill('---').join(' | ') + ' |';
    const body = rows.slice(1).map(serializeRow);
    return [head, sep, ...body].join('\n');
  }

  function htmlToMd(root) {
    const blocks = [];
    for (const node of root.childNodes) {
      if (node.nodeType === 3) {
        const t = (node.nodeValue || '').trim();
        if (t) blocks.push(t);
        continue;
      }
      if (node.nodeType !== 1) continue;
      const tag = node.tagName.toLowerCase();
      if (tag === 'h1') blocks.push(`# ${inlineDomToMd(node).trim()}`);
      else if (tag === 'h2') blocks.push(`## ${inlineDomToMd(node).trim()}`);
      else if (tag === 'h3') blocks.push(`### ${inlineDomToMd(node).trim()}`);
      else if (tag === 'blockquote') {
        const cType = node.dataset?.callout;
        if (cType) {
          const clone = node.cloneNode(true);
          const titleEl = clone.querySelector(':scope > .md-callout-title');
          const titleTxt = titleEl ? titleEl.textContent.trim() : '';
          if (titleEl) titleEl.remove();
          const header = titleTxt.toUpperCase() === cType.toUpperCase() ? `[!${cType}]` : `[!${cType}] ${titleTxt}`;
          const innerMd = htmlToMd(clone);
          const linesOut = [header, ...(innerMd ? innerMd.split('\n') : [])];
          blocks.push(linesOut.map(l => `> ${l}`).join('\n'));
        } else {
          const innerMd = htmlToMd(node).trim();
          blocks.push(innerMd.split('\n').map(l => `> ${l}`).join('\n'));
        }
      }
      else if (tag === 'hr') blocks.push('---');
      else if (tag === 'ul' || tag === 'ol') blocks.push(listDomToMd(node, 0));
      else if (tag === 'table') blocks.push(tableDomToMd(node));
      else {
        const txt = inlineDomToMd(node).replace(/\u00a0/g, ' ').trimRight();
        blocks.push(txt);
      }
    }
    return blocks.join('\n').replace(/\n{3,}/g, '\n\n');
  }

  function getDoc(id) {
    return state.docs.find(d => d.id === id) || null;
  }

  function extractWikiLinks(doc) {
    const titles = new Set();
    const re = /\[\[([^\]]+)\]\]/g;
    let m;
    while ((m = re.exec(doc.content || ''))) titles.add(m[1].trim());
    return Array.from(titles).map(t => state.docs.find(d => d.title === t || d.id === t)).filter(Boolean);
  }

  function getLinkedDocs(doc) {
    const ids = new Set(Array.isArray(doc.links) ? doc.links : []);
    for (const d of extractWikiLinks(doc)) ids.add(d.id);
    ids.delete(doc.id);
    return Array.from(ids).map(getDoc).filter(Boolean);
  }

  function getBacklinks(doc) {
    return state.docs.filter(other => {
      if (other.id === doc.id) return false;
      const outIds = new Set(Array.isArray(other.links) ? other.links : []);
      if (outIds.has(doc.id)) return true;
      return (other.content || '').includes(`[[${doc.title}]]`);
    });
  }

  function getChildren(parentId) {
    return state.docs.filter(d => d.parentId === parentId);
  }

  function getDescendants(docId, seen = new Set()) {
    for (const c of getChildren(docId)) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        getDescendants(c.id, seen);
      }
    }
    return seen;
  }

  function getBreadcrumb(doc) {
    const chain = [];
    const seen = new Set();
    let cur = doc;
    while (cur && !seen.has(cur.id)) {
      chain.unshift(cur);
      seen.add(cur.id);
      cur = cur.parentId ? getDoc(cur.parentId) : null;
    }
    return chain;
  }

  const DRAFT_KEY = 'mr_docs_draft_v1';

  function readLocalDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function writeLocalDraft(dirty) {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        docs: state.docs,
        dirty: !!dirty,
        savedAt: new Date().toISOString(),
      }));
    } catch {}
  }

  function mergeDocsByTime(remoteDocs, localDocs) {
    const map = new Map();
    for (const d of (remoteDocs || [])) map.set(d.id, d);
    for (const l of (localDocs || [])) {
      const r = map.get(l.id);
      if (!r || (l.updatedAt || '') >= (r.updatedAt || '')) map.set(l.id, l);
    }
    return Array.from(map.values());
  }

  function updateStatusUi(txt) {
    state.status = txt;
    const stEl = document.querySelector('.md-status');
    if (stEl) stEl.textContent = txt;
  }

  async function uploadDocs() {
    const tok = ghToken();
    if (!tok) { updateStatusUi('💾 已存本地（未设 Token）'); return false; }
    if (!navigator.onLine) { updateStatusUi('💾 已存本地（离线，联网自动传）'); return false; }
    try {
      updateStatusUi('☁️ 上传中…');
      const res = await fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/contents/${DOCS_PATH}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Sync docs-data.json',
          content: b64Encode(JSON.stringify({ docs: state.docs }, null, 2)),
          ...(state.sha ? { sha: state.sha } : {}),
        }),
      });
      if (res.status === 409) {
        // Remote changed on another device: fetch latest, merge, and retry once
        const gRes = await fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/contents/${DOCS_PATH}?t=${Date.now()}`, {
          headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json' },
        });
        if (gRes.ok) {
          const gj = await gRes.json();
          state.sha = gj.sha;
          const remoteParsed = JSON.parse(b64Decode(gj.content));
          state.docs = mergeDocsByTime(remoteParsed.docs, state.docs);
          const retry = await fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/contents/${DOCS_PATH}`, {
            method: 'PUT',
            headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: 'Sync docs-data.json (merged)',
              content: b64Encode(JSON.stringify({ docs: state.docs }, null, 2)),
              sha: state.sha,
            }),
          });
          if (retry.ok) {
            const rj = await retry.json();
            state.sha = rj?.content?.sha || state.sha;
            writeLocalDraft(false);
            updateStatusUi('☁️ 已同步');
            return true;
          }
        }
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      state.sha = j?.content?.sha || state.sha;
      writeLocalDraft(false);
      updateStatusUi('☁️ 已同步');
      return true;
    } catch (e) {
      writeLocalDraft(true);
      updateStatusUi('💾 已存本地（待联网上传）');
      return false;
    }
  }

  async function loadDocs() {
    const draft = readLocalDraft();
    if (draft && Array.isArray(draft.docs) && draft.docs.length) {
      state.docs = draft.docs;
      if (!state.activeId && state.docs.length) state.activeId = state.docs[0].id;
      render();
    }
    const tok = ghToken();
    if (!tok) {
      updateStatusUi(state.docs.length ? '💾 本地模式（未设 Token）' : '未设 Token');
      return;
    }
    if (!navigator.onLine) {
      updateStatusUi('💾 离线模式（每30秒存本地）');
      return;
    }
    try {
      updateStatusUi('加载中…');
      const res = await fetch(`https://api.github.com/repos/${OWNER}/${DATA_REPO}/contents/${DOCS_PATH}?t=${Date.now()}`, {
        headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      state.sha = j.sha;
      const parsed = JSON.parse(b64Decode(j.content));
      const remoteDocs = Array.isArray(parsed.docs) ? parsed.docs : [];
      if (draft && draft.dirty && Array.isArray(draft.docs)) {
        state.docs = mergeDocsByTime(remoteDocs, draft.docs);
        if (!state.activeId && state.docs.length) state.activeId = state.docs[0].id;
        render();
        await uploadDocs();
        return;
      }
      state.docs = remoteDocs;
      if (!state.activeId && state.docs.length) state.activeId = state.docs[0].id;
      writeLocalDraft(false);
      updateStatusUi('☁️ 已同步');
    } catch (e) {
      updateStatusUi(state.docs.length ? '💾 已存本地（待联网上传）' : '加载失败');
    }
    render();
  }

  let saveT = null;
  function scheduleSave() {
    writeLocalDraft(true);
    clearTimeout(saveT);
    updateStatusUi(navigator.onLine ? '💾 已存本地，准备同步…' : '💾 已存本地（待联网上传）');
    saveT = setTimeout(() => { uploadDocs(); }, 1200);
  }

  function createDoc({ title, folder, parentId, template }) {
    const id = 'doc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const parent = parentId ? getDoc(parentId) : null;
    const today = new Date().toLocaleDateString('sv-SE');
    let content = '';
    if (template === 'session') {
      content = `# ${title}\n\n- 日期：${today}\n- 来访者 / 主题：\n- [ ] 待办跟进\n\n## 本次观察与记录\n\n\n## 下一步计划\n`;
    } else if (template === '3x3') {
      content = `# ${title}\n\n> 关联页：一主干 + 多分支 + 相互关联\n\n| 维度 | 核心内容 | 关联文档 |\n| --- | --- | --- |\n| 1. 概念 |  |  |\n| 2. 案例 |  |  |\n| 3. 复盘 |  |  |\n`;
    } else {
      content = `# ${title}\n\n`;
    }
    const newDoc = {
      id,
      title,
      folder: parent ? parent.folder : (folder || 'Session Notes'),
      parentId: parent ? parent.id : null,
      links: [],
      content,
      updatedAt: new Date().toISOString(),
    };
    state.docs.unshift(newDoc);
    state.activeId = id;
    state.view = 'doc';
    state.editMode = true;
    state.rawMode = false;
    if (parent) state.collapsed[parent.id] = false;
    state.openMenu = null;
    scheduleSave();
    render();
  }

  function downloadFile(filename, mime, text) {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function exportDoc(doc, kind) {
    const safeName = (doc.title || 'document').replace(/[\\/:*?"<>|]/g, '_');
    if (kind === 'md') {
      downloadFile(`${safeName}.md`, 'text/markdown;charset=utf-8', doc.content || '');
    } else if (kind === 'doc') {
      const ff = FONT_MAP[doc.font || 'sans'] || FONT_MAP.sans;
      const fz = (doc.fontSize || 15.5) + 'px';
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>body{font-family:${ff};font-size:${fz};line-height:1.7;max-width:780px;margin:24px auto;}table{border-collapse:collapse;width:100%;}th,td{border:1px solid #ccc;padding:6px 10px;}th{background:#f5f5f5;}blockquote{border-left:3px solid #1A73E8;padding-left:12px;color:#555;}mark{background:#FFF3A3;}</style></head><body>${mdToHtml(doc.content || '')}</body></html>`;
      downloadFile(`${safeName}.doc`, 'application/msword;charset=utf-8', html);
    } else if (kind === 'pdf') {
      document.body.classList.remove('is-print-clean');
      setTimeout(() => window.print(), 60);
    } else if (kind === 'pdf_clean') {
      document.body.classList.add('is-print-clean');
      setTimeout(() => {
        window.print();
        setTimeout(() => document.body.classList.remove('is-print-clean'), 400);
      }, 60);
    } else if (kind === 'copy') {
      navigator.clipboard?.writeText(doc.content || '');
      state.status = '已复制 Markdown';
      const stEl = document.querySelector('.md-status');
      if (stEl) stEl.textContent = state.status;
    }
    state.openMenu = null;
    render();
  }

  function stripMdPreview(md) {
    return String(md || '')
      .replace(/<[^>]+>/g, '')
      .replace(/^\s*\|[\s:|-]+\|\s*$/gm, '')
      .replace(/\[![A-Za-z]+\]\s*/g, '')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^\s*[-*]\s+\[[ xX]\]\s*/gm, '')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\|/g, ' ')
      .replace(/[*_`~=>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140) || t('空白文档', 'Empty document');
  }

  function renderHome(root) {
    const wrap = document.createElement('div');
    wrap.className = 'md-home';

    const top = document.createElement('div');
    top.className = 'md-home-top';
    const brand = document.createElement('div');
    brand.className = 'md-home-brand'; brand.textContent = t('文档', 'Docs');

    const search = document.createElement('input');
    search.className = 'md-home-search'; search.placeholder = t('搜索全部文档标题、关键词或文件夹…', 'Search docs, keywords, or folders…');
    search.value = state.query;

    const st = document.createElement('span');
    st.className = 'md-status'; st.textContent = state.status;
    const langBtn = document.createElement('button');
    langBtn.className = 'md-btn'; langBtn.textContent = state.lang === 'en' ? '中文' : 'EN';
    langBtn.onclick = () => {
      state.lang = state.lang === 'en' ? 'zh' : 'en';
      localStorage.setItem('mr_docs_lang', state.lang);
      render();
    };
    const themeBtn = document.createElement('button');
    themeBtn.className = 'md-icon-btn'; themeBtn.textContent = state.dark ? '☀️' : '🌙';
    themeBtn.onclick = () => {
      state.dark = !state.dark;
      localStorage.setItem('mr_global_theme', state.dark ? 'dark' : 'light');
      render();
    };
    const verSpan = document.createElement('span');
    verSpan.textContent = 'v377';
    verSpan.style.cssText = 'font-size:11px;color:var(--muted);padding:0 4px;opacity:0.75;flex-shrink:0;';
    top.append(brand, search, st, langBtn, themeBtn, verSpan);
    wrap.appendChild(top);

    const body = document.createElement('div');
    body.className = 'md-home-body';
    const inner = document.createElement('div');
    inner.className = 'md-home-wrap';

    // 1. Start a new document (Google Docs style templates)
    const tTitle = document.createElement('div');
    tTitle.className = 'md-home-sec-title'; tTitle.textContent = t('开始新文档', 'Start a new document');
    inner.appendChild(tTitle);

    const tplRow = document.createElement('div');
    tplRow.className = 'md-tpl-row';
    const targetFolder = state.activeFolder === 'ALL' ? 'Session Notes' : state.activeFolder;
    const templates = [
      ['📄', t('空白文档', 'Blank Doc'), t(`新建到「${targetFolder}」`, `New in "${targetFolder}"`), () => createDoc({ title: t('未命名文档', 'Untitled Document'), folder: targetFolder, template: 'blank' })],
      ['📝', 'Session Note', t('日期 / 观察 / 待办模板', 'Date / Observations / Tasks'), () => createDoc({ title: 'Session Note ' + new Date().toLocaleDateString('sv-SE'), folder: 'Session Notes', template: 'session' })],
      ['⊞', t('关联页', 'Linked Page'), t('维度拆解 + 关联矩阵', 'Dimensions + Linked Docs'), () => createDoc({ title: t('关联专题页', 'Linked Doc'), folder: targetFolder, template: '3x3' })],
      ['📁', t('新建固定文件夹', 'New Folder'), t('按课程或工作项目分类', 'Organize by course or project'), () => {
        const name = prompt(t('输入新文件夹名称（如：ABA 案例 / 工作笔记）：', 'Enter new folder name:'));
        if (name && name.trim()) {
          const clean = name.trim();
          if (!state.customFolders.includes(clean)) {
            state.customFolders.push(clean);
            localStorage.setItem('mr_docs_folders', JSON.stringify(state.customFolders));
          }
          state.activeFolder = clean;
          render();
        }
      }],
    ];
    for (const [ico, name, desc, fn] of templates) {
      const c = document.createElement('button');
      c.className = 'md-tpl-card';
      c.innerHTML = `<div class="md-tpl-ico">${ico}</div><div class="md-tpl-name">${esc(name)}</div><div class="md-tpl-desc">${esc(desc)}</div>`;
      c.onclick = fn;
      tplRow.appendChild(c);
    }
    inner.appendChild(tplRow);

    // 2. Pinned Folders
    const fTitle = document.createElement('div');
    fTitle.className = 'md-home-sec-title'; fTitle.textContent = t('固定文件夹', 'Folders');
    inner.appendChild(fTitle);

    const fRow = document.createElement('div');
    fRow.className = 'md-folder-row';
    const folders = getAllFolders();
    const allBtn = document.createElement('button');
    allBtn.className = 'md-folder-pill' + (state.activeFolder === 'ALL' ? ' on' : '');
    allBtn.textContent = t(`📚 全部文档 (${state.docs.length})`, `📚 All Docs (${state.docs.length})`);
    allBtn.onclick = () => { state.activeFolder = 'ALL'; render(); };
    fRow.appendChild(allBtn);

    for (const f of folders) {
      const cnt = state.docs.filter(d => (d.folder || '默认') === f).length;
      const b = document.createElement('button');
      b.className = 'md-folder-pill' + (state.activeFolder === f ? ' on' : '');
      b.textContent = `📁 ${f} (${cnt})`;
      b.onclick = () => { state.activeFolder = f; render(); };
      fRow.appendChild(b);
    }
    const gdrivePill = document.createElement('button');
    gdrivePill.className = 'md-folder-pill';
    gdrivePill.textContent = '☁️ Google Drive（多账号预留）';
    gdrivePill.onclick = () => alert('Google Drive 多账号区已预留：可分别挂载个人号与工作号目录，与本地 Markdown 文档并行使用。');
    fRow.appendChild(gdrivePill);
    inner.appendChild(fRow);

    // 3. Docs Grid
    const dTitle = document.createElement('div');
    dTitle.className = 'md-home-sec-title';
    const grid = document.createElement('div');
    grid.className = 'md-doc-grid';

    const renderGrid = () => {
      grid.innerHTML = '';
      const q = state.query.trim().toLowerCase();
      const filtered = state.docs
        .filter(d => state.activeFolder === 'ALL' || (d.folder || '默认') === state.activeFolder)
        .filter(d => !q || (d.title + ' ' + (d.content || '') + ' ' + (d.folder || '')).toLowerCase().includes(q))
        .slice()
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

      dTitle.textContent = `${state.activeFolder === 'ALL' ? t('最近文档', 'Recent Docs') : '📁 ' + state.activeFolder} (${filtered.length})`;
      if (!filtered.length) {
        grid.innerHTML = `<div style="color:var(--muted);font-size:13px;padding:24px 4px;">${ghToken() ? '当前文件夹还没有文档，点击上方模板即可新建。' : '请先在书架页右上角 🔑 设置 GitHub Token 后加载文档。'}</div>`;
        return;
      }
      for (const d of filtered) {
        const card = document.createElement('div');
        card.className = 'md-doc-card';
        const dt = typeof d.updatedAt === 'number'
          ? new Date(d.updatedAt > 1e12 ? d.updatedAt : d.updatedAt * 1000).toLocaleDateString('sv-SE')
          : (d.updatedAt ? String(d.updatedAt).slice(0, 10) : '');
        card.innerHTML = `
          <div class="md-doc-card-title">${esc(d.title)}</div>
          <div class="md-doc-card-preview">${esc(stripMdPreview(d.content))}</div>
          <div class="md-doc-card-foot"><span>📁 ${esc(d.folder || '默认')}</span><span>${esc(dt)}</span></div>
        `;
        let lpTimer = null, lpTriggered = false, startX = 0, startY = 0;
        const showCardMenu = (cx, cy) => {
          document.querySelectorAll('.md-card-ctx').forEach(x => x.remove());
          const pop = document.createElement('div');
          pop.className = 'md-dd md-card-ctx';
          const left = Math.min(window.innerWidth - 236, Math.max(12, cx - 100));
          const top = Math.min(window.innerHeight - 280, Math.max(56, cy - 20));
          pop.style.cssText = `position:fixed;left:${left}px;top:${top}px;right:auto;z-index:260;min-width:220px;`;
          const addItem = (label, fn, danger) => {
            const b = document.createElement('button');
            b.className = 'md-dd-item';
            if (danger) b.style.color = '#D93025';
            b.textContent = label;
            b.onclick = (ev) => { ev.stopPropagation(); pop.remove(); fn(); };
            pop.appendChild(b);
          };
          addItem(t('📖 打开文档', '📖 Open Doc'), () => {
            state.activeId = d.id; state.view = 'doc'; state.editMode = defaultEditFor(d); state.rawMode = false; render();
          });
          addItem(t('⬇ 导出 Markdown (.md)', '⬇ Export Markdown (.md)'), () => exportDoc(d, 'md'));
          addItem(t('📄 导出 Word (.doc)', '📄 Export Word (.doc)'), () => exportDoc(d, 'doc'));
          addItem(t('🖨 导出 PDF（含批注）', '🖨 Export PDF (With Notes)'), () => exportDoc(d, 'pdf'));
          addItem(t('🖨 导出 PDF（无批注）', '🖨 Export PDF (Clean)'), () => exportDoc(d, 'pdf_clean'));
          addItem(t('🗑 删除此文档', '🗑 Delete Doc'), () => {
            if (!confirm(t(`确定删除「${d.title}」吗？`, `Delete "${d.title}"?`))) return;
            state.docs = state.docs.filter(x => x.id !== d.id);
            if (state.activeId === d.id) state.activeId = state.docs[0]?.id || null;
            scheduleSave();
            render();
          }, true);
          document.body.appendChild(pop);
          const closePop = (e2) => {
            if (!pop.contains(e2.target)) { pop.remove(); document.removeEventListener('click', closePop); }
          };
          setTimeout(() => document.addEventListener('click', closePop), 0);
        };
        card.addEventListener('touchstart', (e) => {
          lpTriggered = false;
          const pt = e.touches[0];
          startX = pt.clientX; startY = pt.clientY;
          lpTimer = setTimeout(() => { lpTriggered = true; showCardMenu(pt.clientX, pt.clientY); }, 450);
        }, { passive: true });
        card.addEventListener('touchmove', (e) => {
          const pt = e.touches[0];
          if (Math.hypot(pt.clientX - startX, pt.clientY - startY) > 10) { clearTimeout(lpTimer); lpTimer = null; }
        }, { passive: true });
        card.addEventListener('touchend', () => { clearTimeout(lpTimer); lpTimer = null; });
        card.addEventListener('touchcancel', () => { clearTimeout(lpTimer); lpTimer = null; });
        card.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); showCardMenu(e.clientX, e.clientY); };
        card.onclick = () => {
          if (lpTriggered) { lpTriggered = false; return; }
          state.activeId = d.id; state.view = 'doc'; state.editMode = defaultEditFor(d); state.rawMode = false; render();
        };
        grid.appendChild(card);
      }
    };

    search.oninput = () => { state.query = search.value; renderGrid(); };
    inner.append(dTitle, grid);
    renderGrid();

    body.appendChild(inner);
    wrap.appendChild(body);

    // Global 3-channel bottom dock
    const dock = document.createElement('div');
    dock.className = 'md-bottom-dock';
    const DOCK_SVG = {
      read: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
      kr: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
      docs: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
    };
    [
      [DOCK_SVG.read, t('读书', 'Read'), '../', false],
      [DOCK_SVG.kr, t('韩语', 'Korean'), '../korean/', false],
      [DOCK_SVG.docs, t('文档', 'Docs'), '', true],
    ].forEach(([svg, lbl, href, active]) => {
      const b = document.createElement('button');
      b.className = 'md-dock-btn' + (active ? ' on' : '');
      b.innerHTML = `<span class="md-dock-ic">${svg}</span><span class="md-dock-lb">${esc(lbl)}</span>`;
      if (href) b.onclick = () => { location.href = href; };
      dock.appendChild(b);
    });
    wrap.appendChild(dock);
    root.appendChild(wrap);
  }

  function render() {
    document.body.classList.toggle('is-dark', !!state.dark);
    document.documentElement.style.colorScheme = state.dark ? 'dark' : 'light';
    document.documentElement.style.backgroundColor = state.dark ? '#141416' : '#FFFFFF';
    const mc = document.querySelector('meta[name="theme-color"]');
    if (mc) mc.setAttribute('content', state.dark ? '#141416' : '#FFFFFF');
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
    const ac = state.dark ? ap[1] : ap[0];
    document.documentElement.style.setProperty('--mr-accent', ac);
    document.documentElement.style.setProperty('--accent', ac);
    const root = document.getElementById('docs-app');
    try {
    root.innerHTML = '';
    if (state.view === 'home') { renderHome(root); return; }
    const frame = document.createElement('div');
    frame.className = 'md-frame';

    // Sidebar
    const side = document.createElement('aside');
    side.className = 'md-side' + (state.sideOpen ? '' : ' is-hidden');

    const sh = document.createElement('div');
    sh.className = 'md-side-head';
    const homeBtn = document.createElement('button');
    homeBtn.className = 'md-btn'; homeBtn.textContent = t('🏠 主页', '🏠 Home');
    homeBtn.onclick = () => { state.view = 'home'; render(); };
    const stitle = document.createElement('div');
    stitle.className = 'md-side-title'; stitle.textContent = t('文档树', 'Outline');

    const newWrap = document.createElement('div');
    newWrap.className = 'md-menu-pop';
    const newBtn = document.createElement('button');
    newBtn.className = 'md-btn on'; newBtn.textContent = t('+ 新建', '+ New');
    newBtn.onclick = (e) => { e.stopPropagation(); state.openMenu = state.openMenu === 'new' ? null : 'new'; render(); };
    newWrap.appendChild(newBtn);
    if (state.openMenu === 'new') {
      const dd = document.createElement('div');
      dd.className = 'md-dropdown';
      const items = [
        ['📄 新建空白文档', () => createDoc({ title: '未命名文档', folder: 'Session Notes', template: 'blank' })],
        ['📝 新建 Session Note', () => createDoc({ title: 'Session Note ' + new Date().toLocaleDateString('sv-SE'), folder: 'Session Notes', template: 'session' })],
        ['⊞ ' + t('新建关联页', 'New Linked Page'), () => createDoc({ title: t('关联专题页', 'Linked Doc'), folder: '5042 ABA', template: '3x3' })],
      ];
      if (state.activeId) {
        const cur = getDoc(state.activeId);
        if (cur) items.push([`↳ 在「${cur.title.slice(0, 10)}」下建子文档`, () => createDoc({ title: '子文档', parentId: cur.id, template: 'blank' })]);
      }
      for (const [label, fn] of items) {
        const b = document.createElement('button');
        b.className = 'md-dd-item'; b.textContent = label; b.onclick = fn;
        dd.appendChild(b);
      }
      newWrap.appendChild(dd);
    }
    sh.append(homeBtn, stitle, newWrap);
    side.appendChild(sh);

    const search = document.createElement('input');
    search.className = 'md-search'; search.placeholder = '搜索文档标题或正文…';
    search.value = state.query;
    search.oninput = () => { state.query = search.value; renderTree(); };
    side.appendChild(search);

    const tree = document.createElement('div');
    tree.className = 'md-tree';

    function renderNode(doc, depth, q) {
      const children = getChildren(doc.id);
      const row = document.createElement('div');
      row.className = 'md-tree-row' + (doc.id === state.activeId ? ' on' : '');
      row.style.paddingLeft = (6 + depth * 16) + 'px';

      const tog = document.createElement('button');
      tog.className = 'md-tree-toggle';
      if (children.length && !q) {
        tog.textContent = state.collapsed[doc.id] ? '▸' : '▾';
        tog.onclick = (e) => { e.stopPropagation(); state.collapsed[doc.id] = !state.collapsed[doc.id]; render(); };
      } else {
        tog.textContent = depth > 0 ? '└' : '•';
        tog.style.opacity = '0.45';
      }

      const item = document.createElement('button');
      item.className = 'md-doc-item';
      item.textContent = doc.title;
      item.onclick = () => {
        state.activeId = doc.id;
        state.editMode = defaultEditFor(doc);
        state.rawMode = false;
        if (window.innerWidth < 900) state.sideOpen = false;
        render();
      };

      const addChild = document.createElement('button');
      addChild.className = 'md-tree-add'; addChild.title = '在此文档下新建子文档'; addChild.textContent = '+';
      addChild.onclick = (e) => { e.stopPropagation(); createDoc({ title: '子文档', parentId: doc.id, template: 'blank' }); };

      row.append(tog, item, addChild);
      tree.appendChild(row);

      if (!q && children.length && !state.collapsed[doc.id]) {
        for (const ch of children) renderNode(ch, depth + 1, q);
      }
    }

    function renderTree() {
      tree.innerHTML = '';
      const q = state.query.trim().toLowerCase();
      if (q) {
        const hits = state.docs.filter(d => (d.title + ' ' + (d.content || '')).toLowerCase().includes(q));
        for (const d of hits) renderNode(d, 0, q);
        return;
      }
      const roots = state.docs.filter(d => !d.parentId || !getDoc(d.parentId));
      const groups = {};
      for (const d of roots) {
        const f = d.folder || '默认文件夹';
        (groups[f] = groups[f] || []).push(d);
      }
      for (const [folder, list] of Object.entries(groups)) {
        const fl = document.createElement('div');
        fl.className = 'md-folder-lbl'; fl.textContent = `${folder} (${list.length})`;
        tree.appendChild(fl);
        for (const d of list) renderNode(d, 0, '');
      }
    }
    renderTree();
    side.appendChild(tree);

    const drive = document.createElement('div');
    drive.className = 'md-drive-box';
    drive.innerHTML = '☁️ <strong>Google Drive（支持多账号）</strong><br>个人号 / 工作号文档可按目录挂载；本地文件已支持直接导出 .md / Word / PDF 双向兼容。';
    side.appendChild(drive);

    // Main Area
    const main = document.createElement('main');
    main.className = 'md-main';
    const doc = getDoc(state.activeId);

    // Top Header
    const top = document.createElement('div');
    top.className = 'md-top';
    const menuBtn = document.createElement('button');
    menuBtn.className = 'md-icon-btn md-menu-toggle'; menuBtn.textContent = '☰';
    menuBtn.onclick = () => { state.sideOpen = !state.sideOpen; render(); };
    const topHomeBtn = document.createElement('button');
    topHomeBtn.className = 'md-btn md-menu-toggle'; topHomeBtn.textContent = t('🏠 主页', '🏠 Home');
    topHomeBtn.onclick = () => { state.view = 'home'; render(); };
    top.append(menuBtn, topHomeBtn);

    if (doc) {
      const titleInp = document.createElement('input');
      titleInp.className = 'md-doc-title-inp';
      titleInp.value = doc.title;
      titleInp.readOnly = !state.editMode;
      titleInp.oninput = () => {
        doc.title = titleInp.value;
        doc.updatedAt = new Date().toISOString();
        scheduleSave();
      };
      top.appendChild(titleInp);

      const st = document.createElement('span');
      st.className = 'md-status'; st.textContent = state.status;
      top.appendChild(st);

      const editToggle = document.createElement('button');
      editToggle.className = 'md-btn' + (state.editMode ? ' on' : '');
      editToggle.textContent = state.editMode ? t('✓ 完成阅读', '✓ Done') : t('✎ 编辑', '✎ Edit');
      editToggle.onclick = () => {
        state.editMode = !state.editMode;
        if (!state.editMode) state.rawMode = false;
        render();
      };
      top.appendChild(editToggle);

      if (state.editMode) {
        const rawBtn = document.createElement('button');
        rawBtn.className = 'md-btn' + (state.rawMode ? ' on' : '');
        rawBtn.textContent = state.rawMode ? t('✓ 返回排版编辑', '✓ Rich Text') : t('MD 源码', 'Markdown');
        rawBtn.onclick = () => { state.rawMode = !state.rawMode; render(); };
        top.appendChild(rawBtn);
      }

      // Export & Backup Menu
      const expWrap = document.createElement('div');
      expWrap.className = 'md-menu-pop';
      const expBtn = document.createElement('button');
      expBtn.className = 'md-btn'; expBtn.textContent = t('导出 / 备份 ▾', 'Export ▾');
      expBtn.onclick = (e) => { e.stopPropagation(); state.openMenu = state.openMenu === 'export' ? null : 'export'; render(); };
      expWrap.appendChild(expBtn);
      if (state.openMenu === 'export') {
        const dd = document.createElement('div');
        dd.className = 'md-dropdown';
        const exps = [
          [t('⬇ 导出标准 Markdown (.md)', '⬇ Export Markdown (.md)'), 'md'],
          [t('📄 导出 Word / Google Doc (.doc)', '📄 Export Word (.doc)'), 'doc'],
          [t('🖨 导出 PDF（含高亮批注）', '🖨 Export PDF (With Notes)'), 'pdf'],
          [t('🖨 导出 PDF（纯净无批注）', '🖨 Export PDF (Clean)'), 'pdf_clean'],
          [t('📋 复制纯 Markdown', '📋 Copy Markdown'), 'copy'],
        ];
        for (const [label, kind] of exps) {
          const b = document.createElement('button');
          b.className = 'md-dd-item'; b.textContent = label;
          b.onclick = () => exportDoc(doc, kind);
          dd.appendChild(b);
        }
        const delB = document.createElement('button');
        delB.className = 'md-dd-item'; delB.style.color = '#D93025';
        delB.textContent = t('🗑 删除此文档', '🗑 Delete Doc');
        delB.onclick = () => {
          if (!confirm(t(`确定删除「${doc.title}」吗？`, `Delete "${doc.title}"?`))) return;
          state.docs = state.docs.filter(d => d.id !== doc.id);
          state.activeId = state.docs[0]?.id || null;
          state.view = 'home';
          state.openMenu = null;
          scheduleSave();
          render();
        };
        dd.appendChild(delB);
        expWrap.appendChild(dd);
      }
      top.appendChild(expWrap);
    }

    const langBtn2 = document.createElement('button');
    langBtn2.className = 'md-btn'; langBtn2.textContent = state.lang === 'en' ? '🌐 中文' : '🌐 EN';
    langBtn2.onclick = () => {
      state.lang = state.lang === 'en' ? 'zh' : 'en';
      localStorage.setItem('mr_docs_lang', state.lang);
      render();
    };
    top.appendChild(langBtn2);

    const themeBtn = document.createElement('button');
    themeBtn.className = 'md-icon-btn'; themeBtn.textContent = state.dark ? '☀️' : '🌙';
    themeBtn.onclick = () => {
      state.dark = !state.dark;
      localStorage.setItem('mr_global_theme', state.dark ? 'dark' : 'light');
      render();
    };
    const verSpan = document.createElement('span');
    verSpan.textContent = 'v377';
    verSpan.style.cssText = 'font-size:11px;color:var(--muted);padding:0 4px;opacity:0.75;flex-shrink:0;';
    top.append(themeBtn, verSpan);
    main.appendChild(top);

    // Google Docs Formatting Toolbar (only in Edit + WYSIWYG mode)
    let editorRef = null;
    if (doc && state.editMode && !state.rawMode) {
      const bar = document.createElement('div');
      bar.className = 'md-gdoc-bar';

      const syncFromEditor = () => {
        if (!editorRef) return;
        doc.content = htmlToMd(editorRef);
        doc.updatedAt = new Date().toISOString();
        scheduleSave();
      };
      const exec = (cmd, val) => {
        editorRef?.focus();
        document.execCommand(cmd, false, val);
        syncFromEditor();
      };
      const addBtn = (label, title, fn) => {
        const b = document.createElement('button');
        b.className = 'md-tb-btn'; b.textContent = label; b.title = title;
        b.onmousedown = (e) => e.preventDefault();
        b.onclick = fn;
        bar.appendChild(b);
      };
      const addSep = () => { const s = document.createElement('div'); s.className = 'md-tb-sep'; bar.appendChild(s); };

      addBtn('↶', '撤销', () => exec('undo'));
      addBtn('↷', '重做', () => exec('redo'));
      addSep();

      const blockSel = document.createElement('select');
      blockSel.className = 'md-tb-sel'; blockSel.title = '段落样式';
      [['P', t('正文', 'Normal')], ['H1', t('标题 1', 'Heading 1')], ['H2', t('标题 2', 'Heading 2')], ['H3', t('标题 3', 'Heading 3')], ['BLOCKQUOTE', t('引用', 'Quote')]].forEach(([v, lbl]) => {
        const o = document.createElement('option'); o.value = v; o.textContent = lbl; blockSel.appendChild(o);
      });
      blockSel.onchange = () => { exec('formatBlock', blockSel.value); blockSel.value = 'P'; };
      bar.appendChild(blockSel);

      const fontSel = document.createElement('select');
      fontSel.className = 'md-tb-sel'; fontSel.title = '字体';
      FONT_OPTIONS.forEach(([v, zh, en]) => {
        const o = document.createElement('option'); o.value = v; o.textContent = t(zh, en);
        if ((doc.font || 'sans') === v) o.selected = true;
        fontSel.appendChild(o);
      });
      fontSel.onchange = () => { doc.font = fontSel.value; scheduleSave(); render(); };
      bar.appendChild(fontSel);

      const sizeSel = document.createElement('select');
      sizeSel.className = 'md-tb-sel'; sizeSel.title = '字号';
      [13, 14, 15.5, 17, 19].forEach(sz => {
        const o = document.createElement('option'); o.value = sz; o.textContent = sz + 'px';
        if ((doc.fontSize || 15.5) === sz) o.selected = true;
        sizeSel.appendChild(o);
      });
      sizeSel.onchange = () => { doc.fontSize = parseFloat(sizeSel.value); scheduleSave(); render(); };
      bar.appendChild(sizeSel);

      addSep();
      addBtn('B', '加粗', () => exec('bold'));
      addBtn('I', '斜体', () => exec('italic'));
      addBtn('U', '下划线', () => exec('underline'));
      addBtn('S̶', '删除线', () => exec('strikeThrough'));
      addBtn(t('🖍 高光', '🖍 Highlight'), t('黄色高光', 'Highlight'), () => {
        editorRef?.focus();
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          const mark = document.createElement('mark');
          try { range.surroundContents(mark); } catch { exec('hiliteColor', '#FFF3A3'); }
          syncFromEditor();
        }
      });

      addSep();
      addBtn(t('☑ 待办', '☑ Check'), t('插入 Check 待办框', 'Insert Checkbox'), () => {
        editorRef?.focus();
        document.execCommand('insertHTML', false, `<ul><li class="md-task-li"><input type="checkbox" /><span>${t('待办事项', 'To-do')}</span></li></ul>`);
        syncFromEditor();
      });
      addBtn(t('• 列表', '• List'), t('无序列表', 'Bulleted list'), () => exec('insertUnorderedList'));
      addBtn('123', t('有序列表', 'Numbered list'), () => exec('insertOrderedList'));
      addBtn('⇤', t('减少缩进', 'Decrease indent'), () => exec('outdent'));
      addBtn('⇥', t('增加缩进', 'Increase indent'), () => exec('indent'));

      addSep();
      addBtn(t('⊞ 表格', '⊞ Table'), t('插入 3×3 表格', 'Insert 3×3 Table'), () => {
        editorRef?.focus();
        document.execCommand('insertHTML', false, `<table><thead><tr><th>${t('列 1', 'Col 1')}</th><th>${t('列 2', 'Col 2')}</th><th>${t('列 3', 'Col 3')}</th></tr></thead><tbody><tr><td> </td><td> </td><td> </td></tr><tr><td> </td><td> </td><td> </td></tr></tbody></table><p><br></p>`);
        syncFromEditor();
      });

      // Link Doc dropdown
      const linkWrap = document.createElement('div');
      linkWrap.className = 'md-menu-pop';
      const lBtn = document.createElement('button');
      lBtn.className = 'md-tb-btn'; lBtn.textContent = t('🔗 关联文档', '🔗 Link');
      lBtn.onmousedown = (e) => e.preventDefault();
      lBtn.onclick = (e) => { e.stopPropagation(); state.openMenu = state.openMenu === 'link' ? null : 'link'; render(); };
      linkWrap.appendChild(lBtn);
      if (state.openMenu === 'link') {
        const dd = document.createElement('div');
        dd.className = 'md-dropdown';
        dd.style.cssText = 'max-height:320px;overflow-y:auto;min-width:240px;';
        dd.onclick = (e) => e.stopPropagation();

        const lSearch = document.createElement('input');
        lSearch.className = 'md-search';
        lSearch.style.cssText = 'margin:2px 2px 6px;width:calc(100% - 4px);';
        lSearch.placeholder = t('搜任意文档去关联…', 'Search any doc to link…');
        dd.appendChild(lSearch);

        const listBox = document.createElement('div');
        dd.appendChild(listBox);

        const renderLinkList = () => {
          listBox.innerHTML = '';
          const q = lSearch.value.trim().toLowerCase();
          const others = state.docs.filter(o => o.id !== doc.id && (!q || (o.title + ' ' + (o.folder || '')).toLowerCase().includes(q)));
          const groups = {};
          for (const o of others) {
            const f = o.folder || t('默认', 'Default');
            (groups[f] = groups[f] || []).push(o);
          }
          const folderNames = Object.keys(groups).sort((a, b) => (a === doc.folder ? -1 : b === doc.folder ? 1 : a.localeCompare(b)));
          if (!folderNames.length) {
            const empty = document.createElement('div');
            empty.style.cssText = 'padding:8px 10px;font-size:12px;color:var(--muted);';
            empty.textContent = t('没有匹配的文档', 'No matching docs');
            listBox.appendChild(empty);
            return;
          }
          for (const fn of folderNames) {
            const fl = document.createElement('div');
            fl.className = 'md-folder-lbl'; fl.textContent = `📁 ${fn}`;
            listBox.appendChild(fl);
            for (const other of groups[fn]) {
              const b = document.createElement('button');
              b.className = 'md-dd-item';
              const isLinked = (doc.links || []).includes(other.id) || (doc.content || '').includes(`[[${other.title}]]`);
              b.textContent = (isLinked ? '✓ ' : '🔗 ') + other.title;
              b.onclick = () => {
                doc.links = Array.from(new Set([...(doc.links || []), other.id]));
                doc.content = (doc.content || '') + `\n[[${other.title}]]`;
                state.openMenu = null;
                scheduleSave(); render();
              };
              listBox.appendChild(b);
            }
          }
        };
        lSearch.oninput = renderLinkList;
        renderLinkList();
        linkWrap.appendChild(dd);
      }
      bar.appendChild(linkWrap);
      main.appendChild(bar);
    }

    // Canvas & Paper
    const canvas = document.createElement('div');
    canvas.className = 'md-canvas';

    if (!doc) {
      canvas.innerHTML = `<div class="md-paper" style="text-align:center;color:var(--muted);padding-top:90px;">${ghToken() ? '请选择或新建一篇文档' : '请先在书架页右上角 🔑 设置 GitHub Token 后加载文档。'}</div>`;
    } else {
      const paper = document.createElement('div');
      paper.className = 'md-paper';
      paper.style.fontFamily = FONT_MAP[doc.font || 'sans'];
      paper.style.fontSize = (doc.fontSize || 15.5) + 'px';

      // Meta Bar: Breadcrumb + Parent Selector
      const meta = document.createElement('div');
      meta.className = 'md-meta-bar';
      const chain = getBreadcrumb(doc);
      const bcSpan = document.createElement('span');
      bcSpan.textContent = `${doc.folder || '默认'} / `;
      meta.appendChild(bcSpan);
      chain.forEach((c, idx) => {
        if (idx > 0) meta.appendChild(document.createTextNode(' › '));
        const chip = document.createElement('button');
        chip.className = 'md-chip'; chip.textContent = c.title;
        chip.onclick = () => { state.activeId = c.id; render(); };
        meta.appendChild(chip);
      });

      const parentSel = document.createElement('select');
      parentSel.className = 'md-tb-sel'; parentSel.style.marginLeft = 'auto';
      parentSel.title = '设置父级文档';
      const desc = getDescendants(doc.id);
      const optNone = document.createElement('option');
      optNone.value = ''; optNone.textContent = '父级：顶层文档';
      parentSel.appendChild(optNone);
      for (const cand of state.docs) {
        if (cand.id === doc.id || desc.has(cand.id)) continue;
        const o = document.createElement('option');
        o.value = cand.id; o.textContent = '父级：' + cand.title;
        if (doc.parentId === cand.id) o.selected = true;
        parentSel.appendChild(o);
      }
      parentSel.onchange = () => {
        doc.parentId = parentSel.value || null;
        scheduleSave(); render();
      };
      meta.appendChild(parentSel);
      paper.appendChild(meta);

      if (state.editMode && state.rawMode) {
        const ta = document.createElement('textarea');
        ta.className = 'md-editor-raw';
        ta.value = doc.content || '';
        ta.placeholder = '标准 Markdown 内容…';
        ta.oninput = () => {
          doc.content = ta.value;
          doc.updatedAt = new Date().toISOString();
          scheduleSave();
        };
        paper.appendChild(ta);
      } else {
        const ed = document.createElement('div');
        ed.className = 'md-wysiwyg' + (state.editMode ? ' is-edit-clean' : '');
        ed.contentEditable = state.editMode ? 'true' : 'false';
        ed.innerHTML = mdToHtml(doc.content || '');
        editorRef = ed;

        // Reading Mode: floating Obsidian Highlighter bar on text selection
        if (!state.editMode) {
          const showHlBar = () => {
            document.querySelectorAll('.md-hl-pop').forEach(el => el.remove());
            const sel = window.getSelection();
            if (!sel || sel.isCollapsed || !sel.toString().trim()) return;
            const range = sel.getRangeAt(0);
            if (!ed.contains(range.commonAncestorContainer)) return;
            const rect = range.getBoundingClientRect();
            const pop = document.createElement('div');
            pop.className = 'md-hl-pop';
            pop.style.left = Math.max(12, Math.min(window.innerWidth - 320, rect.left + rect.width / 2 - 140)) + 'px';
            pop.style.top = Math.max(12, rect.top - 46) + 'px';

            const applyMark = (cls) => {
              if (!cls) {
                const mk = range.commonAncestorContainer.nodeType === 1
                  ? range.commonAncestorContainer.closest('mark')
                  : range.commonAncestorContainer.parentElement?.closest('mark');
                if (mk && ed.contains(mk)) {
                  mk.replaceWith(document.createTextNode(mk.textContent || ''));
                }
              } else {
                const mark = document.createElement('mark');
                if (cls !== 'default') mark.className = cls;
                try { range.surroundContents(mark); } catch {
                  const frag = range.extractContents();
                  mark.appendChild(frag);
                  range.insertNode(mark);
                }
              }
              sel.removeAllRanges();
              pop.remove();
              doc.content = htmlToMd(ed);
              doc.updatedAt = new Date().toISOString();
              scheduleSave();
            };

            const opts = [
              ['🟡 高光', 'default'],
              ['🌸 粉标', 'hltr-粉'],
              ['🔴 圈红', 'hltr-圈红'],
              ['〰️ 波红', 'hltr-波红'],
              ['✖ 划掉', 'hltr-划掉'],
              ['💬 批注', '__cmt__'],
              ['🧹 清除', ''],
            ];
            for (const [label, cls] of opts) {
              const b = document.createElement('button');
              b.className = 'md-hl-btn'; b.textContent = label;
              b.onmousedown = (e) => {
                e.preventDefault(); e.stopPropagation();
                if (cls === '__cmt__') {
                  const quoteTxt = sel.toString().trim().slice(0, 120);
                  const topPx = Math.max(12, Math.round(rect.top - paper.getBoundingClientRect().top));
                  applyMark('default');
                  doc.comments = Array.isArray(doc.comments) ? doc.comments : [];
                  doc.comments.push({
                    id: 'cmt_' + Date.now(),
                    quote: quoteTxt,
                    text: '',
                    topPx,
                    createdAt: new Date().toISOString(),
                  });
                  scheduleSave();
                  render();
                  return;
                }
                applyMark(cls);
              };
              pop.appendChild(b);
            }
            document.body.appendChild(pop);
          };
          ed.addEventListener('mouseup', () => setTimeout(showHlBar, 10));
          ed.addEventListener('touchend', () => setTimeout(showHlBar, 40));
        }

        ed.addEventListener('click', (e) => {
          const wl = e.target.closest?.('.md-wikilink');
          if (wl) {
            const target = state.docs.find(d => d.title === wl.dataset.wikilink);
            if (target) { state.activeId = target.id; render(); }
            return;
          }
          if (e.target.tagName === 'INPUT' && e.target.type === 'checkbox') {
            setTimeout(() => {
              doc.content = htmlToMd(ed);
              doc.updatedAt = new Date().toISOString();
              scheduleSave();
            }, 0);
          }
        });

        ed.addEventListener('keydown', (e) => {
          if (e.key === 'Tab') {
            e.preventDefault();
            document.execCommand(e.shiftKey ? 'outdent' : 'indent');
            doc.content = htmlToMd(ed);
            scheduleSave();
          }
        });

        ed.addEventListener('input', () => {
          // Markdown shortcuts at start of block
          const sel = window.getSelection();
          if (sel && sel.isCollapsed && sel.anchorNode && sel.anchorNode.nodeType === 3) {
            const txt = sel.anchorNode.nodeValue || '';
            const block = sel.anchorNode.parentElement?.closest('p, div');
            if (block && ed.contains(block) && block.textContent === txt) {
              if (txt === '# ') { block.textContent = ''; document.execCommand('formatBlock', false, 'H1'); }
              else if (txt === '## ') { block.textContent = ''; document.execCommand('formatBlock', false, 'H2'); }
              else if (txt === '### ') { block.textContent = ''; document.execCommand('formatBlock', false, 'H3'); }
              else if (txt === '> ') { block.textContent = ''; document.execCommand('formatBlock', false, 'BLOCKQUOTE'); }
              else if (txt === '- ') { block.textContent = ''; document.execCommand('insertUnorderedList'); }
              else if (txt === '1. ') { block.textContent = ''; document.execCommand('insertOrderedList'); }
              else if (txt === '[] ') {
                block.outerHTML = '<ul><li class="md-task-li"><input type="checkbox" /><span>待办</span></li></ul>';
              }
            }
          }
          doc.content = htmlToMd(ed);
          doc.updatedAt = new Date().toISOString();
          scheduleSave();
        });
        paper.appendChild(ed);
      }

      // 3x3 Related Footer: Sub-docs + Outgoing Links + Backlinks
      const rel = document.createElement('div');
      rel.className = 'md-rel-foot';
      const children = getChildren(doc.id);
      const linked = getLinkedDocs(doc);
      const backlinks = getBacklinks(doc);

      const addRelRow = (label, list) => {
        const row = document.createElement('div');
        row.className = 'md-rel-row';
        const lb = document.createElement('span'); lb.textContent = label; row.appendChild(lb);
        if (!list.length) {
          const em = document.createElement('span'); em.style.opacity = '0.6'; em.textContent = '暂无'; row.appendChild(em);
        } else {
          for (const item of list) {
            const c = document.createElement('button');
            c.className = 'md-chip link-chip'; c.textContent = item.title;
            c.onclick = () => { state.activeId = item.id; render(); };
            row.appendChild(c);
          }
        }
        rel.appendChild(row);
      };
      addRelRow(t('↳ 子文档：', '↳ Sub-docs:'), children);
      addRelRow(t('🔗 关联文档：', '🔗 Linked:'), linked);
      addRelRow(t('↩ 反向关联：', '↩ Backlinks:'), backlinks);
      paper.appendChild(rel);

      const cmts = Array.isArray(doc.comments) ? doc.comments : [];
      if (cmts.length && !state.editMode) {
        const pWrap = document.createElement('div');
        pWrap.className = 'md-paper-wrap';
        const rail = document.createElement('div');
        rail.className = 'md-cmt-rail';
        for (const c of cmts) {
          const card = document.createElement('div');
          card.className = 'md-cmt-card';
          card.style.top = (c.topPx || 24) + 'px';

          const hd = document.createElement('div');
          hd.className = 'md-cmt-head';
          const drag = document.createElement('span');
          drag.className = 'md-cmt-drag'; drag.textContent = '⋮⋮'; drag.title = t('上下拖动位置', 'Drag to move');
          const dt = document.createElement('span');
          dt.textContent = c.createdAt ? String(c.createdAt).slice(5, 16).replace('T', ' ') : '';
          const del = document.createElement('button');
          del.className = 'md-cmt-del'; del.textContent = '×';
          del.onclick = () => {
            doc.comments = doc.comments.filter(x => x.id !== c.id);
            scheduleSave(); render();
          };
          hd.append(drag, dt, del);

          drag.onpointerdown = (ev) => {
            ev.preventDefault();
            drag.setPointerCapture?.(ev.pointerId);
            const startY = ev.clientY;
            const origTop = c.topPx || 24;
            const onMove = (m) => {
              c.topPx = Math.max(0, Math.round(origTop + (m.clientY - startY)));
              card.style.top = c.topPx + 'px';
            };
            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
              scheduleSave();
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          };

          const qEl = document.createElement('div');
          qEl.className = 'md-cmt-quote'; qEl.textContent = c.quote || '';
          const inp = document.createElement('textarea');
          inp.className = 'md-cmt-inp'; inp.rows = 2;
          inp.placeholder = t('写下批注想法…', 'Add a comment…');
          inp.value = c.text || '';
          inp.oninput = () => { c.text = inp.value; scheduleSave(); };

          card.append(hd, qEl, inp);
          rail.appendChild(card);
        }
        pWrap.append(paper, rail);
        canvas.appendChild(pWrap);
      } else {
        canvas.appendChild(paper);
      }
    }

    main.appendChild(canvas);
    frame.append(side, main);
    root.appendChild(frame);
    } catch (err) {
      if (root) root.innerHTML = '<div style="padding:24px;color:#c00;font-family:monospace;">Docs render error: ' + String(err && err.stack || err) + '</div>';
    }
  }

  document.addEventListener('click', () => {
    if (state.openMenu) { state.openMenu = null; render(); }
  });
  window.addEventListener('resize', () => {
    const shouldOpen = window.innerWidth >= 900;
    if (state.sideOpen !== shouldOpen) { state.sideOpen = shouldOpen; render(); }
  });

  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest?.('.md-hl-pop')) {
      document.querySelectorAll('.md-hl-pop').forEach(el => el.remove());
    }
  });

  window.addEventListener('online', () => {
    const d = readLocalDraft();
    if (d && d.dirty) uploadDocs();
  });
  window.addEventListener('offline', () => {
    updateStatusUi('💾 离线模式（每30秒存本地）');
  });
  setInterval(() => {
    const d = readLocalDraft();
    if (d && d.dirty) {
      writeLocalDraft(true);
      if (navigator.onLine) uploadDocs();
      else updateStatusUi('💾 已存本地（待联网上传）');
    }
  }, 30000);

  try {
    render();
    loadDocs();
  } catch (err) {
    const r = document.getElementById('docs-app');
    if (r) r.innerHTML = '<div style="padding:24px;color:#c00;font-family:monospace;">Docs init error: ' + String(err && err.stack || err) + '</div>';
  }
  setTimeout(() => {
    try {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Roboto:wght@400;500;700&family=Open+Sans:wght@400;600;700&family=Lato:wght@400;700&family=Merriweather:wght@400;700&family=Lora:wght@400;600;700&family=Playfair+Display:wght@400;700&family=Montserrat:wght@400;600;700&family=JetBrains+Mono:wght@400;600&family=Noto+Serif+SC:wght@400;600;700&display=swap';
      document.head.appendChild(l);
    } catch {}
  }, 50);
})();
