// ==UserScript==
// @name         イカ墨原文
// @namespace    kazu-novel-src
// @author       イカ墨
// @version      1.6.7
// @description  韓国語・中国語・英語の小説の原文を、段落・空行・装飾ごと取り出す（自力翻訳用）
// @match        *://*/*
// @exclude      *://accounts.google.com/*
// @exclude      *://*.google.com/*
// @exclude      *://console.anthropic.com/*
// @exclude      *://aistudio.google.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';
  // 同じドメインのiframeの中では動かさない（外側のページがiframeの中まで見る）
  if (window.top !== window.self) { try { if (window.top.document) return; } catch { /* 別ドメイン：このフレームで動く */ } }

  const HOSTS = '#kztl-host, #kzsrc-host'; // イカ墨翻訳と自分のボタン
  const MENU = typeof GM_registerMenuCommand === 'function' ? GM_registerMenuCommand : () => {};

  // ---------- 設定 ----------
  const DEF = { lang: 'auto', autoCopy: true, sceneMark: false };
  const cfg = () => Object.assign({}, DEF, GM_getValue('cfg', {}));
  const setCfg = o => GM_setValue('cfg', Object.assign(cfg(), o));

  // ---------- 原文の言語 ----------
  const KO = /[\uAC00-\uD7A3]/g, HAN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g, KANA = /[\u3041-\u30FF]/g, LAT = /[A-Za-z]/g;
  const cnt = (s, re) => ((s || '').match(re) || []).length;
  const countAs = (lang, s) => {
    s = String(s || '');
    if (lang === 'zh') return Math.max(0, cnt(s, HAN) - cnt(s, KANA) * 3);
    if (lang === 'en') return Math.max(0, cnt(s, LAT) - (cnt(s, KANA) + cnt(s, HAN)) * 5);
    return cnt(s, KO);
  };
  const LANGS = { ko: '韓国語', zh: '中国語', en: '英語' };
  const LANG_OPT = { auto: '自動', ko: '韓国語', zh: '中国語', en: '英語' };
  const isJa = t => cnt(t, KANA) >= 2; // イカ墨翻訳で訳文に差し替わった行（原文にかなは無い）

  function textsOf(root) {
    const out = [];
    try {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n, i = 0; (n = w.nextNode()) && i < 20000; i++) {
        const p = n.parentElement;
        if (p && (p.closest(HOSTS) || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName))) continue;
        if (n.nodeValue.trim()) out.push(n.nodeValue);
      }
    } catch { /* 読めない */ }
    return out;
  }
  function detectLang(texts, small) {
    const sc = { ko: 0, zh: 0, en: 0 };
    for (const t of texts) { sc.ko += cnt(t, KO); sc.zh += countAs('zh', t); sc.en += countAs('en', t) / 4; }
    const min = small ? { ko: 2, zh: 4, en: 3 } : { ko: 20, zh: 50, en: 75 };
    const best = Object.keys(sc).filter(x => sc[x] >= min[x]).sort((x, y) => sc[y] - sc[x])[0];
    return { lang: best || 'ko', sure: !!best };
  }
  const langSticky = new Map();
  let langCache = { at: 0, id: '', lang: 'ko' };
  function curLang() {
    const now = Date.now(), id = pageId();
    if (now - langCache.at < 2500 && langCache.id === id) return langCache.lang;
    const set = cfg().lang;
    let lang = set;
    if (set === 'auto') {
      if (langSticky.has(id)) lang = langSticky.get(id);
      else if (/ridibooks|kakao\.com/.test(location.host)) lang = 'ko';
      else if (/(^|\.)jjwxc\.(net|com)$/.test(location.host)) lang = 'zh';
      else {
        const mb = document.querySelector('[data-kztl-body]');
        const r = detectLang(mb ? textsOf(mb) : deepRoots().flatMap(textsOf), !!mb);
        lang = r.lang;
        if (r.sure) langSticky.set(id, lang);
      }
    }
    langCache = { at: now, id, lang: LANGS[lang] ? lang : 'ko' };
    return langCache.lang;
  }
  const resetLang = () => { langCache.at = 0; langSticky.clear(); };
  const ko = s => countAs(curLang(), s);

  // ---------- ページ・作品・話 ----------
  const mark = () => document.documentElement.dataset;
  const pageId = () => location.host + location.pathname + (mark().kztlEp ? '#' + mark().kztlEp : '');
  const pageTitle = () => {
    const d = mark();
    return (d.kztlWork ? [d.kztlTitle, d.kztlEpTitle].filter(Boolean).join(' ') || document.title : document.title).replace(/\s+/g, ' ').trim();
  };
  const workName = () => (mark().kztlWork ? mark().kztlTitle || mark().kztlWork : document.title)
    .replace(/\s*[|｜\-–:]\s*(카카오페이지|카카오 페이지|리디북스|리디|RIDI|RIDIBOOKS|네이버 ?시리즈|NAVER|문피아|MUNPIA|노벨피아|NOVELPIA|조아라|JOARA|포스타입|POSTYPE|블라이스|BLICE|원스토리|ONESTORE|밀리의 ?서재|북큐브|미스터블루|봄툰|레진|교보문고|예스24|알라딘)[^|｜]*$/i, '')
    .replace(/\d+\s*(화|話|권|편|회|부)?/g, '#').replace(/\s+/g, ' ').trim();
  function workKey() {
    if (mark().kztlWork) return 'ikasumi:' + mark().kztlWork;
    const m = location.pathname.match(/\/content\/(\d+)/);
    if (/kakao/.test(location.host) && m) return 'kakao:' + m[1];
    return location.host + ':' + workName();
  }
  const epNum = t => { const m = String(t || '').match(/(\d+)\s*(?:화|話|회|回|章)/) || String(t || '').match(/(\d+)(?!.*\d)/); return m ? +m[1] : null; };

  // ---------- 本文を探す（イカ墨翻訳と同じ） ----------
  let rootsCache = { at: 0, roots: [] };
  function deepRoots() {
    const now = Date.now();
    if (now - rootsCache.at < 1500 && rootsCache.roots.every(r => r.isConnected !== false)) return rootsCache.roots;
    const roots = [];
    const scan = (node, depth) => {
      for (const el of node.querySelectorAll('*')) {
        if (el.matches && el.matches(HOSTS)) continue;
        if (el.shadowRoot) { roots.push(el.shadowRoot); scan(el.shadowRoot, depth); }
        if (el.tagName === 'IFRAME' && depth < 2) {
          try { const d = el.contentDocument; if (d && d.body) { roots.push(d.body); scan(d, depth + 1); } } catch { /* 別ドメイン */ }
        }
      }
    };
    if (document.body) { roots.push(document.body); scan(document, 0); }
    rootsCache = { at: now, roots };
    return roots;
  }
  const koNodes = root => (root ? textsOf(root).reduce((a, t) => a + ko(t), 0) : 0);
  const koDeep = () => {
    const quick = ko(document.body?.textContent);
    if (quick > 300) return quick;
    return deepRoots().reduce((sum, r) => sum + ko(r.textContent), 0);
  };
  function narrow(root, total) {
    const isFrag = root.nodeType === 11;
    let best = isFrag ? null : root, bestLen = isFrag ? Infinity : (root.innerText || root.textContent || '').length;
    for (const el of root.querySelectorAll('div,section,article,main')) {
      if (el.matches(HOSTS) || ko(el.textContent) < total * 0.85) continue;
      const t = el.innerText || el.textContent;
      if (t && t.length <= bestLen && ko(t) >= total * 0.85) { best = el; bestLen = t.length; }
    }
    return best || root;
  }
  const NON_BODY = /comment|reply|review|recommend|related|banner|footer|header|(^|[\s_-])nav|gnb|lnb|toolbar|sidebar|share|ranking|popular|advert|(^|[\s_-])ad([\s_-]|$)|episode[-_]?list|series[-_]?list|other[-_]?(book|work)|댓글|추천|리뷰/i;
  const BODY_OK = /paragraph_?comment_?content|noveltext|novelbody|userstuff|chapter[-_]?(content|text|body)|read[-_]?content/i;
  function inNonBody(el, stopAt) {
    for (let e = el; e && e.nodeType === 1 && e !== stopAt; e = e.parentElement) {
      if (/^(A|BUTTON|NAV|HEADER|FOOTER|ASIDE|FORM|TEXTAREA|INPUT|SELECT)$/.test(e.tagName)) return true;
      const role = e.getAttribute('role');
      if (role && /navigation|button|banner|complementary|contentinfo|dialog|form|search/.test(role)) return true;
      const idc = (e.id || '') + ' ' + (typeof e.className === 'string' ? e.className : '');
      if (idc.trim() && NON_BODY.test(idc) && !BODY_OK.test(idc)) return true;
    }
    return false;
  }
  const UI_WORDS = /^(다음|이전|다음화|이전화|다음 화|이전 화|목록|댓글|홈|설정|보기 ?설정|자동 ?스크롤|자동|스크롤|관심 ?작품 ?목록|구매|대여|닫기|확인|취소|공유|메뉴|더보기|이어보기|첫화 ?보기|아래 ?화살표|위 ?화살표)$/;
  const isUiWord = t => UI_WORDS.test(String(t || '').replace(/\s+/g, ' ').trim());
  function collectParas(root) {
    const set = new Set();
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      if (!ko(n.nodeValue)) continue;
      const b = n.parentElement && n.parentElement.closest('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,td,dd');
      if (b && root.contains(b) && !b.closest(HOSTS)) set.add(b);
    }
    const list = [...set];
    return list.filter(el => !list.some(o => o !== el && el.contains(o)));
  }
  function bestContainer(root) {
    const paras = collectParas(root).filter(p => !inNonBody(p, root) && !isUiWord(p.textContent));
    if (!paras.length) return null;
    const score = new Map();
    for (const p of paras) {
      const k = ko(p.textContent) + (p.textContent.length > 20 ? 20 : 0);
      let e = p.parentElement, lvl = 0;
      while (e && lvl < 4 && (root.nodeType === 11 ? root.contains(e) : (e === root || root.contains(e)))) {
        score.set(e, (score.get(e) || 0) + k * [1, 0.8, 0.6, 0.4][lvl]);
        e = e.parentElement; lvl++;
      }
    }
    let best = null, bs = 0;
    for (const [e, v] of score) if (v > bs) { bs = v; best = e; }
    return best;
  }
  const SITE_BODY = [
    [/(^|\.)jjwxc\.(net|com)$/, 'div.noveltext, #novelbody, .noveltext, #content'],
    [/(^|\.)(archiveofourown\.org|ao3\.org)$/, '#workskin, #chapters'],
  ];
  const siteBody = () => { for (const [re, sel] of SITE_BODY) if (re.test(location.host)) { const el = document.querySelector(sel); if (el) return el; } return null; };
  const markedBody = () => { const el = document.querySelector('[data-kztl-body]'); return el && koNodes(el) > 0 ? el : null; };
  function findBodies() {
    const mb = markedBody();
    if (mb) return mark().kztlEp ? [mb] : [];
    const sb = siteBody();
    if (sb && ko(sb.textContent) > 0) return [sb];
    const saved = GM_getValue('sel:' + location.host);
    if (saved) { const el = document.querySelector(saved); if (el && ko(el.innerText || el.textContent) > 100) return [el]; }
    const roots = deepRoots().map(r => [r, ko(r.textContent)]).filter(([, k]) => k > 0);
    const total = roots.reduce((a, [, k]) => a + k, 0);
    if (total < 30) return [];
    const [top, topK] = roots.slice().sort((a, b) => b[1] - a[1])[0];
    if (topK >= total * 0.8 && topK >= 300) {
      if (!/kakao/.test(location.host)) { const b = bestContainer(top); if (b) return [b]; }
      return [narrow(top, topK)];
    }
    return roots.filter(([r, k]) => k >= 2 && !(r === document.body && k < total * 0.2)).map(([r, k]) => narrow(r, k));
  }

  // <br>だけで区切られた本文を1行ずつの段落に（見た目は同じ）
  const BLOCK_TAG = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|TABLE|SECTION|ARTICLE|HR|PRE|FIGURE|DL|DD|DT|FORM|CENTER)$/;
  function splitBr(root) {
    // 改行文字で行を分けている作り（white-space: pre など）は、先に<br>に直す
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (el.closest(HOSTS) || !/^pre|break-spaces/.test(getComputedStyle(el).whiteSpace)) continue;
      for (const n of [...el.childNodes]) {
        if (n.nodeType !== 3 || !n.nodeValue.includes('\n') || !ko(n.nodeValue)) continue;
        const frag = el.ownerDocument.createDocumentFragment();
        n.nodeValue.split('\n').forEach((line, i) => { if (i) frag.appendChild(el.ownerDocument.createElement('br')); if (line) frag.appendChild(el.ownerDocument.createTextNode(line)); });
        el.replaceChild(frag, n);
      }
    }
    const isInline = n => n.nodeType === 3 || (n.nodeType === 1 && !BLOCK_TAG.test(n.tagName) && n.tagName !== 'BR');
    const targets = [root, ...root.querySelectorAll('*')].filter(el => el.nodeType === 1 && !el.closest(HOSTS) &&
      [...el.childNodes].filter(n => n.nodeName === 'BR').length >= 2 &&
      [...el.childNodes].some(n => isInline(n) && ko(n.textContent) > 0));
    for (const el of targets) {
      let run = [];
      const flush = br => {
        if (run.some(n => (n.textContent || '').trim())) {
          const d = el.ownerDocument.createElement('div');
          d.className = 'kzsrc-line';
          el.insertBefore(d, run[0]);
          run.forEach(n => d.appendChild(n));
          if (br) br.remove();
        }
        run = [];
      };
      for (const n of [...el.childNodes]) {
        if (n.nodeName === 'BR') flush(n);
        else if (!isInline(n)) flush(null);
        else run.push(n);
      }
      flush(null);
    }
  }
  function prepBodies(roots) {
    const jj = /(^|\.)jjwxc\.(net|com)$/.test(location.host);
    if (curLang() !== 'ko' || jj) roots.forEach(r => { if (r.nodeType === 1) splitBr(r); });
    if (!jj) return;
    for (const root of roots) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode());) {
        const v = n.nodeValue.replace(/\u200c/g, '').replace(/@?无限好文，?尽在晋江文学城/g, '');
        if (v !== n.nodeValue) n.nodeValue = v;
      }
    }
  }

  // ---------- 見える文字か ----------
  const solid = v => String(v).replace(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*(0?\.\d+|1)\)/g, (m, r, g, b, a) => (+a > 0 ? `rgb(${r}, ${g}, ${b})` : m));
  function pageBackground(el) {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement || (e.getRootNode() && e.getRootNode().host)) {
      const bg = getComputedStyle(e).backgroundColor;
      if (bg && bg !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(bg)) return bg;
    }
    return '#ffffff';
  }
  function colorDist(a, b) {
    const p = v => { const h = String(v).match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i); if (h) { const x = h[1].length === 3 ? h[1].split('').map(c => c + c) : h[1].match(/../g); return x.map(c => parseInt(c, 16)); } return (String(v).match(/[\d.]+/g) || []).map(Number); };
    const x = p(a), y = p(b);
    if (x.length < 3 || y.length < 3) return 999;
    return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]);
  }
  function isReadable(el, strict) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (cs.fontSize && parseFloat(cs.fontSize) < 5) return false;
    const a = (String(cs.color).match(/rgba\([^)]*,\s*([\d.]+)\)/) || [])[1];
    if (a != null && +a < 0.1) return false;
    if (cs.color && colorDist(solid(cs.color), pageBackground(el)) < 12) return false;
    if (!strict) return true;
    const r = el.getBoundingClientRect(), vw = el.ownerDocument.defaultView || window;
    if (r.width && (r.right < -5 || r.left > vw.innerWidth + 5)) return false;
    let op = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement || (e.getRootNode() && e.getRootNode().host)) { const o = getComputedStyle(e).opacity; if (o !== '') op *= +o; }
    return op >= 0.05;
  }
  function isOnScreen(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const cs = getComputedStyle(el);
    return !/rect\(0|inset\(50%/.test(cs.clip + ' ' + cs.clipPath);
  }
  function isUiText(el) {
    if (el.closest('button,a,nav,header,footer,[role="button"],[role="navigation"],[role="dialog"]')) return true;
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (isUiWord(txt)) return true;
    if (txt.length <= 10) for (let e = el, k = 0; e && e.nodeType === 1 && k < 4; e = e.parentElement, k++) if (getComputedStyle(e).cursor === 'pointer') return true;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement || (e.getRootNode() && e.getRootNode().host)) {
      const pos = getComputedStyle(e).position;
      if ((pos === 'fixed' || pos === 'sticky') && e.getBoundingClientRect().height < 150) return true;
    }
    return false;
  }

  // ---------- 段落の文字・装飾 ----------
  const escHtml = t => String(t).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  function plainOf(el) {
    const walk = node => {
      let out = '';
      for (const ch of node.childNodes) {
        if (ch.nodeType === 3) { out += ch.nodeValue; continue; }
        if (ch.nodeType !== 1) continue;
        const tag = ch.tagName;
        if (tag === 'BR') { out += '\n'; continue; }
        if (/^(SCRIPT|STYLE|NOSCRIPT|RT|RP)$/.test(tag)) continue;
        const cs = getComputedStyle(ch);
        if (cs.display === 'none' || cs.visibility === 'hidden' || !isReadable(ch) || (cs.opacity !== '' && +cs.opacity === 0)) continue;
        if (tag === 'IMG') { out += ch.alt || (ch.getBoundingClientRect().height > 64 ? '' : '■'); continue; }
        const inner = walk(ch);
        out += cs.display && !cs.display.startsWith('inline') && cs.display !== 'contents' ? '\n' + inner + '\n' : inner;
      }
      return out;
    };
    return walk(el).replace(/[ \t\u00a0\u3000]*\n[ \t\u00a0\u3000]*/g, '\n').replace(/[ \t\u00a0]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  }
  const INLINE_KEYS = [['fontWeight', 'font-weight'], ['fontStyle', 'font-style'], ['color', 'color'], ['backgroundColor', 'background-color'],
    ['textDecorationLine', 'text-decoration-line'], ['fontSize', 'font-size'], ['verticalAlign', 'vertical-align']];
  // 文の中の小さな画像（絵文字・アイコン）は画像のまま。大きい画像は代替テキスト
  function inlineImgHtml(img) {
    const r = img.getBoundingClientRect(), src = img.currentSrc || img.src || '';
    if (!/^https?:/i.test(src) || (r.height && r.height > 64)) return img.alt ? escHtml(img.alt) : '■';
    return `<img src="${escHtml(src)}" alt="${escHtml(img.alt || '')}" style="height:1.2em;width:auto;vertical-align:-0.2em">`;
  }
  // 挿絵（本文の幅くらいの大きな絵）か
  const isIllust = img => {
    if (img.tagName !== 'IMG' || img.closest('a') || !img.naturalWidth) return false;
    const r = img.getBoundingClientRect();
    return r.width >= Math.min(300, innerWidth * 0.6) && r.height >= 100;
  };
  const IL_TEXT = '【挿絵】', IL_NOTE = '【挿絵あり】';
  function inlineHtml(el) {
    const walk = (node, base) => {
      let out = '';
      for (const ch of node.childNodes) {
        if (ch.nodeType === 3) { out += escHtml(ch.nodeValue); continue; }
        if (ch.nodeType !== 1) continue;
        const tag = ch.tagName;
        if (tag === 'BR') { out += '<br>'; continue; }
        if (/^(SCRIPT|STYLE|RT|RP)$/.test(tag)) continue;
        const cs = getComputedStyle(ch);
        if (cs.display === 'none' || cs.visibility === 'hidden' || !isReadable(ch) || (cs.opacity !== '' && +cs.opacity === 0)) continue;
        if (tag === 'IMG') { out += inlineImgHtml(ch); continue; }
        const diff = INLINE_KEYS.filter(([k]) => solid(cs[k]) !== solid(base[k])).map(([k, c]) => `${c}:${solid(cs[k])}`);
        const inner = walk(ch, cs);
        if (!inner.trim()) {
          // 中身のない装飾（伏せ字の黒塗りの箱など）は、大きさごと残す
          if (cs.backgroundColor && !/rgba\([^)]*,\s*0\)$|transparent/.test(cs.backgroundColor)) {
            out += `<span style="display:inline-block;width:${cs.width};height:${cs.height};background-color:${solid(cs.backgroundColor)};vertical-align:${cs.verticalAlign}"></span>`;
          }
          continue;
        }
        out += diff.length ? `<span style="${diff.join(';')}">${inner}</span>` : inner;
      }
      return out;
    };
    return walk(el, getComputedStyle(el)).replace(/[ \t\n]+/g, ' ').trim();
  }
  // ---------- 囲み（段落の背景・枠）：イカ墨翻訳と同じ見分け方 ----------
  const bxRgba = v => { const m = String(v || '').match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/); if (!m) return null; const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]; return [+m[1], +m[2], +m[3], a]; };
  const bxHex = c => '#' + c.slice(0, 3).map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const bxUp = e => e.parentElement || (e.getRootNode && e.getRootNode().host) || null;
  function bxBehind(el) {
    for (let p = bxUp(el); p && p.nodeType === 1; p = bxUp(p)) { const c = bxRgba(getComputedStyle(p).backgroundColor); if (c && c[3] > 0.05) return c; }
    return [255, 255, 255, 1];
  }
  function boxOf(e, all) {
    try {
      let el = e;
      for (let i = 0; i < 10 && el && el.nodeType === 1 && el !== document.body && el !== document.documentElement; i++, el = bxUp(el)) {
        const cs = getComputedStyle(el);
        const side = d => { const w = parseFloat(cs['border' + d + 'Width']) || 0, c = bxRgba(cs['border' + d + 'Color']); return w >= 0.4 && cs['border' + d + 'Style'] !== 'none' && cs['border' + d + 'Style'] !== 'hidden' && c && c[3] > 0.2 ? c : null; };
        const sides = ['Top', 'Right', 'Bottom', 'Left'].map(side);
        const border = sides.every(Boolean) ? sides[0] : null;
        const bg = bxRgba(cs.backgroundColor);
        let fill = null;
        if (bg && bg[3] > 0.05) {
          const under = bxBehind(el);
          fill = bg.slice(0, 3).map((v, k) => v * bg[3] + under[k] * (1 - bg[3]));
          if (fill.every((v, k) => Math.abs(v - under[k]) < 10)) fill = null;
        }
        // 背景がグラデーション（上だけ黒・下は水色など）：最後の色を背景、最初の色の帯を上の線とみなす
        let gradTop = null;
        if (/^linear-gradient\(/.test(cs.backgroundImage || '') && !/to (left|right|top)|(90|270|0)deg/.test(cs.backgroundImage)) {
          const stops = [...cs.backgroundImage.matchAll(/(rgba?\([^)]*\))\s*([\d.]+)?(px|%)?/g)].map(m => ({ c: bxRgba(m[1]), pos: m[2] != null ? +m[2] : null, u: m[3] || '' }));
          if (stops.length >= 2 && stops.every(x => x.c)) {
            const last = stops[stops.length - 1].c, first = stops[0].c;
            if (!fill && last[3] > 0.5) { const under = bxBehind(el); fill = last.slice(0, 3); if (fill.every((v, k) => Math.abs(v - under[k]) < 10)) fill = null; }
            const diff = (a, b) => a.slice(0, 3).some((v, k) => Math.abs(v - b[k]) > 10);
            const ch = stops.find(x => diff(x.c, first));
            if (ch && ch.pos != null && first[3] > 0.5 && diff(first, last)) gradTop = { h: ch.u === '%' ? null : ch.pos, pct: ch.u === '%' ? ch.pos : null, c: bxHex(first) };
          }
        }
        if (!fill && !border) continue;
        if (i >= 6 && !border) return null; // 遠い入れ物は、四辺の線があるときだけ
        let n = 0;
        for (const x of all) if (x && el.contains(x)) n++;
        const rc = el.getBoundingClientRect();
        if (n > 12 || (n >= 4 && n === all.length && (rc.width >= innerWidth * 0.9 || rc.height >= innerHeight * 0.8))) return null;
        // 四辺に線がある枠は、縦に長くても枠（画面の横幅いっぱいのものだけ除く）
        if (border ? rc.height > innerHeight * 3 || (rc.height > innerHeight * 0.8 && rc.width > innerWidth * 0.98) : rc.height > innerHeight * 1.6 || (rc.height > innerHeight * 0.8 && rc.width > innerWidth * 0.9)) return null;
        const extra = {};
        try {
          const ecs = getComputedStyle(e), tc = bxRgba(ecs.color), fs = parseFloat(ecs.fontSize) || 16;
          if (tc) extra.t = bxHex(tc); // 枠の中の文字の色
          const er = e.getBoundingClientRect(), em = v => Math.max(0, Math.min(6, Math.round(v / fs * 10) / 10));
          if (er.height > 0 && rc.height > 0) { extra.pt = em(er.top - rc.top); extra.pb = em(rc.bottom - er.bottom); extra.px = em(er.left - rc.left); }
          const emb = v => Math.max(0, Math.min(3, Math.round(v / fs * 100) / 100));
          const sw = ['Top', 'Right', 'Bottom', 'Left'].map(d => {
            const w = parseFloat(cs['border' + d + 'Width']) || 0, st = cs['border' + d + 'Style'], c = bxRgba(cs['border' + d + 'Color']);
            return w >= 0.4 && st !== 'none' && st !== 'hidden' && c && c[3] > 0.2 ? [emb(w), bxHex(c)] : null;
          });
          // 枠の上下にくっついた、文字のない色の帯（黒い棒など）も線として拾う
          const barOf = (n, top, inside) => {
            if (!n || n.nodeType !== 1 || (n.textContent || '').trim()) return null;
            const c = bxRgba(getComputedStyle(n).backgroundColor);
            if (!c || c[3] < 0.5 || (fill && c.slice(0, 3).every((v, k) => Math.abs(v - fill[k]) < 10))) return null;
            const r = n.getBoundingClientRect();
            if (r.height < 1 || r.height > rc.height * 0.6 || r.width < rc.width * 0.9) return null;
            const gap = top ? Math.abs((inside ? r.top : r.bottom) - rc.top) : Math.abs((inside ? r.bottom : r.top) - rc.bottom);
            return gap < 3 ? [r.height, bxHex(c)] : null;
          };
          const kids = [...el.children];
          let tIn = barOf(kids[0], true, true), bIn = barOf(kids[kids.length - 1], false, true);
          let tOut = tIn ? null : barOf(el.previousElementSibling, true, false), bOut = bIn ? null : barOf(el.nextElementSibling, false, false);
          const isBar = c => c && c[3] > 0.5 && !(fill && c.slice(0, 3).every((v, k) => Math.abs(v - fill[k]) < 10));
          for (const ps of ['::before', '::after']) {
            const pc = getComputedStyle(el, ps);
            if (!pc || !pc.content || pc.content === 'none' || pc.display === 'none') continue;
            const c = bxRgba(pc.backgroundColor), h = parseFloat(pc.height) || 0;
            if (!isBar(c) || h < 1 || h > rc.height * 0.6) continue;
            const atBottom = ps === '::after' ? pc.top === 'auto' || pc.position === 'static' : (pc.top === 'auto' && pc.bottom !== 'auto');
            if (atBottom) { if (!bIn) bIn = [h, bxHex(c)]; } else if (!tIn) tIn = [h, bxHex(c)];
          }
          if (!tIn && !tOut && gradTop) { const h = gradTop.h != null ? gradTop.h : rc.height * gradTop.pct / 100; if (h >= 1 && h <= rc.height * 0.6) tIn = [h, gradTop.c]; }
          if (tIn || tOut) sw[0] = [emb((tIn || tOut)[0]), (tIn || tOut)[1]];
          if (bIn || bOut) sw[2] = [emb((bIn || bOut)[0]), (bIn || bOut)[1]];
          if (tOut && extra.pt != null) extra.pt = Math.min(6, Math.round((extra.pt + tOut[0] / fs) * 10) / 10);
          if (bOut && extra.pb != null) extra.pb = Math.min(6, Math.round((extra.pb + bOut[0] / fs) * 10) / 10);
          if (sw.some(Boolean)) extra.b = sw;
          extra.r = emb(parseFloat(cs.borderTopLeftRadius) || 0);
          let col = 0;
          for (const x of all) if (x && x.nodeType === 1 && !el.contains(x)) { const xw = x.getBoundingClientRect().width; if (xw > col) col = xw; }
          if (!col) for (let up = bxUp(el), k = 0; up && up.nodeType === 1 && k < 5; up = bxUp(up), k++) {
            const ucs = getComputedStyle(up), pw = up.clientWidth - (parseFloat(ucs.paddingLeft) || 0) - (parseFloat(ucs.paddingRight) || 0);
            if (pw > rc.width * 1.05) { col = pw; break; }
          }
          if (col > rc.width * 1.03) { const w = Math.round(rc.width / col * 20) / 20; if (w < 0.97) extra.w = Math.max(0.3, w); }
        } catch { /* 余白なし */ }
        if (fill) return Object.assign({ s: 'bg', c: bxHex(fill) }, extra);
        return Object.assign({ s: (parseFloat(cs.borderTopLeftRadius) || 0) >= 8 ? 'round' : 'line', c: bxHex(border) }, extra);
      }
    } catch { /* 囲みなし */ }
    return null;
  }
  const bxKey = b => (b ? b.s + '|' + b.c : '');
  function boxCss(b) {
    if (!b) return '';
    const s = [];
    if (b.s === 'bg') s.push('background:' + b.c);
    if (b.b) ['top', 'right', 'bottom', 'left'].forEach((d, i) => { const x = b.b[i]; if (x) s.push(`border-${d}:${x[0]}em solid ${x[1]}`); });
    else if (b.s !== 'bg') s.push('border:2px solid ' + b.c);
    s.push('border-radius:' + (b.r != null ? b.r + 'em' : b.s === 'round' ? '14px' : '0'));
    s.push(`padding:${b.pt ?? 0.4}em ${b.px ?? 1}em ${b.pb ?? 0.4}em`);
    s.push(b.w ? `width:${Math.round(b.w * 100)}%;margin:.4em auto 1em` : 'margin:.4em 0 1em');
    s.push('box-sizing:border-box');
    return s.join(';');
  }

  // 1行の見た目（大きさ・太さ・字体・行間・色・線・配置・字下げ・囲み）
  function lineLay(el, blanks, text, all) {
    if (el.tagName === 'IMG') return { blanks, at: Date.now(), al: 'center', img: el.currentSrc || el.src || '' };
    const cs = getComputedStyle(el);
    const al = cs.textAlign === 'start' || cs.textAlign === 'justify' ? 'left' : cs.textAlign === 'end' ? 'right' : cs.textAlign;
    const lay = {
      blanks, at: Date.now(), fs: cs.fontSize, fw: cs.fontWeight, fst: cs.fontStyle, ff: cs.fontFamily.replace(/"/g, "'"),
      lh: cs.lineHeight, ls: cs.letterSpacing, col: solid(cs.color), td: cs.textDecorationLine, tdc: solid(cs.textDecorationColor),
      tds: cs.textDecorationStyle, al, ti: cs.textIndent,
    };
    const bx = all ? boxOf(el, all) : null;
    if (bx) lay.bx = bx;
    try { const h = inlineHtml(el); if (h && h !== escHtml(text).replace(/\n/g, '<br>')) lay.h = h; } catch { /* 装飾なし */ }
    return lay;
  }
  // 前の版（1.0.0）で記録した見た目も読めるように
  const normLay = l => (!l || typeof l.fs !== 'number' ? l || {} : Object.assign({}, l, { fs: l.fs + 'px', col: l.c, al: l.a || 'left', fw: l.fw ? '700' : '400', fst: l.it ? 'italic' : 'normal' }));
  const layStyle = l => [
    l.fs && `font-size:${l.fs}`, l.fw && `font-weight:${l.fw}`, l.fst && `font-style:${l.fst}`, l.ff && `font-family:${l.ff}`, l.col && `color:${l.col}`,
    l.lh && l.lh !== 'normal' ? `line-height:${l.lh}` : '', l.ls && l.ls !== 'normal' ? `letter-spacing:${l.ls}` : '',
    l.td && l.td !== 'none' ? `text-decoration-line:${l.td};text-decoration-color:${l.tdc};text-decoration-style:${l.tds}` : '',
    l.al && l.al !== 'left' ? `text-align:${l.al}` : '', l.ti && parseFloat(l.ti) ? `text-indent:${l.ti}` : '',
  ].filter(Boolean).join(';');
  // 段落の間の空き具合から、各行の前の空行の数を出す
  function gapBlanks(els, fallback) {
    const rects = els.map(e => e.getBoundingClientRect());
    const gaps = rects.map((r, k) => { if (!k) return null; const a = rects[k - 1]; return a.height > 0 && r.height > 0 && r.top >= a.bottom - 2 ? r.top - a.bottom : null; });
    const valid = gaps.filter(g => g != null).sort((x, y) => x - y);
    const useRects = valid.length >= Math.max(1, gaps.length * 0.6);
    if (!useRects) return els.map((_, k) => (fallback ? fallback[k] : 0));
    let g0 = valid[Math.floor(valid.length / 4)]; // ふつうの段落間の空き（空行のある所より小さい側）
    const hs = rects.map(r => r.height).filter(h => h > 0);
    const cs = els.length ? getComputedStyle(els[0]) : null;
    const lh = (hs.length ? Math.min(...hs) : 0) || (cs && parseFloat(cs.lineHeight)) || (cs && (parseFloat(cs.fontSize) || 16) * 1.6) || 24;
    // 空行がとても多い話（ほぼ毎段落のあいだに空行）では、上の値が空行の空きになってしまうので、いちばん小さい空きを使う（イカ墨翻訳と同じ）
    if (g0 - valid[0] >= lh * 0.6) g0 = valid[0];
    const pitch = Math.max(8, lh + Math.max(0, g0));
    // 空の段落（空行）があれば、その数より少なくしない（イカ墨翻訳と同じ）
    return gaps.map((g, k) => {
      const fb = fallback ? fallback[k] || 0 : 0;
      if (k === 0) return 0;
      if (g == null) return fb;
      return Math.min(10, Math.max(fb, Math.round((g - g0) / pitch)));
    });
  }

  // ---------- 本文全体を、ページの並びどおりに行へ ----------
  function layoutRoot(root, paras) {
    const set = new Set(paras);
    const isBlock = e => { const d = getComputedStyle(e).display; return d !== 'none' && d !== 'contents' && !d.startsWith('inline'); };
    const insidePara = e => { for (let p = e.parentElement; p; p = p.parentElement) if (set.has(p)) return true; return false; };
    const kakao = /kakao/.test(location.host);
    const all = root.nodeType === 1 ? [root, ...root.querySelectorAll('*')] : [...root.querySelectorAll('*')];
    const items = [];
    for (const e of all) {
      if (e.closest(HOSTS)) continue;
      if (set.has(e)) { const t = plainOf(e); if (t && !isJa(t)) items.push({ el: e, text: t }); continue; }
      if (e.tagName === 'IMG') { if (isIllust(e) && !insidePara(e) && (kakao || !inNonBody(e, root))) items.push({ el: e, text: IL_TEXT }); continue; }
      if (!isBlock(e) || insidePara(e) || (!kakao && inNonBody(e, root))) continue;
      if ([...e.children].some(ch => isBlock(ch))) continue;
      const t = (e.innerText || e.textContent || '').replace(/\u00a0/g, ' ').trim();
      if (t) { if (isJa(t) || isUiWord(t) || !isReadable(e, true)) continue; items.push({ el: e, text: t }); }
      else items.push({ empty: true });
    }
    const lines = [], fb = [];
    let empty = 0;
    for (const x of items) { if (x.empty) { empty++; continue; } lines.push(x); fb.push(lines.length > 1 ? empty : 0); empty = 0; }
    const bl = gapBlanks(lines.map(x => x.el), fb);
    return lines.map((x, k) => ({ el: x.el, text: x.text, blanks: bl[k] }));
  }

  // ---------- 場面の記録（カカオなど、表示中の数行だけが文字になる作り向け） ----------
  function overlapCount(a, b) {
    const m = new Map();
    b.forEach(x => m.set(x, (m.get(x) || 0) + 1));
    let c = 0;
    for (const x of a) { const n = m.get(x); if (n) { c++; m.set(x, n - 1); } }
    return c;
  }
  function mergeLines(oldS, oldL, newS, newL) {
    const resS = oldS.slice(), resL = (oldL || []).slice();
    while (resL.length < resS.length) resL.push(undefined);
    let pos = -1;
    for (let j = 0; j < newS.length; j++) {
      let k = -1;
      for (let q = pos + 1; q < resS.length && q <= pos + 60; q++) if (resS[q] === newS[j]) { k = q; break; }
      let lay = newL ? newL[j] : undefined;
      if (k >= 0) {
        if (j === 0 && lay && resL[k]) lay = Object.assign({}, lay, { blanks: resL[k].blanks });
        if (lay && !(resL[k] && (resL[k].at || 0) > (lay.at || 0))) resL[k] = lay;
        pos = k;
      } else { resS.splice(pos + 1, 0, newS[j]); resL.splice(pos + 1, 0, lay); pos++; }
    }
    return [resS, resL];
  }
  function mergeScene(list, lays, srcs, lay) {
    let best = -1, bestOv = 0;
    list.forEach((sc, i) => { const ov = overlapCount(srcs, sc); if (ov > bestOv) { bestOv = ov; best = i; } });
    if (best >= 0) {
      const small = Math.min(srcs.length, list[best].length);
      const same = small < 3 ? srcs.join('\u0001') === list[best].join('\u0001') : bestOv >= small * 0.5;
      if (same) { const [ms, ml] = mergeLines(list[best], lays[best], srcs, lay); list[best] = ms; lays[best] = ml; return best; }
    }
    list.push(srcs); lays.push(lay);
    return list.length - 1;
  }
  function recordScene(ep, srcs, lays) {
    const keep = srcs.map((s, j) => [s, lays[j]]).filter(([s]) => s && !isUiWord(s));
    if (!keep.length) return -1;
    return mergeScene(ep.scenes, ep.layouts, keep.map(x => x[0]), keep.map(x => x[1]));
  }
  // 今見えている本文の行（原文のない「＊＊＊」「……！」なども）をページの順番どおりに
  // 段落の前にある空の段落（空行）の数。カカオのビューアのように、ページをめくる作りで画面の位置から空行を数えられないときに使う（イカ墨翻訳と同じ考え方）
  const sceneEmpty = new WeakMap();
  function sceneBlocks() {
    const out = [];
    const isBlock = e => { const d = getComputedStyle(e).display; return d !== 'none' && d !== 'contents' && !d.startsWith('inline'); };
    for (const root of deepRoots()) {
      const kor = new Set(collectParas(root));
      const list = [];
      let empty = 0;
      const add = e => { sceneEmpty.set(e, empty); empty = 0; list.push(e); };
      for (const e of root.querySelectorAll('*')) {
        if (e.closest(HOSTS)) continue;
        if (kor.has(e)) { add(e); continue; }
        if (e.tagName === 'IMG') { if (isIllust(e) && ![...kor].some(k => k.contains(e))) add(e); continue; }
        if (!isBlock(e) || [...kor].some(k => k.contains(e) || e.contains(k))) continue;
        if ([...e.children].some(ch => isBlock(ch) && (ch.textContent || '').trim())) continue;
        const t = (e.textContent || '').replace(/\u00a0/g, ' ').trim();
        // 中身のない段落（<p><br></p> など）は空行として数える。中に段落を持つ入れ物や画像の枠は数えない
        if (!t) { if (list.length && !e.querySelector('img') && ![...e.children].some(ch => isBlock(ch))) empty++; continue; }
        if (/^\d+\s*\/\s*\d+$/.test(t) || /^\d+(\.\d+)?\s*%$/.test(t)) continue;
        if (!isReadable(e, true)) continue;
        add(e);
      }
      // 外した段落（メニューなど）の前の空行は、次の段落に回す
      let carry = 0;
      for (const e of list) {
        const keep = (e.tagName === 'IMG' || !isUiText(e)) && isOnScreen(e);
        if (keep) { sceneEmpty.set(e, (sceneEmpty.get(e) || 0) + carry); carry = 0; out.push(e); }
        else carry += sceneEmpty.get(e) || 0;
      }
    }
    return out;
  }

  // ---------- 話ごとの記録 ----------
  const epKey = () => 'src:' + pageId();
  const loadEp = () => { const v = GM_getValue(epKey(), null); return v && Array.isArray(v.scenes) ? v : { scenes: [], layouts: [] }; };
  function saveEp(ep) {
    Object.assign(ep, { work: workName(), wk: workKey(), title: pageTitle(), num: epNum(pageTitle()), url: location.href, lang: curLang(), at: Date.now() });
    GM_setValue(epKey(), ep);
  }
  const epCount = ep => ep.scenes.reduce((a, s) => a + s.length, 0);
  const hasWord = t => /\p{L}/u.test(t);

  function epText(ep, numbered) {
    const sep = cfg().sceneMark ? '\n\n◇　◇　◇\n\n' : '\n\n';
    let out = '', n = 0;
    ep.scenes.forEach((sc, si) => sc.forEach((t, j) => {
      const lay = (ep.layouts[si] || [])[j];
      if (out) out += j === 0 ? sep : '\n' + '\n'.repeat(lay?.blanks || 0);
      out += numbered && hasWord(t) && !(lay && lay.img) ? `[${++n}] ` + t : t;
    }));
    return (ep.ilmark && out ? IL_NOTE + '\n\n' : '') + out;
  }
  // イカ墨ノベル用の段落データ（イカ墨翻訳の保存HTMLと同じ形：#kztl-episode）
  function epData(ep) {
    const lays = ep.layouts.flat().filter(Boolean).map(normLay);
    const mode = arr => { const m = new Map(); arr.forEach(v => v != null && m.set(v, (m.get(v) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0]; };
    const base = { fs: mode(lays.map(l => l.fs)), col: mode(lays.map(l => l.col)), fw: mode(lays.map(l => l.fw)), fst: mode(lays.map(l => l.fst)), ff: mode(lays.map(l => l.ff)) };
    const baseSize = parseFloat(base.fs) || 18;
    const paras = [];
    ep.scenes.forEach((sc, si) => {
      if (si) {
        if (cfg().sceneMark) paras.push({ blank: true }, { html: '◇　◇　◇', text: '◇　◇　◇', align: 'center', color: 'rgb(150, 150, 150)' }, { blank: true });
        else paras.push({ blank: true });
      }
      sc.forEach((t, j) => {
        const lay = normLay((ep.layouts[si] || [])[j]);
        for (let b = 0; j && b < (lay.blanks || 0); b++) paras.push({ blank: true });
        if (lay.img) { paras.push({ html: IL_TEXT, text: IL_TEXT, align: 'center', color: 'rgb(150, 150, 150)' }); return; }
        let html = lay.h || escHtml(t).replace(/\n/g, '<br>');
        const wrap = [];
        if (lay.fw && lay.fw !== base.fw) wrap.push('font-weight:' + lay.fw);
        if (lay.fst && lay.fst !== base.fst) wrap.push('font-style:' + lay.fst);
        if (lay.td && lay.td !== 'none') wrap.push(`text-decoration-line:${lay.td};text-decoration-color:${lay.tdc}`);
        if (wrap.length) html = `<span style="${wrap.join(';')}">${html}</span>`;
        const p = { html, text: t };
        if (lay.al && lay.al !== 'left') p.align = lay.al;
        if (lay.col && lay.col !== base.col) p.color = lay.col;
        const r = (parseFloat(lay.fs) || baseSize) / baseSize;
        if (Math.abs(r - 1) > 0.05) p.sizeRatio = Math.round(r * 100) / 100;
        if (lay.bx) p.box = lay.bx;
        paras.push(p);
      });
    });
    // 同じ囲みにはさまれた空行も同じ囲みに（箱が途中で切れないように）
    let last = null, run = [];
    for (const p of paras) {
      if (p.blank) { run.push(p); continue; }
      if (last && p.box && bxKey(last) === bxKey(p.box)) run.forEach(b => { b.box = p.box; });
      run = []; last = p.box || null;
    }
    if (ep.ilmark) paras.unshift({ html: IL_NOTE, text: IL_NOTE, color: 'rgb(150, 150, 150)', ilNote: true }, { blank: true });
    return { v: 1, title: ep.title || '', source: ep.url || '', baseSize, paras };
  }

  // ページで見えていた見た目のまま（文字サイズ・字体・行間・色・配置・囲み）
  function epHtml(ep) {
    const lays = ep.layouts.flat().filter(Boolean).map(normLay);
    const mode = arr => { const m = new Map(); arr.forEach(v => v != null && m.set(v, (m.get(v) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0]; };
    const base = { fs: mode(lays.map(l => l.fs)) || '18px', col: mode(lays.map(l => l.col)) || '#1a1a1a', ff: mode(lays.map(l => l.ff)) || 'serif', lh: mode(lays.map(l => l.lh)) };
    const lh = base.lh && base.lh !== 'normal' ? base.lh : '1.9em';
    const blank = `<p style="margin:0;height:${lh}"></p>\n`;
    const mark = `<p style="margin:0;text-align:center;color:#999;letter-spacing:.2em">◇　◇　◇</p>\n`;
    let body = ep.ilmark ? `<p style="margin:0 0 1.5em;color:#999">${IL_NOTE}</p>\n` : '';
    ep.scenes.forEach((sc, si) => {
      if (si) body += cfg().sceneMark ? blank + mark + blank : blank;
      let open = '';
      sc.forEach((t, j) => {
        const lay = normLay((ep.layouts[si] || [])[j]);
        const key = bxKey(lay.bx), blanks = j ? blank.repeat(lay.blanks || 0) : '';
        if (key !== open) {
          if (open) body += '</div>\n';
          body += blanks;
          if (key) body += `<div class="kzbox" style="${boxCss(lay.bx)}">\n`;
          open = key;
        } else body += blanks;
        if (lay.img) { body += `<p style="margin:.6em 0 1.2em;text-align:center">${/^https?:/i.test(lay.img) ? `<img src="${escHtml(lay.img)}" alt="${IL_TEXT}" style="max-width:100%;height:auto">` : IL_TEXT}</p>\n`; return; }
        body += `<p style="margin:0 0 .6em;${layStyle(lay)}">${lay.h || escHtml(t).replace(/\n/g, '<br>')}</p>\n`;
      });
      if (open) body += '</div>\n';
    });
    const lang = { ko: 'ko', zh: 'zh', en: 'en' }[ep.lang] || 'ko';
    return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(ep.title || '')}（原文）</title>
<style>.kzbox>p:last-child{margin-bottom:0!important}</style>
<script type="application/json" id="kztl-episode">${JSON.stringify(epData(ep)).replace(/</g, '\\u003c')}</script></head>
<body style="margin:0;background:${ep.bg || '#fff'};color:${base.col};font-size:${base.fs};font-family:${base.ff};line-height:${base.lh && base.lh !== 'normal' ? base.lh : 1.9}">
<main style="max-width:720px;margin:0 auto;padding:24px 16px;box-sizing:border-box">
${body}</main></body></html>`;
  }

  // ---------- 書き出し ----------
  const safe = t => String(t || 'novel').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
  function download(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function copy(text) {
    try { GM_setClipboard(text, 'text'); } catch { navigator.clipboard?.writeText(text); }
  }
  function needEp() {
    const ep = loadEp();
    if (!epCount(ep)) { toast('この話の原文はまだ取り出していません'); return null; }
    return ep;
  }
  function copyEp(numbered) { const ep = needEp(); if (!ep) return; const t = epText(ep, numbered); copy(t); toast(`${numbered ? '番号付きで' : ''}コピーしました（${epCount(ep)}行・${t.length}字）`); }
  function saveTxt() { const ep = needEp(); if (!ep) return; download(new Blob([epText(ep)], { type: 'text/plain;charset=utf-8' }), safe(ep.title) + '（原文）.txt'); toast('テキストで保存しました'); }
  function saveHtml() { const ep = needEp(); if (!ep) return; download(new Blob([epHtml(ep)], { type: 'text/html' }), safe(ep.title) + '（原文）.html'); toast('HTMLで保存しました'); }

  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function makeZip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let off = 0;
    const d = new Date(), dosT = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosD = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(h.buffer, name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(12, dosT, true); c.setUint16(14, dosD, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(c.buffer, name);
      off += 30 + name.length + data.length;
    }
    const cSize = central.reduce((a, b) => a + (b.byteLength ?? b.length), 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cSize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
  }
  function workEps(wk) {
    return GM_listValues().filter(k => k.startsWith('src:')).map(k => GM_getValue(k, null)).filter(v => v && v.wk === wk && Array.isArray(v.scenes) && epCount(v))
      .sort((a, b) => (a.num ?? 1e9) - (b.num ?? 1e9) || a.at - b.at);
  }
  function saveWorkZip() {
    const eps = workEps(workKey());
    if (!eps.length) return toast('この作品で取り出した話がまだありません');
    const files = eps.map((v, i) => ({ name: String(v.num ?? i + 1).padStart(4, '0') + '_' + safe(v.title).slice(0, 70) + '.html', text: epHtml(v) }));
    download(makeZip(files), safe(workLabel(eps[0].work)) + '（原文' + eps.length + '話）.zip');
    toast(`この作品の${eps.length}話をZIPで保存しました`);
  }
  function clearEp() {
    if (!confirm('この話の取り出した原文を消します。よろしいですか？')) return;
    GM_deleteValue(epKey()); lastSig = ''; toast('消しました'); check();
  }

  // 「挿絵あり」の印（イカ墨翻訳と同じ。保存・コピー・イカ墨ノベルに送る話の最初に入る）
  function toggleIlMark() {
    const ep = loadEp();
    ep.ilmark = !ep.ilmark;
    saveEp(ep);
    toast(ep.ilmark ? '「挿絵あり」の印をつけました（イカ墨ノベルに送る話の最初に入ります）' : '「挿絵あり」の印を外しました', 2500);
    check();
  }

  // ---------- 記録の書き出し・読み込み（ほかの端末へ移す） ----------
  const DATA_RE = /^(src:|sel:|pos:|force:|hide:|recsite:|cfg$)/;
  function exportData() {
    const data = {};
    for (const k of GM_listValues()) if (DATA_RE.test(k)) data[k] = GM_getValue(k);
    const n = Object.keys(data).filter(k => k.startsWith('src:')).length;
    download(new Blob([JSON.stringify({ kzsrc: 1, exportedAt: new Date().toISOString(), data })], { type: 'application/json' }),
      'ikasumi-genbun-backup-' + new Date().toISOString().slice(0, 10) + '.json');
    toast(`記録を書き出しました（${n}話）`);
  }
  function importData() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json'; inp.style.display = 'none';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (!f) return;
      let j;
      try { j = JSON.parse(await f.text()); } catch { return toast('読み込めません：ファイルの形式が違います'); }
      if (!j || j.kzsrc !== 1 || !j.data || typeof j.data !== 'object') return toast('読み込めません：イカ墨原文の書き出しファイルではありません');
      let n = 0;
      for (const [k, v] of Object.entries(j.data)) {
        if (!DATA_RE.test(k)) continue;
        if (k.startsWith('src:')) {
          if (!v || !Array.isArray(v.scenes)) continue;
          const cur = GM_getValue(k, null);
          if (cur && Array.isArray(cur.scenes) && epCount(cur) >= epCount(v)) continue; // 行の多い方を残す
          n++;
        } else if (GM_getValue(k, undefined) !== undefined) continue; // 設定はこの端末のものを優先
        GM_setValue(k, v);
      }
      toast(`記録を読み込みました（${n}話）`);
      check();
    };
    document.body.appendChild(inp);
    inp.click();
  }

  // ---------- 送り直す（外伝・番外編を入れ直したいときなど。イカ墨翻訳と同じ） ----------
  // 外伝（…외전 #）・番外編（…캐릭터 프로필）は別の作品に見えるので、タイトルの頭が同じ作品をまとめて、次にイカ墨ノベルを開いたとき全部送る
  const wkBase = wk => { const i = String(wk).indexOf(':'); return i < 0 ? null : [String(wk).slice(0, i), String(wk).slice(i + 1).replace(/#.*$/, '').replace(/\s+/g, ' ').trim()]; };
  function relatedWks(wk) {
    const all = new Set([wk]);
    for (const k of GM_listValues()) { if (!k.startsWith('src:')) continue; const v = GM_getValue(k, null); if (v && v.wk) all.add(v.wk); }
    const me = wkBase(wk);
    if (!me || /^(kakao|ikasumi)$/.test(me[0]) || me[1].replace(/\s/g, '').length < 4) return [wk];
    let root = me[1];
    for (const w of all) { const b = wkBase(w); if (b && b[0] === me[0] && b[1].replace(/\s/g, '').length >= 4 && me[1].startsWith(b[1]) && b[1].length < root.length) root = b[1]; }
    return [...all].filter(w => { const b = wkBase(w); return b && b[0] === me[0] && b[1].startsWith(root); });
  }
  function askResend() {
    const wks = relatedWks(workKey());
    let n = 0;
    for (const k of GM_listValues()) {
      if (!k.startsWith('src:') || /ikazu23\.github\.io/.test(k)) continue;
      const v = GM_getValue(k, null);
      if (v && wks.includes(v.wk) && Array.isArray(v.scenes) && epCount(v)) n++;
    }
    if (!n) { toast('この作品の原文の記録がありません（話を開くと取り出されます）', 4000); return; }
    const fs0 = GM_getValue('forceSend', null) || {};
    GM_setValue('forceSend', { wks: [...new Set([...(fs0.wks || []), ...wks])], pages: fs0.pages || [], at: Date.now() });
    toast(`次にイカ墨ノベルを開いたとき、この作品（外伝・番外編も）の原文${n}話を送り直します`, 5000);
  }
  // この話だけ送り直す：イカ墨ノベルが「どの本に入れる？」を聞き直して、前に入れた本から移す
  function askResendEp() {
    const v = GM_getValue(epKey(), null);
    if (!v || !Array.isArray(v.scenes) || !epCount(v)) { toast('この話の原文の記録がありません（話を開くと取り出されます）', 4000); return; }
    const fs0 = GM_getValue('forceSend', null) || {};
    GM_setValue('forceSend', { wks: fs0.wks || [], pages: [...new Set([...(fs0.pages || []), pageId()])], at: Date.now() });
    toast('次にイカ墨ノベルを開いたとき、この話を送り直します（入れる本を選べます）', 5000);
  }

  // ---------- イカ墨ノベルへ送る（翻訳とは別の本「作品名（原文）」として入る） ----------
  const NV = 'genbun|';
  const workLabel = w => String(w || '').replace(/\s*#\s*(화|話|권|편|회|부)?/g, ' ').replace(/\s+/g, ' ').trim() || '作品';
  const strHash = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36) + ':' + t.length; };
  function novelHandoff() {
    if (window.top !== window.self || location.host !== 'ikazu23.github.io') return;
    const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const post = o => { try { W.postMessage('kztlNovel:' + JSON.stringify(o), location.origin); } catch { /* 送れない */ } };
    // 訳の中身だけの指紋（イカ墨翻訳と同じ作り）
    const sigOf = data => strHash(JSON.stringify(((data && data.paras) || []).filter(x => x && !x.blank && !x.ilNote)
      .map(x => [x.html != null ? x.html : (x.text || ''), x.align || '', x.color || '', x.sizeRatio || '', x.box ? x.box.s + '|' + x.box.c + (x.box.b || x.box.r || x.box.w ? '|' + JSON.stringify([x.box.b || null, x.box.r || 0, x.box.w || 0]) : '') : ''])));
    // 空行の位置も入れた指紋：空行を取り直した話（1.6.2〜）だけ使う。前の話は今までの指紋のままなので、全部が送り直しにはならない
    const sigOf2 = data => strHash('b2|' + JSON.stringify(((data && data.paras) || []).filter(x => x && !x.ilNote)
      .map(x => x.blank ? 0 : [x.html != null ? x.html : (x.text || ''), x.align || '', x.color || '', x.sizeRatio || '', x.box ? x.box.s + '|' + x.box.c + (x.box.b || x.box.r || x.box.w ? '|' + JSON.stringify([x.box.b || null, x.box.r || 0, x.box.w || 0]) : '') : ''])));
    let lastSend = 0, gotHello = false;
    const sendAll = info => {
      if (Date.now() - lastSend < 3000) return;
      lastSend = Date.now();
      const have = info && info.have && typeof info.have === 'object' ? info.have : null;
      const skipWk = new Set(info && Array.isArray(info.skipWk) ? info.skipWk : []);
      const sent = GM_getValue('novelSent', {});
      // メニューの「送り直す」：その作品の話は、ノベルにあってもなくても全部送る
      const fs = GM_getValue('forceSend', null);
      const fresh = fs && Date.now() - (fs.at || 0) < 7 * 24 * 3600 * 1000;
      const forceW = new Set(fresh && Array.isArray(fs.wks) ? fs.wks : []), forceP = new Set(fresh && Array.isArray(fs.pages) ? fs.pages : []);
      const force = fs ? { has: (v, pg) => forceW.has(v.wk) || forceP.has(pg) } : null;
      const eps = [];
      for (const k of GM_listValues()) {
        if (!k.startsWith('src:') || /ikazu23\.github\.io/.test(k)) continue; // イカ墨ノベルの中で取り出した話は送り返さない
        const v = GM_getValue(k, null);
        if (!v || !Array.isArray(v.scenes) || !epCount(v) || !v.wk) continue;
        const key = NV + k.slice(4), wk = NV + v.wk;
        const data = epData(v), h = strHash(JSON.stringify(data)), sig = v.bv >= 2 ? sigOf2(data) : sigOf(data), s0 = sent[key];
        if (force && force.has(v, k.slice(4))) { /* 送り直す作品・話：必ず送る */ }
        else if (have && !skipWk.has(wk)) {
          const a = have[key];
          if (Array.isArray(a) && a[0]) { if (a[0] === sig || a[1] === sig) continue; }
          else if (a && s0 && s0.h === h) continue;
        } else if (s0 && s0.h === h) continue;
        const work = workLabel(v.work);
        eps.push({ key, wk, work: work + '（原文）', title: v.title, num: v.num, n: epCount(v), h, sig, at: v.at, data, ...(forceP.has(k.slice(4)) ? { pick: 1 } : {}) });
      }
      if (force) GM_deleteValue('forceSend'); // 送り直しは1回だけ
      if (eps.length) { post({ type: 'send', eps }); toast(`イカ墨原文：${eps.length}話を送りました`, 3000); }
    };
    addEventListener('message', e => {
      if (e.origin !== location.origin || typeof e.data !== 'string' || !e.data.startsWith('kztlNovel:')) return;
      let d; try { d = JSON.parse(e.data.slice(10)); } catch { return; }
      if (!d) return;
      // イカ墨翻訳と同時に送るとイカ墨ノベル側で片方が後回しになるので、少し遅らせる
      if (d.type === 'hello') { gotHello = true; setTimeout(() => sendAll(d.v === 2 ? d : null), 4000); }
      if (d.type === 'ack' && Array.isArray(d.items)) {
        const sent = GM_getValue('novelSent', {});
        let ch = false;
        d.items.forEach(a => { if (a && a.key && String(a.key).startsWith(NV)) { sent[a.key] = { n: a.n || 0, h: a.h || '', at: Date.now() }; ch = true; } });
        if (ch) GM_setValue('novelSent', sent);
      }
    });
    setTimeout(() => { if (!gotHello) post({ type: 'ping' }); }, 600);
    setTimeout(() => { if (!gotHello) sendAll(null); }, 6500);
    const onBack = () => { if (document.visibilityState === 'visible') post({ type: 'ping' }); };
    document.addEventListener('visibilitychange', onBack);
    addEventListener('focus', onBack);
  }

  // ---------- 取り出す ----------
  function extractAll(silent, auto) {
    const roots = findBodies();
    if (!roots.length) { if (!silent) toast('本文が見つかりません。⚙メニューの「本文エリアを手動で選ぶ」を使ってください'); return; }
    prepBodies(roots);
    const lines = [];
    roots.forEach(r => {
      const paras = collectParas(r).filter(el => !inNonBody(el, r) && !isUiWord(el.textContent));
      const ls = layoutRoot(r, paras);
      if (ls.length && lines.length) ls[0].blanks = Math.max(1, ls[0].blanks);
      lines.push(...ls);
    });
    if (!lines.some(x => ko(x.text) > 0)) {
      const tr = document.querySelector('[data-kztl-tr]');
      if (!silent) toast(tr ? 'イカ墨翻訳で訳文を表示中です。「原」で原文に戻してから取り出してください' : '取り出せる原文が見つかりません');
      return;
    }
    const ep = loadEp();
    const els = lines.map(x => x.el);
    recordScene(ep, lines.map(x => x.text), lines.map(x => lineLay(x.el, x.blanks, x.text, els)));
    ep.bv = 2; // 空行を新しい数え方（1.6.2〜）で取り直した話：イカ墨ノベルに空行を入れ直して送る
    ep.bg = pageBackground(els[0]);
    saveEp(ep);
    if (auto) {
      // 自動のときはコピーしない（クリップボードを勝手に書き換えないように）。お知らせは話ごとに1回だけ
      if (autoToasted !== pageId()) { autoToasted = pageId(); toast(`原文を自動で取り出しました（${epCount(ep)}行）`, 2200); }
      check();
      return;
    }
    flash();
    if (cfg().autoCopy) { const t = epText(ep); copy(t); toast(`${lines.length}行を取り出してコピーしました（${t.length}字）`); }
    else toast(`${lines.length}行を取り出しました`);
    check();
  }

  // 記録モード：読み進めると、表示された原文を自動で記録（カカオの演出ビューアなど）
  const recSite = () => /page\.kakao/.test(location.host) || !!GM_getValue('recsite:' + location.host, false);
  let rec = false, lastSig = '', recPid = '';
  function recTick() {
    if (!rec || document.hidden) return;
    if (recPid !== pageId()) { recPid = pageId(); lastSig = ''; }
    const items = sceneBlocks().map(el => ({ el, t: el.tagName === 'IMG' ? IL_TEXT : plainOf(el) })).filter(x => x.t && !isJa(x.t) && !isUiWord(x.t));
    if (!items.some(x => ko(x.t) >= 1)) return;
    const sig = items.map(x => x.t).join('\u0001');
    if (sig === lastSig) return;
    lastSig = sig;
    const bl = gapBlanks(items.map(x => x.el), items.map(x => Math.min(10, sceneEmpty.get(x.el) || 0)));
    const ep = loadEp();
    const els = items.map(x => x.el);
    recordScene(ep, items.map(x => x.t), items.map((x, k) => lineLay(x.el, bl[k], x.t, els)));
    ep.bv = 2;
    if (!ep.bg) ep.bg = pageBackground(els[0]);
    saveEp(ep);
    updateBadge();
  }
  setInterval(recTick, 700);
  function toggleRec() {
    rec = !rec;
    recUserOff = rec ? '' : pageId(); // 手で止めた話では、自動で記録をやり直さない
    if (rec) { lastSig = ''; recTick(); toast('記録中：読み進めると表示された原文を自動で記録します（もう一度押すと止めてコピー）', 4000); }
    else {
      const ep = loadEp();
      if (epCount(ep) && cfg().autoCopy) { copy(epText(ep)); toast(`記録を止めてコピーしました（${epCount(ep)}行）`); }
      else toast('記録を止めました');
    }
    updateBadge();
  }
  function onMain() { if (recSite()) toggleRec(); else extractAll(); }

  // ---------- 自動取り出し（Ridiのビューア：開いたら取り出す／カカオのビューア：開いたら記録を始める） ----------
  // ビューアかどうか：URLの形のほか、ページに「이전화／다음화」の話移動ボタンがあるかでも見る（URLの形はサイトの作りで変わるため）
  let navSeen = { at: 0, path: '', has: false };
  const hasEpNav = () => {
    if (Date.now() - navSeen.at < 2000 && navSeen.path === location.pathname) return navSeen.has;
    let has = false;
    for (const el of document.querySelectorAll('a,button,[role="button"],span,div')) {
      if (el.closest(HOSTS) || el.children.length > 3) continue;
      if (/^(이전|다음)\s*(화|회차|편)$/.test((el.textContent || '').replace(/\s+/g, ' ').trim())) { has = true; break; }
    }
    navSeen = { at: Date.now(), path: location.pathname, has };
    return has;
  };
  const autoSite = () => {
    if (/ridibooks\.com$/.test(location.host) && (/^view\./.test(location.host) || /\/view(er)?(\/|$)/.test(location.pathname) || hasEpNav())) return 'ridi';
    if (/kakao\.com$/.test(location.host) && (/\/viewer\//.test(location.pathname) || hasEpNav())) return 'kakao';
    return null;
  };
  const autoOn = () => !!autoSite() && GM_getValue('auto:' + location.host, true);
  let autoSig = '', autoAt = 0, autoDone = '', autoToasted = '', recUserOff = '', autoTrDone = '';
  // イカ墨翻訳が訳を表示している段落の中身を、いったん原文に戻して fn を動かし、すぐ訳に戻す（イカ墨翻訳は段落ごとに原文を data-kztl-src に覚えている）
  function withOriginal(fn) {
    const els = [...document.querySelectorAll('[data-kztl-tr][data-kztl-src]')];
    // 訳のためにイカ墨翻訳が付けた日本語の字体・言語の印も、取り出すあいだは外す（原文の見た目で取り出す）
    const saved = els.map(e => ({ h: e.innerHTML, ff: e.style.fontFamily, lang: e.getAttribute('lang') }));
    try {
      els.forEach(e => {
        e.textContent = e.getAttribute('data-kztl-src') || '';
        if (/kzja-/.test(e.style.fontFamily || '')) e.style.removeProperty('font-family');
        if (e.getAttribute('lang') === 'ja') e.removeAttribute('lang');
      });
      fn();
    } finally {
      els.forEach((e, i) => {
        if (!e.isConnected) return;
        const o = saved[i];
        e.innerHTML = o.h;
        if (o.ff) e.style.fontFamily = o.ff; else e.style.removeProperty('font-family');
        if (o.lang == null) e.removeAttribute('lang'); else e.setAttribute('lang', o.lang);
      });
    }
  }
  function autoTick() {
    if (document.hidden || !autoOn()) return;
    if (autoSite() === 'kakao') {
      // 上下に読み進めて場面が切り替わるたびに、表示された原文を記録していく
      if (!rec && recUserOff !== pageId() && koDeep() > 20) {
        rec = true; lastSig = ''; recTick();
        if (autoToasted !== pageId()) { autoToasted = pageId(); toast('記録中（自動）：読み進めると原文を記録します', 2500); }
        updateBadge();
      }
      return;
    }
    if (document.querySelector('[data-kztl-tr]')) {
      // 訳の控えがある話は、開くとすぐ訳に置き換わる。まだ原文を取っていない話だけ、訳の下の原文で一度取り出す（前に取った原文は上書きしない）
      if (autoTrDone !== pageId() && !GM_getValue(epKey(), null) && document.querySelector('[data-kztl-tr][data-kztl-src]')) {
        autoTrDone = pageId();
        try { withOriginal(() => extractAll(true, true)); } catch { /* 取れなくても、読むのはいつも通り */ }
      }
      return;
    }
    const roots = findBodies();
    if (!roots.length) return;
    // 本文の読み込みが落ち着いてから取り出す（あとから読み込まれた分も、増えたらまた取り出して足す）
    const sig = pageId() + '|' + roots.map(r => ko(r.textContent)).join(',');
    if (sig !== autoSig) { autoSig = sig; autoAt = Date.now(); return; }
    if (Date.now() - autoAt < 1500 || autoDone === sig) return;
    autoDone = sig;
    extractAll(true, true);
  }
  setInterval(autoTick, 2000);

  // ---------- 左右スライドで話を移動（Ridi・カカオのビューア） ----------
  // 左へスライド＝次の話、右へスライド＝前の話。サイトの「다음화／이전화」ボタンを探して押す
  // ボタンの名前：文字のほか、aria-label・title・中の画像のalt・svgのtitleも見る（カカオは矢印アイコンだけのボタン）
  const navLabel = el => [el.getAttribute('aria-label'), el.getAttribute('title'),
    ...[...el.querySelectorAll('img[alt],svg title,[aria-label],[title]')].slice(0, 6).map(x => x.getAttribute('alt') || x.getAttribute('aria-label') || x.getAttribute('title') || x.textContent)]
    .filter(Boolean).map(x => String(x).trim()).join(' | ');
  function findNav(dir) {
    // カカオ：下のバーの矢印アイコン（alt「왼쪽 화살표／오른쪽 화살표」）が前の話・次の話。押せないときは矢印が灰色（カーソルが指にならない）
    if (/kakao\.com$/.test(location.host)) {
      const imgs = [...document.querySelectorAll(`img[alt="${dir === 'next' ? '오른쪽 화살표' : '왼쪽 화살표'}"]`)].filter(i => !i.closest(HOSTS));
      const img = imgs.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];
      if (img) return getComputedStyle(img).cursor === 'pointer' ? img : 'none';
    }
    // 「다음」だけ（カカオの「다음 ↓」＝場面の続き）は話の移動ではないので、「다음화」「이전화」など話を表す言葉つきだけ
    const word = dir === 'next' ? /^(다음|next)\s*(화|회차|편|episode|chapter)/i : /^(이전|prev(ious)?)\s*(화|회차|편|episode|chapter)/i;
    const wordIn = dir === 'next' ? /(^|\|\s*)(다음\s*(화|회차|편)|next\s*(episode|chapter)?)/i : /(^|\|\s*)(이전\s*(화|회차|편)|prev(ious)?\s*(episode|chapter)?)/i;
    const clickable = el => {
      for (let e = el, k = 0; e && e !== document.body && k < 6; e = e.parentElement, k++) {
        if (e.matches('a[href],button,[role="button"],[onclick]') || getComputedStyle(e).cursor === 'pointer') return e;
      }
      return null;
    };
    let best = null, bestLen = Infinity;
    for (const el of document.querySelectorAll('a,button,[role="button"],div,li,span,p')) {
      if (el.closest(HOSTS) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const lab = navLabel(el);
      if (!(word.test(t) || wordIn.test(lab)) || t.length > 80 || t.length >= bestLen) continue;
      if (/페이지|page|쪽|장/i.test(t + ' ' + lab)) continue;
      const c = clickable(el);
      if (c && !c.closest(HOSTS)) { best = c; bestLen = t.length; }
    }
    return best;
  }
  // 確認用：画面にあるボタンの一覧をコピー（話移動ボタンの作りを調べる）
  function navDiag() {
    const show = d => { const x = findNav(d); return x === 'none' ? '押せない状態' : x ? x.outerHTML.slice(0, 200) : 'なし'; };
    const out = [`url: ${location.href}`, `next: ${show('next')}`, `prev: ${show('prev')}`, '---'];
    let n = 0;
    for (const el of document.querySelectorAll('a,button,[role="button"]')) {
      if (el.closest(HOSTS)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      out.push(`<${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 50)}"${el.disabled ? ' disabled' : ''}${el.getAttribute('href') ? ` href="${el.getAttribute('href').slice(0, 80)}"` : ''}> text="${t}" label="${navLabel(el).slice(0, 80)}" at=${Math.round(r.left)},${Math.round(r.top)}`);
      if (++n >= 60) break;
    }
    out.push('--- 画像・押せる要素（上下のバー） ---');
    let m = 0;
    for (const el of document.querySelectorAll('img,svg,div,span')) {
      if (el.closest(HOSTS)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.width > 120 || r.height > 120) continue;
      if (r.top > 120 && r.top < innerHeight * 0.75) continue;
      const isImg = /^(IMG|svg)$/i.test(el.tagName);
      if (!isImg && getComputedStyle(el).cursor !== 'pointer') continue;
      const p = el.parentElement;
      out.push(`<${el.tagName.toLowerCase()} class="${String(el.className && el.className.baseVal != null ? el.className.baseVal : el.className).slice(0, 50)}"> alt="${el.getAttribute('alt') || ''}" label="${navLabel(el).slice(0, 60)}" text="${(el.textContent || '').trim().slice(0, 20)}" parent=<${p ? p.tagName.toLowerCase() : ''} class="${p ? String(p.className && p.className.baseVal != null ? p.className.baseVal : p.className).slice(0, 40) : ''}" label="${p ? navLabel(p).slice(0, 60) : ''}"> pointer=${getComputedStyle(el).cursor === 'pointer'} at=${Math.round(r.left)},${Math.round(r.top)}`);
      if (++m >= 50) break;
    }
    copy(out.join('\n'));
    toast(`ボタン${n}個の情報をコピーしました。そのまま貼り付けて送ってください`, 3500);
  }
  const swipeOn = () => !!autoSite() && GM_getValue('swipe:' + location.host, true);
  let swX = 0, swY = 0, swT = 0, swOk = false;
  document.addEventListener('touchstart', e => {
    swOk = e.touches.length === 1 && /ridibooks\.com$|kakao\.com$/.test(location.host) && GM_getValue('swipe:' + location.host, true) && !(e.target && e.target.closest && e.target.closest(HOSTS));
    if (!swOk) return;
    swX = e.touches[0].clientX; swY = e.touches[0].clientY; swT = Date.now();
  }, { passive: true, capture: true });
  document.addEventListener('touchend', e => {
    if (!swOk) return;
    swOk = false;
    const t = e.changedTouches[0], dx = t.clientX - swX, dy = t.clientY - swY;
    const vw = (window.visualViewport && visualViewport.width) || innerWidth;
    if (Date.now() - swT > 700 || Math.abs(dx) < Math.max(60, vw * 0.25) || Math.abs(dx) < Math.abs(dy) * 2) return;
    if (String(window.getSelection ? window.getSelection() : '').trim()) return;
    if (!autoSite()) return;
    requestMove(dx < 0 ? 'next' : 'prev');
  }, { passive: true, capture: true });

  // ---------- 原文を取り終わるまで、話を移動しない（クリッカーで連続スライドしても取りこぼさないように） ----------
  // Ridi：自動取り出しが終わったら移動する（スライドは予約しておいて、終わったら移る）
  // カカオ：最後の場面（24/24など）まで記録したら移動できる
  function sceneProgress() {
    for (const el of document.querySelectorAll('div,span,p')) {
      if (el.closest(HOSTS) || el.children.length > 4) continue;
      const m = (el.textContent || '').replace(/\s+/g, ' ').trim().match(/^(\d{1,4}) ?\/ ?(\d{1,4})$/);
      if (m && +m[2] > 0 && +m[1] <= +m[2]) return [+m[1], +m[2]];
    }
    return null;
  }
  function moveReady() {
    if (!autoOn()) return { ok: true };
    const n = epCount(loadEp());
    if (autoSite() === 'kakao') {
      if (!rec) return { ok: true };
      const pr = sceneProgress();
      if (pr && pr[0] < pr[1]) return { ok: false, wait: false, msg: `最後の場面まで読んでから移動してね（${pr[0]}/${pr[1]}）` };
      return n ? { ok: true } : { ok: false, wait: false, msg: 'まだ原文を記録していません' };
    }
    if (document.querySelector('[data-kztl-tr]')) return { ok: true };
    const done = autoDone && autoDone === autoSig && autoDone.startsWith(pageId() + '|');
    return done && n ? { ok: true } : { ok: false, wait: true, msg: '原文を取り出し中…終わったら移動します' };
  }
  function doMove(dir) {
    const el = findNav(dir);
    if (el === 'none') return toast(dir === 'next' ? '次の話はまだありません' : '前の話はありません', 2000);
    if (!el) return toast(`${dir === 'next' ? '次' : '前'}の話が見つかりません`, 2000);
    toast(dir === 'next' ? '次の話へ' : '前の話へ', 1500);
    el.click();
  }
  let pendingMove = null;
  function requestMove(dir) {
    const r = moveReady();
    if (r.ok) { pendingMove = null; return doMove(dir); }
    toast(r.msg, 2200);
    if (r.wait) pendingMove = { dir, pid: pageId(), at: Date.now() };
  }
  setInterval(() => {
    if (!pendingMove) return;
    if (pendingMove.pid !== pageId()) { pendingMove = null; return; }
    if (Date.now() - pendingMove.at > 20000) { pendingMove = null; toast('原文を取り出せなかったので、移動をやめました', 2500); return; }
    if (moveReady().ok) { const d = pendingMove.dir; pendingMove = null; doMove(d); }
  }, 500);

  async function preloadAll() {
    const cands = [document.scrollingElement || document.documentElement,
      ...[...document.querySelectorAll('div,main,section')].filter(e => e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY))];
    const sc = cands.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    if (!sc) return;
    const start = sc.scrollTop;
    let last = -1, same = 0;
    for (let i = 0; i < 300 && same < 3; i++) {
      sc.scrollTop += sc.clientHeight * 0.9;
      toast(`本文を読み込み中…（${i + 1}）`);
      await new Promise(r => setTimeout(r, 180));
      if (sc.scrollTop === last) same++; else same = 0;
      last = sc.scrollTop;
    }
    sc.scrollTop = start;
    await new Promise(r => setTimeout(r, 300));
  }
  function cssPath(el) {
    const parts = [];
    while (el && el.nodeType === 1 && el !== document.body) {
      if (el.id) { parts.unshift('#' + CSS.escape(el.id)); return parts.join(' > '); }
      let s = el.tagName.toLowerCase();
      const sib = [...el.parentNode.children].filter(c => c.tagName === el.tagName);
      if (sib.length > 1) s += `:nth-of-type(${sib.indexOf(el) + 1})`;
      parts.unshift(s);
      el = el.parentElement;
    }
    parts.unshift('body');
    return parts.join(' > ');
  }
  function pick() {
    toast('本文の入れ物をタップしてください', 4000);
    let cur = null;
    const over = e => { if (cur) cur.style.outline = ''; cur = e.target; cur.style.outline = '3px solid #d0406f'; };
    const click = e => {
      e.preventDefault(); e.stopPropagation();
      if (cur) cur.style.outline = '';
      document.removeEventListener('mouseover', over, true);
      document.removeEventListener('click', click, true);
      GM_setValue('sel:' + location.host, cssPath(cur));
      toast('本文エリアを保存しました（' + ko(cur.innerText) + '字の' + LANGS[curLang()] + '）');
    };
    document.addEventListener('mouseover', over, true);
    document.addEventListener('click', click, true);
  }
  function cycleLang() {
    const order = ['auto', 'ko', 'zh', 'en'], next = order[(order.indexOf(cfg().lang) + 1) % order.length];
    setCfg({ lang: next }); resetLang();
    toast(`原文の言語：${LANG_OPT[next]}${next === 'auto' ? `（今のページは${LANGS[curLang()]}）` : ''}`);
  }

  // ---------- 画面 ----------
  const host = document.createElement('div');
  host.id = 'kzsrc-host';
  const sr = host.attachShadow({ mode: 'open' });
  sr.innerHTML = `<style>
    :host{all:initial}
    [hidden]{display:none!important}
    *{box-sizing:border-box;font-family:system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif}
    .dock{position:fixed;left:16px;bottom:18px;z-index:2147483647;display:flex;flex-direction:column;gap:8px;align-items:center;touch-action:none;opacity:.9}
    button{border:0;cursor:pointer;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
    .main{position:relative;width:52px;height:52px;border-radius:50%;background:linear-gradient(145deg,#e0875a,#c4613a);color:#fff;font:700 19px/1 inherit;box-shadow:0 4px 14px rgba(196,97,58,.4);transition:transform .1s}
    .main.rec{background:linear-gradient(145deg,#e0455f,#b8243f);animation:kz-pulse 1.6s ease-in-out infinite}
    @keyframes kz-pulse{50%{box-shadow:0 0 0 10px rgba(224,69,95,0)}0%,100%{box-shadow:0 0 0 0 rgba(224,69,95,.45)}}
    .main:active,.sub:active{transform:scale(.88)}
    .main.flash{animation:kz-flash .45s ease-out}
    @keyframes kz-flash{from{box-shadow:0 0 0 0 rgba(224,135,90,.6)}to{box-shadow:0 0 0 16px rgba(224,135,90,0)}}
    .n{position:absolute;top:-4px;right:-6px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:#2b2d42;color:#fff;font:600 11px/20px inherit;font-style:normal}
    .ildot{position:absolute;top:-2px;left:-2px;width:11px;height:11px;border-radius:50%;background:#ff5a7a;box-shadow:0 0 0 2px #fff}
    .sub{width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,.95);color:#2b3447;font:600 15px/1 inherit;box-shadow:0 3px 10px rgba(20,24,40,.18)}
    .toast{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 14px);transform:translateX(-50%);z-index:2147483647;max-width:calc(100vw - 32px);width:max-content;padding:10px 16px;border-radius:14px;background:rgba(24,28,40,.9);color:#fff;font:500 13.5px/1.55 inherit;pointer-events:none}
    .sheet{position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.3);display:flex;align-items:flex-end}
    .list{width:100%;max-height:85vh;overflow:auto;background:#fff;color:#1d2330;border-radius:16px 16px 0 0;padding:14px 14px calc(14px + env(safe-area-inset-bottom,0px));display:grid;gap:8px}
    .list h3{margin:2px 4px 4px;font-size:14px;color:#c4613a}
    .list button{text-align:left;padding:12px 14px;border-radius:10px;background:#f3f4f8;color:inherit;font:500 15px/1.4 inherit}
    @media (prefers-color-scheme:dark){.sub{background:rgba(38,42,56,.92);color:#e7e9f2}.list{background:#1c1f29;color:#e2e5ee}.list button{background:#2a2e3b}}
  </style>
  <div class="dock" hidden>
    <button class="sub gear" title="メニュー（保存・コピー・設定）">⚙</button>
    <button class="main" title="原文を取り出す（長押しで「挿絵あり」の印・ドラッグで移動）">原<i class="n" hidden></i><i class="ildot" hidden></i></button>
  </div>
  <div class="toast" hidden></div>
  <div class="sheet" hidden><div class="list"></div></div>`;
  document.documentElement.appendChild(host);
  const $ = s => sr.querySelector(s);
  const dock = $('.dock'), mainBtn = $('.main'), gearBtn = $('.gear'), toastEl = $('.toast'), sheet = $('.sheet');

  let toastTimer = 0;
  function toast(m, ms) { toastEl.textContent = m; toastEl.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms || 2800); }
  function flash() { mainBtn.classList.remove('flash'); void mainBtn.offsetWidth; mainBtn.classList.add('flash'); }
  function updateBadge() {
    mainBtn.classList.toggle('rec', rec);
    mainBtn.firstChild.nodeValue = rec ? '録' : '原';
    const n = rec ? epCount(loadEp()) : 0;
    const b = $('.n'); b.hidden = !rec; b.textContent = n;
    $('.ildot').hidden = !loadEp().ilmark;
  }

  // 長押しメニュー
  function openSheet() {
    const c = cfg();
    const items = [
      ['番号付きでコピー（[1] 段落…）', () => copyEp(true)],
      ['ふつうにコピー', () => copyEp(false)],
      ['HTMLで保存（見た目つき・保ボタンと同じ）', saveHtml],
      ['テキストで保存（.txt）', saveTxt],
      ['この作品をまとめて保存（ZIP）', saveWorkZip],
      [`「挿絵あり」の印：${loadEp().ilmark ? 'オン' : 'オフ'}`, toggleIlMark],
      [recSite() ? (rec ? '記録を止める' : '記録を始める') : '下まで読み込んでから取り出す', async () => { if (recSite()) toggleRec(); else { await preloadAll(); extractAll(); } }],
      ['本文エリアを手動で選ぶ', pick],
      ['本文エリアの設定をリセット', () => { GM_deleteValue('sel:' + location.host); toast('リセットしました'); }],
      ['この話の記録を消す', clearEp],
      ['記録を書き出す（ほかの端末へ）', exportData],
      ['記録を読み込む', importData],
      [`このサイトを記録モードにする：${recSite() ? 'オン' : 'オフ'}${/page\.kakao/.test(location.host) ? '（カカオは常にオン）' : ''}`, () => { const k = 'recsite:' + location.host; GM_setValue(k, !GM_getValue(k, false)); if (!recSite()) rec = false; updateBadge(); toast(recSite() ? '記録モード：押すと記録を始めます' : '一括モード：押すと本文全体を取り出します'); }],
      [`原文の言語：${LANG_OPT[c.lang]}`, cycleLang],
      [`取り出したら自動でコピー：${c.autoCopy ? 'オン' : 'オフ'}`, () => setCfg({ autoCopy: !c.autoCopy })],
      ...(/ridibooks\.com$|page\.kakao\.com$/.test(location.host) ? [['話移動ボタンを調べる（コピー）', navDiag], [`左右スライドで話を移動：${GM_getValue('swipe:' + location.host, true) ? 'オン' : 'オフ'}`, () => { const k = 'swipe:' + location.host, v = !GM_getValue(k, true); GM_setValue(k, v); toast(v ? '左右スライドで話を移動します' : '左右スライドでの移動をやめました'); }], [`このサイトで自動取り出し：${GM_getValue('auto:' + location.host, true) ? 'オン' : 'オフ'}`, () => { const k = 'auto:' + location.host, v = !GM_getValue(k, true); GM_setValue(k, v); if (!v && rec) { rec = false; updateBadge(); } toast(v ? '自動取り出しをオンにしました' : '自動取り出しをオフにしました'); }]] : []),
      [`場面の区切りに ◇ を入れる：${c.sceneMark ? 'オン' : 'オフ'}`, () => setCfg({ sceneMark: !c.sceneMark })],
      ['閉じる', () => {}],
    ];
    const list = $('.list');
    list.innerHTML = '<h3>イカ墨原文</h3>';
    for (const [label, fn] of items) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => { sheet.hidden = true; fn(); };
      list.appendChild(b);
    }
    sheet.hidden = false;
  }
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.hidden = true; });

  // ドラッグで移動・タップ・長押し
  const posKey = 'pos:' + location.host;
  function place(l, t) {
    const r = dock.getBoundingClientRect();
    l = Math.max(0, Math.min(innerWidth - r.width, l)); t = Math.max(0, Math.min(innerHeight - r.height, t));
    Object.assign(dock.style, { left: l + 'px', top: t + 'px', right: 'auto', bottom: 'auto' });
    return { l, t };
  }
  let drag = null, lp = 0;
  mainBtn.addEventListener('pointerdown', e => {
    const r = dock.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, moved: false, long: false, pos: null };
    clearTimeout(lp);
    lp = setTimeout(() => { if (drag && !drag.moved) { drag.long = true; try { navigator.vibrate && navigator.vibrate(15); } catch { /* なし */ } toggleIlMark(); } }, 600);
  });
  addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 8) return;
    drag.moved = true; clearTimeout(lp);
    drag.pos = place(drag.l + dx, drag.t + dy);
  }, true);
  addEventListener('pointerup', () => {
    clearTimeout(lp);
    if (!drag) return;
    if (drag.moved && drag.pos) GM_setValue(posKey, drag.pos);
    else if (!drag.long) onMain();
    drag = null;
  }, true);
  addEventListener('pointercancel', () => { clearTimeout(lp); drag = null; }, true);
  mainBtn.addEventListener('contextmenu', e => e.preventDefault());
  gearBtn.addEventListener('click', openSheet);
  const savedPos = GM_getValue(posKey);
  if (savedPos) requestAnimationFrame(() => place(savedPos.l, savedPos.t));
  addEventListener('resize', () => { if (dock.style.left) place(parseFloat(dock.style.left), parseFloat(dock.style.top)); });

  // ---------- ボタンを出すか ----------
  let scanId = '', scanLeft = 0, scanHit = false, scanTick = 0;
  function check() {
    const has = epCount(loadEp()) > 0;
    const forced = GM_getValue('force:' + location.host, false);
    let many;
    if (mark().kztlEp) many = koNodes(markedBody()) > 0;
    else if (siteBody()) many = koNodes(siteBody()) > 0;
    else if (/ridibooks|page\.kakao/.test(location.host)) many = koDeep() > 20;
    else {
      if (scanId !== pageId()) { scanId = pageId(); scanLeft = 6; scanHit = false; }
      if (!scanHit && (scanLeft > 0 || ++scanTick % 4 === 0)) { scanLeft = Math.max(0, scanLeft - 1); scanHit = koDeep() > 300; }
      many = scanHit;
    }
    if (GM_getValue('hide:' + location.host, false) && !has && !rec) many = false;
    dock.hidden = !(rec || has || many || forced);
    updateBadge();
  }
  check();
  setInterval(() => { if (!document.hidden) check(); }, 2500);

  // ---------- 拡張のメニュー ----------
  MENU('原文を取り出す／記録の開始・停止', onMain);
  MENU('番号付きでコピー', () => copyEp(true));
  MENU('テキストで保存', saveTxt);
  MENU('HTMLで保存', saveHtml);
  MENU('この作品をまとめて保存（ZIP）', saveWorkZip);
  MENU('メニューを開く', openSheet);
  MENU('「挿絵あり」の印をつける／外す', toggleIlMark);
  MENU('記録を書き出す（ほかの端末へ）', exportData);
  if (location.host !== 'ikazu23.github.io') MENU('この作品をイカ墨ノベルに送り直す（外伝・番外編も）', askResend);
  if (location.host !== 'ikazu23.github.io') MENU('この話をイカ墨ノベルに送り直す（入れる本を選び直す）', askResendEp);
  MENU('記録を読み込む', importData);
  MENU('このサイトでボタンを常に表示（切り替え）', () => { const k = 'force:' + location.host, v = !GM_getValue(k, false); GM_setValue(k, v); toast(v ? '常に表示します' : '自動に戻しました'); check(); });
  MENU('このサイトではボタンを出さない（切り替え）', () => { const k = 'hide:' + location.host, v = !GM_getValue(k, false); GM_setValue(k, v); toast(v ? 'このサイトでは出しません' : '出すように戻しました'); check(); });
  try { novelHandoff(); } catch { /* イカ墨ノベルに送れなくても続ける */ }
})();
