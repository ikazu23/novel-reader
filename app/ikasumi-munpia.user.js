// ==UserScript==
// @name         イカ墨 ムンピア読みモード
// @namespace    kazu-munpia
// @author       そらまめ&イカ墨
// @version      1.0.9
// @description  Munpiaのcanvas本文を文字として取り出して読みモードに並べ、原文をそのままイカ墨ノベルへ送る（イカ墨翻訳でも訳せる）
// @match        *://*.munpia.com/*
// @match        https://ikazu23.github.io/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_listValues
// @grant        unsafeWindow
// ==/UserScript==

(() => {
  'use strict';

  if (location.host === 'ikazu23.github.io') { try { novelHandoff(); } catch {} return; }

  const items = [];
  const seen = new Set();
  let lastDraw = 0;
  const raw = [];
  const t0 = Date.now();
  const canvasIds = new WeakMap();
  let canvasSeq = 0;
  const cid = c => { if (!canvasIds.has(c)) canvasIds.set(c, ++canvasSeq); return canvasIds.get(c); };

  function pageOf(canvas) {
    const w = canvas && canvas.closest ? canvas.closest('[data-page-index]') : null;
    const n = w ? Number(w.getAttribute('data-page-index')) : NaN;
    return Number.isFinite(n) ? n : 999999;
  }
  const PW = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  function hook(proto) {
    if (!proto) return;
    const orig = proto.fillText;
    const patched = function (text, x, y, maxWidth) {
      try {
        if (typeof text === 'string' && this.canvas && this.canvas.nodeType === 1) {
          const page = pageOf(this.canvas);
          const key = page + '|' + Math.round(x * 10) / 10 + '|' + Math.round(y * 10) / 10 + '|' + text;
          if (raw.length < 30000) {
            let tf = null;
            try { const m = this.getTransform(); tf = [m.a, m.d, m.e, m.f].map(v => Math.round(v * 100) / 100); } catch {}
            raw.push({ n: raw.length, ms: Date.now() - t0, c: cid(this.canvas), cw: this.canvas.width, ch: this.canvas.height, page, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10,
              tf, font: String(this.font), al: this.textAlign, bl: this.textBaseline, dup: seen.has(key), t: text });
          }
          if (page !== 999999 && !seen.has(key)) {
            seen.add(key);
            const fs = parseFloat((String(this.font).match(/([\d.]+)px/) || [])[1]) || 16;
            let w = 0;
            try { w = this.measureText(text).width; } catch {}
            const al = this.textAlign;
            const x0 = al === 'center' ? x - w / 2 : al === 'right' || al === 'end' ? x - w : x;
            items.push({
              t: text, page, x0, x1: x0 + w, y: +y, fs, lead: /^\s/.test(text), blank: !text.trim(),
              bold: /\b(bold|[6-9]00)\b/.test(String(this.font)),
              color: typeof this.fillStyle === 'string' ? this.fillStyle : '',
            });
            lastDraw = Date.now();
          }
        }
      } catch {}
      return arguments.length >= 4 ? orig.call(this, text, x, y, maxWidth) : orig.call(this, text, x, y);
    };
    if (typeof exportFunction === 'function') exportFunction(patched, proto, { defineAs: 'fillText' });
    else proto.fillText = patched;
  }
  try { hook(PW.CanvasRenderingContext2D && PW.CanvasRenderingContext2D.prototype); } catch (e) { console.warn('[イカ墨ムンピア] canvasに仕込めませんでした', e); }

  const startHref = location.href.split('#')[0];
  const isViewer = () => /\/viewer\//.test(location.pathname);
  setInterval(() => {
    const now = location.href.split('#')[0];
    if (now === startHref || !isViewer()) return;
    try {
      if (sessionStorage.getItem('kzMunpiaReloaded') === now) return;
      sessionStorage.setItem('kzMunpiaReloaded', now);
    } catch {}
    location.reload();
  }, 200);

  const LS = 'kzMunpia';
  const cfg = () => { try { return Object.assign({ auto: false }, JSON.parse(localStorage.getItem(LS) || '{}')); } catch { return { auto: false }; } };
  const setCfg = o => { try { localStorage.setItem(LS, JSON.stringify(Object.assign(cfg(), o))); } catch {} };

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const median = a => { if (!a.length) return 0; const s = a.slice().sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  const mode = a => { const m = new Map(); a.forEach(v => v && m.set(v, (m.get(v) || 0) + 1)); return [...m].sort((p, q) => q[1] - p[1])[0]?.[0] || ''; };

  const WORD_END = /([에을를은는도의로와과럼며고서게께만다요죠네까야지]|[.,!?…」』”’】\])])$/;
  const needSpace = (prev, l) => !/\s$/.test(prev) && (l.lead || WORD_END.test(prev));
  function buildParas() {
    const pages = new Map();
    for (const it of items) { if (!pages.has(it.page)) pages.set(it.page, []); pages.get(it.page).push(it); }
    const textIts = items.filter(i => !i.blank);
    const bodyFs = median(textIts.map(i => i.fs)) || 16;
    const bodyIts = textIts.filter(i => Math.abs(i.fs / bodyFs - 1) < 0.1);
    const left = Math.min(...bodyIts.map(i => i.x0)), right = Math.max(...bodyIts.map(i => i.x1));
    const paras = [];
    let cur = null, prevLine = null;
    const flush = () => { if (cur && cur.text.trim()) paras.push(cur); cur = null; };

    const pageLines = [];
    for (const page of [...pages.keys()].sort((a, b) => a - b)) {
      const its = pages.get(page).sort((a, b) => a.y - b.y || a.x0 - b.x0);
      const lines = [];
      for (const it of its) {
        const ln = lines.find(l => Math.abs(l.y - it.y) <= Math.max(3, it.fs * 0.35));
        if (ln) ln.its.push(it); else lines.push({ y: it.y, its: [it] });
      }
      lines.sort((a, b) => a.y - b.y);
      for (const l of lines) {
        l.empty = l.its.every(i => i.blank);
        if (l.empty) continue;
        l.its = l.its.filter(i => !i.blank);
        l.its.sort((a, b) => a.x0 - b.x0);
        let s = '';
        l.its.forEach((it, i) => {
          if (i) {
            const gap = it.x0 - l.its[i - 1].x1;
            if (gap > it.fs * 0.12 && !/\s$/.test(s) && !/^\s/.test(it.t)) s += ' ';
          }
          s += it.t;
        });
        l.text = s.replace(/\s+/g, ' ').trim();
        l.lead = !!l.its[0].lead;
        l.x0 = Math.min(...l.its.map(i => i.x0));
        l.x1 = Math.max(...l.its.map(i => i.x1));
        l.fs = Math.max(...l.its.map(i => i.fs));
        l.bold = l.its.filter(i => i.bold).length > l.its.length / 2;
        l.color = mode(l.its.map(i => i.color));
      }
      if (lines.length) pageLines.push(lines);
    }

    const cnt = new Map();
    for (const lines of pageLines) { const tl = lines.filter(l => !l.empty); for (let i = 1; i < tl.length; i++) { const d = Math.round(tl[i].y - tl[i - 1].y); if (d > 0) cnt.set(d, (cnt.get(d) || 0) + 1); } }
    const explicit = items.some(i => i.blank);
    let pending = 0;
    const lh = [...cnt].filter(([, n]) => n >= 2).map(([k]) => k).sort((a, b) => a - b)[0] || [...cnt.keys()].sort((a, b) => a - b)[0] || bodyFs * 1.5;
    const tops = pageLines.slice(1).map(ls => (ls.find(l => !l.empty) || {}).y).filter(Number.isFinite);
    const top = tops.length ? Math.min(...tops) : 0;

    let slotY = null;
    pageLines.forEach(lines => { slotY = null; lines.forEach((l, i) => {
      if (l.empty) {
        if (!prevLine) return;
        let full;
        if (slotY != null) full = l.y - slotY >= lh * 0.75;
        else { const nx = lines.slice(i + 1).find(x => !x.empty); full = !nx || nx.y - l.y >= lh * 0.75; }
        if (full) { pending++; slotY = l.y; }
        return;
      }
      const lm = l.x0 - left, rm = right - l.x1;
      const centered = lm > l.fs * 2 && rm > l.fs * 2 && Math.abs(lm - rm) < l.fs * 1.5;
      const indented = lm > l.fs * 0.6 && !centered;
      let brk = !prevLine, blanks = 0;
      if (prevLine) {
        if (explicit) { if (pending) { brk = true; blanks = pending; } }
        else {
          const prevY = (lines.slice(0, i).reverse().find(x => !x.empty) || {}).y;
          const dy = prevY == null ? lh + Math.max(0, l.y - top) : l.y - prevY;
          if (dy > lh * 1.5) { brk = true; blanks = Math.round(dy / lh) - 1; }
        }
        if (prevLine.short || indented || centered || prevLine.centered) brk = true;
        if (!brk && (Math.abs(l.fs / prevLine.fs - 1) > 0.1 || l.color !== prevLine.color || l.bold !== prevLine.bold)) brk = true;
      }
      if (brk) {
        flush();
        if (paras.length) for (let b = 0; b < Math.min(blanks, 8); b++) paras.push({ blank: true });
        cur = { text: l.text, fs: l.fs, bold: l.bold, color: l.color, center: centered };
      } else cur.text += (needSpace(cur.text, l) ? ' ' : '') + l.text;
      l.short = rm > l.fs * 1.5;
      l.centered = centered;
      prevLine = l;
      pending = 0;
      slotY = l.y;
    }); });
    flush();
    const RATE = /(^|\s)0\s*10\s*20\s*30\s*40\s*50(\s|$)/;
    let cut = -1;
    paras.forEach((p, i) => { if (!p.blank && RATE.test(p.text)) cut = i; });
    if (cut >= 0) {
      const last = paras[cut], head = last.text.slice(0, last.text.search(RATE)).trim();
      paras.length = cut;
      if (head) paras.push(Object.assign({}, last, { text: head }));
    }
    while (paras.length && paras[paras.length - 1].blank) paras.pop();
    return { paras, bodyFs, bodyColor: mode(paras.filter(p => !p.blank).map(p => p.color)) };
  }

  function findScroller() {
    const cands = [];
    for (const c of document.querySelectorAll('canvas')) {
      for (let el = c.parentElement; el; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(el).overflowY)) { cands.push(el); break; }
      }
    }
    const se = document.scrollingElement || document.documentElement;
    if (se.scrollHeight > se.clientHeight + 10) cands.push(se);
    return cands.sort((a, b) => b.scrollHeight - a.scrollHeight)[0] || null;
  }
  let running = false;
  async function collectAll() {
    const sc = findScroller();
    if (!sc) { toast('本文のスクロール場所が見つかりません'); return false; }
    running = true;
    const start = sc.scrollTop, domPages = new Set();
    const notePages = () => document.querySelectorAll('[data-page-index]').forEach(w => domPages.add(Number(w.getAttribute('data-page-index'))));
    sc.scrollTop = 0;
    await sleep(250);
    let last = -1, stuck = 0;
    for (let i = 0; i < 2000; i++) {
      notePages();
      const max = sc.scrollHeight - sc.clientHeight;
      toast(`本文を読み込み中… ${max > 0 ? Math.min(100, Math.round(sc.scrollTop / max * 100)) : 100}%`, 60000);
      if (sc.scrollTop >= max - 3) {
        await sleep(500);
        if (sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 3) break;
      }
      sc.scrollTop = Math.min(sc.scrollTop + 700, max);
      await sleep(30);
      if (Math.abs(sc.scrollTop - last) < 1) { if (++stuck >= 8) break; } else stuck = 0;
      last = sc.scrollTop;
    }
    const got = new Set(items.map(i => i.page));
    for (const p of [...domPages].filter(p => !got.has(p))) {
      const w = document.querySelector(`[data-page-index="${p}"]`);
      if (w) { w.scrollIntoView(); await sleep(250); }
    }
    for (let k = 0; k < 20 && Date.now() - lastDraw < 400; k++) await sleep(100);
    sc.scrollTop = start;
    running = false;
    const missing = [...domPages].filter(p => !new Set(items.map(i => i.page)).has(p));
    if (missing.length) toast(`読めていないページがあります（${missing.length}ページ）。もう一度押すと続きを読みます`, 4000);
    return true;
  }

  const hostEl = document.documentElement;
  function epInfo() {
    const raw = document.title.replace(/\s*[|｜\-–]\s*(문피아|MUNPIA)[^|｜]*$/i, '').trim();
    const parts = raw.split(/\s+[-–|｜]\s+/);
    const work = (parts.length >= 2 ? parts[parts.length - 1] : raw) || 'Munpia';
    const ep = parts.length >= 2 ? parts.slice(0, -1).join(' - ') : raw;
    const nums = location.pathname.match(/\d+/g) || [];
    return { work, ep, workId: nums[0] || location.pathname, entryId: nums[1] || '', num: findEpNum(ep) };
  }
  let epNumCache = { key: '', num: null };
  function findEpNum(ep) {
    const key = location.pathname + '|' + ep;
    if (epNumCache.key === key && epNumCache.num != null) return epNumCache.num;
    const norm = t => String(t || '').replace(/\s+/g, ' ').trim();
    const target = norm(ep);
    const counts = new Map();
    if (target) {
      for (const el of document.querySelectorAll('li,a,button,div,span,p,h1,h2,h3,h4,tr,td')) {
        if (el.closest('#kzmp-layer,#kzmp-ui,#kztl-host,#kzsrc-host')) continue;
        const t = norm(el.textContent);
        if (t.length > 400) continue;
        let i = t.indexOf(target);
        while (i >= 0) {
          const m = t.slice(0, i).match(/(?:^|[^\d,.])(\d{1,5})\s*[.)]\s*$/);
          if (m) counts.set(+m[1], (counts.get(+m[1]) || 0) + 1);
          i = t.indexOf(target, i + 1);
        }
      }
    }
    const best = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    epNumCache = { key, num: best };
    return best;
  }
  let layer = null;
  function setMarks(on) {
    const d = hostEl.dataset;
    if (on) {
      const e = epInfo();
      d.kztlWork = 'munpia-' + e.workId;
      d.kztlTitle = e.work;
      d.kztlEpTitle = (e.num != null ? e.num + '화 ' : e.entryId ? e.entryId + '화 ' : '') + e.ep;
      d.kztlEp = location.pathname + location.search;
    } else ['kztlWork', 'kztlTitle', 'kztlEpTitle', 'kztlEp'].forEach(k => delete d[k]);
  }
  function lum(c) {
    const m = String(c).match(/[\d.]+/g);
    if (/^#/.test(c)) { const h = c.length === 4 ? c.slice(1).split('').map(x => x + x).join('') : c.slice(1, 7); return (0.299 * parseInt(h.slice(0, 2), 16) + 0.587 * parseInt(h.slice(2, 4), 16) + 0.114 * parseInt(h.slice(4, 6), 16)) / 255; }
    return m && m.length >= 3 ? (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255 : 0;
  }
  function openLayer() {
    const { paras, bodyFs, bodyColor } = buildParas();
    if (!paras.length) { toast('まだ本文を回収できていません'); return; }
    if (layer) layer.remove();
    const dark = lum(bodyColor || '#222') > 0.55;
    layer = document.createElement('div');
    layer.id = 'kzmp-layer';
    layer.style.cssText = `position:fixed;inset:0;z-index:2147483000;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;
      background:${dark ? '#1c1c1e' : '#ffffff'};color:${bodyColor || (dark ? '#e8e8e8' : '#1a1a1a')}`;
    const bar = document.createElement('div');
    bar.style.cssText = `position:sticky;top:0;display:flex;gap:8px;align-items:center;padding:10px 12px;background:${dark ? 'rgba(28,28,30,.96)' : 'rgba(255,255,255,.96)'};
      border-bottom:1px solid ${dark ? '#333' : '#e5e5e5'};font:500 13px/1.4 system-ui,sans-serif;z-index:1`;
    const ttl = document.createElement('div');
    ttl.textContent = document.title;
    ttl.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.7';
    const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; b.style.cssText = `border:0;border-radius:999px;padding:7px 12px;font:600 13px system-ui,sans-serif;background:${dark ? '#333' : '#f0f1f4'};color:inherit`; return b; };
    bar.append(ttl, btn('コピー', copyParas), btn('診断', saveDiag), btn('読み直す', () => location.reload()), btn('閉じる', closeLayer));
    const main = document.createElement('main');
    main.setAttribute('data-kztl-body', '');
    main.style.cssText = `max-width:720px;margin:0 auto;padding:20px 16px 40px;box-sizing:border-box;font-size:18px;line-height:1.9;font-family:'Noto Serif KR','Nanum Myeongjo',serif`;
    for (const p of paras) {
      const el = document.createElement('p');
      el.style.margin = '0 0 .6em';
      if (p.blank) { el.style.height = '1.9em'; el.style.margin = '0'; main.appendChild(el); continue; }
      el.textContent = p.text;
      const r = p.fs / bodyFs;
      if (Math.abs(r - 1) > 0.08) el.style.fontSize = (Math.round(r * 100) / 100) + 'em';
      if (p.bold) el.style.fontWeight = '700';
      if (p.color && p.color !== bodyColor) el.style.color = p.color;
      if (p.center) el.style.textAlign = 'center';
      main.appendChild(el);
    }
    const foot = document.createElement('div');
    foot.style.cssText = 'display:flex;gap:10px;justify-content:center;max-width:720px;margin:0 auto;padding:8px 16px calc(32px + env(safe-area-inset-bottom,0px));box-sizing:border-box';
    const go = dir => () => moveEp(dir);
    for (const [label, fn] of [['‹ 前の話', go('prev')], ['閉じる', closeLayer], ['次の話 ›', go('next')]]) {
      const x = btn(label, fn);
      x.style.cssText += ';flex:1;padding:13px 0;font-size:15px';
      foot.appendChild(x);
    }
    layer.append(bar, main, foot);
    addSwipe(layer);
    document.body.appendChild(layer);
    applyScale();
    setMarks(true);
    const sent = saveForNovel(paras, bodyFs);
    toast(`読みモード：${paras.filter(p => !p.blank).length}段落。${sent ? '原文はイカ墨ノベルを開くと本棚に入ります。' : ''}イカ墨翻訳のボタンで訳せます`, 4000);
  }
  function moveEp(dir) {
    const el = findNav(dir);
    if (!el) return toast(`${dir === 'next' ? '次' : '前'}の話が見つかりません`, 2500);
    toast(dir === 'next' ? '次の話へ' : '前の話へ', 1500);
    closeLayer(); el.click();
  }
  function addSwipe(el) {
    let sx = 0, sy = 0, st = 0, on = false;
    el.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) { on = false; return; }
      const t = e.touches[0];
      sx = t.clientX; sy = t.clientY; st = Date.now(); on = true;
    }, { passive: true });
    el.addEventListener('touchend', e => {
      if (!on) return;
      on = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx, dy = t.clientY - sy;
      const vw = (window.visualViewport && visualViewport.width) || innerWidth;
      if (Date.now() - st > 700 || Math.abs(dx) < Math.max(60, vw * 0.25) || Math.abs(dx) < Math.abs(dy) * 2) return;
      const sel = window.getSelection && String(window.getSelection());
      if (sel && sel.trim()) return;
      moveEp(dx < 0 ? 'next' : 'prev');
    }, { passive: true });
  }
  function closeLayer() {
    if (layer) layer.style.display = 'none';
    setMarks(false);
  }
  function showLayer() {
    if (!layer) return openLayer();
    layer.style.display = '';
    setMarks(true);
  }
  function findNav(dir) {
    const word = dir === 'next' ? /^(다음|next)/i : /^(이전|prev)/i;
    const skip = el => el.closest('#kzmp-layer,#kzmp-ui,#kztl-host,#kzsrc-host');
    const clickable = el => {
      for (let e = el, k = 0; e && e !== document.body && k < 6; e = e.parentElement, k++) {
        if (e.matches('a[href],button,[role="button"],[onclick]') || getComputedStyle(e).cursor === 'pointer') return e;
      }
      return null;
    };
    let best = null, bestLen = Infinity;
    for (const el of document.querySelectorAll('a,button,[role="button"],div,li,span,p')) {
      if (skip(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const lab = (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
      if (!(word.test(t) || word.test(lab)) || t.length > 80 || t.length >= bestLen) continue;
      if (/페이지|page|쪽/i.test(t + ' ' + lab)) continue;
      const c = clickable(el);
      if (c && !skip(c)) { best = c; bestLen = t.length; }
    }
    return best;
  }

  function copyText(t) {
    try { navigator.clipboard.writeText(t).catch(() => fallbackCopy(t)); } catch { fallbackCopy(t); }
  }
  function fallbackCopy(t) {
    const ta = document.createElement('textarea');
    ta.value = t; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch {}
    ta.remove();
  }
  function saveFile(text, name) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function paraText(numbered) {
    const { paras } = buildParas();
    let n = 0;
    return paras.map(p => (p.blank ? '' : (numbered ? `[${++n}] ` : '') + p.text)).join('\n');
  }
  function screenLines() {
    const pages = new Map();
    for (const it of items) { if (!pages.has(it.page)) pages.set(it.page, []); pages.get(it.page).push(it); }
    const out = [];
    for (const page of [...pages.keys()].sort((a, b) => a - b)) {
      const lines = [];
      for (const it of pages.get(page).slice().sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
        const ln = lines.find(l => Math.abs(l.y - it.y) <= Math.max(3, it.fs * 0.35));
        if (ln) ln.its.push(it); else lines.push({ y: it.y, its: [it] });
      }
      for (const l of lines.sort((a, b) => a.y - b.y)) {
        const its = l.its.filter(i => !i.blank).sort((a, b) => a.x0 - b.x0);
        let s = '';
        its.forEach((it, i) => { if (i && it.x0 - its[i - 1].x1 > it.fs * 0.12 && !/\s$/.test(s) && !/^\s/.test(it.t)) s += ' '; s += it.t; });
        out.push(s.trim());
      }
    }
    return out.join('\n');
  }
  function copyScreen() {
    if (!items.length) return toast('まだ本文を回収できていません');
    const t = screenLines();
    copyText(t);
    toast(`画面の行どおりにコピーしました（${t.length}字）`);
  }
  function copyParas() {
    if (!items.length) return toast('まだ本文を回収できていません');
    const t = paraText(false);
    copyText(t);
    toast(`原文をコピーしました（${t.length}字）`);
  }
  function lineDump() {
    const pages = new Map();
    for (const it of items) { if (!pages.has(it.page)) pages.set(it.page, []); pages.get(it.page).push(it); }
    const out = [];
    for (const page of [...pages.keys()].sort((a, b) => a - b)) {
      out.push(`=== page ${page} ===`);
      const its = pages.get(page).slice().sort((a, b) => a.y - b.y || a.x0 - b.x0);
      for (const it of its) out.push(`y=${Math.round(it.y)}\tx=${Math.round(it.x0)}-${Math.round(it.x1)}\tfs=${it.fs}\t${it.blank ? '(空)' + JSON.stringify(it.t) : it.t}`);
    }
    return out.join('\n');
  }
  function diagText() {
    const cv = [...document.querySelectorAll('canvas')].map(c => {
      const r = c.getBoundingClientRect();
      return `canvas#${cid(c)} page=${pageOf(c)} size=${c.width}x${c.height} css=${Math.round(r.width)}x${Math.round(r.height)} top=${Math.round(r.top)} class="${c.className}"`;
    });
    const pagesInDom = [...document.querySelectorAll('[data-page-index]')].map(w => w.getAttribute('data-page-index'));
    return [
      '##### イカ墨ムンピア 診断データ #####',
      `url: ${location.href}`,
      `title: ${document.title}`,
      `ua: ${navigator.userAgent}`,
      `dpr: ${devicePixelRatio}  viewport: ${innerWidth}x${innerHeight}`,
      `collected: ${items.length}  raw calls: ${raw.length}${raw.length >= 30000 ? '（上限で打ち切り）' : ''}`,
      `pages in DOM now: ${pagesInDom.join(',')}`,
      `episode: ${JSON.stringify(epInfo())}`,
      ...epNumHints(),
      `nav: next=${(findNav('next') || {}).outerHTML?.slice(0, 160) || 'なし'}  prev=${(findNav('prev') || {}).outerHTML?.slice(0, 160) || 'なし'}`,
      ...cv,
      '',
      '##### 1. 組み直した段落 #####',
      paraText(true),
      '',
      `blank draws: ${items.filter(i => i.blank).length}`,
      '',
      '##### 1b. 画面の行どおり #####',
      screenLines(),
      '',
      '##### 2. 回収した文字（ページ・位置順） #####',
      lineDump(),
      '',
      '##### 3. fillTextの呼び出し（描かれた順・重複も） #####',
      'n\tms\tcanvas\tsize\tpage\tx\ty\ttransform(a,d,e,f)\tfont\talign\tbaseline\tdup\ttext',
      ...raw.map(r => [r.n, r.ms, r.c, r.cw + 'x' + r.ch, r.page, r.x, r.y, r.tf ? r.tf.join(',') : '', r.font, r.al, r.bl, r.dup ? 'DUP' : '', r.t].join('\t')),
    ].join('\n');
  }
  function epNumHints() {
    const out = ['--- 話数の手がかり ---'];
    try {
      const e = epInfo();
      const words = e.ep.replace(/[()\d.]/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !/^episode$/i.test(w));
      let n = 0;
      for (const el of document.querySelectorAll('li,a,button,div,tr')) {
        if (el.closest('#kzmp-layer,#kzmp-ui,#kztl-host,#kzsrc-host')) continue;
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t.length > 200 || !/\d{2,5}/.test(t) || !words.some(w => t.includes(w))) continue;
        if ([...el.children].some(c => (c.textContent || '').replace(/\s+/g, ' ').trim() === t)) continue;
        out.push(`[${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}] ${t.slice(0, 160)}`);
        if (++n >= 30) break;
      }
      for (const sc of document.querySelectorAll('script')) {
        const tx = sc.textContent || '';
        let i = e.entryId ? tx.indexOf(e.entryId) : -1;
        for (let k = 0; i >= 0 && k < 3; k++, i = tx.indexOf(e.entryId, i + 1)) out.push(`[script] …${tx.slice(Math.max(0, i - 150), i + 250).replace(/\s+/g, ' ')}…`);
      }
      const pw = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
      out.push('globals: ' + ['__NEXT_DATA__', '__NUXT__', '__INITIAL_STATE__', '__APOLLO_STATE__', '__PRELOADED_STATE__'].filter(k => { try { return pw[k] != null; } catch { return false; } }).join(',') || 'なし');
    } catch (err) { out.push('error: ' + err); }
    return out;
  }
  function saveDiag() {
    if (!raw.length) return toast('まだ何も回収していません。先に「読」で読み込んでください');
    const t = diagText();
    saveFile(t, 'munpia-diag-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.txt');
    toast('診断データを保存しました。そのファイルを送ってください', 3500);
  }

  const escH = t => String(t).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  function saveForNovel(paras, bodyFs) {
    try {
      const e = epInfo();
      const out = paras.map(p => {
        if (p.blank) return { blank: true };
        const q = { html: p.bold ? `<span style="font-weight:700">${escH(p.text)}</span>` : escH(p.text), text: p.text };
        if (p.center) q.align = 'center';
        const r = p.fs / bodyFs;
        if (Math.abs(r - 1) > 0.08) q.sizeRatio = Math.round(r * 100) / 100;
        return q;
      });
      if (!out.some(p => !p.blank)) return false;
      const key = 'munpia|' + location.pathname;
      const prev = GM_getValue('ep:' + key, null);
      const num = e.num != null ? e.num : prev && prev.num != null && String(prev.num) !== e.entryId ? prev.num : e.entryId ? +e.entryId : null;
      GM_setValue('ep:' + key, {
        key, wk: 'munpia|' + e.workId, work: e.work + '（原文）', title: e.ep, num,
        n: out.filter(p => !p.blank).length, at: Date.now(),
        data: { v: 1, title: e.ep, source: location.href, baseSize: bodyFs, paras: out },
      });
      return true;
    } catch (err) { console.warn('[イカ墨ムンピア] 保存できませんでした', err); return false; }
  }

  let ui = null, toastEl = null, toastT = 0, openMenu = () => {};
  const uiScale = () => { const vv = window.visualViewport; return Math.min(3, Math.max(1, vv && vv.scale ? 1 / vv.scale : 1)); };
  function applyScale() {
    const sc = uiScale(), z = sc > 1.05 ? String(sc) : '';
    if (ui && ui.shadowRoot) ui.shadowRoot.querySelectorAll('.b,.t,.m').forEach(el => { el.style.zoom = z; });
    if (toastEl) toastEl.style.maxWidth = Math.min(420, (innerWidth - 32) / sc) + 'px';
    if (layer) [...layer.children].forEach(el => { el.style.zoom = z; });
  }
  if (window.visualViewport) visualViewport.addEventListener('resize', () => { clearTimeout(applyScale.t); applyScale.t = setTimeout(applyScale, 200); });
  function toast(m, ms) {
    if (!toastEl) return;
    toastEl.textContent = m; toastEl.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, ms || 2500);
  }
  async function onTap() {
    if (running) return;
    if (layer && layer.style.display === 'none' && layer.isConnected) return showLayer();
    const before = items.length;
    const ok = await collectAll();
    if (!ok) return;
    if (!items.length) return toast('文字を回収できませんでした。「読み直す」（ページの再読み込み）を試してください', 4000);
    if (layer && items.length === before) return showLayer();
    openLayer();
  }
  function makeUI() {
    if (ui || !document.body || !isViewer()) return;
    ui = document.createElement('div');
    ui.id = 'kzmp-ui';
    const sr = ui.attachShadow({ mode: 'open' });
    sr.innerHTML = `<style>
      .b{position:fixed;right:14px;top:38%;z-index:2147483001;width:54px;height:54px;border-radius:50%;border:0;background:linear-gradient(145deg,#4f7cff,#2f56d6);color:#fff;font:700 19px/1 system-ui,sans-serif;box-shadow:0 4px 14px rgba(47,86,214,.4);opacity:.92}
      .b:active{transform:scale(.9)}
      .t{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 14px);transform:translateX(-50%);z-index:2147483646;max-width:min(420px,calc(100vw - 32px));width:max-content;box-sizing:border-box;padding:8px 14px;border-radius:12px;background:rgba(24,28,40,.88);color:#fff;font:500 12.5px/1.5 system-ui,sans-serif;white-space:normal;pointer-events:none}
      [hidden]{display:none!important}
      .ov{position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.3);display:flex;align-items:flex-end}
      .m{width:100%;background:#fff;color:#1d2330;border-radius:16px 16px 0 0;padding:14px 14px calc(14px + env(safe-area-inset-bottom,0px));display:grid;gap:8px}
      .m h3{margin:2px 4px 4px;font:600 14px system-ui,sans-serif;color:#2f56d6}
      .m button{text-align:left;padding:12px 14px;border:0;border-radius:10px;background:#f3f4f8;color:inherit;font:500 15px/1.4 system-ui,sans-serif}
      @media (prefers-color-scheme:dark){.m{background:#1c1f29;color:#e2e5ee}.m button{background:#2a2e3b}}
    </style><button class="b" title="読みモード（長押しでメニュー）">読</button><div class="t" hidden></div><div class="ov" hidden><div class="m"></div></div>`;
    document.body.appendChild(ui);
    toastEl = sr.querySelector('.t');
    const ov = sr.querySelector('.ov');
    ov.addEventListener('click', e => { if (e.target === ov) ov.hidden = true; });
    openMenu = () => {
      const m = sr.querySelector('.m');
      m.innerHTML = '<h3>イカ墨ムンピア</h3>';
      const list = [
        ['原文をコピー（段落につなげる）', copyParas],
        ['画面の行どおりにコピー', copyScreen],
        ['診断データを保存（確認用）', saveDiag],
        [`話を開いたら自動で読みモード：${cfg().auto ? 'オン' : 'オフ'}`, () => { const v = !cfg().auto; setCfg({ auto: v }); toast(v ? '自動：話を開いたら読みモードにします' : '自動をやめました'); }],
        ['イカ墨ノベルに全部送り直す', () => { GM_setValue('novelSent', {}); GM_setValue('novelPending', {}); toast('次にイカ墨ノベルを開いたとき、保存してある話を全部送り直します', 3000); }],
        ['ページを読み込み直す', () => location.reload()],
        ['閉じる', () => {}],
      ];
      for (const [label, fn] of list) { const x = document.createElement('button'); x.textContent = label; x.onclick = () => { ov.hidden = true; fn(); }; m.appendChild(x); }
      ov.hidden = false;
    };
    const b = sr.querySelector('.b');
    applyScale();
    setTimeout(applyScale, 300);
    let lp = 0, long = false;
    b.addEventListener('pointerdown', () => { long = false; lp = setTimeout(() => { long = true; openMenu(); }, 600); });
    b.addEventListener('pointerup', () => { clearTimeout(lp); if (!long) onTap(); });
    b.addEventListener('pointercancel', () => clearTimeout(lp));
    b.addEventListener('contextmenu', e => e.preventDefault());
    if (cfg().auto) {
      const t0 = Date.now();
      const wait = setInterval(() => {
        if (items.length && Date.now() - lastDraw > 800) { clearInterval(wait); onTap(); }
        else if (Date.now() - t0 > 20000) clearInterval(wait);
      }, 300);
    }
  }
  const boot = () => { if (document.body) makeUI(); else setTimeout(boot, 100); };
  boot();
  setInterval(makeUI, 1000);

  function novelHandoff() {
    if (window.top !== window.self) return;
    const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const post = o => { try { W.postMessage('kztlNovel:' + JSON.stringify(o), location.origin); } catch {} };
    const strHash = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36) + ':' + t.length; };
    const sigOf = data => strHash(JSON.stringify(((data && data.paras) || []).filter(x => x && !x.blank)
      .map(x => [x.html != null ? x.html : (x.text || ''), x.align || '', x.color || '', x.sizeRatio || '', ''])));
    let lastSend = 0, gotHello = false;
    const sendAll = info => {
      if (Date.now() - lastSend < 3000) return;
      lastSend = Date.now();
      const have = info && info.have && typeof info.have === 'object' ? info.have : null;
      const skipWk = new Set(info && Array.isArray(info.skipWk) ? info.skipWk : []);
      const sent = GM_getValue('novelSent', {}), pending = GM_getValue('novelPending', {});
      const eps = [];
      let fixed = false;
      for (const k of GM_listValues()) {
        if (!k.startsWith('ep:')) continue;
        const v = GM_getValue(k, null);
        if (!v || !v.key || !v.data) continue;
        const h = strHash(JSON.stringify(v.data) + '|' + v.num), sig = sigOf(v.data) + '|' + v.num, s0 = sent[v.key];
        if (s0 && s0.h === h) continue;
        if (have && !skipWk.has(v.wk)) {
          const a = have[v.key];
          const same = Array.isArray(a) && (a[0] === sig || a[1] === sig);
          // 受け取りの返事が届かない端末（iPhoneなど）でも、イカ墨ノベルがもう持っていて、前に送った版と同じなら送らない
          if (a != null && (same || pending[v.key] === h)) { sent[v.key] = { n: v.n, h, at: Date.now() }; fixed = true; continue; }
        }
        eps.push({ key: v.key, wk: v.wk, work: v.work, title: v.title, num: v.num, n: v.n, h, sig, at: v.at, data: v.data });
      }
      if (fixed) GM_setValue('novelSent', sent);
      if (eps.length) {
        eps.forEach(e => { pending[e.key] = e.h; });
        GM_setValue('novelPending', pending);
        post({ type: 'send', eps });
      }
    };
    window.addEventListener('message', e => {
      if (e.origin !== location.origin || typeof e.data !== 'string' || !e.data.startsWith('kztlNovel:')) return;
      let d; try { d = JSON.parse(e.data.slice(10)); } catch { return; }
      if (!d) return;
      if (d.type === 'hello') { gotHello = true; setTimeout(() => sendAll(d.v === 2 ? d : null), 2500); }
      if (d.type === 'ack' && Array.isArray(d.items)) {
        const sent = GM_getValue('novelSent', {});
        let ch = false;
        d.items.forEach(a => { if (a && a.key && String(a.key).startsWith('munpia|')) { sent[a.key] = { n: a.n || 0, h: a.h || '', at: Date.now() }; ch = true; } });
        if (ch) GM_setValue('novelSent', sent);
      }
    });
    const ping = () => post({ type: 'ping' });
    setTimeout(() => { if (!gotHello) ping(); }, 1500);
    setTimeout(() => { if (!gotHello) sendAll(null); }, 8000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ping(); });
    window.addEventListener('focus', ping);
  }
})();
