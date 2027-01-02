'use strict';
const { Plugin, ItemView, Notice, MarkdownRenderer, requestUrl, PluginSettingTab, Setting } = require('obsidian');

const VIEW_TYPE = 'mindy-duolingo-view';
const ARCHIVED_DUO_PATH = '99-Archive/duolingo韩语笔记（归档）.md';
const DUO_MASTER_PATH = '.obsidian/plugins/mindy-duolingo/master.md';
const LIB_JSON_PATH = '.obsidian/plugins/mindy-duolingo/library.json';
const SENT_BANK_PATH = '04-兴趣/韩语/泛听卡点句库.md';
const REC_DIR = '.obsidian/plugins/mindy-duolingo/recordings';

const DEFAULT_VOCAB_BY_ID = {
  '2026-12-22': ['주말（周末）', '옮기다（搬家/移动）', '아침（早上）', '목록（清单）', '자세히（仔细）', '적다（写下）', '세탁소（洗衣房）', '들르다（顺路去）', '맡기다（寄放）', '옷（衣服）', '우체국（邮局）', '소포（包裹）', '보내다（寄）', '혼자（一个人）', '준비하다（准备）', '귀찮다（麻烦）', '정신없이（晕头转向）', '움직이다（动/忙活）', '도와주다（帮忙）', '집밥（家常饭）', '끝내다（结束/做完）', '실컷（尽情）', '쉬다（休息）', '결국（最终）', '즐겁다（开心）'],
  '2026-12-23': ['평소（平时）', '간단하다（简单）', '음식（食物）', '조리하다（烹饪）', '배（肚子）', '고프다（饿）', '새롭다（新）', '요리（料理）', '냄비（汤锅）', '가스레인지（燃气灶）', '올리다（放上）', '물（水）', '끓이다（烧开）', '양념（调料）', '가루（粉末）', '얼마나（多少）', '입맛（口味）', '까다롭다（挑剔）', '동생（弟弟/妹妹）', '김치（泡菜）', '담그다（腌）', '재료（食材）', '목록（清单）', '서투르다（生疏）', '결국（最终）'],
  '2026-12-24': ['모레（后天）', '놀러 오다（来玩）', '청소（打扫）', '시작하다（开始）', '빨래（洗衣服）', '바구니（篮子）', '세탁실（洗衣房）', '가져가다（拿去）', '세탁기（洗衣机）', '건조기（烘干机）', '버튼（按钮）', '누르다（按）', '집안일（家务）', '서로（彼此）', '짜증（烦躁）', '나누다（分担）', '정하다（决定）', '바닥（地板）', '닦다（擦）', '거실（客厅）', '카펫（地毯）', '깨끗하다（干净）', '정리하다（整理）', '따뜻하다（温暖）', '기분（心情）'],
  '2026-12-25': ['저녁（晚上）', '불꽃놀이（烟花）', '출발하다（出发）', '카메라（相机）', '배터리（电池）', '자세히（仔细）', '확인하다（确认）', '춥다（冷）', '미리（提前）', '준비하다（准备）', '공원（公园）', '도착하다（到达）', '오랜만에（好久不见）', '반갑다（高兴）', '인사（问候）', '주고받다（互相交换）', '예쁘다（好看）', '찍다（拍）', '부탁하다（拜托）', '생각보다（比想象中）', '세련되다（精致）', '멋있다（帅气/好看）', '소원（愿望）', '빌다（许愿）', '실컷（尽情）', '웃다（笑）']
};

const $ = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// 字体定版（2026-12-25）：Obsidian 只留粗款——韩语 Nanum Pen、中文/英文
// 爱的自由诗·粗（默认，输入/词条/批注/批改全同一个字体）+ 淡人的低饱和·粗
// 两款可选；其余字体（细款/未完待续/Hi Melody/Gaegu）存奶蛋这边 VM、
// 不进 vault 怕太大卡，要换去 Space 选。选择存 data.json settings。
const KR_FONTS = [
  { id: 'my-hand', label: '我的手写体', stack: '"MDLHandMy", "MindyKoreanFont"', scale: 1.0 },
  { id: 'nanum', label: 'Nanum Pen', stack: '"MDLHandKR", "MindyKoreanFont"', scale: 1.38 },
  { id: 'hi-melody', label: 'Hi Melody', stack: '"MDLHandKRHi", "MindyKoreanFont"', scale: 1.24 },
  { id: 'gaegu', label: 'Gaegu', stack: '"MDLHandKRGaegu", "MindyKoreanFont"', scale: 1.12 }
];
const CN_FONTS = [
  { id: 'my-hand', label: '我的手写体', stack: '"MDLHandMy"' },
  { id: 'ziyou-bold', label: '爱的自由诗·粗', stack: '"MDLHandCNZiyouBold"' },
  { id: 'danren-bold', label: '淡人的低饱和·粗', stack: '"MDLHandCNDanrenBold"' }
];
function fontSettingsOf(data) {
  const st = (data && data.settings) || {};
  return {
    krFont: KR_FONTS.some(f => f.id === st.krFont) ? st.krFont : 'my-hand',
    cnFont: CN_FONTS.some(f => f.id === st.cnFont) ? st.cnFont : 'my-hand'
  };
}
function applyFontVars(el, data) {
  if (!el || !el.style) return;
  const st = fontSettingsOf(data);
  const kr = KR_FONTS.find(f => f.id === st.krFont);
  const cn = CN_FONTS.find(f => f.id === st.cnFont);
  el.style.setProperty('--mdl-hand-kr', kr.stack);
  el.style.setProperty('--mdl-hand-cn', cn.stack);
  el.style.setProperty('--kr-scale', String(kr.scale));
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function splitKrZh(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^([\uac00-\ud7af\u1100-\u11ff\u3130-\u318f0-9A-Za-z\s,.?!~'"()·\-]+?)\s+([^\uac00-\ud7af].*)$/);
  return m ? { kr: m[1].trim(), zh: m[2].trim() } : { kr: s, zh: '' };
}

function splitChunks(kr) {
  const toks = String(kr || '').trim().split(/\s+/).filter(Boolean);
  if (toks.length <= 3) return toks;
  const out = [];
  for (let i = 0; i < toks.length; i += 2) out.push(toks.slice(i, i + 2).join(' '));
  return out;
}

function isKoreanSentence(kr) {
  const s = String(kr || '').trim();
  const toks = s.split(/\s+/).filter(Boolean);
  return toks.length >= 3 || (toks.length >= 2 && /[.?!]$/.test(s));
}

function breakdownKoreanSentence(kr) {
  const rules = [
    [/밖에$/, '밖에', '只能/除了…之外(常配 없다)'],
    [/려고$/, '-(으)려고', '打算/想要'],
    [/으려고$/, '-(으)려고', '打算/想要'],
    [/전에$/, '전에', '……之前'],
    [/후에$/, '후에', '……之后'],
    [/면서$/, '-(으)면서', '一边……一边……'],
    [/니까$/, '-(으)니까', '因为……(主观原因)'],
    [/어서$/, '-아서/어서', '因为/先后顺序'],
    [/아서$/, '-아서/어서', '因为/先后顺序'],
    [/지만$/, '-지만', '虽然……但是'],
    [/다가$/, '-다가', '做某事中途转折'],
    [/지요$/, '-지요', '……吧/对吧'],
    [/세요$/, '-(으)세요', '敬语请求/陈述'],
    [/어요$/, '-아/어요', '现在时敬语'],
    [/아요$/, '-아/어요', '现在时敬语'],
    [/해요$/, '하다 + -아/어요', '现在时敬语'],
    [/었어요$/, '-았/었어요', '过去时敬语'],
    [/았어요$/, '-았/었어요', '过去时敬语'],
    [/했어요$/, '하다 + -았/었어요', '过去时敬语'],
    [/습니다$/, '-ㅂ니다/습니다', '正式体陈述'],
    [/ㅂ니다$/, '-ㅂ니다/습니다', '正式体陈述'],
    [/에서$/, '에서', '在某地(动作地点)/从'],
    [/에게$/, '에게', '给/对(某人)'],
    [/한테$/, '한테', '给/对(某人,口语)'],
    [/으로$/, '-(으)로', '往/用/作为'],
    [/하고$/, '하고', '和/跟'],
    [/이랑$/, '-(이)랑', '和/跟'],
    [/부터$/, '부터', '从……开始'],
    [/까지$/, '까지', '到……为止'],
    [/는$/, '은/는', '主题助词 / 现在定语形'],
    [/은$/, '은/는', '主题助词 / 过去定语形'],
    [/이$/, '이/가', '主格助词'],
    [/가$/, '이/가', '主格助词'],
    [/을$/, '을/를', '宾格助词'],
    [/를$/, '을/를', '宾格助词'],
    [/에$/, '에', '时间/静态地点/去向'],
    [/도$/, '도', '也(补助词)'],
    [/만$/, '만', '只/仅仅']
  ];
  return String(kr || '').trim().split(/\s+/).filter(Boolean).map(raw => {
    const clean = raw.replace(/[.?!,"'~]+$/g, '');
    for (const [re, suffix, desc] of rules) {
      if (re.test(clean) && clean.length > suffix.replace(/[-\(\)으아어았었ㅂ]/g, '').length) {
        const stem = clean.replace(re, '');
        return { tok: raw, split: stem ? `${stem} + ${suffix}` : raw, desc };
      }
    }
    return { tok: raw, split: clean, desc: '实词/词干' };
  });
}

function wordDiffHtml(userTxt, origTxt) {
  const norm = s => String(s || '').replace(/[,.?!~'"()·\-]/g, '').trim();
  const u = String(userTxt || '').trim().split(/\s+/).filter(Boolean);
  const o = String(origTxt || '').trim().split(/\s+/).filter(Boolean);
  if (!u.length) return [{ kind: 'empty' }];
  const m = u.length, n = o.length;
  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = norm(u[i]) === norm(o[j]) ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (norm(u[i]) === norm(o[j])) { ops.push({ kind: 'ok', text: o[j] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) {
      if (i + 1 <= m && j + 1 <= n && dp[i + 1][j + 1] >= dp[i + 1][j]) {
        ops.push({ kind: 'sub', wrong: u[i], right: o[j] }); i++; j++;
      } else { ops.push({ kind: 'del', wrong: u[i] }); i++; }
    } else { ops.push({ kind: 'ins', right: o[j] }); j++; }
  }
  while (i < m) ops.push({ kind: 'del', wrong: u[i++] });
  while (j < n) ops.push({ kind: 'ins', right: o[j++] });
  return ops;
}

function onionHint1(kr) {
  return String(kr || '').replace(/[\uac00-\ud7af]/g, '□');
}

function onionHint2(kr) {
  const particles = /(은|는|이|가|을|를|에|에서|에게|한테|께|로|으로|와|과|랑|이랑|도|만|부터|까지|다가|려고|으려고|고|아서|어서|니까|으면|지만|전에|후에|줄|해요|했어요|어요|아요|세요)$/;
  return String(kr || '').split(/\s+/).map(tok => {
    const clean = tok.replace(/[,.?!]+$/, '');
    const punct = tok.slice(clean.length);
    const m = clean.match(particles);
    if (m && clean.length > m[1].length) {
      return clean.slice(0, clean.length - m[1].length).replace(/[\uac00-\ud7af]/g, '□') + m[1] + punct;
    }
    return clean.replace(/[\uac00-\ud7af]/g, '□') + punct;
  }).join(' ');
}

function hasBatchim(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0) - 0xAC00;
  return code >= 0 && code <= 11171 && (code % 28) !== 0;
}

function getBatchim(ch) {
  if (!ch) return 0;
  const code = ch.charCodeAt(0) - 0xAC00;
  return (code >= 0 && code <= 11171) ? (code % 28) : -1;
}

function replaceBatchim(ch, newTail) {
  const code = ch.charCodeAt(0) - 0xAC00;
  if (code < 0 || code > 11171) return ch;
  return String.fromCharCode(0xAC00 + code - (code % 28) + newTail);
}

function convertKoreanPolite(raw) {
  const s0 = String(raw || '').trim();
  if (!s0) return null;
  const isQ = /\?$/.test(s0);
  const punct = isQ ? '?' : '.';
  const body = s0.replace(/[.?!]+$/, '').trim();
  const toks = body.split(/\s+/);
  if (!toks.length) return null;
  let last = toks[toks.length - 1];
  const prefix = toks.slice(0, -1).join(' ');

  const swapPron = (txt, polite) => {
    if (!txt) return '';
    return txt.split(/\s+/).map(w => {
      if (polite) {
        if (w === '나' || w === '나는' || w === '난') return w.replace(/^나/, '저');
        if (w === '내가') return '제가';
        if (w === '내') return '제';
        if (w === '너' || w === '너는' || w === '넌') return '선생님께서';
        if (w === '밥' || w === '밥을' || w === '밥이') return w.replace(/^밥/, '식사').replace(/식사를$/, '식사를').replace(/식사이$/, '식사가');
      } else {
        if (w === '저' || w === '저는' || w === '전') return w.replace(/^저/, '나');
        if (w === '제가') return '내가';
        if (w === '제') return '내';
      }
      return w;
    }).join(' ');
  };

  // Detect stem + tense/type from last token
  let stem = last;
  let isPast = false;
  let isCopula = false;
  if (/(했어|했어요|했습니다|했습니다|했습니까)$/.test(last)) {
    stem = last.replace(/(했어요|했습니다|했습니까|했어)$/, '하'); isPast = true;
  } else if (/(았어요|었어요|았어|었어|았습니다|었습니다|았습니까|었습니까)$/.test(last)) {
    stem = last.replace(/(았어요|었어요|았습니다|었습니다|았습니까|었습니까|았어|었어)$/, ''); isPast = true;
  } else if (/(해요|해|합니다|합니까)$/.test(last)) {
    stem = last.replace(/(해요|합니다|합니까|해)$/, '하');
  } else if (/(세요|으세요|십니다|십니까|실까요|으실까요)$/.test(last)) {
    stem = last.replace(/(으세요|세요|십니다|십니까|으실까요|실까요)$/, '');
  } else if (/(습니다|습니까)$/.test(last)) {
    stem = last.replace(/(습니다|습니까)$/, '');
  } else if (/(입니다|입니까|예요|이에요|이야|야)$/.test(last)) {
    stem = last.replace(/(입니다|입니까|이에요|예요|이야|야)$/, '');
    isCopula = true;
  } else if (/[가-힣]/.test(last)) {
    const lc = last.slice(-1);
    if (getBatchim(lc) === 17) { // -ㅂ니다 / -ㅂ니까
      // handled below if ended in 니다/니까
    }
    if (/(니다|니까)$/.test(last)) {
      const pre = last.slice(0, -2);
      const pLast = pre.slice(-1);
      if (getBatchim(pLast) === 17) stem = pre.slice(0, -1) + replaceBatchim(pLast, 0);
    } else if (/(아요|어요|여요)$/.test(last)) {
      stem = last.replace(/(아요|어요|여요)$/, '');
      if (stem.endsWith('셔')) stem = stem.slice(0, -1) + '시';
      else if (stem.endsWith('와')) stem = stem.slice(0, -1) + '오';
      else if (stem.endsWith('봐')) stem = stem.slice(0, -1) + '보';
      else if (stem.endsWith('줘')) stem = stem.slice(0, -1) + '주';
    } else if (/(아|어|여)$/.test(last)) {
      // casual like 가, 먹어, 마셔, 와, 봐, 줘
      if (last.endsWith('어') || last.endsWith('아') || last.endsWith('여')) {
        if (last.endsWith('셔')) stem = last.slice(0, -1) + '시';
        else if (last.endsWith('와')) stem = last.slice(0, -1) + '오';
        else if (last.endsWith('봐')) stem = last.slice(0, -1) + '보';
        else if (last.endsWith('줘')) stem = last.slice(0, -1) + '주';
        else if (last.length > 1) stem = last.slice(0, -1);
      }
    }
  }

  const mkCopula = (st) => {
    const bat = hasBatchim(st.slice(-1));
    return [
      `${st}${bat ? '이야' : '야'}${punct}`,
      `${st}${bat ? '이에요' : '예요'}${punct}`,
      `${st}${isQ ? '입니까' : '입니다'}${punct}`,
      `혹시 ${st}이실까요?`
    ];
  };
  if (isCopula) {
    const [c0, c1, c2, c3] = mkCopula(stem);
    return [
      { tag: '① 半语 반말 · 自己输入', kr: `${swapPron(prefix, false)} ${c0}`.trim(), note: '平辈/熟人之间直接用 -야 / -이야。' },
      { tag: '② 礼貌体 해요체 · 自己输入', kr: `${swapPron(prefix, true)} ${c1}`.trim(), note: '日常礼貌用 -예요 / -이에요（自动按有无收尾音切换）。' },
      { tag: '③ 正式体 합쇼체 · 自己输入', kr: `${swapPron(prefix, true)} ${c2}`.trim(), note: '正式场合用 -입니다 / -입니까?。' },
      { tag: '④ 婉转确认 · 自己输入', kr: `${swapPron(prefix, true)} ${c3}`.trim(), note: '用 -(이)실까요? 柔化询问语气。' }
    ];
  }

  const conjCasual = (st, past) => {
    if (st === '하') return past ? '했어' : '해';
    if (st.endsWith('시')) return st.slice(0, -1) + (past ? '셨어' : '셔');
    if (st === '오') return past ? '왔어' : '와';
    if (st === '보') return past ? '봤어' : '봐';
    if (st === '주') return past ? '줬어' : '줘';
    if (st === '가') return past ? '갔어' : '가';
    const tail = getBatchim(st.slice(-1));
    if (tail === 0) return st + (past ? '았어' : '아');
    return st + (past ? '었어' : '어');
  };
  const conjFormal = (st, past) => {
    const qEnd = isQ ? '까' : '다';
    if (past) {
      if (st === '하') return `했습니${qEnd}`;
      return `${st}었습니${qEnd}`;
    }
    const lc = st.slice(-1);
    const tail = getBatchim(lc);
    if (tail === 0) return `${st.slice(0, -1)}${replaceBatchim(lc, 17)}니${qEnd}`;
    if (tail === 8) return `${st.slice(0, -1)}${replaceBatchim(lc, 17)}니${qEnd}`;
    return `${st}습니${qEnd}`;
  };
  const conjSoft = (st, past) => {
    let hStem = st;
    if (st === '먹') hStem = '드시';
    else if (st === '자') hStem = '주무시';
    else if (st === '있') hStem = '있으시';
    const tail = getBatchim(hStem.slice(-1));
    if (past) return `${hStem}${tail > 0 ? '으' : ''}셨을까요?`;
    if (hStem.endsWith('시')) return `${hStem.slice(0, -1)}실 수 있을까요?`;
    if (tail === 0) return `${hStem.slice(0, -1)}${replaceBatchim(hStem.slice(-1), 8)} 수 있을까요?`.replace(/([가-힣]) 수/, (_, c) => `${c.replace(/./, ch => ch)}실 수`) ;
    return `${hStem}${tail > 0 ? '으' : ''}실 수 있을까요?`;
  };
  const mkSoft = (st, past) => {
    let hStem = st;
    if (st === '먹') hStem = '드시';
    else if (st === '자') hStem = '주무시';
    if (past) return `${hStem}${hasBatchim(hStem.slice(-1)) ? '으' : ''}셨을까요?`;
    if (hStem.endsWith('시')) return `${hStem.slice(0, -1)}실 수 있을까요?`;
    return `${hStem}${hasBatchim(hStem.slice(-1)) ? '으' : ''}실 수 있을까요?`;
  };

  const k0 = conjCasual(stem, isPast) + punct;
  const k1 = conjCasual(stem, isPast) + '요' + punct;
  const k2 = conjFormal(stem, isPast) + punct;
  const k3 = (isQ ? '혹시 ' : '괜찮으시면 ') + mkSoft(stem, isPast);
  return [
    { tag: '① 半语 반말 · 自己输入', kr: `${swapPron(prefix, false)} ${k0}`.trim(), note: '去掉 요，代词用 나/내가，适合平辈熟人。' },
    { tag: '② 礼貌体 해요체 · 自己输入', kr: `${swapPron(prefix, true)} ${k1}`.trim(), note: '加上 요 并把 나→저，日常最自然。' },
    { tag: '③ 正式体 합쇼체 · 自己输入', kr: `${swapPron(prefix, true)} ${k2}`.trim(), note: '收尾用 -ㅂ니다/습니다（问句 -ㅂ니까/습니까）。' },
    { tag: '④ 婉转请求 · 自己输入', kr: `${swapPron(prefix, true)} ${k3}`.trim(), note: '加上 尊敬词干/-(으)실 수 있을까요? 并自动替换常见敬词（如 먹→드시）。' }
  ];
}

const POLITE_SCENES = [
  {
    id: 'meal',
    title: '点餐 / 问吃饭',
    levels: [
      { tag: '① 半语 반말 · 朋友/家人', kr: '나 지금 밥 먹어.', note: '用 나（我）+ 词干直接接 -아/어，不加 요，只对平辈或很熟的人。' },
      { tag: '② 礼貌体 해요체 · 日常对话', kr: '저 지금 밥 먹어요.', note: '换成谦称 저 + 词尾 -어요，日常交流 90% 场景最自然。' },
      { tag: '③ 正式体 합쇼체 · 职场/长辈', kr: '제가 지금 식사합니다.', note: '用 제가 + 书面词 식사 + 正式体 -ㅂ니다，汇报或正式场合用。' },
      { tag: '④ 敬语婉转 · 问对方/长辈', kr: '혹시 지금 식사하실 수 있으세요?', note: '加上 혹시（请问）+ 尊敬词尾 -(으)시- + -ㄹ 수 있다，把压迫感降到最低。' }
    ]
  },
  {
    id: 'help',
    title: '请人帮忙 / 确认',
    levels: [
      { tag: '① 半语 반말 · 朋友', kr: '이거 좀 도와줘.', note: '아/어 줘 直接拜托熟人，语气亲近但对不熟的人会显得生硬。' },
      { tag: '② 礼貌体 해요체 · 日常', kr: '이거 좀 도와주세요.', note: '아/어 주세요 最标准的客气请求，商店/问路/同事都能用。' },
      { tag: '③ 正式体 합쇼체 · 职场', kr: '이 부분 확인 부탁드립니다.', note: '用 부탁드립니다（拜托您）替代 주세요，书面邮件和职场最稳妥。' },
      { tag: '④ 婉转缓冲 · 怕打扰对方', kr: '실례지만 잠깐만 도와주실 수 있을까요?', note: '실례지만（不好意思）+ -(으)실 수 있을까요?（不知方不方便…），留足退路。' }
    ]
  },
  {
    id: 'meet',
    title: '约见 / 下班回家',
    levels: [
      { tag: '① 半语 반말 · 朋友', kr: '오늘 저녁에 시간 있어?', note: '直接问 시간 있어?，朋友间闲聊用。' },
      { tag: '② 礼貌体 해요체 · 日常', kr: '오늘 저녁에 시간 있어요?', note: '加上 요 立刻礼貌柔和下来。' },
      { tag: '③ 正式体 합쇼체 · 商务', kr: '오늘 저녁에 시간 되십니까?', note: '用 되다 + 尊敬 -시- + -ㅂ니까?，正式邀约或问前辈时间。' },
      { tag: '④ 婉转缓冲 · 礼貌询问', kr: '혹시 오늘 저녁에 잠깐 시간 괜찮으실까요?', note: '혹시 + 잠깐 + -(으)실까요?，把“行不行”软化成“不知您方不方便”。' }
    ]
  }
];

const GRAMMAR_TOPICS = [
  {
    id: 'polite',
    title: '🎚 敬语与距离滑块',
    badge: '半语 → 礼貌 → 正式 → 婉转',
    summary: '韩语不是背一套词尾，而是按“心理距离”选档位：越客气、越怕打扰对方，句子越往右滑。'
  },
  {
    id: 'tenses',
    title: '⏳ 六大时态与句尾公式',
    badge: '词干 + 时制 + 语气',
    summary: '看句尾顺序永远是：词干 + 时制词尾（-았/었- / -겠- / -고 있-）+ 终结语气（-요 / -습니다）。',
    rows: [
      ['现在时', '-아/어/여요 · -ㅂ니다', '가요 / 먹어요 / 공부해요', '日常口语用 -요；正式用 -ㅂ니다'],
      ['过去时', '-았/었/였-', '갔어요 / 먹었어요 / 했어요', '已发生动作；看词干元音选 았 或 었'],
      ['将来 · 计划推测', '-(으)ㄹ 거예요', '갈 거예요 / 먹을 거예요', '没收尾用 ㄹ 거예요，有收尾用 을 거예요'],
      ['将来 · 意志推测', '-겠-', '하겠어요 / 맛있겠다', '主语是“我”表意志；主语不是“我”常表“一定…吧”'],
      ['正在进行', '-고 있다 / -는 중이다', '먹고 있어요 / 대화하는 중이에요', '动作正在发生；区别于状态持续 -아/어 있다'],
      ['状态持续', '-아/어 있다', '가 있어요 / 앉아 있어요', '动作做完后状态还留着（坐着、去那边待着）'],
      ['过去的过去', '-았었/었었-', '살았었어요 / 좋아했었어요', '以前曾经那样，现在已经不是了']
    ]
  },
  {
    id: 'particles',
    title: '⚠️ 高频易混助词与否定',
    badge: '에/에서 · 안/못 · 은/이',
    summary: '听写和造句 80% 的红圈都在这几组，练之前先过一遍红线。',
    points: [
      ['에 vs 에서', '에 只表“存在地点/目的地”（집에 있어요 / 학교에 가요）；에서 表“在某地做动作/从某地出发”（카페에서 공부해요）。'],
      ['안 vs 못', '안 = 主观不想/没做（안 먹어요 不吃）；못 = 客观能力不够/条件不允许（못 가요 去不了）。'],
      ['은/는 vs 이/가', '은/는 强调“话题/对比”（저는… 我嘛…）；이/가 强调“新信息/主语是谁”（비가 와요 下雨了）。'],
      ['(으)로', '表工具/方式/方向：버스로（坐公交）、한국어로（用韩语）、오른쪽으로（往右）。']
    ]
  },
  {
    id: 'irregular',
    title: '🔄 高频不规则变音（불규칙）',
    badge: 'ㄷ→ㄹ · ㅂ→우 · 르→ㄹㄹ',
    summary: '查词拆解时看到词形变了别慌，主要是词干收尾遇到元音（아/어/으）时的音变规律。',
    points: [
      ['ㄷ 不规则（ㄷ→ㄹ）', '듣다（听）→ 들어요；걷다（走）→ 걸어요；묻다（问）→ 물어요。'],
      ['ㅂ 不规则（ㅂ→우/오）', '덥다（热）→ 더워요；춥다（冷）→ 추워요；어렵다（难）→ 어려워요；돕다 → 도와요。'],
      ['르 不规则（르→ㄹㄹ）', '모르다（不知道）→ 몰라요；빠르다（快）→ 빨라요；부르다（叫/唱）→ 불러요。'],
      ['ㅎ 不规则（ㅎ 脱落）', '어떻다 → 어때요；그렇다 → 그래요；하얗다 → 하얘요。']
    ]
  },
  {
    id: 'patterns',
    title: '✨ 高频句型',
    badge: '-아/어지다 · 닮았어요 · -(으)면 좋겠어요',
    summary: '多邻国高频反复考的几个表达骨架，直接套用词块就能说出口。',
    points: [
      ['形容词 + -아/어지다（变……了）', '表示状态变化：좋다 → 좋아졌어요（变好了）；편하다 → 편해질 수 있어요（可以变得更自在）。例：중국어 실력이 좋아졌어요.（我的中文水平变好了。）'],
      ['A는 B를 닮았어요（像…… / 随……）', '注意「닮다（长得像）」即使在说现在的外貌特征，韩语也习惯用过去时 닮았어요（不用 닮아요）。例：그 코는 할아버지를 닮았어요.（那鼻子随爷爷。）'],
      ['-(으)면 좋겠어요（……的话就好了）', '表达愿望或期待；遇 ㅂ 不规则时先变 우（돕다 → 도우면）。例：어려울 때는 서로 도우면 좋겠어요.（在困难的时候，互相帮助就好了。）'],
      ['动词 + -(으)ㄴ + 名词（……了的某事）', '过去定语形修饰后面名词：바뀌다 → 바뀐 일정（更改的日程）；생기다 → 생긴 규칙（制定的规则）。']
    ]
  }
];

const CONJUGATION_RULES = [
  {
    id: 'ha-rule',
    title: '하다 变形与连接词尾 -고（高频易错）',
    rule: '하다 接 -아/어 时一律变 해（해요 / 했어요）；但接 -고 / -지만 / -면 等辅音开头词尾时，直接去掉 다 接在词干 하 后！',
    examples: ['사용하다 → 사용해요（现在）/ 사용했어요（过去）', '连接：사용하다 + -고 → 사용하고（✗ 不能写成 사용해고）', '하다 形容词：편하다 → 편해요 / 편하고 / 편하면'],
    topicId: 'irregular', itemMatch: '하다'
  },
  {
    id: 'ao-eo-jida',
    title: '状态变化 -아/어지다 + -(으)ㄹ 수 있다',
    rule: '① 先把形容词按阴阳元音（ㅏ/ㅗ→아，하다→해，其余→어）变成 -아/어지다；② 再把 지다 当动词去掉 다 接 -ㄹ 수 있어요。',
    examples: ['편하다 → 편해지다 → 편해질 수 있어요（可以变得自在）', '따뜻하다 → 따뜻해지다 → 따뜻해져요（变得温暖）', '좋다 → 좋아지다 → 좋아질 수 있어요（可以变好）'],
    topicId: 'patterns', itemMatch: '수 있다'
  },
  {
    id: 'bieup-irreg',
    title: 'ㅂ 不规则变形（形容词高频）',
    rule: '词干收音 ㅂ 遇元音（-아/어、-(으)면、-(으)ㄴ）时，ㅂ 脱落变成 우（仅 돕다/곱다 变 오），再接 -어요/-면/-ㄴ。',
    examples: ['어렵다 → 어려우 + 어요 = 어려워요 / 어려우면 / 어려운', '쉽다 → 쉬워요 / 쉬우면 / 쉬운 / 쉬울 수 있어요', '덥다 → 더워요 / 더우면（例外规则：입다→입어요，잡다→잡아요）'],
    topicId: 'irregular', itemMatch: 'ㅂ'
  },
  {
    id: 'digeut-irreg',
    title: 'ㄷ 不规则变形',
    rule: '词干收音 ㄷ 遇元音开头词尾时，ㄷ 变成 ㄹ；遇辅音词尾（-고 / -지만）时保持 ㄷ 不变。',
    examples: ['듣다 → 들어요 / 들었어요 / 들으면（听）', '걷다 → 걸어요 / 걸었어요 / 걸으면（走）', '例外规则不变：닫다→닫아요，받다→받아요，믿다→믿어요'],
    topicId: 'irregular', itemMatch: 'ㄷ'
  },
  {
    id: 'reu-irreg',
    title: '르 不规则变形',
    rule: '词干以 르 结尾遇 -아/어 时：ㅡ 脱落，同时在前一个字下面补一个收音 ㄹ，变成「ㄹ라 / ㄹ러」。',
    examples: ['모르다 → 몰 + 라요 = 몰라요 / 몰랐어요（不知道）', '빠르다 → 빨 + 라요 = 빨라요（快）', '부르다 → 불 + 러요 = 불러요（叫/唱）'],
    topicId: 'irregular', itemMatch: '르'
  },
  {
    id: 'eu-drop',
    title: 'ㅡ 脱落规则',
    rule: '词干以 ㅡ 结尾遇 -아/어 时，ㅡ 直接脱落；看前一个音节决定接 아（ㅏ/ㅗ）还是 어（其余或单音节）。',
    examples: ['들르다 → 들렀어요（顺道去，前字 들 非 ㅏ/ㅗ → 接 었）', '바쁘다 → 바빠요（忙，前字 바 是 ㅏ → 接 아）', '쓰다 → 써요 / 썼어요（写/用，单音节 → 接 어）'],
    topicId: 'irregular', itemMatch: 'ㅡ'
  },
  {
    id: 'rieul-drop',
    title: 'ㄹ 脱落规则',
    rule: '词干收音 ㄹ 遇「ㄴ / ㅂ / ㅅ」开头词尾（-는 / -(으)ㄴ / -ㅂ니다 / -(으)세요）时，ㄹ 直接脱落。',
    examples: ['살다 → 삽니다 / 사세요 / 사는 곳（住）', '알다 → 압니다 / 아세요 / 아는 사람（知道）', '만들다 → 만듭니다 / 만드세요 / 만든（做）'],
    topicId: 'irregular', itemMatch: 'ㄹ'
  },
  {
    id: 'siot-irreg',
    title: 'ㅅ 不规则变形',
    rule: '词干收音 ㅅ 遇元音时，ㅅ 脱落，且前后元音不合并（分开读）。',
    examples: ['낫다（变好/痊愈）→ 나아요 / 나을 거예요', '짓다（建/做饭）→ 지어요 / 지었어요', '例外规则不变：웃다→웃어요，씻다→씻어요，벗다→벗어요'],
    topicId: 'irregular', itemMatch: 'ㅅ'
  },
  {
    id: 'hieut-irreg',
    title: 'ㅎ 不规则变形（状态/颜色词）',
    rule: '词干收音 ㅎ 遇 -아/어 时，ㅎ 脱落并与元音融合为 애/얘；遇 -(으)ㄴ 时 ㅎ 脱落直接加 ㄴ。',
    examples: ['어떻다 → 어때요 / 어떤（怎么样/怎样的）', '그렇다 → 그래요 / 그런（那样）', '파랗다 → 파래요 / 파란（蓝）'],
    topicId: 'irregular', itemMatch: 'ㅎ'
  },
  {
    id: 'noun-mod',
    title: '定语修饰名词：现在 -는 / 过去 -(으)ㄴ / 将来 -(으)ㄹ',
    rule: '修饰后面的名词时：动词用 -는（现在）、-(으)ㄴ（过去）、-(으)ㄹ（将来）；形容词一律用 -(으)ㄴ。',
    examples: ['动词现在：먹는 음식（吃的食物）/ 가는 길（去的路）', '动词过去：찍은 사진（拍的照片）/ 옮긴 짐（搬的行李）', '形容词：편한 자리（舒服的座位）/ 새로운 취미（新爱好）'],
    topicId: 'patterns', itemMatch: '定语'
  }
];

function getDailyConjugationRule(cur) {
  if (cur && cur.conjugationRule) return cur.conjugationRule;
  const txt = `${(cur && cur.title) || ''} ${(cur && cur.targetPattern) || ''} ${((cur && cur.grammar) || []).join(' ')} ${((cur && cur.sentences) || []).map(s => s.kr).join(' ')}`;
  if (/아\/어지다|해질|해져/.test(txt)) return CONJUGATION_RULES[1];
  if (/ㅂ불규칙|어렵|쉽|덥|춥|반갑|고맙/.test(txt)) return CONJUGATION_RULES[2];
  if (/ㄷ불규칙|들어|걸어|물어/.test(txt)) return CONJUGATION_RULES[3];
  if (/르불규칙|몰라|빨라|달라|불러/.test(txt)) return CONJUGATION_RULES[4];
  if (/ㅡ탈락|들르|바쁘|아프|예쁘/.test(txt)) return CONJUGATION_RULES[5];
  if (/ㄹ탈락|살다|알다|만들|길다/.test(txt)) return CONJUGATION_RULES[6];
  if (/ㅅ불규칙|나아|지어요/.test(txt)) return CONJUGATION_RULES[7];
  if (/ㅎ불규칙|어떻|그렇|이렇|파랗/.test(txt)) return CONJUGATION_RULES[8];
  if (/-\(으\)ㄴ|-\(으\)ㄹ|-는\s/.test(txt)) return CONJUGATION_RULES[9];
  const seed = String((cur && cur.id) || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  return CONJUGATION_RULES[seed % CONJUGATION_RULES.length];
}

function detectLessonPitfalls(cur) {
  const out = [];
  if (Array.isArray(cur && cur.pitfalls)) cur.pitfalls.forEach(p => { if (p) out.push(p); });
  const text = ((cur && cur.sentences) || []).map(s => s.kr || '').join(' ') + ' ' + ((cur && cur.grammar) || []).join(' ');
  if (/에서|에\s/.test(text)) out.push('에（静态存在/目的地）vs 에서（在某地做某事/从某地出发），听写时注意后面是不是动作动词。');
  if (/(아요|어요|해요|았|었)/.test(text) && /(들어|걸어|더워|추워|몰라|빨라|어때)/.test(text)) out.push('本课含不规则变音（ㄷ→ㄹ / ㅂ→우 / 르→ㄹㄹ），听成 들어/몰라 时原形是 듣다/모르다。');
  if (/(겠|을\s?거|ㄹ\s?거|려고)/.test(text)) out.push('区分 -(으)ㄹ 거예요（计划/客观推测）与 -(으)려고 하다（打算做某事），以及 -겠- 的语气推测。');
  if (/(안\s|못\s|지\s?않|지\s?못)/.test(text)) out.push('注意否定：안 是“主观不做/没做”，못 是“客观做不到/去不了”。');
  if (!out.length && cur && cur.targetPattern) out.push(`本课核心句型：${cur.targetPattern}，盲听时先抓句尾时态与连接词尾，再回填主干词。`);
  return out.slice(0, 2);
}

function guessGrammarPoint(text) {
  const s = String(text || '');
  if (/습니다|ㅂ니다|세요|반말|해요|敬语/.test(s)) return { topicId: 'polite', itemMatch: /습니다|ㅂ니다/.test(s) ? '正式体' : (/세요/.test(s) ? '敬语' : '礼貌体') };
  if (/불규칙|不规则|들어|더워|몰라|어때|고마워|걸어/.test(s)) return { topicId: 'irregular', itemMatch: /들어|걸어|ㄷ/.test(s) ? 'ㄷ' : (/더워|고마워|ㅂ/.test(s) ? 'ㅂ' : '르') };
  if (/고 싶|을 수|ㄹ 수|어야|아야|기 전에|ㄴ 후에|려고|ㄹ 줄|것 같|때문에|지만|아서|어서|고 있/.test(s)) {
    let m = '';
    if (/고 싶/.test(s)) m = '고 싶다';
    else if (/수 있|수 없/.test(s)) m = '수 있다';
    else if (/어야|아야/.test(s)) m = '아야';
    else if (/기 전에|후에/.test(s)) m = '전에';
    else if (/려고/.test(s)) m = '려고';
    else if (/줄 알/.test(s)) m = '줄 알';
    else if (/고 있/.test(s)) m = '고 있다';
    return { topicId: 'patterns', itemMatch: m };
  }
  if (/에서|에|안|못|은|는|이|가|을|를|으로|로|하고|와|과|助词/.test(s)) {
    let m = '';
    if (/에서/.test(s)) m = '에서';
    else if (/에/.test(s)) m = '에';
    else if (/안|못/.test(s)) m = '안';
    else if (/은|는|이|가/.test(s)) m = '은/는';
    else if (/으로|로/.test(s)) m = '으로';
    return { topicId: 'particles', itemMatch: m };
  }
  if (/았|었|겠|을 거|ㄹ 거|定语|过去|将来|现在/.test(s)) {
    return { topicId: 'tenses', itemMatch: /았|었|过去/.test(s) ? '过去' : (/겠|거|将来/.test(s) ? '将来' : '现在') };
  }
  return { topicId: 'tenses', itemMatch: '' };
}
function guessGrammarTopic(text) { return guessGrammarPoint(text).topicId; }

function scrambleChunks(chunks) {
  const arr = chunks.map((text, idx) => ({ text, idx }));
  if (arr.length <= 1) return arr;
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  if (arr.every((x, i) => x.idx === i)) { const tmp = arr[0]; arr[0] = arr[1]; arr[1] = tmp; }
  return arr;
}

class KoreanCenterView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.tab = 'home'; // home | study | grammar | today | library | review | recordings
    this.studyPage = 'home'; // home | day
    this.studyMode = 'dictation'; // dictation | fullread | analyze
    this.grammarTopic = 'polite';
    this.politeScene = 0;
    this.politeCustom = '';
    this.politeLevel = 1;
    this._grammarReturn = null;
    this._scrambles = {};
    this.calYear = new Date().getFullYear();
    this.calMonth = new Date().getMonth(); // 0-indexed
    this.todayCalYear = new Date().getFullYear();
    this.todayCalMonth = new Date().getMonth();
    this.selectedTodayDate = '';
    this.homeWeek = '';
    this.query = '';
    this.sectionFilter = 'ALL';
    this.unitFilter = 'ALL';
    this.reviewCol = '不会';
    this.reviewLimit = 120;
    this.libItems = [];
    this.masterSections = [];
    this.masterUnits = [];
    this.dictState = null;
    this.showQuickDict = false;
    this.quickDictText = '';
    this.playingIdx = -1;
    this.playingAll = false;
    this._seq = 0;
    this._audio = null;
    this._audioUrl = null;
    this._audioPaused = false;
    this._audioCur = 0;
    this._audioDur = 0;
    this._ttsCache = new Map();
    this._recs = {};
    this._recActive = -1;
    this._mr = null;
    this._fullMr = null;
    this._fullRecActive = false;
    this._fullRecStart = 0;
    this._recBlobUrls = {};
  }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return '韩语学习中心'; }
  getIcon() { return 'graduation-cap'; }

  async onOpen() {
    await this.seedFromArchivedIfNeeded();
    await this.loadLibrary();
    await this.ensureWordbank();
    await this.ensureDailyVocab();
    this.render();
  }
  async onClose() { this.stopAudio(); }

  stopAudio() {
    this._seq++;
    this.playingAll = false;
    this.playingIdx = -1;
    this._audioPaused = false;
    this._audioCur = 0;
    this._audioDur = 0;
    if (this._audio) { try { this._audio.pause(); this._audio.src = ''; } catch (e) {} this._audio = null; }
    if (this._audioUrl) { try { URL.revokeObjectURL(this._audioUrl); } catch (e) {} this._audioUrl = null; }
    if (typeof window.speechSynthesis !== 'undefined') window.speechSynthesis.cancel();
  }

  togglePause() {
    if (!this._audio) return;
    if (this._audio.paused) {
      this._audio.play().catch(() => {});
      this._audioPaused = false;
    } else {
      this._audio.pause();
      this._audioPaused = true;
    }
    this.updatePlayerUi();
  }

  updatePlayerUi() {
    const bar = this.contentEl.querySelector('.mks-player');
    if (!bar) return;
    const pb = bar.querySelector('.mks-pbtn');
    const rg = bar.querySelector('.mks-range');
    const tm = bar.querySelector('.mks-ptime');
    if (pb) pb.textContent = this._audioPaused ? '▶ 继续' : '⏸ 暂停';
    if (rg && this._audioDur > 0) rg.value = String(Math.min(100, Math.round((this._audioCur / this._audioDur) * 100)));
    if (tm) tm.textContent = `${this._audioCur.toFixed(1)}s / ${this._audioDur.toFixed(1)}s`;
  }

  async toggleRecord(idx) {
    if (this._recActive === idx && this._mr) {
      this._mr.stop();
      this._recActive = -1;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks = [];
      mr.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (this._recs[idx]) { try { URL.revokeObjectURL(this._recs[idx]); } catch (e) {} }
        this._recs[idx] = URL.createObjectURL(new Blob(chunks, { type: 'audio/webm' }));
        this._recActive = -1;
        this.render();
      };
      this._mr = mr;
      this._recActive = idx;
      mr.start();
      this.render();
    } catch (e) {
      new Notice('无法访问麦克风，请检查系统权限');
    }
  }

  async toggleFullRecord(lesson) {
    if (this._fullRecActive && this._fullMr) {
      this._fullMr.stop();
      this._fullRecActive = false;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const opts = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 16000 }
        : { audioBitsPerSecond: 16000 };
      const mr = new MediaRecorder(stream, opts);
      const chunks = [];
      this._fullRecStart = Date.now();
      mr.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        this._fullRecActive = false;
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const buf = await blob.arrayBuffer();
        const ad = this.app.vault.adapter;
        if (!(await ad.exists(REC_DIR))) await ad.mkdir(REC_DIR);
        const ts = Date.now();
        const file = `${REC_DIR}/${lesson.id}_${ts}.webm`;
        await ad.writeBinary(file, buf);
        const d = this.plugin.data;
        d.recordings = d.recordings || [];
        const now = new Date();
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        d.recordings.unshift({
          id: 'rec_' + ts,
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          date: todayIso(),
          time: hhmm,
          file,
          sizeKb: Math.max(1, Math.round(buf.byteLength / 1024)),
          durationSec: Math.max(1, Math.round((ts - this._fullRecStart) / 1000))
        });
        await this.plugin.saveData(d);
        new Notice(`已保存整篇录音（${Math.max(1, Math.round(buf.byteLength / 1024))} KB），可在「🎙 录音对比」查看`);
        this.render();
      };
      this._fullMr = mr;
      this._fullRecActive = true;
      mr.start();
      this.render();
    } catch (e) {
      new Notice('无法访问麦克风，请检查系统权限');
    }
  }

  async speak(text, idx) {
    const clean = String(text || '').trim();
    if (!clean) return;
    const seq = ++this._seq;
    this._audioPaused = false; this._audioCur = 0; this._audioDur = 0;
    if (this._audio) { try { this._audio.pause(); this._audio.src = ''; } catch (e) {} this._audio = null; }
    if (this._audioUrl) { try { URL.revokeObjectURL(this._audioUrl); } catch (e) {} this._audioUrl = null; }
    if (typeof window.speechSynthesis !== 'undefined') window.speechSynthesis.cancel();
    this.playingIdx = idx != null ? idx : -1;
    const rate = this.plugin.data.speed || 0.9;
    try {
      let buf = this._ttsCache.get(clean);
      if (!buf) {
        const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(clean)}&tl=ko&client=tw-ob`;
        const res = await requestUrl({ url, method: 'GET' });
        if (res.status !== 200 || !res.arrayBuffer) throw new Error('tts');
        buf = res.arrayBuffer;
        if (this._ttsCache.size > 80) this._ttsCache.delete(this._ttsCache.keys().next().value);
        this._ttsCache.set(clean, buf);
      }
      if (this._seq !== seq) return;
      const blobUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
      this._audioUrl = blobUrl;
      const audio = new Audio(blobUrl);
      audio.playbackRate = rate;
      this._audio = audio;
      if (this.tab === 'study') this.render();
      audio.onloadedmetadata = () => { this._audioDur = audio.duration || 0; this.updatePlayerUi(); };
      audio.ontimeupdate = () => { this._audioCur = audio.currentTime || 0; this._audioDur = audio.duration || 0; this.updatePlayerUi(); };
      await new Promise(resolve => {
        audio.onended = resolve;
        audio.onerror = resolve;
        audio.play().catch(resolve);
      });
    } catch (e) {
      if (this._seq === seq && typeof window.speechSynthesis !== 'undefined') {
        await new Promise(resolve => {
          const u = new SpeechSynthesisUtterance(clean);
          u.lang = 'ko-KR'; u.rate = rate;
          u.onend = resolve; u.onerror = resolve;
          window.speechSynthesis.speak(u);
        });
      }
    }
    if (this._seq === seq) { this.playingIdx = -1; this._audio = null; if (this.tab === 'study') this.render(); }
  }

  async playAll(sentences) {
    if (this.playingAll) { this.stopAudio(); this.render(); return; }
    this.stopAudio();
    this.playingAll = true;
    const seq = this._seq;
    this.render();
    for (let i = 0; i < sentences.length; i++) {
      if (!this.playingAll || this._seq !== seq) break;
      await this.speak(sentences[i].kr, i);
      if (!this.playingAll || this._seq !== seq) break;
      await new Promise(r => setTimeout(r, 450));
    }
    if (this._seq === seq) { this.playingAll = false; this.playingIdx = -1; this.render(); }
  }

  async seedFromArchivedIfNeeded() {
    const d = this.plugin.data;
    if (Array.isArray(d.entries) && d.entries.length > 0) return;
    d.entries = [];
    const ad = this.app.vault.adapter;
    if (!(await ad.exists(ARCHIVED_DUO_PATH))) return;
    const raw = await ad.read(ARCHIVED_DUO_PATH);
    let curDate = todayIso();
    raw.split(/\r?\n/).forEach(line => {
      const dm = line.match(/(\d{4}-\d{2}-\d{2})/);
      if (/^#{2,3}\s+/.test(line) && dm) { curDate = dm[1]; return; }
      const tm = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|/);
      if (tm && !/^[-:\s]+$/.test(tm[1]) && tm[1] !== '韩文' && tm[1] !== '词条') {
        const clean = tm[1].replace(/<[^>]+>/g, '').replace(/\*\*/g, '').replace(/⭐/g, '').trim();
        if (clean && /[\uac00-\ud7af]/.test(clean)) {
          const sp = splitKrZh(clean + (tm[2] ? ' ' + tm[2].trim() : ''));
          d.entries.push({ id: 'e' + d.entries.length + '_' + Date.now(), date: curDate, kr: sp.kr, zh: sp.zh || tm[2].trim(), star: /⭐/.test(line), note: '' });
        }
      }
    });
    await this.plugin.saveData(d);
  }

  async loadLibrary() {
    const ad = this.app.vault.adapter;
    this.libItems = [];
    this.masterSections = [];
    this.masterUnits = [];
    if (await ad.exists(LIB_JSON_PATH)) {
      try {
        const arr = JSON.parse(await ad.read(LIB_JSON_PATH));
        if (Array.isArray(arr)) this.libItems = arr;
      } catch (e) {}
    }
    if (await ad.exists(DUO_MASTER_PATH)) {
      try {
        const md = await ad.read(DUO_MASTER_PATH);
        let curSec = '第一部分：70 主题库';
        let curUnit = null;
        const flushUnit = () => {
          if (curUnit) {
            curUnit.md = curUnit.lines.join('\n').trim();
            curUnit.searchText = curUnit.md.toLowerCase();
            this.masterUnits.push(curUnit);
            curUnit = null;
          }
        };
        md.split(/\r?\n/).forEach(line => {
          const sm = line.match(/^##\s+(.+)$/);
          if (sm) {
            flushUnit();
            curSec = sm[1].trim();
            if (!this.masterSections.includes(curSec)) this.masterSections.push(curSec);
            return;
          }
          const um = line.match(/^###\s+(.+)$/);
          if (um) {
            flushUnit();
            curUnit = { id: `${curSec}::${um[1].trim()}`, section: curSec, title: um[1].trim(), topic: '', lines: [line] };
            return;
          }
          if (curUnit) {
            const tm = !curUnit.topic && line.match(/^####\s+(.+)$/);
            if (tm) curUnit.topic = tm[1].trim();
            curUnit.lines.push(line);
          }
        });
        flushUnit();
      } catch (e) {}
    }
  }

  get wb() {
    const d = this.plugin.data;
    if (!d.wordbank || typeof d.wordbank !== 'object') d.wordbank = { '不会': [], '再复习': [], '已会': [] };
    ['不会', '再复习', '已会'].forEach(k => { if (!Array.isArray(d.wordbank[k])) d.wordbank[k] = []; });
    return d.wordbank;
  }

  async ensureWordbank() {
    const wb = this.wb;
    const total = wb['不会'].length + wb['再复习'].length + wb['已会'].length;
    if (this.libItems.length > 0 && total < 500) {
      const seen = new Set([...wb['不会'], ...wb['再复习'], ...wb['已会']].map(x => splitKrZh(x).kr));
      let added = 0;
      for (const x of this.libItems) {
        if (x.kind !== 'vocab' || !x.kr || seen.has(x.kr)) continue;
        seen.add(x.kr);
        wb['不会'].push(`${x.kr} ${x.zh || ''}`.trim());
        added++;
      }
      if (added > 0) await this.plugin.saveData(this.plugin.data);
    }
  }

  async addToWordbank(kr, zh, targetCol = '不会') {
    const wb = this.wb;
    const item = `${kr}${zh ? ' ' + zh : ''}`.trim();
    const all = [...wb['不会'], ...wb['再复习'], ...wb['已会']];
    if (all.some(x => splitKrZh(x).kr === kr)) {
      if (targetCol === '已会') { await this.moveWordbankItem(kr, '已会'); return; }
      new Notice(`新词库已有：${kr}`); return;
    }
    wb[targetCol].unshift(item);
    await this.plugin.saveData(this.plugin.data);
    new Notice(`已加入「${targetCol}」：${kr}`);
    this.render();
  }

  async moveWordbankItem(krOrRaw, targetCol) {
    const wb = this.wb;
    const kr = splitKrZh(krOrRaw).kr;
    let found = '';
    ['不会', '再复习', '已会'].forEach(col => {
      const idx = wb[col].findIndex(x => x === krOrRaw || splitKrZh(x).kr === kr);
      if (idx >= 0) found = wb[col].splice(idx, 1)[0];
    });
    if (!found) found = krOrRaw;
    if (targetCol && wb[targetCol]) wb[targetCol].unshift(found);
    await this.plugin.saveData(this.plugin.data);
    new Notice(targetCol ? `已移到「${targetCol}」：${kr}` : `已移除：${kr}`);
    this.render();
  }

  parseVocabPool() {
    const wb = this.wb;
    const out = [];
    ['不会', '再复习'].forEach(col => wb[col].forEach(raw => out.push({ raw: String(raw).trim(), col })));
    return out;
  }

  async ensureDailyVocab(forceLessonId) {
    const d = this.plugin.data;
    d.dailyVocab = d.dailyVocab || {};
    const lessons = d.lessons || [];
    const target = forceLessonId ? lessons.filter(l => l.id === forceLessonId) : lessons;
    const pool = this.parseVocabPool();
    if (!pool.length) return;
    const used = new Set();
    Object.entries(d.dailyVocab).forEach(([lid, arr]) => {
      if (lid !== forceLessonId) (arr || []).forEach(x => used.add(x.raw));
    });
    let changed = false;
    target.forEach(l => {
      if (!Array.isArray(d.dailyVocab[l.id]) || !d.dailyVocab[l.id].length) {
        const cands = pool.filter(p => !used.has(p.raw));
        const src = cands.length >= 3 ? cands : pool;
        const picked = src.slice().sort(() => Math.random() - 0.5).slice(0, 3)
          .map(x => ({ raw: x.raw, col: x.col, done: false, sentence: '' }));
        picked.forEach(x => used.add(x.raw));
        d.dailyVocab[l.id] = picked;
        changed = true;
      }
    });
    if (changed) await this.plugin.saveData(d);
  }

  async swapOneVocab(lessonId, idx) {
    const pool = this.parseVocabPool();
    const list = (this.plugin.data.dailyVocab || {})[lessonId] || [];
    const used = new Set(list.map(x => x.raw));
    const cands = pool.filter(p => !used.has(p.raw));
    if (!cands.length) { new Notice('新词库暂无更多可替换词'); return; }
    const pick = cands[Math.floor(Math.random() * cands.length)];
    list[idx] = { raw: pick.raw, col: pick.col, done: false, sentence: '' };
    await this.plugin.saveData(this.plugin.data);
    this.render();
  }

  async advanceWordbankItem(raw) {
    const wb = this.wb;
    const kr = splitKrZh(raw).kr;
    let srcCol = '', found = '';
    ['不会', '再复习'].forEach(col => {
      if (found) return;
      const idx = wb[col].findIndex(x => x === raw || splitKrZh(x).kr === kr);
      if (idx >= 0) { found = wb[col].splice(idx, 1)[0]; srcCol = col; }
    });
    if (!found) return;
    const nextCol = srcCol === '不会' ? '再复习' : '已会';
    wb[nextCol].unshift(found);
    await this.plugin.saveData(this.plugin.data);
    new Notice(`已将「${kr}」移到 ${nextCol}`);
  }

  getEntryCount(kr) {
    return (this.plugin.data.entries || []).filter(e => e.kr === kr).length;
  }

  getErrorWeight(kr) {
    const d = this.plugin.data;
    d.errorWeights = d.errorWeights || {};
    if (typeof d.errorWeights[kr] === 'number') return d.errorWeights[kr];
    if ((d.knownWords || {})[kr]) return 0;
    const starred = (d.entries || []).some(e => e.kr === kr && e.star);
    return starred ? Math.max(1, this.getEntryCount(kr)) : 0;
  }

  async bumpErrorWeight(kr, zh, delta) {
    const d = this.plugin.data;
    d.errorWeights = d.errorWeights || {};
    d.knownWords = d.knownWords || {};
    const cur = this.getErrorWeight(kr);
    const next = Math.max(0, cur + delta);
    d.errorWeights[kr] = next;
    if (delta > 0) {
      delete d.knownWords[kr];
      d.entries = d.entries || [];
      d.entries.forEach(e => { if (e.kr === kr) e.star = true; });
      const today = todayIso();
      if (!d.entries.some(e => e.date === today && e.kr === kr)) {
        const old = d.entries.find(e => e.kr === kr && e.zh);
        const zhVal = zh || (old ? old.zh : '');
        d.entries.unshift({ id: 'e_' + Date.now(), date: today, kr, zh: zhVal, star: true, note: '' });
      }
      const wb = this.wb;
      const inWb = [...wb['不会'], ...wb['再复习'], ...wb['已会']].some(x => splitKrZh(x).kr === kr);
      if (!inWb) wb['不会'].unshift(`${kr}${zh ? ' ' + zh : ''}`.trim());
      else await this.moveWordbankItem(kr, '不会');
      new Notice(`已升级为重难点（×${next}）并记入今日：${kr}`);
    } else if (next > 0) {
      new Notice(`已会一次，${kr} 剩余置顶次数：×${next}`);
    } else {
      d.knownWords[kr] = true;
      (d.entries || []).forEach(e => { if (e.kr === kr) e.star = false; });
      if (d.starredWords) delete d.starredWords[kr];
      const wb = this.wb;
      let found = '';
      ['不会', '再复习'].forEach(col => {
        const idx = wb[col].findIndex(x => splitKrZh(x).kr === kr);
        if (idx >= 0) found = wb[col].splice(idx, 1)[0];
      });
      if (found) wb['已会'].unshift(found);
      new Notice(`次数归 0，「${kr}」已移出置顶并归入「已会」`);
    }
    await this.plugin.saveData(d);
    this.render();
  }

  async markWordKnown(kr) {
    const cur = this.getErrorWeight(kr);
    if (cur > 0) {
      await this.bumpErrorWeight(kr, '', -1);
      return;
    }
    const d = this.plugin.data;
    d.knownWords = d.knownWords || {};
    const nextVal = !d.knownWords[kr];
    d.knownWords[kr] = nextVal;
    if (nextVal && d.starredWords) delete d.starredWords[kr];
    if (nextVal) {
      const wb = this.wb;
      let found = '';
      ['不会', '再复习'].forEach(col => {
        const idx = wb[col].findIndex(x => splitKrZh(x).kr === kr);
        if (idx >= 0) found = wb[col].splice(idx, 1)[0];
      });
      if (found) wb['已会'].unshift(found);
      new Notice(`已标为「我已会」，不再当旧词复习：${kr}`);
    }
    await this.plugin.saveData(d);
    this.render();
  }

  async toggleStarWord(kr, zh) {
    const d = this.plugin.data;
    d.starredWords = d.starredWords || {};
    const nextVal = !d.starredWords[kr];
    d.starredWords[kr] = nextVal;
    if (nextVal && d.knownWords) delete d.knownWords[kr];
    await this.plugin.saveData(d);
    if (nextVal) await this.addToWordbank(kr, zh, '不会');
    else this.render();
  }

  async addToSentBank(kr) {
    const ad = this.app.vault.adapter;
    const now = new Date();
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const wk = `${d.getUTCFullYear()}-W${String(Math.ceil((((d - new Date(Date.UTC(d.getUTCFullYear(), 0, 1))) / 86400000) + 1) / 7)).padStart(2, '0')}`;
    let txt = (await ad.exists(SENT_BANK_PATH)) ? await ad.read(SENT_BANK_PATH) : '# 泛听卡点句库\n';
    if (txt.includes(kr)) { new Notice('卡点句库里已有这句'); return; }
    const hdr = `## ${wk}`;
    if (txt.includes(hdr)) txt = txt.replace(hdr, `${hdr}\n- ${kr}`);
    else txt = txt.trimEnd() + `\n\n${hdr}\n- ${kr}\n`;
    await ad.write(SENT_BANK_PATH, txt);
    new Notice('已加入泛听卡点句库');
  }

  findLocalMeaning(clean) {
    const hits = [];
    for (const e of (this.plugin.data.entries || [])) {
      if (e.kr === clean && e.zh) { hits.push(e.zh); break; }
    }
    if (!hits.length) {
      for (const k of ['不会', '再复习', '已会']) {
        for (const row of (this.wb[k] || [])) {
          const p = splitKrZh(row);
          if (p.kr === clean && p.zh) { hits.push(p.zh); break; }
        }
        if (hits.length) break;
      }
    }
    if (!hits.length) {
      const lib = (this.libItems || []).find(x => x.kr === clean && x.zh);
      if (lib) hits.push(lib.zh);
    }
    return hits[0] || '';
  }

  async lookupWord(word, sentence) {
    const clean = String(word || '').replace(/[^\uac00-\ud7af\u4e00-\u9fffA-Za-z0-9\-\s]/g, '').trim();
    if (!clean) return;
    const isZhQuery = /[\u4e00-\u9fff]/.test(clean) && !/[\uac00-\ud7af]/.test(clean);
    if (isZhQuery) {
      const qLow = clean.toLowerCase();
      const seen = new Set();
      const matches = [];
      const addMatch = (kr, zh) => {
        if (!kr || seen.has(kr)) return;
        seen.add(kr);
        matches.push({ kr, zh });
      };
      (this.plugin.data.entries || []).forEach(e => {
        if (`${e.zh || ''} ${e.note || ''}`.toLowerCase().includes(qLow)) addMatch(e.kr, e.zh || '');
      });
      (this.libItems || []).forEach(it => {
        if (`${it.zh || ''} ${it.title || ''}`.toLowerCase().includes(qLow)) addMatch(it.kr, it.zh || '');
      });
      this.dictState = { word: clean, isZhQuery: true, sentence: sentence || '', zh: clean, ko: '', en: '', matches: matches.slice(0, 8), loading: true };
      this.render();
      try {
        const fetchZh = async tl => {
          const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=${tl}&dt=t&dt=bd&q=${encodeURIComponent(clean)}`;
          const res = await requestUrl({ url, method: 'GET' });
          const j = JSON.parse(res.text);
          const main = (j[0] || []).map(x => x[0]).join('');
          const dict = (j[1] || []).map(b => `${b[0]}: ${(b[1] || []).slice(0, 4).join('、')}`).join(' | ');
          return { main, full: dict ? `${main}（${dict}）` : main };
        };
        const [koRes, enRes] = await Promise.all([fetchZh('ko'), fetchZh('en')]);
        this.dictState = { word: koRes.main || clean, queryZh: clean, isZhQuery: true, sentence: sentence || '', zh: koRes.full, en: enRes.full, matches: matches.slice(0, 8), loading: false };
        if (koRes.main) this.speak(koRes.main);
      } catch (e) {
        this.dictState = { word: matches[0]?.kr || clean, queryZh: clean, isZhQuery: true, sentence: sentence || '', zh: matches.length ? `词库匹配 ${matches.length} 条（离线）` : '离线或查询失败', en: '', matches: matches.slice(0, 8), loading: false };
      }
      this.render();
      return;
    }
    const localZh = this.findLocalMeaning(clean);
    this.dictState = { word: clean, sentence: sentence || '', zh: localZh || '查询中…', en: '', loading: true };
    this.render();
    try {
      const fetchTr = async tl => {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ko&tl=${tl}&dt=t&dt=bd&q=${encodeURIComponent(clean)}`;
        const res = await requestUrl({ url, method: 'GET' });
        const j = JSON.parse(res.text);
        const main = (j[0] || []).map(x => x[0]).join('');
        const dict = (j[1] || []).map(b => `${b[0]}: ${(b[1] || []).slice(0, 4).join('、')}`).join(' | ');
        return dict ? `${main}（${dict}）` : main;
      };
      const [zh, en] = await Promise.all([fetchTr('zh-CN'), fetchTr('en')]);
      this.dictState = { word: clean, sentence: sentence || '', zh, en, loading: false };
    } catch (e) {
      // Google Translate 在部分浏览器/PWA 下无 CORS，自动切换维基词典 + MyMemory + 维基百科
      try {
        const stripKo = w => {
          if (w.length <= 2) return w;
          const m = w.match(/^(.+?)(에서|에게|한테|부터|까지|처럼|보다|으로|로|은|는|이|가|을|를|에|의|와|과|도|만)$/);
          return (m && m[1].length >= 1) ? m[1] : w;
        };
        const base = stripKo(clean);
        const stripHtml = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        const [mmRes, enWiktRes, zhWiktRes] = await Promise.all([
          fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=ko|zh-CN`).then(r => r.ok ? r.json() : null).catch(() => null),
          fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(base)}`).then(r => r.ok ? r.json() : null).catch(() => null),
          fetch(`https://zh.wiktionary.org/w/api.php?action=query&titles=${encodeURIComponent(base)}&prop=extracts&explaintext=1&exintro=1&format=json&origin=*`).then(r => r.ok ? r.json() : null).catch(() => null)
        ]);
        const mmZh = mmRes?.responseData?.translatedText ? String(mmRes.responseData.translatedText).trim() : '';
        const enKo = Array.isArray(enWiktRes?.ko) ? enWiktRes.ko : [];
        const enDefs = enKo.slice(0, 2).map(x => {
          const defs = (x.definitions || []).slice(0, 2).map(d => stripHtml(d.definition)).filter(Boolean).join('; ');
          return defs ? `${x.partOfSpeech || ''}: ${defs}` : '';
        }).filter(Boolean).join(' | ');
        let zhWikt = '';
        const pages = zhWiktRes?.query?.pages || {};
        for (const k of Object.keys(pages)) {
          if (k !== '-1' && pages[k]?.extract) {
            zhWikt = String(pages[k].extract).split('\n').map(s => s.trim()).filter(Boolean).slice(0, 2).join('；').slice(0, 120);
            break;
          }
        }
        let wikiSum = '';
        if (!mmZh && !enDefs && !zhWikt) {
          const koWiki = await fetch(`https://ko.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(base)}`).then(r => r.ok ? r.json() : null).catch(() => null);
          if (koWiki?.extract) wikiSum = String(koWiki.extract).slice(0, 140);
        }
        const zhFinal = [localZh, mmZh, zhWikt, wikiSum].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ');
        if (zhFinal || enDefs) {
          this.dictState = { word: clean, sentence: sentence || '', zh: zhFinal || '见下方英文释义（维基词典）', en: enDefs ? `${enDefs}（Wiktionary）` : '', loading: false };
        } else {
          this.dictState = { word: clean, sentence: sentence || '', zh: '未查到释义，可点下方维基直查', en: '', loading: false };
        }
      } catch (e2) {
        this.dictState = { word: clean, sentence: sentence || '', zh: localZh ? `${localZh}（离线本地词库）` : '离线或查询失败', en: '', loading: false };
      }
    }
    this.render();
  }

  renderClickableKr(container, s, targetPattern, isMasked) {
    const text = s.kr || '';
    const marks = s.marks || [];
    const re = targetPattern ? new RegExp(`(${targetPattern})`, 'g') : null;
    String(text).split(/(\s+)/).forEach(tok => {
      if (!tok || /^\s+$/.test(tok)) { container.appendChild(document.createTextNode(tok)); return; }
      const hitMark = marks.find(m => tok.includes(m.text) || m.text.includes(tok.replace(/[,.?!]+$/, '')));
      const sp = $('span', 'mks-word' + (re && re.test(tok) ? ' mks-gram' : '') + (hitMark ? ' ' + hitMark.cls : ''), tok);
      sp.title = isMasked ? '点此单听发音' : '点此查词与发音（也可划选文字标色）';
      sp.onclick = ev => {
        const sel = window.getSelection ? String(window.getSelection()).trim() : '';
        if (sel && sel.length > 0) return;
        ev.stopPropagation();
        this.speak(tok);
        if (!isMasked) this.lookupWord(tok, text);
      };
      container.appendChild(sp);
    });
  }

  makeAutoTextarea(cls, val, color, placeholder, onChange) {
    const isOral = String(cls || '').includes('mks-oral-ta');
    const isBig = isOral || String(cls || '').includes('mks-inline-ta');
    const ta = $('textarea', cls);
    ta.rows = isOral ? 5 : (isBig ? 2 : 1);
    if (placeholder) ta.placeholder = placeholder;
    ta.value = val || '';
    if (color) ta.style.color = color;
    const minH = isOral ? 140 : (isBig ? 52 : 36);
    const fit = () => {
      if (!ta.isConnected) return;
      ta.style.height = 'auto';
      ta.style.height = Math.max(minH, ta.scrollHeight + 12) + 'px';
    };
    requestAnimationFrame(fit);
    setTimeout(fit, 40);
    setTimeout(fit, 220);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    ta.addEventListener('paste', () => setTimeout(fit, 0));
    ta.addEventListener('focus', fit);
    ta.oninput = () => {
      fit();
      onChange(ta.value, ta);
    };
    return ta;
  }

  renderRedPenInline(userTxt, corrTxt, penColor, onEdit, edits) {
    const box = $('div', 'mks-rp-inline');
    box.style.color = penColor || '#1D4E89';
    box.title = '点击可继续修改';
    box.onclick = onEdit;
    const str = String(userTxt || '');
    if (Array.isArray(edits) && edits.length) {
      let rest = str;
      edits.forEach(ed => {
        const w = String(ed.wrong || '').trim();
        const r = String(ed.right || '').trim();
        if (!w) return;
        const idx = rest.indexOf(w);
        if (idx >= 0) {
          if (idx > 0) box.appendChild(document.createTextNode(rest.slice(0, idx)));
          box.appendChild($('span', 'mks-rp-wrong', w));
          if (r) box.appendChild($('span', 'mks-rp-fix', r));
          rest = rest.slice(idx + w.length);
        }
      });
      if (rest) box.appendChild(document.createTextNode(rest));
      return box;
    }
    // Split Korean part vs trailing Chinese/English note so translation isn't marked wrong
    const m = str.match(/^([\uac00-\ud7af\s,.?!~'"()0-9\-]+)([\s\S]*)$/);
    const krPart = m ? m[1].trim() : str;
    const tailPart = m ? m[2] : '';
    const ops = wordDiffHtml(krPart, corrTxt);
    ops.forEach((op, i) => {
      if (i > 0) box.appendChild(document.createTextNode(' '));
      if (op.kind === 'ok') {
        box.appendChild(document.createTextNode(op.text));
      } else if (op.kind === 'sub') {
        box.appendChild($('span', 'mks-rp-wrong', op.wrong));
        box.appendChild($('span', 'mks-rp-fix', op.right));
      } else if (op.kind === 'del') {
        box.appendChild($('span', 'mks-rp-wrong', op.wrong));
      } else if (op.kind === 'ins') {
        box.appendChild($('span', 'mks-rp-ins', `+${op.right}`));
      }
    });
    if (tailPart) box.appendChild(document.createTextNode(' ' + tailPart.trim()));
    return box;
  }

  renderHomeDashboard(wrap) {
    const d = this.plugin.data;
    const lessons = d.lessons || [];
    const todayStr = todayIso();
    const todayLesson = lessons.find(l => l.id === todayStr) || lessons[0];

    if (todayLesson) {
      const hero = $('div', 'mks-hero-card');
      const hLeft = $('div', 'mks-hero-left');
      const badgeRow = $('div', 'mks-hero-badges');
      badgeRow.append(
        $('span', 'mks-hero-badge', todayLesson.dayLabel),
        $('span', 'mks-hero-wk', todayLesson.week || '')
      );
      const hTitle = $('div', 'mks-hero-title', todayLesson.title);
      const tvList = (d.dailyVocab || {})[todayLesson.id] || [];
      const tvDone = tvList.filter(x => x.done).length;
      const tsDone = (todayLesson.sentences || []).filter(x => x.status === 'done').length;
      const tsTot = (todayLesson.sentences || []).length;
      const progTxt = tsTot
        ? `今日 3 词 ${tvDone}/${tvList.length || 3} · 精听句 ${tsDone}/${tsTot}`
        : `今日 3 词 ${tvDone}/${tvList.length || 3} · 随时开听`;
      hLeft.append(badgeRow, hTitle, $('div', 'mks-hero-sub', progTxt));

      const hRight = $('div', 'mks-hero-right');
      const goBtn = $('button', 'mks-hero-go', '开始精听');
      goBtn.onclick = async () => {
        d.activeDayId = todayLesson.id;
        this.tab = 'study';
        this.studyPage = 'day';
        await this.ensureDailyVocab(todayLesson.id);
        await this.plugin.saveData(d);
        this.render();
      };
      hRight.appendChild(goBtn);
      hero.append(hLeft, hRight);
      wrap.appendChild(hero);
    }

    const dash = $('div', 'mks-home-dash');
    const dashLeft = $('div', 'mks-home-dash-left');
    const dashRight = $('div', 'mks-home-dash-right');
    dash.append(dashLeft, dashRight);
    wrap.appendChild(dash);

    const activeDays = lessons.filter(l => {
      const vl = (d.dailyVocab || {})[l.id] || [];
      return vl.some(x => x.done) || (l.sentences || []).some(s => s.status === 'done') || !!l.rawMd;
    }).length;
    const masteredCnt = Object.values(d.wordbank || {}).filter(w => w && w.status === 'mastered').length;
    const reviewDue = Object.values(d.wordbank || {}).filter(w => w && w.status === 'learning').length;
    const recCnt = (d.recordings || []).length;

    const quotePool = [];
    lessons.forEach(l => (l.sentences || []).forEach(s => { if (s.ko && s.zh) quotePool.push({ ko: s.ko, zh: s.zh }); }));
    if (!quotePool.length) (this.libItems || []).forEach(it => { if (it.ko && it.zh) quotePool.push({ ko: it.ko, zh: it.zh }); });
    if (quotePool.length) {
      let hash = 0;
      for (let i = 0; i < todayStr.length; i++) hash = (hash * 31 + todayStr.charCodeAt(i)) >>> 0;
      const pick = quotePool[hash % quotePool.length];
      const qCard = $('div', 'mks-daily-quote');
      const qTop = $('div', 'mks-dq-top');
      qTop.append($('span', 'mks-dq-lbl', '每日一句'));
      const spk = $('button', 'mks-dq-spk', '朗读');
      spk.onclick = () => this.speak(pick.ko);
      qTop.appendChild(spk);
      qCard.append(qTop, $('div', 'mks-dq-ko', pick.ko), $('div', 'mks-dq-zh', pick.zh));
      dashLeft.appendChild(qCard);
    }

    const todayWords = [];
    if (todayLesson) {
      ((d.dailyVocab || {})[todayLesson.id] || []).forEach(v => {
        const sp = splitKrZh(v.raw);
        if (sp.kr) todayWords.push({ kr: sp.kr, zh: sp.zh, done: !!v.done });
      });
    }
    (d.entries || []).filter(e => e && e.date === todayStr).forEach(e => {
      if (e.kr) todayWords.push({ kr: e.kr, zh: e.zh || '', done: false });
    });

    {
      const PAPER_MAP = {
        cream: '../journal/papers/cream.jpg',
        creased: '../journal/papers/creased.jpg',
        crinkle: '../journal/papers/crinkle.jpg',
        ribbed: '../journal/papers/ribbed.jpg'
      };
      const paperKey = d.paperBg || 'cream';
      const isDarkNow = document.body.classList.contains('theme-dark');
      const wCard = $('div', 'mks-home-sticky' + (paperKey === 'plain' ? ' is-plain' : ' mks-real-paper'));
      if (paperKey === 'plain') {
        wCard.style.backgroundImage = 'none';
      } else {
        const pUrl = PAPER_MAP[paperKey] || PAPER_MAP.cream;
        wCard.style.backgroundImage = isDarkNow
          ? `linear-gradient(rgba(22, 19, 16, 0.80), rgba(22, 19, 16, 0.84)), url("${pUrl}")`
          : `url("${pUrl}")`;
      }
      wCard.appendChild($('div', 'mks-home-sticky-tape'));
      wCard.appendChild($('div', 'mks-home-sticky-hd', `今日韩语单词（${todayWords.length}）`));
      const addRow = $('div', 'mks-home-addbar');
      const addInp = $('input', 'mks-home-addinp');
      addInp.placeholder = '直接记一个今天的新词或句子（如：결국 最终），回车归档…';
      const addBtn = $('button', 'mdl-btn on', '+ 记下');
      const submitHome = () => {
        const v = addInp.value;
        if (!String(v || '').trim()) return;
        addInp.value = '';
        this.addTodayEntry(v);
      };
      addInp.onkeydown = ev => { if (ev.key === 'Enter' && !ev.isComposing) submitHome(); };
      addBtn.onclick = submitHome;
      addRow.append(addInp, addBtn);
      wCard.appendChild(addRow);
      this.attachLiveSuggest(addInp, wCard);

      if (todayWords.length) {
        const wListEl = $('div', 'mks-home-sticky-list');
        todayWords.forEach(w => {
          const b = $('button', 'mks-home-sticky-word' + (w.done ? ' done' : ''));
          b.append($('span', 'mks-hsw-kr', w.kr));
          if (w.zh) b.append($('span', 'mks-hsw-zh', w.zh));
          b.onclick = () => { this.speak(w.kr); this.lookupWord(w.kr, w.zh); };
          wListEl.appendChild(b);
        });
        wCard.appendChild(wListEl);
      }
      dashRight.appendChild(wCard);
    }

    const sumCard = $('div', 'mks-daily-quote');
    const sumTop = $('div', 'mks-dq-top');
    sumTop.append($('span', 'mks-dq-lbl', '学习小结'));
    sumCard.appendChild(sumTop);
    sumCard.appendChild($('div', 'mks-home-sum', `累计完成 ${activeDays}/${lessons.length} 节精听 · 词库已掌握 ${masteredCnt} 词${reviewDue ? `（待复习 ${reviewDue} 词）` : ''} · 跟读录音 ${recCnt} 段`));
    dashLeft.appendChild(sumCard);

    // 今日精听句子直览（点一句直接听）
    const todaySents = (todayLesson && Array.isArray(todayLesson.sentences)) ? todayLesson.sentences.slice(0, 4) : [];
    if (todaySents.length) {
      const sCard = $('div', 'mks-daily-quote');
      const sTop = $('div', 'mks-dq-top');
      sTop.append($('span', 'mks-dq-lbl', `今日精听句 (${todaySents.length})`));
      const goListen = $('button', 'mks-dq-spk', '去练习 ›');
      goListen.onclick = async () => {
        d.activeDayId = todayLesson.id;
        this.tab = 'study'; this.studyPage = 'day';
        await this.ensureDailyVocab(todayLesson.id);
        await this.plugin.saveData(d);
        this.render();
      };
      sTop.appendChild(goListen);
      sCard.appendChild(sTop);
      const sList = $('div');
      sList.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-top:8px;';
      todaySents.forEach(s => {
        const row = $('button', 'mdl-btn');
        row.style.cssText = 'display:flex;flex-direction:column;align-items:flex-start;width:100%;text-align:left;padding:7px 9px;border-radius:8px;background:color-mix(in srgb,var(--background-secondary) 75%,transparent)!important;white-space:normal;';
        const krLine = $('div', '', s.ko || s.text || '');
        krLine.style.cssText = 'font-weight:600;font-size:14px;color:var(--text-normal);line-height:1.45;';
        const zhLine = $('div', '', s.zh || '');
        zhLine.style.cssText = 'font-size:12px;color:var(--text-muted);margin-top:2px;';
        row.append(krLine);
        if (s.zh) row.append(zhLine);
        row.onclick = () => this.speak(s.ko || s.text || '');
        sList.appendChild(row);
      });
      sCard.appendChild(sList);
      dashLeft.appendChild(sCard);
    }

    // 词库随机抽卡小测（兜底从今日单词与课程词汇抽取，确保左侧栏不空）
    const quizPool = Object.values(d.wordbank || {}).filter(w => w && w.kr && w.zh);
    const lessonVocabPool = [];
    lessons.forEach(ls => {
      (ls.vocab || ls.words || []).forEach(v => {
        const kr = v.kr || v.ko || v.word || '';
        const zh = v.zh || v.meaning || v.cn || '';
        if (kr && zh) lessonVocabPool.push({ kr, zh });
      });
    });
    const todayFallback = (todayWords || []).filter(w => w && w.kr && w.zh).map(w => ({ kr: w.kr, zh: w.zh }));
    const libFallback = (this.libItems || []).filter(w => w && (w.ko || w.kr) && w.zh).map(w => ({ kr: w.ko || w.kr, zh: w.zh }));
    const fallbackPool = quizPool.length ? quizPool : (libFallback.length ? libFallback : (lessonVocabPool.length ? lessonVocabPool : todayFallback));
    if (fallbackPool.length) {
      const fCard = $('div', 'mks-daily-quote');
      const fTop = $('div', 'mks-dq-top');
      fTop.append($('span', 'mks-dq-lbl', '随机词卡'));
      const nextQ = $('button', 'mks-dq-spk', '换一题');
      fTop.appendChild(nextQ);
      fCard.appendChild(fTop);
      const qWord = $('div', 'mks-dq-ko');
      qWord.style.cssText = 'margin-top:8px;cursor:pointer;';
      const qAns = $('div', 'mks-dq-zh');
      qAns.style.cssText = 'margin-top:4px;cursor:pointer;';
      let revealed = false;
      let curItem = null;
      const pickRandom = () => {
        curItem = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
        revealed = false;
        qWord.textContent = curItem.kr;
        qAns.textContent = '轻点显示释义并朗读';
        qAns.style.opacity = '0.55';
      };
      const reveal = () => {
        if (!curItem) return;
        this.speak(curItem.kr);
        revealed = !revealed;
        qAns.textContent = revealed ? curItem.zh : '轻点显示释义并朗读';
        qAns.style.opacity = revealed ? '1' : '0.55';
      };
      qWord.onclick = reveal;
      qAns.onclick = reveal;
      nextQ.onclick = pickRandom;
      pickRandom();
      fCard.append(qWord, qAns);
      dashLeft.appendChild(fCard);
    }

    // 易错星标词快速复习卡（充实左下角）
    const starredWords = Object.values(d.wordbank || {})
      .filter(w => w && (w.starred || (w.wrongCount || 0) > 0))
      .sort((a, b) => (b.wrongCount || 0) - (a.wrongCount || 0))
      .slice(0, 14);
    if (starredWords.length) {
      const errCard = $('div', 'mks-daily-quote');
      const errTop = $('div', 'mks-dq-top');
      errTop.append($('span', 'mks-dq-lbl', `易错词复习 (${starredWords.length})`));
      const goWb = $('button', 'mks-dq-spk', '全部词库 ›');
      goWb.onclick = () => { this.tab = 'vocab'; this.render(); };
      errTop.appendChild(goWb);
      errCard.appendChild(errTop);
      const chipWrap = $('div');
      chipWrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;';
      starredWords.forEach(w => {
        const b = $('button', 'mdl-btn');
        b.style.cssText = 'background:color-mix(in srgb,var(--background-secondary) 85%,transparent)!important;padding:4px 10px;border-radius:8px;font-size:13px;';
        b.textContent = `${w.kr}${w.zh ? ' · ' + w.zh : ''}`;
        b.onclick = () => { this.speak(w.kr); this.lookupWord(w.kr, w.zh || ''); };
        chipWrap.appendChild(b);
      });
      errCard.appendChild(chipWrap);
      dashLeft.appendChild(errCard);
    }

    // 本周精听打卡 & 最近跟读录音（充实左下角）
    const recList = Object.entries(d.recordings || {}).slice(-3).reverse();
    const weekCard = $('div', 'mks-daily-quote');
    const weekTop = $('div', 'mks-dq-top');
    weekTop.append($('span', 'mks-dq-lbl', recList.length ? `最近跟读录音 (${recCnt})` : '学习节奏'));
    const goRec = $('button', 'mks-dq-spk', recList.length ? '全部录音 ›' : '去录音 ›');
    goRec.onclick = () => { this.tab = 'rec'; this.render(); };
    weekTop.appendChild(goRec);
    weekCard.appendChild(weekTop);
    if (recList.length) {
      const rBox = $('div');
      rBox.style.cssText = 'display:flex;flex-direction:column;gap:6px;margin-top:8px;';
      recList.forEach(([rk, rv]) => {
        const rRow = $('div');
        rRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:8px;background:color-mix(in srgb,var(--background-secondary) 75%,transparent);font-size:12.5px;';
        rRow.append($('span', '', (rv && rv.label) || rk));
        rRow.append($('span', 'mdl-dim', (rv && rv.date) || '已保存'));
        rBox.appendChild(rRow);
      });
      weekCard.appendChild(rBox);
    } else {
      weekCard.appendChild($('div', 'mks-home-sum', '每天听 1 节精听 + 跟读 2 句，红蓝笔记会越攒越厚实。'));
    }
    dashLeft.appendChild(weekCard);

    // 近期精听课程列表（充实右下角）
    if (lessons.length) {
      const lesCard = $('div', 'mks-daily-quote');
      const lesTop = $('div', 'mks-dq-top');
      lesTop.append($('span', 'mks-dq-lbl', '近期精听课程'));
      const goAll = $('button', 'mks-dq-spk', '全部课程 ›');
      goAll.onclick = () => { this.tab = 'study'; this.studyPage = 'home'; this.render(); };
      lesTop.appendChild(goAll);
      lesCard.appendChild(lesTop);
      const listEl = $('div');
      listEl.style.cssText = 'display:flex;flex-direction:column;gap:4px;margin-top:6px;';
      lessons.slice(0, 8).forEach(ls => {
        const row = $('button', 'mdl-btn');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;width:100%;text-align:left;padding:7px 8px;border-radius:8px;font-size:13px;color:var(--text-normal);';
        const sDone = (ls.sentences || []).filter(s => s.status === 'done').length;
        const sTot = (ls.sentences || []).length;
        row.innerHTML = `<span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;">${ls.dayLabel} · ${ls.title}</span><span style="color:var(--text-muted);font-size:12px;flex-shrink:0;margin-left:8px;">${sTot ? `${sDone}/${sTot}` : ''} ›</span>`;
        row.onclick = async () => {
          d.activeDayId = ls.id;
          this.tab = 'study';
          this.studyPage = 'day';
          await this.ensureDailyVocab(ls.id);
          await this.plugin.saveData(d);
          this.render();
        };
        listEl.appendChild(row);
      });
      lesCard.appendChild(listEl);
      dashRight.appendChild(lesCard);
    }

    // 今日语法速览（充实右下角）
    if (todayLesson && (todayLesson.grammar || todayLesson.grammarNote)) {
      const gCard = $('div', 'mks-daily-quote');
      const gTop = $('div', 'mks-dq-top');
      gTop.append($('span', 'mks-dq-lbl', '今日语法速览'));
      const goGr = $('button', 'mks-dq-spk', '语法地图 ›');
      goGr.onclick = () => { this.tab = 'grammar'; this.render(); };
      gTop.appendChild(goGr);
      gCard.appendChild(gTop);
      const gBody = $('div', 'mks-dq-zh');
      gBody.style.cssText = 'margin-top:6px;line-height:1.65;color:var(--text-normal);';
      gBody.textContent = String(todayLesson.grammarNote || todayLesson.grammar || '').slice(0, 220);
      gCard.appendChild(gBody);
      dashRight.appendChild(gCard);
    }
  }

  renderStudyHome(wrap) {
    const d = this.plugin.data;
    const lessons = d.lessons || [];
    const todayStr = todayIso();
    const todayLesson = lessons.find(l => l.id === todayStr) || lessons[0];

    // 1. 温暖手账风「今日主课」Hero 卡片（对标读书页的摊开书本体验）
    if (todayLesson) {
      const hero = $('div', 'mks-hero-card');
      const hLeft = $('div', 'mks-hero-left');
      const badgeRow = $('div', 'mks-hero-badges');
      badgeRow.append(
        $('span', 'mks-hero-badge', todayLesson.dayLabel),
        $('span', 'mks-hero-wk', todayLesson.week || '')
      );
      const hTitle = $('div', 'mks-hero-title', todayLesson.title);
      const tvList = (d.dailyVocab || {})[todayLesson.id] || [];
      const tvDone = tvList.filter(x => x.done).length;
      const tsDone = (todayLesson.sentences || []).filter(x => x.status === 'done').length;
      const tsTot = (todayLesson.sentences || []).length;
      const progTxt = tsTot
        ? `今日 3 词 ${tvDone}/${tvList.length || 3} · 精听句 ${tsDone}/${tsTot}`
        : `今日 3 词 ${tvDone}/${tvList.length || 3} · 随时开听`;
      const hSub = $('div', 'mks-hero-sub', progTxt);
      hLeft.append(badgeRow, hTitle, hSub);

      const hRight = $('div', 'mks-hero-right');
      const goBtn = $('button', 'mks-hero-go', '开始精听');
      goBtn.onclick = async () => {
        d.activeDayId = todayLesson.id;
        this.studyPage = 'day';
        await this.ensureDailyVocab(todayLesson.id);
        await this.plugin.saveData(d);
        this.render();
      };
      hRight.appendChild(goBtn);
      hero.append(hLeft, hRight);
      wrap.appendChild(hero);
    }

    const dash = $('div', 'mks-home-dash');
    const dashLeft = $('div', 'mks-home-dash-left');
    const dashRight = $('div', 'mks-home-dash-right');
    dash.append(dashLeft, dashRight);
    wrap.appendChild(dash);

    // 2. 学习节奏条 + 每日一句韩语（带发音）
    const activeDays = lessons.filter(l => {
      const vl = (d.dailyVocab || {})[l.id] || [];
      return vl.some(x => x.done) || (l.sentences || []).some(s => s.status === 'done') || !!l.rawMd;
    }).length;
    const masteredCnt = Object.values(d.wordbank || {}).filter(w => w && w.status === 'mastered').length;
    const goalBar = $('div', 'mks-momentum-bar');
    goalBar.append(
      $('span', 'mks-mom-item', `🔥 累计学习 ${activeDays} 课`),
      $('span', 'mks-mom-sep', '·'),
      $('span', 'mks-mom-item', `✨ 掌握 ${masteredCnt} 词`),
      $('span', 'mks-mom-sep', '·'),
      $('span', 'mks-mom-item', `📚 总库 ${this.masterUnits.length} 单元`)
    );
    wrap.appendChild(goalBar);

    const quotePool = [];
    lessons.forEach(l => (l.sentences || []).forEach(s => { if (s.ko && s.zh) quotePool.push({ ko: s.ko, zh: s.zh }); }));
    if (!quotePool.length) {
      (this.libItems || []).forEach(it => { if (it.ko && it.zh) quotePool.push({ ko: it.ko, zh: it.zh }); });
    }
    if (quotePool.length) {
      let hash = 0;
      for (let i = 0; i < todayStr.length; i++) hash = (hash * 31 + todayStr.charCodeAt(i)) >>> 0;
      const pick = quotePool[hash % quotePool.length];
      const qCard = $('div', 'mks-daily-quote');
      const qTop = $('div', 'mks-dq-top');
      qTop.append($('span', 'mks-dq-lbl', '每日一句'));
      const spk = $('button', 'mks-dq-spk', '朗读');
      spk.onclick = () => this.speak(pick.ko);
      qTop.appendChild(spk);
      const qKo = $('div', 'mks-dq-ko', pick.ko);
      const qZh = $('div', 'mks-dq-zh', pick.zh);
      qCard.append(qTop, qKo, qZh);
      wrap.appendChild(qCard);
    }

    const search = $('input', 'mks-search');
    search.placeholder = '搜索语法 / 标题 / 单词…';
    search.value = this.query;
    this.bindSearchInput(search, 'mks-search');
    wrap.appendChild(search);

    const q = this.query.trim().toLowerCase();
    const ymPrefix = `${this.calYear}-${String(this.calMonth + 1).padStart(2, '0')}`;
    const allWeeks = [...new Set(lessons.map(l => l.week))];
    const nowD = new Date();
    const tmpD = new Date(Date.UTC(nowD.getFullYear(), nowD.getMonth(), nowD.getDate()));
    tmpD.setUTCDate(tmpD.getUTCDate() + 4 - (tmpD.getUTCDay() || 7));
    const curIsoWk = `${tmpD.getUTCFullYear()}-W${String(Math.ceil((((tmpD - new Date(Date.UTC(tmpD.getUTCFullYear(), 0, 1))) / 86400000) + 1) / 7)).padStart(2, '0')}`;
    const sortedWks = [...allWeeks].sort();
    const latestPastWk = sortedWks.filter(w => w <= curIsoWk).pop() || sortedWks[sortedWks.length - 1] || '';
    if (!this.homeWeek || !allWeeks.includes(this.homeWeek)) {
      this.homeWeek = allWeeks.includes(curIsoWk) ? curIsoWk : latestPastWk;
    }
    const listLessons = q
      ? lessons.filter(l => (l.title + ' ' + l.id + ' ' + (l.vocab || []).join(' ') + ' ' + (l.grammar || []).join(' ')).toLowerCase().includes(q))
      : lessons.filter(l => l.week === this.homeWeek);
    const weeks = [...new Set(listLessons.map(l => l.week))];

    const renderListInto = target => {
      if (!weeks.length) {
        target.appendChild($('div', 'mks-hint', q ? '没有匹配的课程' : '本周暂无课程'));
        return;
      }
      weeks.forEach(wk => {
        const items = listLessons.filter(l => l.week === wk);
        if (!items.length) return;
        const sec = $('div', 'mks-sec');
        sec.style.marginTop = '0';
        sec.append(`${wk}（${items.length} 天）`);
        if (!q && allWeeks.length > 1) {
          const wi = allWeeks.indexOf(wk);
          const nav = $('div', 'mks-sec-right');
          const pW = $('button', 'mks-btn', '‹ 上周');
          pW.disabled = wi <= 0;
          pW.onclick = () => { if (wi > 0) { this.homeWeek = allWeeks[wi - 1]; this.render(); } };
          const tW = $('button', 'mks-btn', '本周');
          tW.onclick = () => { this.homeWeek = allWeeks.includes(curIsoWk) ? curIsoWk : latestPastWk; this.render(); };
          const nW = $('button', 'mks-btn', '下周 ›');
          nW.disabled = wi >= allWeeks.length - 1;
          nW.onclick = () => { if (wi < allWeeks.length - 1) { this.homeWeek = allWeeks[wi + 1]; this.render(); } };
          nav.append(pW, tW, nW);
          sec.appendChild(nav);
        }
        target.appendChild(sec);
        items.forEach(l => {
          const row = $('div', 'mks-home-row');
          row.onclick = async () => {
            this.stopAudio();
            d.activeDayId = l.id;
            this.studyPage = 'day';
            await this.ensureDailyVocab(l.id);
            await this.plugin.saveData(d);
            this.render();
          };
          const vList = (d.dailyVocab || {})[l.id] || [];
          const vDone = vList.filter(x => x.done).length;
          const sDone = (l.sentences || []).filter(x => x.status === 'done').length;
          const metaTxt = (l.sentences || []).length
            ? `词 ${vDone}/${vList.length || 3} · 句 ${sDone}/${l.sentences.length}`
            : `词 ${vDone}/${vList.length || 3} · 笔记`;
          row.append(
            $('span', 'mks-home-date', l.dayLabel),
            $('span', 'mks-home-title', l.title),
            $('span', 'mks-home-meta', metaTxt)
          );
          target.appendChild(row);
        });
      });
    };

    if (!q) {
      const split = $('div', 'mks-home-split');
      const leftCol = $('div', 'mks-home-left');
      const rightCol = $('div', 'mks-home-right');

      const lessonById = new Map(lessons.map(l => [l.id, l]));
      const calWrap = $('div', 'mks-cal');
      const calHead = $('div', 'mks-cal-head');
      const prevBtn = $('button', 'mks-btn', '‹');
      prevBtn.onclick = () => {
        if (this.calMonth === 0) { this.calYear--; this.calMonth = 11; }
        else this.calMonth--;
        this.render();
      };
      const nextBtn = $('button', 'mks-btn', '›');
      nextBtn.onclick = () => {
        if (this.calMonth === 11) { this.calYear++; this.calMonth = 0; }
        else this.calMonth++;
        this.render();
      };
      const mTitle = $('span', 'mks-cal-title', `${this.calYear} 年 ${this.calMonth + 1} 月`);
      const monthCount = lessons.filter(l => l.id.startsWith(ymPrefix)).length;
      calHead.append(prevBtn, mTitle, nextBtn, $('span', 'mks-spacer'), $('span', 'mks-home-meta', `本月 ${monthCount} 节`));
      calWrap.appendChild(calHead);

      const grid = $('div', 'mks-cal-grid');
      ['日', '一', '二', '三', '四', '五', '六'].forEach(w => grid.appendChild($('div', 'mks-cal-wd', w)));
      const firstDow = new Date(this.calYear, this.calMonth, 1).getDay();
      const daysInMonth = new Date(this.calYear, this.calMonth + 1, 0).getDate();
      for (let i = 0; i < firstDow; i++) grid.appendChild($('div', 'mks-cal-empty'));

      for (let day = 1; day <= daysInMonth; day++) {
        const iso = `${this.calYear}-${String(this.calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const l = lessonById.get(iso);
        const isToday = iso === todayStr;
        const cell = $('button', 'mks-cal-day' + (l ? ' has' : ' none') + (isToday ? ' today' : ''));
        cell.appendChild($('span', 'mks-cal-num', String(day)));
        if (l) {
          const vList = (d.dailyVocab || {})[l.id] || [];
          const vDone = vList.filter(x => x.done).length;
          const sDone = (l.sentences || []).filter(x => x.status === 'done').length;
          const allDone = vDone >= (vList.length || 3) && (
            (l.sentences || []).length > 0 ? sDone >= l.sentences.length : !!l.rawMd
          );
          cell.title = `${l.dayLabel} · ${l.title}`;
          cell.appendChild($('span', 'mks-cal-dot' + (allDone ? ' done' : (vDone > 0 || sDone > 0 || l.rawMd ? ' wip' : ''))));
          cell.onclick = async () => {
            this.stopAudio();
            d.activeDayId = l.id;
            this.studyPage = 'day';
            await this.ensureDailyVocab(l.id);
            await this.plugin.saveData(d);
            this.render();
          };
        } else {
          cell.disabled = true;
        }
        grid.appendChild(cell);
      }
      calWrap.appendChild(grid);
      leftCol.appendChild(calWrap);
      renderListInto(rightCol);
      split.append(leftCol, rightCol);
      wrap.appendChild(split);
      return;
    }

    renderListInto(wrap);
  }

  appendRedComment(el, text) {
    const str = String(text || '');
    const parts = str.split(/(「[^」]+」|'[^'\n]{1,30}')/g);
    parts.forEach(p => {
      if (!p) return;
      if ((p.startsWith('「') && p.endsWith('」')) || (p.startsWith("'") && p.endsWith("'"))) {
        el.appendChild($('span', 'mks-red-hl', p.slice(1, -1)));
      } else {
        el.appendChild(document.createTextNode(p));
      }
    });
  }

  checkKoreanSelection(scopeEl, cur) {
    const sel = window.getSelection ? window.getSelection() : null;
    const txt = sel ? sel.toString().trim() : '';
    document.querySelectorAll('.mks-float-selbar').forEach(x => {
      if (!txt || txt.length > 300) x.remove();
    });
    if (!txt || txt.length > 300 || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!scopeEl || !scopeEl.contains(range.commonAncestorContainer)) return;
    const existing = document.querySelector('.mks-float-selbar');
    if (existing && existing.dataset.txt === txt) return;
    if (existing) existing.remove();

    const rect = range.getBoundingClientRect();
    const bar = document.createElement('div');
    bar.className = 'mks-float-selbar';
    bar.dataset.txt = txt;
    const isTouch = 'ontouchstart' in window || window.innerWidth < 820;
    if (!isTouch) {
      bar.style.bottom = 'auto';
      bar.style.transform = 'none';
      bar.style.top = `${Math.max(52, rect.top - 48)}px`;
      bar.style.left = `${Math.min(window.innerWidth - 320, Math.max(12, rect.left))}px`;
    }
    bar.addEventListener('mousedown', e => e.preventDefault());
    bar.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });

    const spkBtn = $('button', 'mks-btn', '🔊 朗读');
    spkBtn.onclick = () => { this.speak(txt); };

    const hlBtn = $('button', 'mks-btn', '🖍 高光');
    hlBtn.onclick = async () => {
      sel.removeAllRanges(); bar.remove();
      if (!cur) return;
      const d = this.plugin.data;
      cur.highlights = cur.highlights || [];
      const exIdx = cur.highlights.findIndex(h => h.text === txt);
      if (exIdx >= 0) cur.highlights.splice(exIdx, 1);
      else cur.highlights.push({ id: 'hl' + Date.now().toString(36), text: txt, color: d.penColor || '#FFE57F' });
      await this.plugin.saveData(d);
      this.render();
    };

    const noteBtn = $('button', 'mks-btn', '💬 批注');
    noteBtn.onclick = async () => {
      sel.removeAllRanges(); bar.remove();
      if (!cur) return;
      const d = this.plugin.data;
      cur.freeNotes = cur.freeNotes || [];
      cur.freeNotes.push({ id: 'fn' + Date.now().toString(36), text: `「${txt}」\n`, color: d.penColor || '#1D4E89', x: 8, y: 12 });
      await this.plugin.saveData(d);
      this.render();
    };

    const aiBtn = $('button', 'mks-btn on', '🤖 问 AI');
    aiBtn.onclick = () => {
      sel.removeAllRanges(); bar.remove();
      this.openKoreanAskAiModal(txt, cur);
    };

    const starBtn = $('button', 'mks-btn', '⭐ 收藏');
    starBtn.onclick = async () => {
      sel.removeAllRanges(); bar.remove();
      await this.toggleStarWord(txt, '');
    };

    bar.append(spkBtn, hlBtn, noteBtn, aiBtn, starBtn);
    document.body.appendChild(bar);
  }

  openKoreanAskAiModal(quote, cur) {
    const ov = document.body.createDiv('mdl-ov');
    const sh = ov.createDiv('mdl-sheet');
    sh.createDiv({ text: '🤖 问 AI 老师' }).style.cssText = 'font-weight:700;font-size:16px;margin-bottom:8px;';
    const qBox = sh.createDiv({ text: `「${quote}」` });
    qBox.style.cssText = 'font-size:13px;color:#8A4A1D;background:rgba(155,90,44,0.08);padding:8px 10px;border-radius:8px;margin-bottom:10px;max-height:18vh;overflow-y:auto;';
    const histBox = sh.createDiv();
    histBox.style.cssText = 'background:var(--background-secondary);border:1px solid var(--background-modifier-border);border-radius:10px;padding:10px;min-height:110px;max-height:36vh;overflow-y:auto;font-size:13.5px;line-height:1.6;white-space:pre-wrap;margin-bottom:10px;';
    histBox.textContent = '点下面快速提问，或自己输入想问的内容～';

    let lastAnswer = '';
    const ask = async (userQ) => {
      const key = window.MindyReaderGH?.geminiKey?.() || localStorage.getItem('mr_gemini_key') || '';
      if (!key) { histBox.textContent = '请先点右上角 🔑 填入 Gemini API Key'; return; }
      histBox.textContent = '思考中…';
      const prompt = `学生选中了韩语学习页面上的这段内容：「${quote}」\n${cur ? `当前课程：${cur.title}\n` : ''}学生提问：${userQ}\n请用简明清晰的中文回答，直接解释词义、词干变形或语法用法，不要客套话。`;
      const chosen = localStorage.getItem('mr_gemini_model') || 'auto';
      const lastOk = localStorage.getItem('mr_gemini_last_ok') || '';
      const fastDefaults = [lastOk, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-flash-latest'].filter(m => m && !/2\.0-flash|1\.5-|2\.5-flash-lite/.test(m));
      const tryModels = chosen !== 'auto' ? [chosen, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-flash-latest'] : [...new Set(fastDefaults)];
      let ans = '', errTxt = '';
      for (const m of [...new Set(tryModels)]) {
        const ac = new AbortController();
        const tm = setTimeout(() => ac.abort(), 40000);
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            signal: ac.signal,
            body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] })
          });
          clearTimeout(tm);
          if (r.ok) {
            const j = await r.json();
            ans = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
            if (ans) { localStorage.setItem('mr_gemini_last_ok', m); break; }
          } else {
            const ej = await r.json().catch(() => ({}));
            errTxt = `${m}: ${ej?.error?.message || ('HTTP ' + r.status)}`;
          }
        } catch (e) {
          clearTimeout(tm);
          errTxt = `${m}: ${e?.name === 'AbortError' ? '超时(14s)' : e.message}`;
        }
      }
      if (ans) {
        lastAnswer = ans;
        histBox.textContent = ans;
        pinBtn.style.display = 'inline-block';
      } else {
        histBox.textContent = `请求失败：${errTxt || '请检查网络或切换模型'}`;
      }
    };

    const quickRow = sh.createDiv();
    quickRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;';
    [['讲讲语法/变形', '这段话里的语法和词干变形是什么？请拆解。'], ['为什么这样改', '为什么这里要这样改？对比一下常见错误。'], ['举2个例句', '用这个词或句型再造2个日常韩语例句并附中文。']].forEach(([lbl, q]) => {
      const qb = quickRow.createEl('button', { cls: 'mdl-pwa-btn', text: lbl });
      qb.onclick = () => ask(q);
    });

    const ta = sh.createEl('textarea', { cls: 'mdl-inp', placeholder: '输入你想问的问题…' });
    ta.rows = 2;
    const row = sh.createDiv();
    row.style.cssText = 'display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;';
    const go = row.createEl('button', { cls: 'mdl-pwa-btn on', text: '发送给 AI' });
    go.style.flex = '1';
    go.onclick = () => { if (ta.value.trim()) ask(ta.value.trim()); };
    const pinBtn = row.createEl('button', { cls: 'mdl-pwa-btn', text: '📌 贴到本页' });
    pinBtn.style.display = 'none';
    pinBtn.onclick = async () => {
      if (!cur || !lastAnswer) return;
      const d = this.plugin.data;
      cur.freeNotes = cur.freeNotes || [];
      cur.freeNotes.push({ id: 'fn' + Date.now().toString(36), text: `「${quote}」\n${lastAnswer}`, color: '#B9382E', x: 8, y: 14 });
      await this.plugin.saveData(d);
      ov.remove();
      this.render();
      new Notice('已贴到本页便签 📌');
    };
    const cls = row.createEl('button', { cls: 'mdl-pwa-btn', text: '关闭' });
    cls.onclick = () => ov.remove();
    ov.onclick = e => { if (e.target === ov) ov.remove(); };
  }

  openSketchPadModal(cur, existingFn) {
    const ov = document.body.createDiv('mdl-ov');
    ov.style.cssText = 'align-items:flex-end;justify-content:center;padding:16px;background:rgba(0,0,0,0.10);backdrop-filter:none;';
    const sh = ov.createDiv('mdl-sheet');
    const baseShCss = 'width:min(720px,92vw);max-width:720px;height:auto;max-height:90vh;border-radius:18px;padding:20px 22px;display:flex;flex-direction:column;gap:10px;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;';
    sh.style.cssText = baseShCss;
    const headRow = sh.createDiv();
    headRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;';
    headRow.createDiv({ text: '✏️ 手写画板（支持 Apple Pencil / 手写）' }).style.cssText = 'font-weight:700;font-size:15.5px;';
    let isFull = false;
    const fullBtn = headRow.createEl('button', { cls: 'mdl-pwa-btn', text: '⛶ 全屏' });

    let penCol = '#24201C';
    let penW = 3;
    let erasing = false;
    let pencilOnly = ('ontouchstart' in window);
    let bgMode = existingFn?.bg || 'transparent';
    const history = [];

    const bar1 = sh.createDiv();
    bar1.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px;';
    [['#24201C', '墨'], ['#1D4E89', '蓝'], ['#B9382E', '红'], ['#2E6F40', '绿'], ['#6B4C7A', '紫']].forEach(([c, lbl]) => {
      const b = bar1.createEl('button', { cls: 'mdl-pwa-btn', text: lbl });
      b.style.cssText = `border-color:${c};color:${c};font-weight:700;`;
      b.onclick = () => { erasing = false; penCol = c; };
    });
    [['细', 2], ['中', 3.5], ['粗', 6]].forEach(([lbl, w]) => {
      const b = bar1.createEl('button', { cls: 'mdl-pwa-btn', text: lbl });
      b.onclick = () => { erasing = false; penW = w; };
    });
    const erBtn = bar1.createEl('button', { cls: 'mdl-pwa-btn', text: '橡皮' });
    erBtn.onclick = () => { erasing = !erasing; erBtn.classList.toggle('on', erasing); };
    const pOnlyBtn = bar1.createEl('button', { cls: 'mdl-pwa-btn' + (pencilOnly ? ' on' : ''), text: pencilOnly ? '✏️ 仅Pencil' : '👆 含手指' });
    pOnlyBtn.title = '开启后手掌和手指不会误触画布';
    pOnlyBtn.onclick = () => {
      pencilOnly = !pencilOnly;
      pOnlyBtn.classList.toggle('on', pencilOnly);
      pOnlyBtn.textContent = pencilOnly ? '✏️ 仅Pencil' : '👆 含手指';
    };
    const undoBtn = bar1.createEl('button', { cls: 'mdl-pwa-btn', text: '↩ 撤销' });
    const clrBtn = bar1.createEl('button', { cls: 'mdl-pwa-btn', text: '清空' });

    const bgBar = sh.createDiv();
    bgBar.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:8px;font-size:12px;';
    bgBar.createSpan({ text: '贴纸底：' });
    const canvasWrap = sh.createDiv();
    canvasWrap.style.cssText = 'position:relative;border:1px dashed rgba(140,126,109,0.45);border-radius:10px;overflow:hidden;background:#FCFBF7;resize:vertical;min-height:200px;';
    const cv = document.createElement('canvas');
    cv.width = 1440; cv.height = 840;
    cv.style.cssText = 'width:100%;height:340px;display:block;touch-action:none;cursor:crosshair;';
    canvasWrap.appendChild(cv);
    fullBtn.onclick = () => {
      isFull = !isFull;
      fullBtn.textContent = isFull ? '🗗 还原' : '⛶ 全屏';
      if (isFull) {
        sh.style.cssText = 'width:96vw;max-width:96vw;height:92vh;max-height:92vh;border-radius:16px;padding:18px 20px;display:flex;flex-direction:column;gap:10px;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;';
        canvasWrap.style.flex = '1';
        cv.style.height = '100%';
      } else {
        sh.style.cssText = baseShCss;
        canvasWrap.style.flex = 'none';
        cv.style.height = '340px';
      }
    };
    const ctx = cv.getContext('2d');
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    const SKETCH_PAPERS = {
      cream: '../journal/papers/cream.jpg',
      ribbed: '../journal/papers/ribbed.jpg',
      creased: '../journal/papers/creased.jpg',
      crinkle: '../journal/papers/crinkle.jpg',
      paperclip: '../journal/papers/paperclip.jpg',
      vellum: '../journal/papers/folded-vellum.jpg',
      spiral: '../journal/papers/spiral-grid.jpg'
    };
    const updateBgPreview = () => {
      if (bgMode === 'transparent') {
        canvasWrap.style.background = 'repeating-conic-gradient(rgba(0,0,0,0.03) 0% 25%, transparent 0% 50%) 50% / 16px 16px';
      } else if (SKETCH_PAPERS[bgMode]) {
        canvasWrap.style.background = `url("${SKETCH_PAPERS[bgMode]}") center / cover no-repeat`;
      } else {
        canvasWrap.style.background = 'repeating-conic-gradient(rgba(0,0,0,0.03) 0% 25%, transparent 0% 50%) 50% / 16px 16px';
      }
    };
    [['transparent', '透明底'], ['cream', '暖白纸'], ['ribbed', '竖纹纸'], ['creased', '牛皮纸'], ['crinkle', '皱纹纸'], ['paperclip', '回形针'], ['vellum', '硫酸纸'], ['spiral', '方格活页']].forEach(([id, lbl]) => {
      const b = bgBar.createEl('button', { cls: 'mdl-pwa-btn' + (bgMode === id ? ' on' : ''), text: lbl });
      b.onclick = () => {
        bgMode = id;
        bgBar.querySelectorAll('button').forEach(x => x.classList.remove('on'));
        b.classList.add('on');
        updateBgPreview();
      };
    });
    updateBgPreview();

    if (existingFn && existingFn.img) {
      const im = new Image();
      im.onload = () => {
        const sc = Math.min(cv.width / im.width, cv.height / im.height, 1);
        const dw = im.width * sc, dh = im.height * sc;
        const dx = (cv.width - dw) / 2, dy = (cv.height - dh) / 2;
        ctx.drawImage(im, dx, dy, dw, dh);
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
      im.src = existingFn.img;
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

    const foot = sh.createDiv();
    foot.style.cssText = 'display:flex;gap:8px;margin-top:10px;';
    const saveBtn = foot.createEl('button', { cls: 'mdl-pwa-btn on', text: '📌 贴到本页' });
    saveBtn.style.flex = '1';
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
        const sh2 = Math.min(cv.height - sy, (maxY - minY) + pad * 2);
        const trimCv = document.createElement('canvas');
        trimCv.width = Math.max(64, sw); trimCv.height = Math.max(48, sh2);
        trimCv.getContext('2d').drawImage(cv, sx, sy, sw, sh2, 0, 0, trimCv.width, trimCv.height);
        dataUrl = trimCv.toDataURL('image/png');
      } else {
        dataUrl = cv.toDataURL('image/png');
      }
      const d = this.plugin.data;
      if (existingFn) {
        existingFn.img = dataUrl;
        existingFn.bg = bgMode;
      } else {
        cur.freeNotes = cur.freeNotes || [];
        cur.freeNotes.push({ id: 'fn' + Date.now().toString(36), img: dataUrl, bg: bgMode, x: 24, y: 120, w: 220, h: 128 });
      }
      await this.plugin.saveData(d);
      ov.remove();
      this.render();
      new Notice('已贴到本页 📌');
    };
    const clsBtn = foot.createEl('button', { cls: 'mdl-pwa-btn', text: '取消' });
    clsBtn.onclick = () => ov.remove();
    ov.onclick = e => { if (e.target === ov) ov.remove(); };
  }

  getAvailableGeminiModels() {
    const base = [
      'auto',
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-2.5-flash',
      'gemini-flash-latest',
      'gemini-2.5-pro'
    ];
    try {
      const cached = JSON.parse(localStorage.getItem('mr_gemini_models') || '[]');
      if (Array.isArray(cached) && cached.length) {
        return [...new Set(['auto', ...cached, ...base])];
      }
    } catch (_) {}
    return base;
  }

  async refreshGeminiModels(key) {
    if (!key) return;
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
      if (!res.ok) return;
      const j = await res.json();
      const list = (j.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => String(m.name || '').replace(/^models\//, ''))
        .filter(Boolean);
      if (list.length) {
        localStorage.setItem('mr_gemini_models', JSON.stringify(list));
        this.render();
        new Notice(`已获取 ${list.length} 个可用 Gemini 模型`);
      }
    } catch (_) {}
  }

  async gradeWithTeacher(cur) {
    if (!cur || this._grading) return;
    const d = this.plugin.data;
    const vList = (d.dailyVocab || {})[cur.id] || [];
    const sents = cur.sentences || [];
    const speakTxt = (cur.speakText || '').trim();
    const writtenVocab = vList.map((v, i) => ({ i, v })).filter(x => (x.v.sentence || '').trim());
    const writtenSents = sents.map((s, i) => ({ i, s })).filter(x => (x.s.note || '').trim());
    const hasInput = writtenVocab.length > 0 || writtenSents.length > 0 || !!speakTxt;
    const key = window.MindyReaderGH?.geminiKey?.() || localStorage.getItem('mr_gemini_key') || '';
    if (!key || !hasInput) {
      cur._graded = !cur._graded;
      if (!key) new Notice(cur._graded ? '未配置 Gemini Key，已开启本地红笔逐字比对' : '已收起批改');
      else new Notice(cur._graded ? '已开启本地红笔比对（写上造句、听写或口头造句后点我可请 AI 老师批改）' : '已收起批改');
      this.render();
      return;
    }
    this._grading = true;
    this.render();
    try {
      const prompt = `你是一位严谨简练的韩语老师，正在纸质练习本上用红笔批改。
规则：
1. 只批改下面列出的学生已写内容，必须对本页全部已写条目（【造句练习】每一条 + 【精听听写】每一条）做全篇统一批改，一条都不能跳过；绝对不要出现学生名字（如 Mindy/Mindy呀）、不要口语语气词（如 哦/呀/啦/噢/~）、不要任何"加油/辛苦了/没关系"等客套话或总评。
2. 批注必须简明书面化，直接指出哪个词错了、语法怎么变、为什么这样改；把需要记住的重点词或语法用「」括起来。
课程：${cur.title}（${cur.id}）
核心语法：${(cur.grammar || []).join('；')}

${writtenVocab.length ? `【造句练习】\n${writtenVocab.map(x => `${x.i}. 词「${x.v.raw}」｜学生写：「${x.v.sentence}」`).join('\n')}\n` : ''}${writtenSents.length ? `【精听听写】\n${writtenSents.map(x => `${x.i}. 原文：「${x.s.kr}」｜学生写：「${x.s.note}」`).join('\n')}\n` : ''}${speakTxt ? `【口头造句复盘记录（由陪练 Agent 生成并粘贴在此，请不要批改或改写这里的内容）】\n「${speakTxt}」\n` : ''}
请严格返回 JSON（不要 markdown 代码块），格式如下：
{
  "vocab": [${writtenVocab.map(x => `{"idx": ${x.i}, "correction": "完全正确留空，有误写正确韩语整句", "edits": [{"wrong": "原句错词", "right": "改后词"}], "comment": "1句简短批注，重点用「」括起"}`).join(', ')}],
  "sentences": [${writtenSents.map(x => `{"idx": ${x.i}, "correction": "完全正确留空，有误写正确韩语整句", "edits": [{"wrong": "原句错词", "right": "改后词"}], "comment": "1句简短批注，重点用「」括起"}`).join(', ')}],
  "oral": ${speakTxt ? '{"correction": "", "edits": [], "comment": "不要批改这段记录本身，只根据这份记录写1句明天练习最需要注意的提醒（例如：明日重点盯住……），重点用「」括起"}' : 'null'}
}`;
      let raw = '';
      let lastErr = '';
      const chosen = localStorage.getItem('mr_gemini_model') || 'auto';
      const lastOk = localStorage.getItem('mr_gemini_last_ok') || '';
      const fastDefaults = [lastOk, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-flash-latest'].filter(m => m && !/2\.0-flash|1\.5-|2\.5-flash-lite/.test(m));
      let tryModels = chosen !== 'auto' ? [chosen, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-flash-latest'] : [...new Set(fastDefaults)];
      const runOneModel = async (m) => {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 45000);
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ac.signal,
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.3 }
            })
          });
          clearTimeout(timer);
          if (res.ok) {
            const j = await res.json();
            const txt = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
            if (txt) { localStorage.setItem('mr_gemini_last_ok', m); return txt; }
          } else {
            const ej = await res.json().catch(() => ({}));
            lastErr = `${m}: ${ej?.error?.message || ('HTTP ' + res.status)}`;
          }
        } catch (err) {
          clearTimeout(timer);
          lastErr = `${m}: ${err?.name === 'AbortError' ? '超时(45s)' : (err?.message || err)}`;
        }
        return '';
      };
      for (const m of [...new Set(tryModels)]) {
        raw = await runOneModel(m);
        if (raw) break;
      }
      if (!raw) {
        try {
          const mRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
          if (mRes.ok) {
            const mj = await mRes.json();
            const live = (mj.models || [])
              .filter(x => (x.supportedGenerationMethods || []).includes('generateContent'))
              .map(x => String(x.name || '').replace(/^models\//, ''))
              .filter(n => n && /gemini/i.test(n) && !/embedding|imagen|tts|audio|live|aqa/i.test(n));
            if (live.length) {
              localStorage.setItem('mr_gemini_models', JSON.stringify(live));
              const flashFirst = [...live.filter(n => /flash/i.test(n)), ...live.filter(n => !/flash/i.test(n))];
              for (const lm of flashFirst.slice(0, 4)) {
                if (tryModels.includes(lm)) continue;
                raw = await runOneModel(lm);
                if (raw) break;
              }
            }
          }
        } catch (_) {}
      }
      if (!raw) throw new Error(lastErr || '模型未返回内容');
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
      cur.teacherReview = Object.assign({ date: todayIso() }, parsed);
      delete cur._gradeErr;
      cur._graded = true;
      this._activeEditKey = null;
      await this.plugin.saveData(d);
      new Notice('🧑‍🏫 老师已用红笔批改完这页作业！');
    } catch (e) {
      cur._graded = true;
      cur._gradeErr = e.message || String(e);
      new Notice('老师批改请求失败：' + cur._gradeErr, 6000);
    } finally {
      this._grading = false;
      this.render();
    }
  }

  exportKoreanWeekPdf(weekKey) {
    const d = this.plugin.data;
    const list = (d.lessons || []).filter(l => !weekKey || l.week === weekKey);
    if (!list.length) { new Notice('暂无可导出的课程'); return; }
    const w = window.open('', '_blank');
    if (!w) { new Notice('请允许弹出窗口或使用“导出本页 PDF”'); return; }
    const escH = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const pagesHtml = list.map(l => {
      const vl = (d.dailyVocab || {})[l.id] || [];
      const vHtml = vl.map(v => `<div class="v">${escH(v.raw)}${v.sentence ? ` <span style="color:${escH(v.penColor || '#1D4E89')}">${escH(v.sentence)}</span>` : ''}</div>`).join('');
      const sHtml = (l.sentences || []).map((s, i) => `
        <div class="s">
          <div><b>${i + 1}.</b> ${escH(s.kr)}</div>
          ${s.userNote ? `<div class="note" style="color:${escH(s.notePenColor || '#1D4E89')}">${escH(s.userNote)}</div>` : ''}
          ${s.note ? `<div class="note" style="color:${escH(s.penColor || '#1D4E89')}">${escH(s.note)}</div>` : ''}
        </div>`).join('');
      const tHtml = l.teacherReview ? `<div class="stamp"><b>${escH(l.teacherReview.stamp || '优')}</b> · ${escH(l.teacherReview.summary || '')}</div>` : '';
      return `<section class="page"><h1>${escH(l.title)}</h1><div class="sub">${escH(l.week)} · ${escH(l.id)}</div>${vHtml}${sHtml}${tHtml}</section>`;
    }).join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escH(weekKey || '韩语手账')}</title><style>
      body{margin:0;background:#FAF6EE;color:#24201C;font-family:"PingFang SC",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
      .page{padding:28px 34px;page-break-after:always;min-height:92vh;box-sizing:border-box;}
      h1{font-size:20px;margin:0 0 4px;} .sub{font-size:12px;color:#8C7E6D;margin-bottom:14px;}
      .v,.s{margin:8px 0;line-height:1.65;} .note{margin-left:16px;font-size:14px;}
      .stamp{margin-top:14px;padding:10px;border:1.5px dashed #B9382E;color:#B9382E;border-radius:8px;}
      @media print{body{background:#FAF6EE;}}
    </style></head><body>${pagesHtml}<script>setTimeout(()=>window.print(),250);</script></body></html>`);
    w.document.close();
  }

  renderStudyDay(wrap) {
    const d = this.plugin.data;
    const lessons = d.lessons || [];
    const cur = lessons.find(l => l.id === d.activeDayId) || lessons[0];
    if (!cur) { wrap.appendChild($('p', 'mks-sub', '暂无课程')); return; }

    const topNav = $('div', 'mks-nav-row');
    const homeBtn = $('button', 'mks-btn mks-home-btn', '← 目录');
    homeBtn.onclick = () => { this.stopAudio(); this.studyPage = 'home'; this.render(); };
    topNav.appendChild(homeBtn);
    const dayStrip = $('div', 'mks-day-strip');
    lessons.filter(l => l.week === cur.week).forEach(l => {
      const b = $('button', 'mks-daytab' + (l.id === cur.id ? ' on' : ''), l.dayLabel);
      b.onclick = async () => { this.stopAudio(); d.activeDayId = l.id; await this.ensureDailyVocab(l.id); await this.plugin.saveData(d); this.render(); };
      dayStrip.appendChild(b);
    });
    topNav.appendChild(dayStrip);
    wrap.appendChild(topNav);

    const PEN_COLORS = [
      { id: '#1D4E89', name: '蓝墨' },
      { id: '#B9382E', name: '朱砂红' },
      { id: '#3E6B3A', name: '橄榄绿' },
      { id: '#8B5326', name: '焦糖棕' },
      { id: '#6B4C7A', name: '葡萄紫' }
    ];
    const curPen = d.penColor || '#1D4E89';

    // 书签控制条（收起播放/语速/遮盖纸条/5色笔/交给老师批改）
    const ctrlRow = $('div', 'mks-bookmark-bar');
    const blindBtn = $('button', 'mks-btn' + (d.blindMode ? ' on' : ''), d.blindMode ? '🙈 纸条遮盖' : '👁 露出原文');
    blindBtn.onclick = async () => { d.blindMode = !d.blindMode; await this.plugin.saveData(d); this.render(); };
    const spd = $('button', 'mks-btn', `${d.speed || 0.9}x`);
    spd.onclick = async () => {
      const rates = [0.75, 0.85, 0.9, 1.0, 1.15];
      d.speed = rates[(rates.indexOf(d.speed || 0.9) + 1) % rates.length];
      await this.plugin.saveData(d); this.render();
    };
    const mkModeSel = () => {
      const sel = $('select', 'mdl-select mks-mode-sel');
      sel.title = '切换精听 / 全文跟读 / 拆解句型';
      [
        ['dictation', '✍️ 精听'],
        ['fullread', '📖 跟读'],
        ['analyze', '🧩 拆解']
      ].forEach(([val, lbl]) => {
        const o = $('option', '', lbl);
        o.value = val;
        sel.appendChild(o);
      });
      sel.value = this.studyMode || 'dictation';
      sel.onchange = () => { this.studyMode = sel.value; this.render(); };
      return sel;
    };
    const penPick = $('div', 'mks-pen-pick');
    PEN_COLORS.forEach(p => {
      const dot = $('button', 'mks-pen-dot' + (curPen === p.id ? ' on' : ''));
      dot.style.background = p.id;
      dot.title = `换用${p.name}写笔记`;
      dot.onclick = async () => { d.penColor = p.id; await this.plugin.saveData(d); this.render(); };
      penPick.appendChild(dot);
    });
    const playAllBtn = $('button', 'mks-btn' + (this.playingAll ? ' on' : ''), this.playingAll ? '⏹ 停播' : '▶ 连播');
    playAllBtn.onclick = () => this.playAll(cur.sentences || []);
    const freeNoteBtn = $('button', 'mks-btn', '✎ 自由批注');
    freeNoteBtn.title = '在纸面任意位置写自由批注（可拖拽/调大小/旋转）';
    freeNoteBtn.onclick = async () => {
      cur.freeNotes = cur.freeNotes || [];
      cur.freeNotes.push({
        id: 'fn_' + Date.now(),
        x: 30 + (cur.freeNotes.length % 3) * 28,
        y: 140 + (cur.freeNotes.length % 4) * 44,
        w: 190, h: 74, rot: [-1.5, 1, -0.5, 1.5][cur.freeNotes.length % 4],
        text: '', penColor: curPen
      });
      await this.plugin.saveData(d);
      this.render();
    };
    const sketchBtn = $('button', 'mks-btn', '🎨 手写画板');
    sketchBtn.title = '用 Apple Pencil 或手指画涂鸦/手写备忘录，贴到纸面上';
    sketchBtn.onclick = () => this.openSketchPadModal(cur, null);
    const stickerBtn = $('button', 'mks-btn' + (this._stkMenu ? ' on' : ''), '🏷 贴纸');
    stickerBtn.title = '选择不同样式的手账贴纸';
    stickerBtn.onclick = () => { this._stkMenu = !this._stkMenu; this.render(); };
    const pdfBtn = $('button', 'mks-btn' + (this._pdfMenu ? ' on' : ''), '📄 PDF');
    pdfBtn.title = '导出当前页或本周笔记为 PDF';
    pdfBtn.onclick = () => { this._pdfMenu = !this._pdfMenu; this.render(); };
    const gradeBtn = $('button', 'mks-btn mks-teacher-btn' + (cur.teacherReview || cur._graded ? ' on' : ''), this._grading ? '🧑‍🏫 批改中…' : '🧑‍🏫 交给老师批改');
    gradeBtn.disabled = !!this._grading;
    gradeBtn.onclick = () => this.gradeWithTeacher(cur);
    const modelSel = $('select', 'mks-btn mks-model-sel');
    modelSel.title = '切换批改使用的 Gemini 模型';
    const curModel = localStorage.getItem('mr_gemini_model') || 'auto';
    this.getAvailableGeminiModels().forEach(m => {
      const op = $('option', '', m === 'auto' ? '模型: 自动' : m);
      op.value = m;
      if (m === curModel) op.selected = true;
      modelSel.appendChild(op);
    });
    const refOp = $('option', '', '🔄 刷新模型列表…');
    refOp.value = '__refresh__';
    modelSel.appendChild(refOp);
    modelSel.onchange = async () => {
      if (modelSel.value === '__refresh__') {
        const k = window.MindyReaderGH?.geminiKey?.() || localStorage.getItem('mr_gemini_key') || '';
        if (!k) { new Notice('请先点右上角 🔑 填入 Gemini API Key'); modelSel.value = curModel; return; }
        await this.refreshGeminiModels(k);
        return;
      }
      localStorage.setItem('mr_gemini_model', modelSel.value);
      new Notice(`已切换批改模型：${modelSel.value === 'auto' ? '自动轮询' : modelSel.value}`);
    };
    ctrlRow.append(mkModeSel(), blindBtn, spd, playAllBtn, penPick, freeNoteBtn, sketchBtn, stickerBtn, pdfBtn, gradeBtn, modelSel);
    wrap.appendChild(ctrlRow);
    if (this._pdfMenu) {
      const pMenu = $('div', 'mks-stk-picker');
      const onePdf = $('button', 'mks-paper-chip', '📄 导出本页 PDF');
      onePdf.onclick = () => {
        this._pdfMenu = false;
        this.render();
        setTimeout(() => window.print(), 120);
      };
      const wkPdf = $('button', 'mks-paper-chip', '📚 导出本周全部 PDF');
      wkPdf.onclick = () => {
        this._pdfMenu = false;
        this.exportKoreanWeekPdf(cur.week);
      };
      pMenu.append(onePdf, wkPdf);
      wrap.appendChild(pMenu);
    }
    if (this._stkMenu) {
      const sMenu = $('div', 'mks-stk-picker');
      [
        ['washi', '🩹 和纸胶带撕边'],
        ['gridclip', '📎 回形针方格'],
        ['binderclip', '🗜 长尾夹叠纸'],
        ['tag', '🏷 麻绳吊牌'],
        ['envelope', '✉️ 封蜡信封'],
        ['macaron-pink', '🌸 粉揉皱方格'],
        ['macaron-blue', '🩵 蓝揉皱方格'],
        ['macaron-yellow', '🍋 黄揉皱方格'],
        ['kraft-tape', '🩹 斜贴牛皮胶带'],
        ['crayon-oval', '⭕ 油画棒圈'],
        ['crayon-wave', '〰️ 油画棒波浪']
      ].forEach(([stId, stLbl]) => {
        const sb = $('button', 'mks-paper-chip', stLbl);
        sb.onclick = async () => {
          cur.stickers = cur.stickers || [];
          cur.stickers.push({
            id: 'ks_' + Date.now(), style: stId,
            x: 24 + (cur.stickers.length % 3) * 30,
            y: 120 + (cur.stickers.length % 4) * 44,
            w: 180, h: 96, rot: [-2, 1.5, -1, 2][cur.stickers.length % 4],
            text: '', penColor: curPen
          });
          this._stkMenu = false;
          await this.plugin.saveData(d);
          this.render();
        };
        sMenu.appendChild(sb);
      });
      wrap.appendChild(sMenu);
    }

    // 实体手账书页容器（用读书/日记同款真实纸张壁纸，去一切机器方框与占位符）
    const PAPER_MAP = {
      cream: '../journal/papers/cream.jpg',
      creased: '../journal/papers/creased.jpg',
      crinkle: '../journal/papers/crinkle.jpg',
      ribbed: '../journal/papers/ribbed.jpg'
    };
    const paperKey = d.paperBg || 'cream';
    const isDarkNow = document.body.classList.contains('theme-dark');
    const sheet = $('div', 'mks-paper-sheet' + (paperKey === 'plain' ? ' is-plain' : ' mks-real-paper'));
    if (paperKey === 'plain') {
      sheet.style.backgroundImage = 'none';
    } else {
      const pUrl = PAPER_MAP[paperKey] || PAPER_MAP.cream;
      sheet.style.backgroundImage = isDarkNow
        ? `linear-gradient(rgba(22, 19, 16, 0.80), rgba(22, 19, 16, 0.84)), url("${pUrl}")`
        : `url("${pUrl}")`;
    }
    wrap.appendChild(sheet);
    const pageWrap = sheet;

    const pPick = $('div', 'mks-paper-pick');
    [['cream', '暖白'], ['ribbed', '竖纹'], ['creased', '牛皮'], ['crinkle', '皱纹'], ['plain', '纯色']].forEach(([pk, pl]) => {
      const pb = $('button', 'mks-paper-chip' + (paperKey === pk ? ' on' : ''), pl);
      pb.onclick = async () => { d.paperBg = pk; await this.plugin.saveData(d); this.render(); };
      pPick.appendChild(pb);
    });
    pageWrap.appendChild(pPick);

    pageWrap.appendChild($('h1', 'mks-book-h1', cur.title));
    pageWrap.appendChild($('div', 'mks-book-sub', `${cur.week} · ${cur.id}`));

    const vSec = $('div', 'mks-sec');
    vSec.append('📌 今日 3 词');
    const vRight = $('div', 'mks-sec-right');
    const redraw = $('button', 'mks-btn', '🎲 换词');
    redraw.onclick = async () => {
      const list = (d.dailyVocab || {})[cur.id] || [];
      for (let i = 0; i < list.length; i++) if (!list[i].done) await this.swapOneVocab(cur.id, i);
    };
    vRight.appendChild(redraw); vSec.appendChild(vRight);
    pageWrap.appendChild(vSec);

    const vList = (d.dailyVocab || {})[cur.id] || [];
    const tRev = cur.teacherReview || null;
    if (cur._gradeErr) {
      const errBox = $('div', 'mks-grade-err', `⚠️ 老师批改请求失败原因：${cur._gradeErr}（点击关闭提示）`);
      errBox.onclick = async () => { delete cur._gradeErr; await this.plugin.saveData(d); this.render(); };
      pageWrap.appendChild(errBox);
    }
    vList.forEach((item, idx) => {
      const row = $('div', 'mks-paper-vocab');
      const chk = $('button', 'mks-ink-chk' + (item.done ? ' done' : ''), item.done ? '✓' : '○');
      chk.onclick = async () => {
        item.done = !item.done;
        await this.plugin.saveData(d);
        if (item.done) await this.advanceWordbankItem(item.raw);
        this.render();
      };
      const main = $('div', 'mks-vocab-inline');
      const spWord = splitKrZh(item.raw);
      const t = $('span', 'mks-vocab-print' + (item.done ? ' done' : ''), `${item.raw}`);
      t.title = '点击听发音并查词';
      t.onclick = () => { this.speak(spWord.kr); this.lookupWord(spWord.kr, ''); };
      const writeBtn = $('button', 'mks-ink-ico', '✎');
      writeBtn.title = '在旁边写造句';
      writeBtn.onclick = () => { item._editing = !item._editing; this.render(); };
      main.append(chk, t, writeBtn);

      const vg = tRev && Array.isArray(tRev.vocab) ? tRev.vocab.find(x => x.idx === idx) : null;
      const vKey = `v-${cur.id}-${idx}`;
      const isVShort = String(item.sentence || '').trim().length > 0 && String(item.sentence || '').trim().length < 24;
      const vPair = $('div', 'mks-grade-pair' + (isVShort ? ' is-short' : ''));
      if (item.sentence || this._activeEditKey === vKey || item._editing) {
        if (vg && (vg.correction || (vg.edits && vg.edits.length)) && item.sentence && this._activeEditKey !== vKey) {
          vPair.appendChild(this.renderRedPenInline(item.sentence, vg.correction, item.penColor || curPen, () => {
            this._activeEditKey = vKey;
            this.render();
          }, vg.edits));
        } else {
          const inp = this.makeAutoTextarea('mks-inline-pen', item.sentence || '', item.penColor || curPen, '', (v, el) => {
            item.sentence = v;
            item.penColor = d.penColor || '#1D4E89';
            el.style.color = item.penColor;
            this.plugin.saveData(d);
          });
          inp.onblur = () => { if (this._activeEditKey === vKey) { this._activeEditKey = null; this.render(); } };
          vPair.appendChild(inp);
        }
      }
      if (vg && (item.sentence || '').trim() && vg.comment) {
        const red = $('div', 'mks-red-pen');
        this.appendRedComment(red, vg.comment);
        vPair.appendChild(red);
      }
      if (vPair.childNodes.length) main.appendChild(vPair);
      row.appendChild(main);
      pageWrap.appendChild(row);
    });

    const gSec = $('div', 'mks-sec');
    gSec.append('🧩 语法要点 & 复现词');
    const gRight = $('div', 'mks-sec-right');
    const gMapBtn = $('button', 'mks-btn', '🗺 语法地图 →');
    gMapBtn.onclick = () => {
      const gp = guessGrammarPoint((cur.grammar || []).join(' ') + ' ' + (cur.targetPattern || '') + ' ' + (cur.title || ''));
      this.grammarTopic = gp.topicId;
      this._grammarFocus = gp.itemMatch || (cur.targetPattern || cur.title || '');
      this._grammarReturn = { tab: 'study', studyPage: 'day', label: `${cur.dayLabel || cur.id} 精听` };
      this.tab = 'grammar';
      this.render();
    };
    gRight.appendChild(gMapBtn);
    gSec.appendChild(gRight);
    pageWrap.appendChild(gSec);
    (cur.grammar || []).forEach(line => pageWrap.appendChild($('div', 'mks-hint', line)));
    const chips = $('div', 'mks-chips');
    const knownMap = d.knownWords || {};
    const starMap = d.starredWords || {};
    (cur.vocab || []).forEach(v => {
      const kr = v.split('（')[0].trim();
      const zh = (v.match(/（([^）]+)）/) || [])[1] || '';
      const cls = 'mks-chip' + (starMap[kr] ? ' star' : '') + (knownMap[kr] ? ' known' : '');
      const b = $('button', cls, v);
      b.title = '点击查词并可标「⭐ 收藏复习」或「✓ 我已会」';
      b.onclick = () => { this.speak(kr); this.lookupWord(kr, zh); };
      chips.appendChild(b);
    });
    pageWrap.appendChild(chips);

    const conj = getDailyConjugationRule(cur);
    if (conj) {
      const cBox = $('div', 'mks-conj-card');
      const cHead = $('div', 'mks-conj-head');
      cHead.append($('span', 'mks-conj-title', `🔄 今日变形规则：${conj.title}`));
      const cLink = $('button', 'mks-btn', '🗺 语法详情 →');
      cLink.onclick = () => {
        this.grammarTopic = conj.topicId || 'irregular';
        this._grammarFocus = conj.itemMatch || '';
        this._grammarReturn = { tab: 'study', studyPage: 'day', label: `${cur.dayLabel || cur.id} 精听` };
        this.tab = 'grammar';
        this.render();
      };
      cHead.appendChild(cLink);
      cBox.appendChild(cHead);
      if (conj.rule) cBox.appendChild($('div', 'mks-conj-rule', conj.rule));
      if (Array.isArray(conj.examples)) {
        conj.examples.forEach(ex => cBox.appendChild($('div', 'mks-conj-ex', '• ' + ex)));
      }
      pageWrap.appendChild(cBox);
    }

    if (/复习|总复习|回顾/.test(`${cur.title || ''} ${cur.dayLabel || ''}`)) {
      const sameWeek = lessons.filter(l => l.id !== cur.id && l.week === cur.week);
      const revList = sameWeek.length ? sameWeek : lessons.filter(l => l.id < cur.id).slice(-3);
      if (revList.length) {
        const rBox = $('div', 'mks-conj-card');
        rBox.appendChild($('div', 'mks-conj-title', '📋 本次需复习的句型与变形清单'));
        revList.forEach(rl => {
          const rRule = getDailyConjugationRule(rl);
          const itemBtn = $('div', 'mks-conj-ex');
          itemBtn.style.cursor = 'pointer';
          itemBtn.textContent = `• ${rl.dayLabel || rl.id}｜${rl.targetPattern || rl.title}${rRule ? ` ＋ 变形：${rRule.title}` : ''}`;
          itemBtn.onclick = () => { this.studyId = rl.id; this.render(); };
          rBox.appendChild(itemBtn);
        });
        pageWrap.appendChild(rBox);
      }
    }

    const pitfalls = detectLessonPitfalls(cur);
    if (pitfalls.length) {
      const pfBox = $('div', 'mks-pitfall');
      pfBox.appendChild($('div', 'mks-pitfall-title', '⚠️ 本课易错红线（听前先避坑）'));
      pitfalls.forEach(p => pfBox.appendChild($('div', 'mks-pitfall-item', '• ' + p)));
      pageWrap.appendChild(pfBox);
    }

    if (cur.sceneDialogue && Array.isArray(cur.sceneDialogue.lines) && cur.sceneDialogue.lines.length) {
      const sd = cur.sceneDialogue;
      const sBox = $('div', 'mks-scene-card');
      const sHead = $('div', 'mks-scene-head');
      sHead.appendChild($('div', 'mks-scene-title', `🎬 影视情境 4 句 · ${sd.title || '实战片段'}`));
      const sActs = $('div', 'mks-scene-acts');
      const vid = sd.videoId || (sd.youtubeUrl && (sd.youtubeUrl.match(/[?&]v=([A-Za-z0-9_-]{11})/) || sd.youtubeUrl.match(/youtu\.be\/([A-Za-z0-9_-]{11})/))?.[1]) || '';
      const parseYtTime = raw => {
        if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.floor(raw));
        const s = String(raw || '').trim();
        if (!s) return 0;
        if (/^\d+$/.test(s)) return Number(s);
        const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
        if (!m) return 0;
        return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
      };
      const urlT = sd.youtubeUrl && (sd.youtubeUrl.match(/[?&](?:t|start)=([0-9hms]+)/i)?.[1]);
      const startSec = parseYtTime(sd.start ?? urlT);
      const endSec = parseYtTime(sd.end);
      const showVideo = !!(vid && this._hideSceneVideo !== cur.id);
      const isDictation = this.studyMode !== 'fullread' && this.studyMode !== 'analyze';
      const showLines = !isDictation || this._showSceneLines === cur.id;
      if (vid) {
        const tgBtn = $('button', 'mks-btn', showVideo ? '收起视频' : '▶ 页内看片段');
        tgBtn.onclick = () => { this._hideSceneVideo = showVideo ? cur.id : null; this.render(); };
        sActs.appendChild(tgBtn);
      }
      if (isDictation) {
        const lnBtn = $('button', 'mks-btn', showLines ? '收起台词' : '👀 看台词');
        lnBtn.onclick = () => { this._showSceneLines = showLines ? null : cur.id; this.render(); };
        sActs.appendChild(lnBtn);
      }
      if (sd.youtubeUrl) {
        const extA = document.createElement('a');
        extA.className = 'mks-btn';
        let extUrl = sd.youtubeUrl;
        if (startSec > 0 && !/[?&](?:t|start)=/i.test(extUrl)) {
          extUrl += (extUrl.includes('?') ? '&' : '?') + `t=${startSec}s`;
        }
        extA.href = extUrl;
        extA.target = '_blank';
        extA.rel = 'noopener noreferrer';
        extA.textContent = '↗ YouTube';
        sActs.appendChild(extA);
      }
      sHead.appendChild(sActs);
      sBox.appendChild(sHead);
      if (showVideo) {
        const embedWrap = $('div', 'mks-scene-video');
        const ifr = document.createElement('iframe');
        const q = ['rel=0'];
        if (startSec > 0) q.push(`start=${startSec}`);
        if (endSec > startSec) q.push(`end=${endSec}`);
        ifr.src = `https://www.youtube.com/embed/${vid}?${q.join('&')}`;
        ifr.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
        ifr.allowFullscreen = true;
        embedWrap.appendChild(ifr);
        sBox.appendChild(embedWrap);
      }
      if (showLines) {
        sd.lines.forEach(ln => {
          const row = $('div', 'mks-scene-line');
          const top = $('div', 'mks-scene-line-top');
          const spk = $('span', 'mks-scene-spk', ln.speaker || 'A');
          const krEl = $('span', 'mks-scene-kr', ln.kr || '');
          const sayBtn = $('button', 'mks-dq-spk', '🔊');
          sayBtn.onclick = () => this.speak(ln.kr || '');
          top.append(spk, krEl, sayBtn);
          row.appendChild(top);
          if (ln.zh || ln.note) {
            row.appendChild($('div', 'mks-scene-zh', `${ln.zh || ''}${ln.note ? ` · ${ln.note}` : ''}`));
          }
          sBox.appendChild(row);
        });
      }
      pageWrap.appendChild(sBox);
    }

    if (this._audio) {
      const pBar = $('div', 'mks-player');
      const pBtn = $('button', 'mks-btn mks-pbtn', this._audioPaused ? '▶ 继续' : '⏸ 暂停');
      pBtn.onclick = () => this.togglePause();
      const sBtn = $('button', 'mks-btn', '⏹ 停止');
      sBtn.onclick = () => { this.stopAudio(); this.render(); };
      const rng = $('input', 'mks-range'); rng.type = 'range'; rng.min = '0'; rng.max = '100';
      rng.value = this._audioDur > 0 ? String(Math.round((this._audioCur / this._audioDur) * 100)) : '0';
      rng.oninput = () => { if (this._audio && this._audioDur > 0) this._audio.currentTime = (Number(rng.value) / 100) * this._audioDur; };
      const tm = $('span', 'mks-ptime', `${this._audioCur.toFixed(1)}s / ${this._audioDur.toFixed(1)}s`);
      pBar.append(pBtn, sBtn, rng, tm);
      wrap.appendChild(pBar);
    }

    if (this.studyMode === 'fullread') {
      const recBar = $('div');
      recBar.style.cssText = 'display:flex;align-items:center;justify-content:flex-end;gap:8px;margin:8px 0 6px;';
      const fullRecBtn = $('button', 'mks-btn' + (this._fullRecActive ? ' on' : ''), this._fullRecActive ? '⏹ 停录' : '🎙 整篇录音');
      fullRecBtn.onclick = () => this.toggleFullRecord(cur);
      recBar.appendChild(fullRecBtn);
      pageWrap.appendChild(recBar);
      const box = $('div', 'mks-fullread-box');
      (cur.sentences || []).forEach((s, idx) => {
        const sp = $('span', 'mks-fullread-sent' + (this.playingIdx === idx ? ' playing' : ''), s.kr + ' ');
        sp.title = '点击单独听这一句';
        sp.onclick = () => this.speak(s.kr, idx);
        box.appendChild(sp);
      });
      pageWrap.appendChild(box);
      const detFull = $('details', 'mks-details');
      detFull.appendChild($('summary', '', '中文对照'));
      (cur.sentences || []).forEach((s, i) => detFull.appendChild($('div', 'mks-zh', `${i + 1}. ${s.zh}`)));
      pageWrap.appendChild(detFull);
      return;
    }

    if (this.studyMode === 'analyze') {
      (cur.sentences || []).forEach((s, idx) => {
        const row = $('div', 'mks-sent mks-ana-sent');
        const head = $('div', 'mks-sent-head');
        head.appendChild($('span', 'mks-sent-num', String(idx + 1)));
        const pBtn = $('button', 'mks-btn' + (this.playingIdx === idx ? ' on' : ''), '🔊 整句');
        pBtn.onclick = () => this.speak(s.kr, idx);
        const gramBtn = $('button', 'mks-btn', '🗺 语法');
        gramBtn.title = '跳到语法地图看规律，看完可一键跳回';
        gramBtn.onclick = () => {
          const gp = guessGrammarPoint(s.kr + ' ' + (cur.targetPattern || '') + ' ' + (cur.grammar || []).join(' '));
          this.grammarTopic = gp.topicId;
          this._grammarFocus = gp.itemMatch || (cur.targetPattern || '');
          this._grammarReturn = { tab: 'study', studyPage: 'day', label: `拆解第 ${idx + 1} 句` };
          this.tab = 'grammar';
          this.render();
        };
        head.append(pBtn, gramBtn);
        row.appendChild(head);

        const grid = $('div', 'mks-ana-grid');
        s.tokenNotes = s.tokenNotes || {};
        const toks = String(s.kr || '').trim().split(/\s+/).filter(Boolean);
        toks.forEach((tok, ti) => {
          const col = $('div', 'mks-ana-col');
          const wBtn = $('button', 'mks-ana-word mgm-print-kr', tok);
          wBtn.title = '点击发音并查词';
          wBtn.onclick = () => {
            this.speak(tok, idx);
            this.lookupWord(tok.replace(/[,.?!~'"()]+$/g, ''), '');
          };
          const inp = $('input', 'mks-ana-inp');
          inp.setAttribute('aria-label', `${tok} 笔记`);
          inp.value = s.tokenNotes[ti] || '';
          inp.oninput = () => { s.tokenNotes[ti] = inp.value; this.plugin.saveData(d); };
          col.append(wBtn, inp);
          grid.appendChild(col);
        });
        row.appendChild(grid);

        const patInp = $('input', 'mks-note-line');
        patInp.placeholder = '✎ 整句句型 / 语序 / 意思总结…';
        patInp.value = s.patternNote || '';
        patInp.oninput = () => { s.patternNote = patInp.value; this.plugin.saveData(d); };
        row.appendChild(patInp);

        const det = $('details', 'mks-details');
        det.appendChild($('summary', '', '中文对照'));
        det.appendChild($('div', 'mks-zh', s.zh || ''));
        row.appendChild(det);
        pageWrap.appendChild(row);
      });
      return;
    }

    (cur.sentences || []).forEach((s, idx) => {
      const row = $('div', 'mks-paper-sent');
      const lineWrap = $('div', 'mks-book-line');
      const numBtn = $('button', 'mks-paper-num', String(idx + 1));
      numBtn.title = '点序号听这句';
      numBtn.onclick = async () => { await this.speak(s.kr, idx); };
      lineWrap.appendChild(numBtn);

      const isMasked = !!(d.blindMode && !s._peeked);
      const orig = $('div', 'mks-sent-orig mks-book-orig' + (isMasked ? ' is-blind' : ''));
      this.renderClickableKr(orig, s, cur.targetPattern, isMasked);
      orig.title = d.blindMode ? '点序号听整句 · 点单词单听 · 左右一抹遮盖/偷看' : '点击文字直接听读与查词';
      let swipeX = null, swipeY = null, swiped = false;
      orig.addEventListener('pointerdown', ev => {
        swipeX = ev.clientX; swipeY = ev.clientY; swiped = false;
      });
      orig.addEventListener('pointerup', ev => {
        if (swipeX === null || !d.blindMode) return;
        const dx = ev.clientX - swipeX, dy = ev.clientY - swipeY;
        swipeX = null; swipeY = null;
        if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          swiped = true;
          s._peeked = !s._peeked;
          this.render();
        }
      });
      orig.onclick = async () => {
        if (swiped) { swiped = false; return; }
        if (!isMasked) await this.speak(s.kr, idx);
      };
      const selBar = $('div', 'mks-selbar'); selBar.style.display = 'none';
      const showMarkBar = selText => {
        selBar.empty();
        selBar.style.display = 'inline-flex';
        [['🟢 新词', 'hltr-绿'], ['🔵 句型', 'hltr-波'], ['🟡 重点', 'hltr-黄']].forEach(([lbl, cls]) => {
          const mb = $('button', 'mks-btn', lbl);
          mb.onclick = async () => {
            s.marks = (s.marks || []).filter(m => m.text !== selText);
            s.marks.push({ text: selText, cls });
            if (cls === 'hltr-绿') await this.toggleStarWord(selText, '');
            else await this.plugin.saveData(d);
            selBar.style.display = 'none';
            this.render();
          };
          selBar.appendChild(mb);
        });
        const clr = $('button', 'mks-btn', '✕');
        clr.onclick = async () => {
          s.marks = (s.marks || []).filter(m => !selText.includes(m.text) && !m.text.includes(selText));
          await this.plugin.saveData(d);
          selBar.style.display = 'none';
          this.render();
        };
        selBar.appendChild(clr);
      };
      orig.onmouseup = () => {
        const sel = window.getSelection ? String(window.getSelection()).trim() : '';
        if (sel && sel.length > 0 && s.kr.includes(sel)) showMarkBar(sel);
        else selBar.style.display = 'none';
      };
      lineWrap.appendChild(orig);

      if (d.blindMode) {
        const peekBtn = $('button', 'mks-ink-ico mks-line-more', s._peeked ? '🙈' : '👁');
        peekBtn.title = s._peeked ? '贴回纸条遮住' : '揭开偷看这句';
        peekBtn.onclick = (e) => { e.stopPropagation(); s._peeked = !s._peeked; this.render(); };
        lineWrap.appendChild(peekBtn);
      }

      const toolsBtn = $('button', 'mks-ink-ico mks-line-more', '✎');
      toolsBtn.title = '跟读 / 语法 / 旁批';
      toolsBtn.onclick = (e) => { e.stopPropagation(); s._toolsOpen = !s._toolsOpen; this.render(); };
      lineWrap.appendChild(toolsBtn);
      row.appendChild(lineWrap);

      if (s._toolsOpen) {
        const pop = $('div', 'mks-line-pop');
        const recBtn = $('button', 'mks-btn' + (this._recActive === idx ? ' on' : ''), this._recActive === idx ? '⏹ 停录' : '🎙 跟读');
        recBtn.onclick = () => this.toggleRecord(idx);
        const gramBtn = $('button', 'mks-btn', '🗺 语法');
        gramBtn.onclick = () => {
          const gp = guessGrammarPoint(s.kr + ' ' + (cur.targetPattern || '') + ' ' + (cur.grammar || []).join(' '));
          this.grammarTopic = gp.topicId;
          this._grammarFocus = gp.itemMatch || (cur.targetPattern || '');
          this._grammarReturn = { tab: 'study', studyPage: 'day', label: `精听第 ${idx + 1} 句` };
          this.tab = 'grammar';
          this.render();
        };
        const writeDictBtn = $('button', 'mks-btn' + (s._showDict ? ' on' : ''), '✍ 听写 / 笔记');
        writeDictBtn.onclick = () => { s._showDict = !s._showDict; this.render(); };
        pop.append(recBtn, gramBtn, writeDictBtn);
        if (this._recs[idx]) {
          const playRec = $('button', 'mks-btn', '▶ 回放');
          playRec.onclick = () => { const a = new Audio(this._recs[idx]); a.play().catch(() => {}); };
          pop.appendChild(playRec);
        }
        row.appendChild(pop);
      }
      row.appendChild(selBar);

      if ((s.userNote || '').trim() && !(s.note || '').trim()) {
        s.note = s.userNote;
        s.userNote = '';
      }

      const sg = tRev && Array.isArray(tRev.sentences) ? tRev.sentences.find(x => x.idx === idx) : null;
      const sKey = `s-${cur.id}-${idx}`;
      const isSShort = String(s.note || '').trim().length > 0 && String(s.note || '').trim().length < 24;
      const sPair = $('div', 'mks-grade-pair' + (isSShort ? ' is-short' : ''));
      const inlineTarget = sg && (sg.correction || (sg.edits && sg.edits.length)) ? sg.correction : (cur._graded && (s.note || '').trim() ? s.kr : '');
      if ((s.note || '').trim() || s._showDict || this._activeEditKey === sKey) {
        if ((inlineTarget || (sg && sg.edits && sg.edits.length)) && s.note && this._activeEditKey !== sKey) {
          sPair.appendChild(this.renderRedPenInline(s.note, inlineTarget, s.penColor || curPen, () => {
            this._activeEditKey = sKey;
            this.render();
          }, sg ? sg.edits : null));
        } else {
          const noteInp = this.makeAutoTextarea('mks-inline-pen', s.note || '', s.penColor || curPen, '', (v, el) => {
            s.note = v;
            s.penColor = d.penColor || '#1D4E89';
            el.style.color = s.penColor;
            this.plugin.saveData(d);
          });
          noteInp.onblur = () => { if (this._activeEditKey === sKey) { this._activeEditKey = null; this.render(); } };
          sPair.appendChild(noteInp);
        }
      }

      if (sg && (s.note || '').trim() && sg.comment) {
        const red = $('div', 'mks-red-pen');
        this.appendRedComment(red, sg.comment);
        sPair.appendChild(red);
      }
      if (sPair.childNodes.length) row.appendChild(sPair);
      if (!sg && cur._graded && !(s.note || '').trim() && !d.blindMode) {
        const diffBox = $('div', 'mks-diff');
        diffBox.appendChild($('span', 'mks-hint', `原文：${s.kr}`));
        row.appendChild(diffBox);
      }
      pageWrap.appendChild(row);
    });

    const sSec = $('div', 'mks-sec');
    sSec.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';
    sSec.append($('span', '', '🗣️ 口头造句'));
    const sBtns = $('div');
    sBtns.style.cssText = 'display:flex;align-items:center;gap:6px;';
    const cleanGrammarHeads = (cur.grammar || []).map(g => {
      const first = String(g || '').split('\n')[0].trim();
      const m = first.match(/【([^】]+)】/);
      return m ? m[1] : first.slice(0, 36);
    }).filter(Boolean);
    const patternLabel = cleanGrammarHeads.length
      ? cleanGrammarHeads.join(' / ')
      : (conj ? conj.title : '');
    const sentSamples = (cur.sentences || []).slice(0, 5).map(s => s.kr).filter(Boolean);
    const targetBits = [
      cur.speakPrompt ? `题目：${cur.speakPrompt}` : '',
      patternLabel ? `本课语法：${patternLabel}` : '',
      conj ? `今日变形：${conj.title}` : '',
      (cur.vocab && cur.vocab.length) ? `本课词汇：${cur.vocab.slice(0, 8).join('、')}` : '',
      sentSamples.length ? `本课参考例句：\n- ${sentSamples.join('\n- ')}` : '',
      pitfalls.length ? `本课易错点：\n- ${pitfalls.join('\n- ')}` : ''
    ].filter(Boolean).join('\n');
    const pitfallGuideText = pitfalls.length
      ? pitfalls.map((p, i) => `（${i + 1}）${p}`).join('；')
      : '（1）敬语 -어요/예요 与时态前后一致；（2）主宾助词 이/가、을/를 不漏；（3）按本课语法和词汇自然表达';
    const copyWithFeedback = async (btn, text, origLabel, toastMsg) => {
      let ok = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch (_) {}
      if (!ok) {
        const tmp = document.createElement('textarea');
        tmp.value = text;
        tmp.style.cssText = 'position:fixed;left:-9999px;top:0;';
        document.body.appendChild(tmp);
        tmp.focus(); tmp.select();
        try { ok = document.execCommand('copy'); } catch (_) {}
        tmp.remove();
      }
      if (ok) {
        btn.textContent = '✓ 已复制';
        new Notice(toastMsg);
        setTimeout(() => { if (btn.isConnected) btn.textContent = origLabel; }, 1500);
      } else {
        new Notice('复制失败，请长按手动复制');
      }
    };

    const oralGuideBtn = $('button', 'mks-btn', '@ 引导要求');
    oralGuideBtn.title = '先发给陪练 Agent：含本课口头造句要求与按 A2+ 水平的引导方式';
    oralGuideBtn.onclick = () => copyWithFeedback(oralGuideBtn, `我是韩语学习者，当前口语基线是 TOPIK 2 上段 / CEFR A2+（能零中英文连说1分钟+，但需要练顺时态、助词和地道表达）。
请按我现在的水平，带我完成下面这课的「口头造句」练习：

本次课程：${cur.title || cur.id}（${cur.id}）
${targetBits ? targetBits + '\n' : ''}
【请你这样引导我练习】
1. 先用韩语跟我打招呼，提出 1 个紧扣上面题目和句型的简单开场问题（附中文提示和 2～3 个我可以直接套用的关键词）。
2. 控制难度在 A2+～B1 初级：句子不要太长、不要堆高级书面词，让我一次只接 2～4 句就能答上来。
3. 我每回复一轮，先简短回应我的意思，再重点对照本课语法和易错点提醒我一句：${pitfallGuideText}，然后继续追问下一句，直到我练完收尾。`, '@ 引导要求', '已复制「口头造句引导要求」✓');

    const oralGradeBtn = $('button', 'mks-btn', '📋 批改 Prompt');
    oralGradeBtn.title = '练完后发给陪练 Agent：按过程批改并生成可粘回 App 的存档块';
    oralGradeBtn.onclick = () => copyWithFeedback(oralGradeBtn, `请根据我刚才这段「口头造句」练习过程，对照我的 TOPIK 2 上段 / CEFR A2+ 基线与本课要求，给我做一次完整复盘与批改：

本次课程：${cur.title || cur.id}（${cur.id}）
${targetBits ? targetBits + '\n' : ''}
【请重点检查本课卡点】
1. 敬语与时态一致：有没有中途从 -어요/예요 滑成半语，或过去时/将来时态前后不一致。
2. 本课语法与词汇运用：是否正确用上了上面「本课语法」「本课词汇」和「今日变形」。
3. 本课易错点核对：${pitfallGuideText}。

【请固定按下面 4 步输出】
1. ✅ 亮点肯定：指出我这次用对的本课词汇、自然衔接或自主改错。
2. 🔧 逐句纠错与地道改写：列出我的原句，标明卡点类型，并给出 1 句最自然的首尔日常口语说法。
3. 🎯 本课句型/变形核对：检查目标语法与今日变形是否用对，给出 1 个替换例句。
4. 📋 【可粘贴存档块（纯文本，严禁用 Markdown 表格或多余星号，放到单独代码块里让我直接粘回 App「口头造句」框下面对比）】：
[${cur.id || '日期'}] 口头造句记录 | 估级: xx | 流利x.x 词汇x.x 语法x.x 助词x.x 自然x.x
原句: ...
改写: ...
卡点: ①... ②...
亮点: ...`, '📋 批改 Prompt', '已复制「练习批改 Prompt」✓');

    sBtns.append(oralGuideBtn, oralGradeBtn);
    sSec.appendChild(sBtns);
    pageWrap.appendChild(sSec);
    if (cur.speakPrompt) pageWrap.appendChild($('div', 'mks-hint', cur.speakPrompt));
    if (patternLabel || conj) {
      const reqParts = [];
      if (patternLabel) reqParts.push(`本课语法「${patternLabel}」`);
      if (conj) reqParts.push(`今日变形「${conj.title}」`);
      pageWrap.appendChild($('div', 'mks-hint', `🎯 造句要求：请尽量用上${reqParts.join('与')}来造句。`));
    }
    const og = tRev && tRev.oral ? tRev.oral : null;
    const oKey = `o-${cur.id}`;
    const oPair = $('div', 'mks-grade-pair is-oral-wide');
    if (og && (og.correction || (og.edits && og.edits.length)) && (cur.speakText || '').trim() && this._activeEditKey !== oKey) {
      oPair.appendChild(this.renderRedPenInline(cur.speakText, og.correction, cur.speakPenColor || curPen, () => {
        this._activeEditKey = oKey;
        this.render();
      }, og.edits));
    } else {
      const ta = this.makeAutoTextarea('mks-inline-pen mks-inline-ta mks-oral-ta', cur.speakText || '', cur.speakPenColor || curPen, '练完后把陪练 Agent 的存档块粘贴到这里，框会自动撑开…', (v, el) => {
        cur.speakText = v;
        cur.speakPenColor = d.penColor || '#1D4E89';
        el.style.color = cur.speakPenColor;
        this.plugin.saveData(d);
      });
      ta.onblur = () => { if (this._activeEditKey === oKey) { this._activeEditKey = null; this.render(); } };
      oPair.appendChild(ta);
    }
    if (og && (cur.speakText || '').trim() && og.comment) {
      const red = $('div', 'mks-red-pen');
      this.appendRedComment(red, og.comment);
      oPair.appendChild(red);
    }
    pageWrap.appendChild(oPair);
    if (cur.speakFeedback) pageWrap.appendChild(renderFeedback($('div', 'mks-zh mks-feedback'), cur.speakFeedback));

    const det = $('details', 'mks-details');
    det.appendChild($('summary', '', '中文对照（听完再点开）'));
    (cur.sentences || []).forEach((s, i) => det.appendChild($('div', 'mks-zh', `${i + 1}. ${s.zh}`)));
    pageWrap.appendChild(det);

    if (cur.rawMd) {
      const rawSec = $('div', 'mks-sec');
      rawSec.append('📄 原精听记录 & 复盘');
      pageWrap.appendChild(rawSec);
      const rawBox = $('div', 'mdl-md-unit');
      pageWrap.appendChild(rawBox);
      MarkdownRenderer.render(this.app, cur.rawMd, rawBox, '99-Archive/韩语精听笔记（归档）', this);
    }

    const curIdx = lessons.findIndex(l => l.id === cur.id);
    const pager = $('div', 'mks-book-pager');
    const prevLesson = curIdx > 0 ? lessons[curIdx - 1] : null;
    const nextLesson = curIdx >= 0 && curIdx < lessons.length - 1 ? lessons[curIdx + 1] : null;
    const pPage = $('button', 'mks-pager-btn', prevLesson ? `‹ 上一页 (${prevLesson.dayLabel})` : '‹ 已是第一页');
    pPage.disabled = !prevLesson;
    pPage.onclick = async () => { if (prevLesson) { this.stopAudio(); d.activeDayId = prevLesson.id; await this.ensureDailyVocab(prevLesson.id); await this.plugin.saveData(d); this.render(); } };
    const nPage = $('button', 'mks-pager-btn', nextLesson ? `下一页 (${nextLesson.dayLabel}) ›` : '已是最后一页 ›');
    nPage.disabled = !nextLesson;
    nPage.onclick = async () => { if (nextLesson) { this.stopAudio(); d.activeDayId = nextLesson.id; await this.ensureDailyVocab(nextLesson.id); await this.plugin.saveData(d); this.render(); } };
    pager.append(pPage, $('span', 'mks-pager-mid', `第 ${curIdx + 1} / ${lessons.length} 页`), nPage);
    pageWrap.appendChild(pager);

    // Apply user text highlights onto rendered lesson paper
    if (Array.isArray(cur.highlights) && cur.highlights.length) {
      const walker = document.createTreeWalker(pageWrap, NodeFilter.SHOW_TEXT, null);
      const tNodes = [];
      let tn;
      while ((tn = walker.nextNode())) {
        if (!tn.nodeValue || !tn.nodeValue.trim()) continue;
        const p = tn.parentElement;
        if (!p || p.closest('textarea, input, button, .mks-hl-mark, .mks-grade-err')) continue;
        tNodes.push(tn);
      }
      cur.highlights.forEach(h => {
        const q = String(h.text || '').trim();
        if (!q) return;
        for (const node of tNodes) {
          if (!node.isConnected) continue;
          const idx = node.nodeValue.indexOf(q);
          if (idx >= 0) {
            const after = node.splitText(idx);
            after.splitText(q.length);
            const mk = document.createElement('mark');
            mk.className = 'mks-hl-mark';
            mk.style.background = `color-mix(in srgb, ${h.color || '#FFE066'} 48%, transparent)`;
            mk.title = '点击取消高光';
            mk.textContent = q;
            mk.onclick = async ev => {
              ev.stopPropagation();
              cur.highlights = (cur.highlights || []).filter(x => x.id !== h.id);
              await this.plugin.saveData(d);
              this.render();
            };
            after.parentNode.replaceChild(mk, after);
            break;
          }
        }
      });
    }

    const attachTransform = (box, item, dragHandle, rotHandle, resHandle) => {
      let mode = '', sx = 0, sy = 0, ox = 0, oy = 0, ow = 0, oh = 0, sa = 0, orot = 0;
      const start = (m, cx, cy) => {
        mode = m; sx = cx; sy = cy; ox = item.x || 0; oy = item.y || 0;
        ow = item.w || 180; oh = item.h || 90; orot = item.rot || 0;
        const rc = box.getBoundingClientRect();
        sa = Math.atan2(cy - (rc.top + rc.height / 2), cx - (rc.left + rc.width / 2));
      };
      const move = (cx, cy) => {
        if (!mode) return;
        if (mode === 'drag') {
          item.x = Math.max(4, ox + (cx - sx));
          item.y = Math.max(10, oy + (cy - sy));
          box.style.left = item.x + 'px'; box.style.top = item.y + 'px';
        } else if (mode === 'resize') {
          item.w = Math.max(110, ow + (cx - sx));
          item.h = Math.max(44, oh + (cy - sy));
          box.style.width = item.w + 'px'; box.style.minHeight = item.h + 'px';
        } else if (mode === 'rotate') {
          const rc = box.getBoundingClientRect();
          const a = Math.atan2(cy - (rc.top + rc.height / 2), cx - (rc.left + rc.width / 2));
          item.rot = Math.round((orot + (a - sa) * 180 / Math.PI) * 10) / 10;
          box.style.transform = `rotate(${item.rot}deg)`;
        }
      };
      const end = async () => { if (!mode) return; mode = ''; await this.plugin.saveData(d); };
      dragHandle.onmousedown = e => { e.preventDefault(); start('drag', e.clientX, e.clientY); };
      dragHandle.ontouchstart = e => { if (e.touches[0]) start('drag', e.touches[0].clientX, e.touches[0].clientY); };
      if (rotHandle) {
        rotHandle.onmousedown = e => { e.preventDefault(); e.stopPropagation(); start('rotate', e.clientX, e.clientY); };
        rotHandle.ontouchstart = e => { e.stopPropagation(); if (e.touches[0]) start('rotate', e.touches[0].clientX, e.touches[0].clientY); };
      }
      if (resHandle) {
        resHandle.onmousedown = e => { e.preventDefault(); e.stopPropagation(); start('resize', e.clientX, e.clientY); };
        resHandle.ontouchstart = e => { e.stopPropagation(); if (e.touches[0]) start('resize', e.touches[0].clientX, e.touches[0].clientY); };
      }
      window.addEventListener('mousemove', e => move(e.clientX, e.clientY));
      window.addEventListener('mouseup', end);
      window.addEventListener('touchmove', e => { if (mode && e.touches[0]) { e.preventDefault(); move(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
      window.addEventListener('touchend', end);
    };

    // 自由批注层（可任意拖拽、改宽高长短、旋转、换笔色）
    (cur.freeNotes || []).forEach((fn, fi) => {
      const box = $('div', 'mks-free-note');
      box.style.left = (fn.x || 30) + 'px';
      box.style.top = (fn.y || 140) + 'px';
      box.style.width = (fn.w || 190) + 'px';
      box.style.minHeight = (fn.h || 74) + 'px';
      box.style.transform = `rotate(${fn.rot || 0}deg)`;
      const dragBar = $('div', 'mks-fn-drag', '⠿');
      const tools = $('div', 'mks-stk-tools');
      const rotH = $('button', 'mks-stk-tbtn', '⟳'); rotH.title = '按住拖动旋转';
      const delB = $('button', 'mks-stk-tbtn', '✕');
      delB.onclick = async e => { e.stopPropagation(); cur.freeNotes.splice(fi, 1); await this.plugin.saveData(d); this.render(); };
      if (fn.img) {
        const SKETCH_PAPERS = {
          cream: '../journal/papers/cream.jpg',
          ribbed: '../journal/papers/ribbed.jpg',
          creased: '../journal/papers/creased.jpg',
          crinkle: '../journal/papers/crinkle.jpg',
          paperclip: '../journal/papers/paperclip.jpg',
          vellum: '../journal/papers/folded-vellum.jpg',
          spiral: '../journal/papers/spiral-grid.jpg'
        };
        if (fn.bg && SKETCH_PAPERS[fn.bg]) {
          box.style.backgroundImage = `url("${SKETCH_PAPERS[fn.bg]}")`;
          box.style.backgroundSize = 'cover';
          box.style.backgroundPosition = 'center';
        }
        const edB = $('button', 'mks-stk-tbtn', '✎'); edB.title = '继续手写';
        edB.onclick = e => { e.stopPropagation(); this.openSketchPadModal(cur, fn); };
        tools.append(edB, rotH, delB);
        const img = document.createElement('img');
        img.src = fn.img;
        img.style.cssText = 'width:100%;height:auto;display:block;pointer-events:none;border-radius:4px;';
        img.parentElement;
        box.onclick = ev => {
          if (ev.target.closest('.mks-stk-tools, .mks-res-handle, .mks-fn-drag')) return;
          const rc = box.getBoundingClientRect();
          const rx = (ev.clientX - rc.left) / Math.max(1, rc.width);
          const ry = (ev.clientY - rc.top) / Math.max(1, rc.height);
          if (rx < 0.22 || rx > 0.78 || ry < 0.22 || ry > 0.78) return;
          const zOv = document.body.createDiv('mdl-ov');
          zOv.style.cssText = 'align-items:center;justify-content:center;padding:16px;';
          const zSh = zOv.createDiv('mdl-sheet');
          zSh.style.cssText = 'width:min(760px,94vw);max-width:760px;height:auto;border-radius:18px;padding:18px 20px;';
          const zBox = zSh.createDiv();
          zBox.style.cssText = 'border-radius:12px;overflow:hidden;background-size:320px;';
          if (fn.bg && PAPER_MAP[fn.bg]) zBox.style.backgroundImage = `url("${PAPER_MAP[fn.bg]}")`;
          else zBox.style.background = '#FAF6EE';
          const zi = document.createElement('img'); zi.src = fn.img; zi.style.cssText = 'width:100%;height:auto;display:block;';
          zBox.appendChild(zi);
          zOv.onclick = e => { if (e.target === zOv) zOv.remove(); };
        };
        const resH = $('div', 'mks-res-handle', '◢');
        box.append(dragBar, tools, img, resH);
        attachTransform(box, fn, dragBar, rotH, resH);
      } else {
        tools.append(rotH, delB);
        const taFn = $('textarea', 'mks-stk-ta');
        taFn.placeholder = '';
        taFn.value = fn.text || '';
        taFn.style.color = fn.penColor || curPen;
        taFn.oninput = () => {
          fn.text = taFn.value; fn.penColor = d.penColor || '#1D4E89';
          taFn.style.color = fn.penColor; this.plugin.saveData(d);
        };
        const resH = $('div', 'mks-res-handle', '◢');
        box.append(dragBar, tools, taFn, resH);
        attachTransform(box, fn, dragBar, rotH, resH);
      }
      pageWrap.appendChild(box);
    });

    // 真实手账纸感贴纸层（4种样式，支持拖拽、改大小长短、旋转）
    (cur.stickers || []).forEach((stk, si) => {
      const box = $('div', `mks-stk mks-stk-${stk.style || 'washi'}`);
      box.style.left = (stk.x || 24) + 'px';
      box.style.top = (stk.y || 120) + 'px';
      if (stk.w) box.style.width = stk.w + 'px';
      if (stk.h) box.style.minHeight = stk.h + 'px';
      box.style.transform = `rotate(${stk.rot || 0}deg)`;
      const topDeco = $('div', 'mks-stk-deco');
      if (stk.style === 'binderclip') {
        topDeco.innerHTML = '<svg viewBox="0 0 36 28" width="32" height="24"><path d="M12 10 C 12 2, 24 2, 24 10" fill="none" stroke="#B6944E" stroke-width="2.2"/><path d="M6 12 L 30 12 L 32 25 L 4 25 Z" fill="url(#bcg)" stroke="#7D602B" stroke-width="1"/><defs><linearGradient id="bcg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#DFC07C"/><stop offset="100%" stop-color="#9A7837"/></linearGradient></defs></svg>';
      } else if (stk.style === 'tag') {
        topDeco.innerHTML = '<svg viewBox="0 0 44 26" width="40" height="24"><path d="M18 13 C 6 4, 2 18, 12 22 C 18 24, 22 18, 22 13" fill="none" stroke="#9E825E" stroke-width="1.8" stroke-linecap="round"/><circle cx="26" cy="13" r="5" fill="#FAF5EA" stroke="#9E7C44" stroke-width="2.4"/></svg>';
      } else if (stk.style === 'envelope') {
        topDeco.innerHTML = '<svg viewBox="0 0 32 32" width="24" height="24"><circle cx="16" cy="16" r="12" fill="#D5B376" stroke="#A68240" stroke-width="1.5"/><circle cx="16" cy="16" r="8" fill="none" stroke="#B99452" stroke-width="1"/></svg>';
      }
      const tools = $('div', 'mks-stk-tools');
      const stCycle = ['washi', 'gridclip', 'binderclip', 'tag', 'envelope', 'macaron-pink', 'macaron-blue', 'macaron-yellow', 'kraft-tape', 'crayon-oval', 'crayon-wave'];
      const chBtn = $('button', 'mks-stk-tbtn', '↻');
      chBtn.title = '切换纸张贴纸样式';
      chBtn.onclick = async (e) => {
        e.stopPropagation();
        stk.style = stCycle[(stCycle.indexOf(stk.style || 'washi') + 1) % stCycle.length];
        await this.plugin.saveData(d); this.render();
      };
      const rotH = $('button', 'mks-stk-tbtn', '⟳'); rotH.title = '按住拖动旋转';
      const delBtn = $('button', 'mks-stk-tbtn', '✕');
      delBtn.title = '撕掉';
      delBtn.onclick = async (e) => {
        e.stopPropagation();
        cur.stickers.splice(si, 1);
        await this.plugin.saveData(d); this.render();
      };
      tools.append(chBtn, rotH, delBtn);
      const taStk = $('textarea', 'mks-stk-ta');
      const resH = $('div', 'mks-res-handle', '◢');
      if (stk.style === 'crayon-oval' || stk.style === 'crayon-wave') {
        box.classList.add('mks-stk-crayon');
        const svgEl = $('div', 'mks-crayon-svg');
        svgEl.style.color = stk.penColor || curPen;
        svgEl.innerHTML = stk.style === 'crayon-oval'
          ? '<svg viewBox="0 0 120 56" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M12 32 C 8 14, 42 5, 72 8 C 102 11, 114 24, 104 39 C 94 52, 50 53, 22 45 C 8 40, 11 22, 30 14" opacity="0.84"/><path d="M18 30 C 16 17, 46 9, 74 11 C 99 14, 109 27, 98 37" stroke-width="1.5" opacity="0.5"/></svg>'
          : '<svg viewBox="0 0 140 28" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 16 Q 22 6, 38 16 T 70 16 T 102 16 T 134 14" opacity="0.86"/><path d="M10 19 Q 26 10, 42 19 T 74 19 T 106 18" stroke-width="1.3" opacity="0.5"/></svg>';
        box.append(topDeco, tools, svgEl, resH);
      } else {
        taStk.placeholder = '';
        taStk.value = stk.text || '';
        taStk.style.color = stk.penColor || curPen;
        taStk.oninput = () => {
          stk.text = taStk.value;
          stk.penColor = d.penColor || '#1D4E89';
          taStk.style.color = stk.penColor;
          this.plugin.saveData(d);
        };
        box.append(topDeco, tools, taStk, resH);
      }
      attachTransform(box, stk, topDeco, rotH, resH);
      pageWrap.appendChild(box);
    });
  }

  async addTodayEntry(rawInput) {
    const s = String(rawInput || '').trim();
    if (!s) return;
    const sp = splitKrZh(s);
    const d = this.plugin.data;
    d.entries = d.entries || [];
    const isSent = isKoreanSentence(sp.kr);
    if (isSent) {
      d.entries.unshift({ id: 'e' + Date.now(), date: todayIso(), kind: 'sentence', kr: sp.kr, zh: sp.zh, star: false, note: '', _showBreakdown: true });
      await this.plugin.saveData(d);
      await this.addToSentBank(`${sp.kr}${sp.zh ? ' ' + sp.zh : ''}`);
      new Notice(`已记为语法难句并同步卡点句库（不进单词库）：${sp.kr}`);
      this.render();
      return;
    }
    const dup = d.entries.some(e => e.kr === sp.kr) || this.libItems.some(x => x.kr === sp.kr);
    d.entries.unshift({ id: 'e' + Date.now(), date: todayIso(), kind: 'word', kr: sp.kr, zh: sp.zh, star: dup, note: '' });
    if (dup) {
      await this.bumpErrorWeight(sp.kr, sp.zh, 1);
    } else {
      await this.plugin.saveData(d);
      await this.addToWordbank(sp.kr, sp.zh, '不会');
      new Notice(`已记录并同步新词库：${sp.kr}`);
      this.render();
    }
  }

  attachLiveSuggest(inp, hostEl) {
    const box = $('div', 'mks-live-sugg');
    box.style.display = 'none';
    hostEl.appendChild(box);
    const update = () => {
      const raw = (inp.value || '').trim();
      const q = raw.toLowerCase();
      box.empty();
      if (!q) { box.style.display = 'none'; return; }
      const d = this.plugin.data;
      const seen = new Set();
      const hits = [];
      const pushHit = (kr, zh, tag) => {
        if (!kr || seen.has(kr)) return;
        const hay = `${kr} ${zh || ''}`.toLowerCase();
        if (!hay.includes(q)) return;
        seen.add(kr);
        hits.push({ kr, zh: zh || '', tag });
      };
      (d.entries || []).forEach(e => pushHit(e.kr, e.zh, '已记'));
      Object.entries(d.wordbank || {}).forEach(([col, list]) => {
        if (!Array.isArray(list)) return;
        list.forEach(s => { const sp = splitKrZh(s); pushHit(sp.kr, sp.zh, col); });
      });
      (this.masterUnits || []).forEach(u => pushHit(u.kr, u.zh, '多邻国'));
      box.style.display = 'flex';
      if (!hits.length) {
        box.appendChild($('div', 'mks-sugg-empty', `暂无录入「${raw}」· 回车或点右侧按钮直接加入`));
        return;
      }
      hits.slice(0, 8).forEach(h => {
        const row = $('button', 'mks-sugg-row');
        const left = $('span', 'mks-sugg-left');
        left.append($('span', 'mks-sugg-kr', h.kr));
        if (h.zh) left.append($('span', 'mks-sugg-zh', h.zh));
        const right = $('span', 'mks-sugg-tag', h.tag);
        row.append(left, right);
        row.onclick = () => {
          this.speak(h.kr);
          this.lookupWord(h.kr, h.zh || '');
        };
        box.appendChild(row);
      });
    };
    inp.addEventListener('input', update);
    inp.addEventListener('focus', () => { if ((inp.value || '').trim()) update(); });
  }

  renderToday(wrap) {
    const addBar = $('div', 'mdl-addbar');
    const inp = $('input', 'mdl-input');
    inp.placeholder = '输入韩语 + 中文（如：결국 最终），回车立刻归档并同步新词库…';
    const addBtn = $('button', 'mdl-btn on', '+ 录入');
    const submit = () => { const v = inp.value; inp.value = ''; this.addTodayEntry(v); };
    inp.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) submit(); };
    addBtn.onclick = submit;
    addBar.append(inp, addBtn);
    wrap.appendChild(addBar);
    this.attachLiveSuggest(inp, wrap);

    const search = $('input', 'mdl-search');
    search.placeholder = '搜索已记笔记…';
    search.value = this.query;
    this.bindSearchInput(search, 'mdl-search');
    wrap.appendChild(search);

    const q = this.query.trim().toLowerCase();
    const allEntries = this.plugin.data.entries || [];
    const pinnedMap = new Map();
    allEntries.forEach(e => {
      if (this.getErrorWeight(e.kr) > 0 && !pinnedMap.has(e.kr)) pinnedMap.set(e.kr, e);
    });
    const pinned = [...pinnedMap.values()]
      .filter(e => !q || (e.kr + ' ' + e.zh).toLowerCase().includes(q))
      .sort((a, b) => this.getErrorWeight(b.kr) - this.getErrorWeight(a.kr));
    if (pinned.length) {
      if (typeof this._starExpanded !== 'boolean') this._starExpanded = window.innerWidth > 720;
      const pCard = $('div', 'mks-star-card');
      const pHd = $('button', 'mks-star-hd');
      const pLeft = $('span', 'mks-star-title', `⭐ 标星易错词`);
      const pRight = $('span', 'mks-star-meta', `${pinned.length} 词 ${this._starExpanded ? '▾' : '▸'}`);
      pHd.append(pLeft, pRight);
      pCard.appendChild(pHd);
      const chips = $('div', 'mks-chips mks-star-body');
      if (!this._starExpanded) chips.style.display = 'none';
      pinned.forEach(e => {
        const w = this.getErrorWeight(e.kr);
        const b = $('button', 'mks-chip star', `${e.kr}${e.zh ? ' ' + e.zh : ''} ×${w}`);
        b.title = '点击查词，底部可「✓ 已会 (-1)」或「🔁 再不会 (+1)」';
        b.onclick = () => { this.speak(e.kr); this.lookupWord(e.kr, e.zh || ''); };
        chips.appendChild(b);
      });
      pHd.onclick = () => {
        this._starExpanded = !this._starExpanded;
        chips.style.display = this._starExpanded ? 'flex' : 'none';
        pRight.textContent = `${pinned.length} 词 ${this._starExpanded ? '▾' : '▸'}`;
      };
      pCard.appendChild(chips);
      wrap.appendChild(pCard);
    }

    const entries = allEntries.filter(e =>
      !q || (e.kr + ' ' + e.zh + ' ' + e.date).toLowerCase().includes(q));
    const dates = [...new Set(entries.map(e => e.date))].sort((a, b) => b.localeCompare(a));
    const today = todayIso();

    const renderEntryRow = (box, e) => {
      const row = $('div', 'mdl-paper-row');
      const isSent = e.kind === 'sentence' || isKoreanSentence(e.kr);
      if (e._editing) {
        const editInp = $('input', 'mdl-input');
        editInp.value = `${e.kr}${e.zh ? ' ' + e.zh : ''}`.trim();
        const saveEdit = async () => {
          const sp = splitKrZh(editInp.value);
          if (!sp.kr) return;
          const d = this.plugin.data;
          const prevKr = e.kr;
          e.kr = sp.kr; e.zh = sp.zh;
          e.kind = isKoreanSentence(sp.kr) ? 'sentence' : 'word';
          delete e._editing;
          const dup = e.kind === 'word' && ((d.entries || []).some(x => x !== e && x.kr === sp.kr) || this.libItems.some(x => x.kr === sp.kr));
          if (dup && (!e.star || prevKr !== sp.kr)) {
            e.star = true;
            await this.bumpErrorWeight(sp.kr, sp.zh, 1);
            return;
          }
          await this.plugin.saveData(d);
          new Notice(`已修改：${e.kr}`);
          this.render();
        };
        editInp.onkeydown = ev => {
          if (ev.key === 'Enter' && !ev.isComposing) saveEdit();
          else if (ev.key === 'Escape') { delete e._editing; this.render(); }
        };
        const okBtn = $('button', 'mdl-btn on', '✓ 保存'); okBtn.onclick = saveEdit;
        const canBtn = $('button', 'mdl-btn', '取消'); canBtn.onclick = () => { delete e._editing; this.render(); };
        row.append(editInp, okBtn, canBtn);
        box.appendChild(row);
        setTimeout(() => editInp.focus(), 0);
        return;
      }
      const main = $('div', 'mdl-paper-line');
      main.title = '点击听发音并展开操作';
      main.onclick = () => {
        this.speak(e.kr);
        e._actOpen = !e._actOpen;
        this.render();
      };
      const kr = $('span', 'mdl-paper-kr');
      if (isSent) kr.appendChild($('span', 'mdl-sent-tag', '句'));
      if (e.star) kr.appendChild($('span', 'mdl-star', '★'));
      kr.appendChild(document.createTextNode(e.kr));
      main.appendChild(kr);
      if (e.zh) main.appendChild($('span', 'mdl-paper-zh', e.zh));
      row.appendChild(main);
      if (e.note) row.appendChild($('div', 'mdl-paper-note', e.note));

      if (e._actOpen) {
        const pop = $('div', 'mks-line-pop');
        const spk = $('button', 'mks-btn', '🔊 发音'); spk.onclick = () => this.speak(e.kr);
        const editBtn = $('button', 'mks-btn', '✎ 修改'); editBtn.onclick = () => { e._editing = true; this.render(); };
        pop.append(spk, editBtn);
        if (isSent) {
          const bdBtn = $('button', 'mks-btn' + (e._showBreakdown ? ' on' : ''), '🧩 拆解');
          bdBtn.onclick = () => { e._showBreakdown = !e._showBreakdown; this.render(); };
          pop.appendChild(bdBtn);
        } else {
          const star = $('button', 'mks-btn' + (e.star ? ' on' : ''), e.star ? '★ 取消星' : '★ 标星');
          star.onclick = async () => { e.star = !e.star; await this.plugin.saveData(this.plugin.data); this.render(); };
          const plus = $('button', 'mks-btn', '🔁 +1');
          plus.onclick = () => this.bumpErrorWeight(e.kr, e.zh, 1);
          pop.append(star, plus);
        }
        const delBtn = $('button', 'mks-btn', '🗑 删除');
        delBtn.style.color = '#B9382E';
        delBtn.onclick = async () => {
          this.plugin.data.entries = (this.plugin.data.entries || []).filter(x => x !== e);
          await this.plugin.saveData(this.plugin.data);
          new Notice(`已删除：${e.kr}`);
          this.render();
        };
        pop.appendChild(delBtn);
        row.appendChild(pop);
      }
      box.appendChild(row);

      if (isSent && e._showBreakdown) {
        const bdBox = $('div', 'mdl-bd-box');
        const bdGrid = $('div', 'mdl-bd-grid');
        breakdownKoreanSentence(e.kr).forEach(part => {
          const cell = $('div', 'mdl-bd-cell');
          cell.onclick = () => { this.speak(part.tok); this.lookupWord(part.tok, e.kr); };
          cell.append($('div', 'mdl-bd-tok', part.tok), $('div', 'mdl-bd-split', part.split), $('div', 'mdl-bd-desc', part.desc));
          bdGrid.appendChild(cell);
        });
        bdBox.appendChild(bdGrid);
        const hasNote = Boolean((e.note || '').trim()) || e._noteOpen;
        if (hasNote) {
          const nInp = $('input', 'mks-note-line');
          nInp.placeholder = '✎ 记一句这句的语法/语序心得…';
          nInp.value = e.note || '';
          nInp.oninput = () => { e.note = nInp.value; this.plugin.saveData(this.plugin.data); };
          nInp.onblur = () => {
            if (!(nInp.value || '').trim()) {
              e._noteOpen = false;
              this.render();
            }
          };
          bdBox.appendChild(nInp);
          if (e._noteFocus) {
            delete e._noteFocus;
            setTimeout(() => nInp.focus(), 0);
          }
        } else {
          const addNoteBtn = $('button', 'mks-note-add-btn', '+');
          addNoteBtn.title = '记语法/语序心得';
          addNoteBtn.onclick = () => {
            e._noteOpen = true;
            e._noteFocus = true;
            this.render();
          };
          bdBox.appendChild(addNoteBtn);
        }
        box.appendChild(bdBox);
      }
    };

    if (!dates.length) { wrap.appendChild($('p', 'mdl-empty', '还没有符合条件的记录')); return; }

    if (q) {
      dates.forEach(dk => {
        const list = entries.filter(e => e.date === dk);
        const sec = $('div', 'mdl-sec');
        sec.append(`${dk === today ? '今日 · ' : ''}${dk}（${list.length}）`);
        wrap.appendChild(sec);
        list.forEach(e => renderEntryRow(wrap, e));
      });
      return;
    }

    if (this._lastTodayIso !== today) {
      this._lastTodayIso = today;
      this.selectedTodayDate = today;
      const now = new Date();
      this.todayCalYear = now.getFullYear();
      this.todayCalMonth = now.getMonth();
    }
    if (!this.selectedTodayDate) this.selectedTodayDate = today;
    const byDateCount = new Map();
    entries.forEach(e => byDateCount.set(e.date, (byDateCount.get(e.date) || 0) + 1));

    const split = $('div', 'mks-home-split');
    const leftCol = $('div', 'mks-home-left');
    const rightCol = $('div', 'mks-home-right');

    const calWrap = $('div', 'mks-cal');
    const calHead = $('div', 'mks-cal-head');
    const prevBtn = $('button', 'mks-btn', '‹');
    prevBtn.onclick = () => {
      if (this.todayCalMonth === 0) { this.todayCalYear--; this.todayCalMonth = 11; }
      else this.todayCalMonth--;
      this.render();
    };
    const nextBtn = $('button', 'mks-btn', '›');
    nextBtn.onclick = () => {
      if (this.todayCalMonth === 11) { this.todayCalYear++; this.todayCalMonth = 0; }
      else this.todayCalMonth++;
      this.render();
    };
    const mTitle = $('span', 'mks-cal-title', `${this.todayCalYear} 年 ${this.todayCalMonth + 1} 月`);
    calHead.append(prevBtn, mTitle);
    const nowD = new Date();
    if (this.selectedTodayDate !== today || this.todayCalYear !== nowD.getFullYear() || this.todayCalMonth !== nowD.getMonth()) {
      const todayJump = $('button', 'mks-btn', '今天');
      todayJump.style.cssText = 'font-size:11px;padding:2px 7px;margin-left:4px;';
      todayJump.onclick = () => {
        this.selectedTodayDate = today;
        this.todayCalYear = nowD.getFullYear();
        this.todayCalMonth = nowD.getMonth();
        this.render();
      };
      calHead.appendChild(todayJump);
    }
    calHead.appendChild(nextBtn);
    calWrap.appendChild(calHead);

    const grid = $('div', 'mks-cal-grid');
    ['日', '一', '二', '三', '四', '五', '六'].forEach(w => grid.appendChild($('div', 'mks-cal-wd', w)));
    const firstDow = new Date(this.todayCalYear, this.todayCalMonth, 1).getDay();
    const daysInMonth = new Date(this.todayCalYear, this.todayCalMonth + 1, 0).getDate();
    for (let i = 0; i < firstDow; i++) grid.appendChild($('div', 'mks-cal-empty'));

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${this.todayCalYear}-${String(this.todayCalMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const cnt = byDateCount.get(iso) || 0;
      const isSel = iso === this.selectedTodayDate;
      const cell = $('button', 'mks-cal-day' + (cnt > 0 ? ' has' : ' none') + (isSel ? ' today' : ''));
      cell.appendChild($('span', 'mks-cal-num', String(day)));
      if (cnt > 0) {
        cell.title = `${iso}（${cnt} 条）`;
        cell.appendChild($('span', 'mks-cal-dot wip'));
      }
      cell.onclick = () => { this.selectedTodayDate = iso; this.render(); };
      grid.appendChild(cell);
    }
    calWrap.appendChild(grid);
    leftCol.appendChild(calWrap);

    const selList = entries.filter(e => e.date === this.selectedTodayDate);
    const rightPaper = $('div', 'mdl-today-paper');
    const sec = $('div', 'mdl-sec');
    sec.style.marginTop = '0';
    sec.append(`${this.selectedTodayDate === today ? '今日 · ' : ''}${this.selectedTodayDate}（${selList.length} 条）`);
    rightPaper.appendChild(sec);
    if (!selList.length) {
      rightPaper.appendChild($('p', 'mdl-empty', '这一天还没有记录，在上方输入即可直接记到今天'));
    } else {
      selList.forEach(e => renderEntryRow(rightPaper, e));
    }
    rightCol.appendChild(rightPaper);
    split.append(leftCol, rightCol);
    wrap.appendChild(split);
  }

  renderUnitMarkdown(container, unit) {
    const body = $('div', 'mdl-md-unit');
    container.appendChild(body);
    MarkdownRenderer.render(this.app, unit.md, body, DUO_MASTER_PATH, this).then(() => {
      body.querySelectorAll('table tr td:first-child').forEach(td => {
        const txt = (td.textContent || '').trim();
        if (!txt || !/[\uac00-\ud7af]/.test(txt)) return;
        td.classList.add('mdl-ko-cell');
        td.title = '点击发音';
        td.onclick = () => this.speak(txt);
      });

      const d = this.plugin.data;
      const known = d.knownWords || {};
      // 仅高亮「⭐ 标星易错词（置顶）」中还未标记为已会的词，避免把普通历史记录（如 같이 等）误标成不会
      const starMap = new Map();
      const addSurface = (surface, base, weight) => {
        if (!surface || surface.length < 2) return;
        const prev = starMap.get(surface);
        if (!prev || weight > prev.weight) starMap.set(surface, { base, weight });
      };
      const collectStar = kr => {
        if (!kr || kr.length < 2 || known[kr]) return;
        const w = this.getErrorWeight(kr);
        if (w <= 0) return;
        addSurface(kr, kr, w);
        if (kr.endsWith('하다') && kr.length >= 4) {
          const root = kr.slice(0, -2);
          addSurface(root + '하', kr, w);
          addSurface(root + '해', kr, w);
          addSurface(root + '했', kr, w);
        } else if (kr.endsWith('다') && kr.length >= 3) {
          addSurface(kr.slice(0, -1), kr, w);
        } else if (kr.endsWith('한') && kr.length >= 3) {
          addSurface(kr.slice(0, -1) + '하다', kr, w);
        }
      };
      (d.entries || []).forEach(e => collectStar(e.kr));
      Object.keys(d.errorWeights || {}).forEach(collectStar);
      Object.keys(d.starredWords || {}).forEach(collectStar);
      if (!starMap.size) return;

      const sorted = [...starMap.keys()].sort((a, b) => b.length - a.length);
      const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(${sorted.map(esc).join('|')})`, 'g');

      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, null);
      const nodes = [];
      let cur;
      while ((cur = walker.nextNode())) {
        if (cur.nodeValue && /[\uac00-\ud7af]/.test(cur.nodeValue) && re.test(cur.nodeValue)) {
          re.lastIndex = 0;
          nodes.push(cur);
        }
      }
      nodes.forEach(tn => {
        const text = tn.nodeValue;
        const frag = document.createDocumentFragment();
        let last = 0, m;
        re.lastIndex = 0;
        while ((m = re.exec(text)) !== null) {
          if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
          const word = m[1];
          const info = starMap.get(word);
          const base = info ? info.base : word;
          const weight = info ? info.weight : 1;
          const sp = $('span', 'mdl-hl-star', word);
          sp.title = `⭐ 置顶不会的词：${base} (×${weight}) · 点击发音/查词`;
          sp.onclick = ev => { ev.stopPropagation(); this.speak(base); this.lookupWord(base, ''); };
          frag.appendChild(sp);
          last = m.index + word.length;
        }
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        tn.parentNode.replaceChild(frag, tn);
      });
    });
  }

  bindSearchInput(search, cls, beforeRender) {
    let composing = false;
    const commit = () => {
      this.query = search.value;
      if (beforeRender) beforeRender();
      const pos = search.selectionStart ?? search.value.length;
      this.render();
      const s2 = this.contentEl.querySelector('.' + cls);
      if (s2) {
        s2.focus();
        try { s2.setSelectionRange(pos, pos); } catch (_) {}
      }
    };
    search.addEventListener('compositionstart', () => { composing = true; });
    search.addEventListener('compositionend', () => {
      composing = false;
      commit();
    });
    search.oninput = (ev) => {
      if (composing || (ev && ev.isComposing)) return;
      commit();
    };
  }

  renderLibrary(wrap) {
    const search = $('input', 'mdl-search');
    search.placeholder = `在 ${this.masterUnits.length} 个单元 / ${this.libItems.length} 条多邻国总库中搜索（韩文 / 中文 / 语法 / 例句 / Unit）…`;
    search.value = this.query;
    this.bindSearchInput(search, 'mdl-search');
    wrap.appendChild(search);

    const secBar = $('div', 'mdl-subtabs');
    [['ALL', '全部课程'], ...this.masterSections.map(s => [s, s])].forEach(([val, lbl]) => {
      const b = $('button', 'mdl-tab' + (this.sectionFilter === val ? ' on' : ''), lbl);
      b.onclick = () => { this.sectionFilter = val; this.unitFilter = 'ALL'; this.render(); };
      secBar.appendChild(b);
    });
    wrap.appendChild(secBar);

    const unitsInSec = this.masterUnits.filter(u => this.sectionFilter === 'ALL' || u.section === this.sectionFilter);
    const sub = $('div', 'mdl-subtabs');
    const sel = $('select', 'mdl-select');
    const allOpt = $('option', '', `全部单元（共 ${unitsInSec.length} 个，按原课程顺序）`);
    allOpt.value = 'ALL';
    if (this.unitFilter === 'ALL') allOpt.selected = true;
    sel.appendChild(allOpt);
    unitsInSec.forEach(u => {
      const opt = $('option', '', u.topic ? `${u.title} · ${u.topic}` : u.title);
      opt.value = u.id;
      if (u.id === this.unitFilter) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.onchange = () => { this.unitFilter = sel.value; this.render(); };
    sub.appendChild(sel);

    const q = this.query.trim().toLowerCase();
    const filtered = unitsInSec.filter(u => {
      if (this.unitFilter !== 'ALL' && u.id !== this.unitFilter) return false;
      if (!q) return true;
      return u.searchText.includes(q) || (u.topic || '').toLowerCase().includes(q);
    });
    sub.appendChild($('span', 'mdl-meta', `显示 ${filtered.length} 个单元（原 md 格式与顺序）`));
    wrap.appendChild(sub);

    if (!filtered.length) { wrap.appendChild($('p', 'mdl-empty', '没有匹配的单元或词句')); return; }

    let lastSec = '';
    const autoOpen = !!q || this.unitFilter !== 'ALL';
    filtered.forEach((u, idx) => {
      if (u.section !== lastSec) {
        lastSec = u.section;
        const secHead = $('div', 'mdl-sec');
        secHead.textContent = u.section;
        wrap.appendChild(secHead);
      }
      if (this.unitFilter !== 'ALL') {
        this.renderUnitMarkdown(wrap, u);
        return;
      }
      const det = wrap.createEl('details', { cls: 'mdl-details mdl-unit-det' });
      const sum = det.createEl('summary', { text: u.topic ? `${u.title} — ${u.topic}` : u.title });
      sum.style.fontWeight = '550';
      let rendered = false;
      const mount = () => { if (rendered) return; rendered = true; this.renderUnitMarkdown(det, u); };
      det.ontoggle = () => { if (det.open) mount(); };
      if (autoOpen && idx < 3) {
        det.open = true; mount();
      }
    });
  }

  renderReview(wrap) {
    const wb = this.wb;
    const pool = [...wb['不会'], ...wb['再复习']];
    const pickQuiz = () => {
      const src = pool.length ? pool : wb['已会'];
      if (!src.length) return null;
      const curRaw = this.reviewQuiz?.raw;
      const cands = src.length > 1 ? src.filter(x => x !== curRaw) : src;
      return cands[Math.floor(Math.random() * cands.length)];
    };
    if (!this.reviewQuiz) {
      this.reviewQuiz = { raw: pickQuiz(), reveal: false, mode: 'kr2zh' };
    } else if (this.reviewQuiz.raw && !pool.includes(this.reviewQuiz.raw) && !wb['已会'].includes(this.reviewQuiz.raw)) {
      this.reviewQuiz.raw = pickQuiz();
      this.reviewQuiz.reveal = false;
    }

    if (this.reviewQuiz.raw) {
      const qSp = splitKrZh(this.reviewQuiz.raw);
      const qCard = $('div', 'mks-review-quiz');
      const qHead = $('div', 'mks-rq-head');
      qHead.append($('strong', '', `🎲 随机抽测（待复习 ${pool.length} 词）`));
      qHead.append($('span', 'mdl-spacer'));
      const modeBtn = $('button', 'mdl-btn', this.reviewQuiz.mode === 'kr2zh' ? '韩→中' : '中→韩');
      modeBtn.onclick = () => {
        this.reviewQuiz.mode = this.reviewQuiz.mode === 'kr2zh' ? 'zh2kr' : 'kr2zh';
        this.reviewQuiz.reveal = false;
        this.render();
      };
      const nextBtn = $('button', 'mdl-btn', '换一题 ↻');
      nextBtn.onclick = () => {
        this.reviewQuiz.raw = pickQuiz();
        this.reviewQuiz.reveal = false;
        this.render();
      };
      qHead.append(modeBtn, nextBtn);
      qCard.appendChild(qHead);

      const qBody = $('div', 'mks-rq-body');
      const promptTxt = this.reviewQuiz.mode === 'kr2zh' ? qSp.kr : (qSp.zh || qSp.kr);
      const ansTxt = this.reviewQuiz.mode === 'kr2zh' ? (qSp.zh || '（暂无释义）') : qSp.kr;
      const qWord = $('div', 'mks-rq-q', promptTxt);
      qWord.style.cursor = 'pointer';
      qWord.onclick = () => {
        if (this.reviewQuiz.mode === 'kr2zh') this.speak(qSp.kr);
        this.reviewQuiz.reveal = !this.reviewQuiz.reveal;
        this.render();
      };
      qBody.appendChild(qWord);

      if (this.reviewQuiz.reveal) {
        qBody.appendChild($('div', 'mks-rq-a', ansTxt));
      } else {
        const revBtn = $('button', 'mdl-btn on', '👀 点击看答案');
        revBtn.onclick = () => { this.reviewQuiz.reveal = true; this.render(); };
        qBody.appendChild(revBtn);
      }

      const acts = $('div', 'mks-rq-acts');
      const spkB = $('button', 'mdl-btn', '🔊 发音');
      spkB.onclick = () => this.speak(qSp.kr);
      const bNo = $('button', 'mdl-btn', '✗ 不会');
      bNo.onclick = async () => {
        await this.moveWordbankItem(this.reviewQuiz.raw, '不会');
        this.reviewQuiz.raw = pickQuiz();
        this.reviewQuiz.reveal = false;
        this.render();
      };
      const bMid = $('button', 'mdl-btn', '↻ 再复习');
      bMid.onclick = async () => {
        await this.moveWordbankItem(this.reviewQuiz.raw, '再复习');
        this.reviewQuiz.raw = pickQuiz();
        this.reviewQuiz.reveal = false;
        this.render();
      };
      const bOk = $('button', 'mdl-btn on', '✓ 已会');
      bOk.onclick = async () => {
        await this.moveWordbankItem(this.reviewQuiz.raw, '已会');
        this.reviewQuiz.raw = pickQuiz();
        this.reviewQuiz.reveal = false;
        this.render();
      };
      acts.append(spkB, bNo, bMid, bOk);
      qBody.appendChild(acts);
      qCard.appendChild(qBody);
      wrap.appendChild(qCard);
    }

    const sub = $('div', 'mdl-subtabs');
    ['不会', '再复习', '已会'].forEach(col => {
      const b = $('button', 'mdl-tab' + (this.reviewCol === col ? ' on' : ''), `${col}（${wb[col].length}）`);
      b.onclick = () => { this.reviewCol = col; this.reviewLimit = 120; this.render(); };
      sub.appendChild(b);
    });
    wrap.appendChild(sub);

    const search = $('input', 'mdl-search');
    search.placeholder = '搜索复习词库…';
    search.value = this.query;
    this.bindSearchInput(search, 'mdl-search', () => { this.reviewLimit = 120; });
    wrap.appendChild(search);

    const q = this.query.trim().toLowerCase();
    const list = wb[this.reviewCol].filter(x => !q || x.toLowerCase().includes(q));
    const shown = list.slice(0, this.reviewLimit);
    shown.forEach(raw => {
      const sp = splitKrZh(raw);
      const row = $('div', 'mdl-row');
      const main = $('div', 'mdl-main');
      main.appendChild($('div', 'mdl-kr', sp.kr));
      if (sp.zh) main.appendChild($('div', 'mdl-zh', sp.zh));
      const spk = $('button', 'mdl-btn', '🔊'); spk.onclick = () => this.speak(sp.kr);
      row.append(main, spk);
      if (this.reviewCol !== '再复习') {
        const b1 = $('button', 'mdl-btn', '→ 再复习'); b1.onclick = () => this.moveWordbankItem(raw, '再复习');
        row.appendChild(b1);
      }
      if (this.reviewCol !== '已会') {
        const b2 = $('button', 'mdl-btn', '✓ 已会'); b2.onclick = () => this.moveWordbankItem(raw, '已会');
        row.appendChild(b2);
      }
      if (this.reviewCol !== '不会') {
        const b0 = $('button', 'mdl-btn', '↩ 不会'); b0.onclick = () => this.moveWordbankItem(raw, '不会');
        row.appendChild(b0);
      }
      wrap.appendChild(row);
    });
    if (list.length > shown.length) {
      const more = $('button', 'mdl-btn on', `显示更多（已显示 ${shown.length} / ${list.length}）`);
      more.style.marginTop = '12px';
      more.onclick = () => { this.reviewLimit += 120; this.render(); };
      wrap.appendChild(more);
    }
  }

  renderRecordings(wrap) {
    const d = this.plugin.data;
    const list = d.recordings || [];
    const sec = $('div', 'mdl-sec');
    sec.append(`🎙 整篇跟读录音存档（共 ${list.length} 条 · 16kbps Opus 压缩）`);
    wrap.appendChild(sec);
    if (!list.length) {
      wrap.appendChild($('p', 'mdl-empty', '还没有保存的整篇录音。在「🎧 精听·Vitamin」任意一课点击「🎙 整篇录音(保存对比)」即可永久保存，方便之后回来听进步对比。'));
      return;
    }

    const search = $('input', 'mdl-search');
    search.placeholder = '按日期或课程名筛选录音…';
    search.value = this.query;
    this.bindSearchInput(search, 'mdl-search');
    wrap.appendChild(search);

    const q = this.query.trim().toLowerCase();
    const filtered = list.filter(r => !q || `${r.date} ${r.lessonId} ${r.lessonTitle} ${r.note || ''}`.toLowerCase().includes(q));
    filtered.forEach(rec => {
      const row = $('div', 'mdl-row');
      row.style.flexDirection = 'column';
      row.style.alignItems = 'stretch';

      const head = $('div', 'mks-sent-head');
      head.append($('strong', '', `${rec.date} ${rec.time || ''}`), $('span', 'mdl-meta', `· ${rec.lessonTitle || rec.lessonId} (${rec.durationSec || 0}s · ${rec.sizeKb || 0} KB)`));
      head.appendChild($('span', 'mdl-spacer'));

      const playBtn = $('button', 'mdl-btn on', '▶ 加载播放');
      const playerHost = $('div', '');
      playBtn.onclick = async () => {
        const ad = this.app.vault.adapter;
        if (!(await ad.exists(rec.file))) { new Notice('录音文件不存在'); return; }
        let u = this._recBlobUrls[rec.id];
        if (!u) {
          const bin = await ad.readBinary(rec.file);
          u = URL.createObjectURL(new Blob([bin], { type: 'audio/webm' }));
          this._recBlobUrls[rec.id] = u;
        }
        playerHost.empty();
        const aud = document.createElement('audio');
        aud.controls = true;
        aud.src = u;
        aud.style.width = '100%';
        aud.style.height = '34px';
        aud.style.marginTop = '6px';
        const recRate = Number(d.speed) || 0.85;
        aud.defaultPlaybackRate = recRate;
        aud.playbackRate = recRate;
        aud.onloadedmetadata = () => { aud.playbackRate = recRate; };
        aud.onplay = () => { aud.playbackRate = recRate; };
        playerHost.appendChild(aud);
        aud.play().catch(() => {});
      };

      const delBtn = $('button', 'mdl-btn', '删除');
      delBtn.onclick = async () => {
        try {
          const ad = this.app.vault.adapter;
          if (ad && rec.file && await ad.exists(rec.file)) await ad.remove(rec.file);
        } catch (_) {}
        d.recordings = (d.recordings || []).filter(x => x.id !== rec.id);
        await this.plugin.saveData(d);
        new Notice('已删除录音');
        this.render();
      };
      head.append(playBtn, delBtn);
      row.appendChild(head);
      row.appendChild(playerHost);

      const noteInp = $('input', 'mks-line-input');
      noteInp.placeholder = '记一句这次录音的对比感受（如：第1遍卡词 / 第2遍顺很多）…';
      noteInp.value = rec.note || '';
      noteInp.oninput = () => { rec.note = noteInp.value; this.plugin.saveData(d); };
      row.appendChild(noteInp);
      wrap.appendChild(row);
    });
  }

  renderGrammarMap(wrap) {
    if (this._grammarReturn) {
      const retBar = $('div', 'mgm-retbar');
      const retBtn = $('button', 'mdl-btn on', `↩ 回到刚才那句（${this._grammarReturn.label}）`);
      retBtn.onclick = () => {
        const r = this._grammarReturn;
        this._grammarReturn = null;
        this.tab = r.tab || 'study';
        if (r.studyPage) this.studyPage = r.studyPage;
        this.render();
      };
      retBar.appendChild(retBtn);
      wrap.appendChild(retBar);
    }

    const nav = $('div', 'mgm-nav');
    GRAMMAR_TOPICS.forEach(t => {
      const b = $('button', 'mdl-btn' + (this.grammarTopic === t.id ? ' on' : ''), t.title);
      b.onclick = () => { this.grammarTopic = t.id; this.render(); };
      nav.appendChild(b);
    });
    wrap.appendChild(nav);

    const topic = GRAMMAR_TOPICS.find(t => t.id === this.grammarTopic) || GRAMMAR_TOPICS[0];
    const card = $('div', 'mgm-card');
    card.appendChild($('div', 'mgm-title', `${topic.title} · ${topic.badge}`));
    card.appendChild($('div', 'mgm-sum', topic.summary));

    if (topic.id === 'polite') {
      const custBox = $('div', 'mgm-custom-box');
      const custInp = $('input', 'mdl-input');
      custInp.placeholder = '输入任意韩语试滑（如：나 오늘 집에 가. / 내일 커피 마셔요. / 지금 밥 먹어?）…';
      custInp.value = this.politeCustom || '';
      custInp.oninput = () => { this.politeCustom = custInp.value; };
      custInp.onkeydown = ev => { if (ev.key === 'Enter' && !ev.isComposing) this.render(); };
      const custBtn = $('button', 'mks-btn on', '🎚 生成四档');
      custBtn.onclick = () => this.render();
      const clrBtn = $('button', 'mks-btn', '✕');
      clrBtn.onclick = () => { this.politeCustom = ''; this.render(); };
      custBox.append(custInp, custBtn);
      if (this.politeCustom) custBox.appendChild(clrBtn);
      card.appendChild(custBox);

      const customLevels = this.politeCustom ? convertKoreanPolite(this.politeCustom) : null;
      if (!customLevels) {
        const sTabs = $('div', 'mgm-scenes');
        POLITE_SCENES.forEach((sc, si) => {
          const sb = $('button', 'mks-btn' + (this.politeScene === si ? ' on' : ''), sc.title);
          sb.onclick = () => { this.politeScene = si; this.render(); };
          sTabs.appendChild(sb);
        });
        card.appendChild(sTabs);
      }

      const sc = POLITE_SCENES[this.politeScene] || POLITE_SCENES[0];
      const slBox = $('div', 'mgm-slider-box');
      const sl = $('input', 'mks-crutch-range');
      sl.type = 'range'; sl.min = '0'; sl.max = '3'; sl.step = '1'; sl.value = String(this.politeLevel);
      sl.oninput = () => { this.politeLevel = Number(sl.value); this.render(); };
      slBox.appendChild(sl);
      const stops = $('div', 'mgm-stops');
      ['① 半语', '② 礼貌体', '③ 正式体', '④ 婉转请求'].forEach((lbl, li) => {
        const b = $('button', 'mks-btn' + (this.politeLevel === li ? ' on' : ''), lbl);
        b.onclick = () => { this.politeLevel = li; this.render(); };
        stops.appendChild(b);
      });
      slBox.appendChild(stops);
      card.appendChild(slBox);

      const lv = (customLevels || sc.levels)[this.politeLevel] || sc.levels[0];
      const res = $('div', 'mgm-polite-res');
      res.appendChild($('div', 'mgm-polite-tag', lv.tag));
      const krRow = $('div', 'mgm-polite-kr-row');
      krRow.appendChild($('span', customLevels ? 'mdl-kr' : 'mgm-print-kr', lv.kr));
      const spk = $('button', 'mks-btn', '🔊 发音');
      spk.onclick = () => this.speak(lv.kr);
      krRow.appendChild(spk);
      res.appendChild(krRow);
      res.appendChild($('div', 'mgm-polite-note', lv.note));
      card.appendChild(res);
    }

    if (topic.rows) {
      const tbl = $('table', 'mgm-table');
      const th = $('tr');
      ['时态', '句尾公式', '例子（가다 / 먹다 / 공부하다）', '用法要点'].forEach(h => th.appendChild($('th', '', h)));
      tbl.appendChild(th);
      topic.rows.forEach(r => {
        const tr = $('tr');
        r.forEach((cell, ci) => {
          const td = $('td', ci === 2 ? 'mgm-print-kr' : '', cell);
          if (ci === 2) { td.style.cursor = 'pointer'; td.title = '点击发音'; td.onclick = () => this.speak(cell.split('/')[0].trim()); }
          tr.appendChild(td);
        });
        tbl.appendChild(tr);
      });
      card.appendChild(tbl);
    }

    if (topic.points) {
      topic.points.forEach(([head, desc]) => {
        const p = $('div', 'mgm-point');
        p.appendChild($('div', 'mgm-point-h', head));
        p.appendChild($('div', 'mgm-point-d', desc));
        card.appendChild(p);
      });
    }
    if (this._grammarFocus) {
      const focusPat = String(this._grammarFocus).toLowerCase();
      setTimeout(() => {
        const rows = [...card.querySelectorAll('.mgm-row, .mgm-item, .mgm-subcard, .mgm-pat-row, .mgm-ex-row')];
        const hit = rows.find(r => (r.textContent || '').toLowerCase().includes(focusPat));
        if (hit) {
          hit.classList.add('mgm-focus-hit');
          hit.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 60);
    }
    wrap.appendChild(card);
  }

  render() {
    const root = this.contentEl;
    const scrollTop = root.scrollTop;
    root.empty();
    root.addClass('mdl-root');
    applyFontVars(root, this.plugin.data);
    const wrap = $('div', 'mdl-wrap');

    const isVocabGroup = ['today', 'library', 'review'].includes(this.tab);
    const activeDock = isVocabGroup ? 'vocab' : this.tab;
    // 顶部等比例 5 个二级子页面 Tab（主页 | 精听 | 语法 | 词库 | 录音）
    const subHost = document.getElementById('kr-top-subtabs');
    if (subHost) {
      subHost.innerHTML = '';
      [
        ['home', '主页'],
        ['study', '精听'],
        ['grammar', '语法'],
        ['vocab', '词库'],
        ['recordings', '录音']
      ].forEach(([id, lb]) => {
        const b = document.createElement('button');
        b.className = 'mdl-pwa-btn' + (activeDock === id ? ' on' : '');
        b.style.cssText = 'text-align:center;justify-content:center;padding:5px 4px;';
        b.textContent = lb;
        b.onclick = () => {
          this.stopAudio();
          if (id === 'vocab') this.tab = isVocabGroup ? this.tab : (this._lastVocabTab || 'today');
          else {
            if (isVocabGroup) this._lastVocabTab = this.tab;
            this.tab = id;
          }
          this.query = '';
          if (this.tab === 'study') this.studyPage = 'day';
          this.render();
        };
        subHost.appendChild(b);
      });
    }

    const titleMap = {
      home: '今日概览',
      study: '精听 · Vitamin',
      grammar: '语法地图',
      today: '词库中心',
      library: '词库中心',
      review: '词库中心',
      recordings: `录音对比 (${(this.plugin.data.recordings || []).length})`
    };

    if (this.tab !== 'home') {
      const top = $('div', 'mdl-topbar-clean');
      top.appendChild($('div', 'mdl-page-title', titleMap[this.tab] || '韩语学习'));

      const utilBox = $('div', 'mdl-top-utils');
      const dictToggle = $('button', 'mdl-util-btn' + (this.showQuickDict ? ' on' : ''), '查词');
      dictToggle.title = '快速查词';
      dictToggle.onclick = () => { this.showQuickDict = !this.showQuickDict; this.render(); };
      const fontToggle = $('button', 'mdl-util-btn' + (this.showFontDrawer ? ' on' : ''), 'Aa');
      fontToggle.title = '手写字体设置';
      fontToggle.onclick = () => { this.showFontDrawer = !this.showFontDrawer; this.render(); };
      utilBox.append(dictToggle, fontToggle);
      top.appendChild(utilBox);
      wrap.appendChild(top);
    }

    if (isVocabGroup) {
      const vSeg = $('div', 'mdl-seg-bar');
      [
        ['today', '今日新记'],
        ['library', `多邻国 (${this.masterUnits.length})`],
        ['review', '复习词库']
      ].forEach(([k, lbl]) => {
        const b = $('button', 'mdl-seg-btn' + (this.tab === k ? ' on' : ''), lbl);
        b.onclick = () => {
          this.stopAudio();
          this.tab = k;
          this.query = '';
          if (k === 'today') {
            this.selectedTodayDate = todayIso();
            const now = new Date();
            this.todayCalYear = now.getFullYear();
            this.todayCalMonth = now.getMonth();
          }
          this.render();
        };
        vSeg.appendChild(b);
      });
      wrap.appendChild(vSeg);
    }

    if (this.showFontDrawer) {
      const fBox = $('div', 'mdl-font-drawer');
      const fontSt = fontSettingsOf(this.plugin.data);
      const mkFontPick = (label, aria, options, value, key) => {
        const lab = $('label', 'mdl-fontpick', label);
        const sel = $('select', 'mdl-select');
        sel.setAttribute('aria-label', aria);
        options.forEach(f => {
          const o = $('option', '', f.label);
          o.value = f.id;
          sel.appendChild(o);
        });
        sel.value = value;
        sel.onchange = () => this.plugin.setFontSetting(key, sel.value);
        lab.appendChild(sel);
        return lab;
      };
      fBox.append(
        mkFontPick('✎ 韩语', '韩语手写字体', KR_FONTS, fontSt.krFont, 'krFont'),
        mkFontPick('中文', '中文手写字体', CN_FONTS, fontSt.cnFont, 'cnFont')
      );
      wrap.appendChild(fBox);
    }

    if (this.showQuickDict) {
      const qBox = $('div', 'mdl-qdict');
      const qInp = $('input', 'mdl-input');
      qInp.placeholder = '输入韩文或中文回车即查（如：결국 / 面包车）…';
      qInp.value = this.quickDictText;
      qInp.oninput = () => { this.quickDictText = qInp.value; };
      const runLookup = () => {
        const w = qInp.value.trim();
        if (!w) return;
        const isZh = /[\u4e00-\u9fff]/.test(w) && !/[\uac00-\ud7af]/.test(w);
        if (!isZh) this.speak(w);
        this.lookupWord(w, '');
      };
      qInp.onkeydown = ev => { if (ev.key === 'Enter' && !ev.isComposing) runLookup(); };
      const goBtn = $('button', 'mdl-btn on', '查词 + 发音');
      goBtn.onclick = runLookup;
      const sideBtn = $('button', 'mdl-btn', '↗ 侧栏拆解');
      sideBtn.title = '打开右侧栏「韩语 · 查词」完整拆解面板';
      sideBtn.onclick = () => {
        const ok = this.app.commands.executeCommandById('mindy-korean-dict:open-korean-dict');
        if (!ok) new Notice('请确认「韩语 · 查词」插件已开启');
      };
      const clsBtn = $('button', 'mdl-btn', '✕');
      clsBtn.onclick = () => { this.showQuickDict = false; this.dictState = null; this.render(); };
      qBox.append(qInp, goBtn, sideBtn, clsBtn);
      wrap.appendChild(qBox);
      if (this.dictState) wrap.appendChild(this.renderDictCard(true));
      setTimeout(() => qInp.focus(), 0);
    }

    if (this.tab === 'home') {
      this.renderHomeDashboard(wrap);
    } else if (this.tab === 'study') {
      if (this.studyPage === 'home') this.renderStudyHome(wrap);
      else this.renderStudyDay(wrap);
    } else if (this.tab === 'grammar') this.renderGrammarMap(wrap);
    else if (this.tab === 'today') this.renderToday(wrap);
    else if (this.tab === 'library') this.renderLibrary(wrap);
    else if (this.tab === 'review') this.renderReview(wrap);
    else this.renderRecordings(wrap);

    // 底部全局三大频道导航（读书 | 韩语 | 文档）
    const inActiveLesson = this.tab === 'study' && this.studyPage === 'day';
    if (!inActiveLesson) {
      const dock = $('div', 'mdl-bottom-dock');
      dock.style.gridTemplateColumns = 'repeat(3, 1fr)';
      const DOCK_SVGS = {
        read: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
        kr: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
        docs: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
      };
      [
        ['read', '读书', '../', false],
        ['kr', '韩语', '', true],
        ['docs', '文档', '../docs/', false],
      ].forEach(([id, lb, href, active]) => {
        const b = $('button', 'mdl-dock-btn' + (active ? ' on' : ''));
        const ic = $('span', 'mdl-dock-ic');
        ic.innerHTML = DOCK_SVGS[id] || '';
        b.append(ic, $('span', 'mdl-dock-lb', lb));
        if (href) b.onclick = () => { this.stopAudio(); location.href = href; };
        dock.appendChild(b);
      });
      root.appendChild(dock);
    }

    if (this.dictState && !this.showQuickDict) {
      root.appendChild(this.renderDictCard(false));
    }

    root.appendChild(wrap);
    root.scrollTop = scrollTop;

    // 绑定选中文字浮窗（兼容 iPad Safari 手指拖选）：支持 批注 / 问AI / 朗读 / 收藏
    const curLesson = this.tab === 'study' && this.studyPage === 'day'
      ? ((this.plugin.data.lessons || []).find(l => l.id === (this.plugin.data.activeDayId || this.studyId)) || (this.plugin.data.lessons || [])[0])
      : null;
    if (this._krSelHandler) document.removeEventListener('selectionchange', this._krSelHandler);
    let selTimer = null;
    this._krSelHandler = () => {
      if (!wrap.isConnected) return;
      clearTimeout(selTimer);
      selTimer = setTimeout(() => this.checkKoreanSelection(wrap, curLesson), 180);
    };
    document.addEventListener('selectionchange', this._krSelHandler);
    wrap.addEventListener('mouseup', () => setTimeout(() => this.checkKoreanSelection(wrap, curLesson), 30));
    wrap.addEventListener('touchend', () => setTimeout(() => this.checkKoreanSelection(wrap, curLesson), 160));
  }

  renderDictCard(inline) {
    const d = this.plugin.data;
    const ds = this.dictState;
    const box = $('div', 'mks-dict-drawer' + (inline ? ' is-inline' : ''));
    const dt = $('div', 'mks-dict-top');
    dt.appendChild($('span', 'mks-dict-word', ds.word));
    const spk = $('button', 'mks-btn', '🔊 发音'); spk.onclick = () => this.speak(ds.word);
    const isStar = !!(d.starredWords || {})[ds.word];
    const isKnown = !!(d.knownWords || {})[ds.word];
    const errW = this.getErrorWeight(ds.word);
    const rawZh = (ds.queryZh || ds.zh || '').trim();
    const isFail = !rawZh || rawZh === '离线或查询失败' || rawZh === '查询中…' || rawZh.startsWith('未查到释义');
    const zhShort = isFail ? '' : rawZh.split('（')[0];
    const starBtn = $('button', 'mks-btn' + (isStar ? ' on' : ''), isStar ? '⭐ 已进复习' : '⭐ 收藏复习');
    starBtn.onclick = () => this.toggleStarWord(ds.word, zhShort);
    const plusBtn = $('button', 'mks-btn' + (errW > 0 ? ' on' : ''), errW > 0 ? `🔁 不会 +1 (现×${errW})` : '🔁 记为易错 (+1)');
    plusBtn.onclick = () => this.bumpErrorWeight(ds.word, zhShort, 1);
    const knownBtn = $('button', 'mks-btn' + (isKnown ? ' on' : ''), errW > 0 ? '✓ 已会 (-1)' : (isKnown ? '✓ 已会(不再抽)' : '✓ 我已会'));
    knownBtn.onclick = () => this.markWordKnown(ds.word);
    const wiktBtn = $('a', 'mks-btn', '📖 维基词典');
    wiktBtn.href = `https://zh.wiktionary.org/wiki/${encodeURIComponent(ds.word)}`;
    wiktBtn.target = '_blank';
    wiktBtn.rel = 'noopener';
    wiktBtn.style.textDecoration = 'none';
    const wikiBtn = $('a', 'mks-btn', '🌐 维基百科');
    wikiBtn.href = `https://ko.wikipedia.org/wiki/${encodeURIComponent(ds.word)}`;
    wikiBtn.target = '_blank';
    wikiBtn.rel = 'noopener';
    wikiBtn.style.textDecoration = 'none';
    dt.append(spk, plusBtn, knownBtn, starBtn, wiktBtn, wikiBtn);
    const cls = $('button', 'mks-btn', '✕'); cls.onclick = () => { this.dictState = null; this.render(); };
    dt.append($('span', 'mks-spacer'), cls);
    box.appendChild(dt);
    if (ds.zh) box.appendChild($('div', '', `${ds.isZhQuery ? '韩文/释义' : '中文'}：${ds.zh}`));
    if (ds.en) box.appendChild($('div', 'mks-hint', `English：${ds.en}`));
    if (ds.matches && ds.matches.length) {
      const mRow = $('div', 'mks-dict-matches');
      mRow.appendChild($('span', 'mks-hint', '词库匹配：'));
      ds.matches.forEach(m => {
        const mb = $('button', 'mks-btn', `${m.kr} ${m.zh ? '· ' + m.zh.slice(0, 14) : ''}`);
        mb.onclick = () => { this.speak(m.kr); this.lookupWord(m.kr, ''); };
        mRow.appendChild(mb);
      });
      box.appendChild(mRow);
    }
    return box;
  }
}


// 批改多色呈现（2026-12-25）：错词红波浪、改对绿高光、括号说明紫笔、序号红笔，其余蓝笔手写打底
function renderFeedback(el, text) {
  const src = String(text || '');
  const re = /([①②③④⑤⑥⑦⑧⑨⑩])|([^\s；;：:，。、（）()→]+)\s*→\s*([^\s；;：:，。、（）()]+)|（[^）]*）|\([^)]*\)/g;
  let last = 0, m;
  const add = (cls, t) => { if (t) el.appendChild($('span', cls, t)); };
  while ((m = re.exec(src))) {
    add('', src.slice(last, m.index));
    if (m[1]) add('mks-fb-num', m[1]);
    else if (m[2] != null) { add('mks-fb-wrong', m[2]); add('mks-fb-arrow', ' → '); add('mks-fb-right', m[3]); }
    else add('mks-fb-note', m[0]);
    last = m.index + m[0].length;
  }
  add('', src.slice(last));
  return el;
}

class MindyDuolingoSettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl('h2', { text: '韩语 · 学习中心' });
    const st = fontSettingsOf(this.plugin.data);
    new Setting(containerEl)
      .setName('韩语手写字体')
      .setDesc('可在学习中心顶栏或此处切换 Nanum Pen / Hi Melody / Gaegu 对比效果，选定后再清理多余字体文件。')
      .addDropdown(dd => {
        KR_FONTS.forEach(f => dd.addOption(f.id, f.label));
        dd.setValue(st.krFont);
        dd.onChange(async v => { await this.plugin.setFontSetting('krFont', v); });
      });
    new Setting(containerEl)
      .setName('中文手写字体')
      .setDesc('Obsidian 只留两款粗：爱的自由诗·粗（默认）/淡人的低饱和·粗；其余中文字体在 Space 选（存奶蛋这边，不进库怕卡）。')
      .addDropdown(dd => {
        CN_FONTS.forEach(f => dd.addOption(f.id, f.label));
        dd.setValue(st.cnFont);
        dd.onChange(async v => { await this.plugin.setFontSetting('cnFont', v); });
      });
  }
}

module.exports = class MindyKoreanCenterPlugin extends Plugin {
  async onload() {
    this.data = Object.assign({
      entries: [],
      wordbank: { '不会': [], '再复习': [], '已会': [] },
      activeDayId: '2026-12-22',
      speed: 0.9,
      blindMode: true,
      dailyVocab: {},
      lessons: [],
      settings: { krFont: 'my-hand', cnFont: 'my-hand' }
    }, await this.loadData() || {});
    this.data.settings = fontSettingsOf(this.data);
    let vocabUpdated = false;
    (this.data.lessons || []).forEach(l => {
      const full = DEFAULT_VOCAB_BY_ID[l.id];
      if (full && (!Array.isArray(l.vocab) || l.vocab.length < 20)) {
        const merged = Array.isArray(l.vocab) ? [...l.vocab] : [];
        for (const w of full) if (!merged.includes(w)) merged.push(w);
        l.vocab = merged;
        vocabUpdated = true;
      }
    });
    if (vocabUpdated) await this.saveData(this.data);
    // 手写字体动态注册（2026-12-25 修：styles.css 里写死的 app://local 路径 Obsidian 不认，
    // 批改/输入全回退印刷体；照读书插件用 adapter.getResourcePath 注册，字体文件在 vault Fonts/）
    try {
      const myBuf = await this.app.vault.adapter.readBinary('Fonts/MindyMyHandwriting.ttf');
      const myFF = new FontFace('MDLHandMy', myBuf, { style: 'normal', weight: '400' });
      await myFF.load();
      document.fonts.add(myFF);
      this.register(() => { try { document.fonts.delete(myFF); } catch (e) {} });
    } catch (e) { console.warn('mindy-duolingo MDLHandMy 二进制加载失败', e); }
    try {
      const krRange = 'U+1100-11FF, U+3130-318F, U+A960-A97F, U+AC00-D7AF, U+D7B0-D7FF';
      const faces = [
        ['MDLHandMy', 'Fonts/MindyMyHandwriting.ttf', '', ''],
        ['MDLHandKR', 'Fonts/NanumPenScript-Regular.ttf', '', krRange],
        ['MDLHandKRHi', 'Fonts/HiMelody-Regular.ttf', '', krRange],
        ['MDLHandKRGaegu', 'Fonts/Gaegu-Bold.ttf', '', krRange],
        ['MDLHandCNZiyouBold', 'Fonts/爱的自由诗手写体-1.ttf', '', ''],
        ['MDLHandCNDanrenBold', 'Fonts/淡人的低饱和手写体-1.ttf', '', ''],
        // 别名同指自由诗粗：主题片段/旧样式引用 MDLHandCN/MDLHandCNZiyou 时也落默认款
        ['MDLHandCN', 'Fonts/爱的自由诗手写体-1.ttf', '', ''],
        ['MDLHandCNZiyou', 'Fonts/爱的自由诗手写体-1.ttf', 'font-weight:700;', ''],
      ];
      const st = document.createElement('style');
      st.id = 'mindy-duolingo-hand-fonts';
      st.textContent = faces.map(([fam, file, extra, range]) => {
        try {
          const u = this.app.vault.adapter.getResourcePath(file);
          return `@font-face{font-family:'${fam}';src:url("${u}") format('truetype');font-display:swap;${extra}${range ? `unicode-range:${range};` : ''}}`;
        } catch (e) { return ''; }
      }).join('');
      // 正常文字宋体：MDLSongti 只管非谚文，韩语印刷落 MindyKoreanFont（排其后）
      st.textContent += "@font-face{font-family:'MDLSongti';src:local('Songti SC'),local('STSong'),local('SimSun'),local('NSimSun'),local('Noto Serif SC'),local('Noto Serif CJK SC');unicode-range:U+0000-10FF,U+2000-2FFF,U+3000-30FF,U+3400-4DBF,U+4E00-9FFF,U+F900-FAFF,U+FE30-FE6F,U+FF00-FFEF;font-display:swap;}";
      document.head.appendChild(st);
      this.register(() => st.remove());
    } catch (e) { console.warn('mindy-duolingo 手写字体加载失败', e); }
    this.addSettingTab(new MindyDuolingoSettingTab(this.app, this));
    this.registerView(VIEW_TYPE, leaf => new KoreanCenterView(leaf, this));
    this.addRibbonIcon('graduation-cap', '韩语学习中心', () => this.activateView());
    this.addCommand({ id: 'open-mindy-duolingo', name: '打开韩语学习中心', callback: () => this.activateView() });
  }
  async setFontSetting(key, value) {
    const st = fontSettingsOf(this.data);
    if (key === 'krFont' && KR_FONTS.some(f => f.id === value)) st.krFont = value;
    else if (key === 'cnFont' && CN_FONTS.some(f => f.id === value)) st.cnFont = value;
    else return;
    this.data.settings = st;
    await this.saveData(this.data);
    this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach(leaf => {
      if (leaf.view && typeof leaf.view.render === 'function') leaf.view.render();
    });
  }
  onunload() { this.app.workspace.detachLeavesOfType(VIEW_TYPE); }
  async activateView() {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) { leaf = this.app.workspace.getLeaf(true); await leaf.setViewState({ type: VIEW_TYPE, active: true }); }
    this.app.workspace.revealLeaf(leaf);
  }
};
