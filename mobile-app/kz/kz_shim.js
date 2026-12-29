/* イカ墨ノベル（アプリ版）：イカ墨翻訳を動かすための GM_* の代わり。アプリがページに差し込む */
(function () {
  // 1つのページに、イカ墨翻訳（MAIN）とムンピアくんの2つを別々に入れることがあるので、印（GUARD）を分ける
  var GUARD = '__KZ_GUARD__', KZ_MAIN = __KZ_MAIN__;
  // 保存の名前の頭（スクリプトごと。イカ墨翻訳は空＝今までどおり）。拡張機能でもスクリプトごとに保存が別なので、それに合わせる
  var NS = '__KZ_NS__', NSP = NS ? NS + '\u0001' : '', OTHER = /^[a-z]{2}\u0001/;
  if (window[GUARD]) return;
  var N = window.kzNative;
  if (!N) return;
  var T = '__KZ_TOKEN__';
  window[GUARD] = true;
  if (KZ_MAIN) window.__kzShim = true;

  function parse(s) { if (s === null || s === undefined) return undefined; try { return JSON.parse(s); } catch (e) { return undefined; } }
  function GM_getValue(k, d) {
    var s = N.get(T, NSP + String(k));
    if (s === null || s === undefined) return d;
    var v = parse(s);
    return v === undefined ? d : v;
  }
  function GM_setValue(k, v) { N.set(T, NSP + String(k), JSON.stringify(v === undefined ? null : v)); }
  function GM_deleteValue(k) { N.del(T, NSP + String(k)); }
  function GM_listValues() {
    var all = parse(N.list(T)) || [];
    return NSP ? all.filter(function (k) { return k.indexOf(NSP) === 0; }).map(function (k) { return k.slice(NSP.length); })
               : all.filter(function (k) { return !OTHER.test(k); });
  }

  // ── 通信（サイトの外へ） ──
  var cbs = {}, seq = Math.floor(Math.random() * 1e9);   // 2つ入れても番号がぶつからないように
  function b64ToBuf(b) {
    var bin = atob(b || ''), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }
  var prevX = window.__kzX;
  window.__kzX = function (id, json) {
    var o = cbs[id];
    if (!o) { if (prevX) prevX(id, json); return; }
    delete cbs[id];
    var r = parse(json) || {};
    var rt = o.responseType || '';
    var resp = {
      readyState: 4, status: r.status || 0, statusText: r.statusText || '',
      responseHeaders: r.headers || '', finalUrl: r.finalUrl || o.url, context: o.context
    };
    if (r.b64 !== undefined) {
      var buf = b64ToBuf(r.b64);
      resp.response = rt === 'blob' ? new Blob([buf], { type: r.type || '' }) : buf;
      resp.responseText = '';
    } else {
      resp.responseText = r.text || '';
      if (rt === 'json') { resp.response = parse(resp.responseText); } else resp.response = resp.responseText;
    }
    try {
      if (r.aborted) { o.onabort && o.onabort(resp); }
      else if (r.timeout) { o.ontimeout && o.ontimeout(resp); }
      else if (r.error !== undefined) { resp.error = r.error; o.onerror && o.onerror(resp); }
      else {
        o.onreadystatechange && o.onreadystatechange(resp);
        o.onprogress && o.onprogress(resp);
        o.onload && o.onload(resp);
      }
    } finally {
      try { o.onloadend && o.onloadend(resp); } catch (e) { }
    }
  };
  function GM_xmlhttpRequest(o) {
    o = o || {};
    var id = ++seq;
    cbs[id] = o;
    var data = o.data;
    if (data !== undefined && data !== null && typeof data !== 'string') { try { data = JSON.stringify(data); } catch (e) { data = String(data); } }
    try {
      N.xhr(T, id, JSON.stringify({
        method: o.method || 'GET', url: String(o.url || ''), headers: o.headers || {},
        data: data === undefined ? null : data, timeout: o.timeout || 0,
        responseType: o.responseType || '', anonymous: !!o.anonymous
      }));
    } catch (e) {
      delete cbs[id];
      setTimeout(function () { o.onerror && o.onerror({ status: 0, error: String(e), responseText: '' }); }, 0);
    }
    return { abort: function () { if (cbs[id]) { N.abort(T, id); } } };
  }
  var GM = {
    xmlHttpRequest: function (o) {
      return new Promise(function (res, rej) {
        var x = {};
        for (var k in o) x[k] = o[k];
        x.onload = function (r) { try { o.onload && o.onload(r); } finally { res(r); } };
        x.onerror = function (r) { try { o.onerror && o.onerror(r); } finally { rej(r); } };
        x.ontimeout = function (r) { try { o.ontimeout && o.ontimeout(r); } finally { rej(r); } };
        GM_xmlhttpRequest(x);
      });
    }
  };
  function GM_setClipboard(t) { N.clip(T, String(t)); }
  // コピーしてある文を読む（ボタンを押した直後だけ）。読めないアプリ（古い版・iPhone版・PC版）では用意しない
  if (KZ_MAIN && typeof N.paste === 'function') {
    GM.kzPaste = function () {
      var ua = navigator.userActivation;
      if (ua && !ua.isActive) return null;
      try { var s = N.paste(T); return typeof s === 'string' ? s : null; } catch (e) { return null; }
    };
    // イカ墨ノベルの編集画面の「貼り付け」からも使う（ほかのサイトには出さない）
    if (location.protocol === 'https:' && location.host === 'ikazu23.github.io' && window.top === window.self) window.kzPaste = GM.kzPaste;
  }

  // ── メニュー（拡張機能のメニューの代わり。開く画面の「≡」から出す） ──
  var menu = [];
  // イカ墨原文・ムンピアくんのメニューも、イカ墨翻訳の「メニュー」に一緒に出す（ページの中の共通の置き場）
  var GROUP = NS === 'gb' ? 'イカ墨原文' : NS === 'mp' ? 'ムンピア' : 'イカ墨翻訳';
  function GM_registerMenuCommand(name, fn) {
    menu.push({ name: String(name), fn: fn });
    if (!KZ_MAIN) { (window.__kzMenuReg = window.__kzMenuReg || []).push({ group: GROUP, name: String(name), fn: fn }); }
    return menu.length;
  }
  if (KZ_MAIN) window.__kzMenu = function () {
    var old = document.getElementById('kz-app-menu');
    if (old) { old.remove(); return; }
    var ov = document.createElement('div');
    ov.id = 'kz-app-menu';
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.35);display:flex;align-items:flex-end;justify-content:center;';
    var box = document.createElement('div');
    box.style.cssText = 'background:#fff;color:#222;width:100%;max-width:520px;max-height:70vh;overflow:auto;border-radius:14px 14px 0 0;padding:8px 0 16px;font:14px/1.5 sans-serif;';
    var head = function (t, col) {
      var h = document.createElement('div');
      h.textContent = t;
      h.style.cssText = 'padding:12px 16px 6px;font-weight:bold;color:' + (col || '#11a0a0') + ';';
      box.appendChild(h);
    };
    var item = function (name, fn) {
      var b = document.createElement('button');
      b.textContent = name;
      b.style.cssText = 'display:block;width:100%;text-align:left;padding:12px 16px;border:0;border-top:1px solid #eee;background:none;color:#222;font:inherit;';
      b.onclick = function (ev) { ev.stopPropagation(); ov.remove(); try { fn(); } catch (err) { console.warn(err); } };
      box.appendChild(b);
    };
    head('イカ墨翻訳');
    menu.forEach(function (m) { item(m.name, m.fn); });
    // イカ墨原文
    var gb = window.__kzSrcRoot && window.__kzSrcRoot('gb');
    var reg = window.__kzMenuReg || [];
    var gbItems = reg.filter(function (m) { return m.group === 'イカ墨原文'; });
    if (gb || gbItems.length) {
      head('イカ墨原文', '#c4613a');
      if (gb && gb.querySelector('.gear')) item('取り出し・保存・コピーのメニュー', function () { gb.querySelector('.gear').click(); });
      gbItems.forEach(function (m) { item(m.name, m.fn); });
    }
    // ムンピアくん
    var mp = window.__kzSrcRoot && window.__kzSrcRoot('mp');
    var mpItems = reg.filter(function (m) { return m.group === 'ムンピア'; });
    if (mp || mpItems.length) {
      head('ムンピア', '#2f56d6');
      if (mp && mp.querySelector('.b')) item('ムンピアのメニュー（コピー・自動読みモードなど）', function () { window.__kzSrcLong && window.__kzSrcLong(); });
      mpItems.forEach(function (m) { item(m.name, m.fn); });
    }
    ov.appendChild(box);
    ov.onclick = function () { ov.remove(); };
    box.onclick = function (ev) { ev.stopPropagation(); };
    (document.body || document.documentElement).appendChild(ov);
  };

  // ── ファイルの書き出し（アプリの中の画面は、ふつうのダウンロードができないので、アプリが「ダウンロード」フォルダに保存する） ──
  // イカ墨ノベルの画面でも同じ（「この話の訳を書き出す」など、ふつうのダウンロードで書き出すもの）
  if (KZ_MAIN && N.save && !HTMLAnchorElement.prototype.__kzDl) {
    var origClick = HTMLAnchorElement.prototype.click;
    // 少しずつ（2MBずつ）アプリに渡す。大きいファイル（訳の記録など）を一度に渡すとメモリが足りなくて止まるので
    var b64Of = function (blob) {
      return new Promise(function (res, rej) {
        var fr = new FileReader();
        fr.onload = function () { var d = String(fr.result || ''), i = d.indexOf(','); res(i >= 0 ? d.slice(i + 1) : ''); };
        fr.onerror = function () { rej(fr.error); };
        fr.readAsDataURL(blob);
      });
    };
    var saveHref = function (a) {
      var href = a.href || '', name = a.getAttribute('download') || 'download';
      fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {
        var type = blob.type || 'application/octet-stream';
        if (!N.saveBegin) return b64Of(blob).then(function (b) { N.save(T, name, type, b); });
        var id = N.saveBegin(T, name, type);
        if (id < 0) { N.saveEnd(T, -1, false); return; }
        var CH = 2 * 1024 * 1024, off = 0;
        var next = function () {
          if (off >= blob.size) { N.saveEnd(T, id, true); return; }
          var part = blob.slice(off, off + CH);
          off += CH;
          return b64Of(part).then(function (b) {
            if (!N.saveChunk(T, id, b)) { N.saveEnd(T, id, false); return; }
            return next();
          });
        };
        return Promise.resolve(next()).catch(function (e) { console.warn('kz save', e); N.saveEnd(T, id, false); });
      }).catch(function (e) { console.warn('kz save', e); });
    };
    HTMLAnchorElement.prototype.click = function () {
      if (this.hasAttribute('download') && /^(blob|data):/.test(this.href || '')) { saveHref(this); return; }
      return origClick.apply(this, arguments);
    };
    HTMLAnchorElement.prototype.__kzDl = true;
  }

  // 丸いボタンの入れ物（#kztl-host など）がページに足された瞬間に隠す（1秒ごとの確認だけだと、一瞬見えてしまう）
  var watchHosts = function (fn) {
    var ids = { 'kztl-host': 1, 'kzsrc-host': 1, 'kzmp-ui': 1 };
    var mo = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var a = muts[i].addedNodes;
        for (var j = 0; j < a.length; j++) {
          if (a[j].id && ids[a[j].id]) { fn(); return; }
          if (a[j].shadowRoot && a[j].shadowRoot.querySelector('#fab')) { fn(); return; }   // イカ墨翻訳のWT（まんが）ボタン
        }
      }
    });
    var watchBody = function () { if (document.body) mo.observe(document.body, { childList: true }); else setTimeout(watchBody, 50); };
    mo.observe(document.documentElement, { childList: true });
    watchBody();
  };

  // ── 丸い翻訳ボタン（訳・⚙）は、アプリでは上のバーの「訳す」「⚙」で押す。丸いボタンは隠す（メニューで出せる） ──
  if (KZ_MAIN && location.host !== 'ikazu23.github.io' && window.top === window.self) {
    var dockRoot = function () { var h = document.getElementById('kztl-host'); return h && h.shadowRoot; };
    var dockBtn = function (sel) { var r = dockRoot(); return r && r.querySelector(sel); };
    // イカ墨原文（#kzsrc-host）・ムンピアくん（#kzmp-ui）の丸いボタン
    var srcRoot = function (which) {
      var h = document.getElementById(which === 'mp' ? 'kzmp-ui' : 'kzsrc-host');
      return h && h.shadowRoot;
    };
    window.__kzSrcRoot = srcRoot;
    var hideIn = function (r, css) {
      if (!r) return;
      var show = !!GM_getValue('app:showDock', false);
      var st = r.querySelector('#kz-app-dock');
      if (!st) { st = document.createElement('style'); st.id = 'kz-app-dock'; r.appendChild(st); }
      var want = show ? '' : css;
      if (st.textContent !== want) st.textContent = want;
    };
    // イカ墨翻訳のWT（まんが・ウェブトゥーン）ボタン：id のない入れ物の中の #fab
    var wtHost = function () {
      var ch = document.documentElement.children;
      for (var i = ch.length - 1; i >= 0; i--) { var r = ch[i].shadowRoot; if (r && r.querySelector('#fab[aria-label*="WT"]')) return ch[i]; }
      return null;
    };
    var applyDock = function () {
      var wh = wtHost();
      if (wh) hideIn(wh.shadowRoot, '#fab{display:none!important}');
      hideIn(dockRoot(), '.dock{display:none!important}');
      hideIn(srcRoot('gb'), '.dock{display:none!important}');
      hideIn(srcRoot('mp'), '.b{display:none!important}');
      return !!dockRoot();
    };
    applyDock();
    watchHosts(applyDock);
    setInterval(applyDock, 1000);   // 念のため（あるかを見るだけ。軽い）
    // 訳す：WT（まんが）のページなら WT のボタン、ふつうは小説のボタン
    var wtActive = function () { var wh = wtHost(); return wh && wh.style.display !== 'none' ? wh : null; };
    window.__kzTap = function () {
      var wh = wtActive();
      if (wh) {
        var f = wh.shadowRoot.querySelector('#fab');
        f.setPointerCapture = function () { };   // 指で押したのと同じにする（作った押し方では、指の追いかけができないので）
        var o = { bubbles: true, composed: true, pointerId: 1, clientX: 0, clientY: 0, isPrimary: true };
        f.dispatchEvent(new PointerEvent('pointerdown', o));
        f.dispatchEvent(new PointerEvent('pointerup', o));
        return true;
      }
      var b = dockBtn('.fab.main'); if (b) b.click(); return !!b;
    };
    window.__kzGear = function () { var b = dockBtn('.fab.sub.gear'); if (b) b.click(); return !!b; };
    // 長押し（＝この話の「挿絵あり」の切り替え）
    window.__kzLong = function () {
      var b = dockBtn('.fab.main'); if (!b) return false;
      var o = { bubbles: true, composed: true, pointerId: 1, clientX: 0, clientY: 0 };
      b.dispatchEvent(new PointerEvent('pointerdown', o));
      setTimeout(function () { b.dispatchEvent(new PointerEvent('pointerup', o)); b.click(); }, 700);
      return true;
    };
    // 今の状態（ボタンの文字）をバーに出す用
    window.__kzLabel = function () {
      var wh = wtActive();
      if (wh) { var f = wh.shadowRoot.querySelector('#fab'); return f.classList.contains('busy') ? 'busy' : f.classList.contains('on') ? 'orig' : 'tr'; }
      var b = dockBtn('.fab.main'); if (!b) return '';
      if (b.classList.contains('busy')) return 'busy';
      return /原/.test(b.textContent || '') ? 'orig' : 'tr';
    };
    // ── 原文（イカ墨原文の「原」・Munpia ではムンピアくんの「読」）を、下のバーから押す ──
    var press = function (el, longMs, upOnWindow) {
      var o = { bubbles: true, composed: true, pointerId: 1, clientX: 0, clientY: 0, isPrimary: true };
      el.dispatchEvent(new PointerEvent('pointerdown', o));
      setTimeout(function () { (upOnWindow ? window : el).dispatchEvent(new PointerEvent('pointerup', o)); }, longMs);
    };
    window.__kzSrc = function () {
      var mp = srcRoot('mp'), b = mp && mp.querySelector('.b');
      if (b) { press(b, 30, false); return 'mp'; }
      var gb = srcRoot('gb'), m = gb && gb.querySelector('.main');
      if (m) { press(m, 30, true); return 'gb'; }
      return '';
    };
    window.__kzSrcLong = function () {
      var mp = srcRoot('mp'), b = mp && mp.querySelector('.b');
      if (b) { press(b, 700, false); return 'mp'; }
      var gb = srcRoot('gb'), m = gb && gb.querySelector('.main');
      if (m) { press(m, 700, true); return 'gb'; }
      return '';
    };
    // 下のバーの表示用：mp＝ムンピアの読みモード、rec＝イカ墨原文が記録中、gb＝イカ墨原文
    window.__kzSrcState = function () {
      if (srcRoot('mp') && srcRoot('mp').querySelector('.b')) return 'mp';
      var gb = srcRoot('gb'), m = gb && gb.querySelector('.main');
      if (!m) return 'none';
      return m.classList.contains('rec') ? 'rec' : 'gb';
    };
    GM_registerMenuCommand('丸いボタンを出す／隠す（アプリ）', function () {
      GM_setValue('app:showDock', !GM_getValue('app:showDock', false)); applyDock();
    });
  }

  // ── イカ墨ノベルの画面：イカ墨原文・ムンピアくんの丸いボタンはいらない（ここでは取り出さない）。
  //    イカ墨翻訳の丸いボタンは、話を読んでいるときだけ出す（本棚・目次では出さない） ──
  if (KZ_MAIN && location.host === 'ikazu23.github.io' && window.top === window.self) {
    var novelHide = function () {
      var inReader = false;
      try { inReader = typeof state !== 'undefined' && !!(state && state.currentEpisodeId); } catch (e) { }
      var put = function (hostId, css) {
        var h = document.getElementById(hostId), r = h && h.shadowRoot;
        if (!r) return;
        var st = r.querySelector('#kz-app-novel');
        if (!st) { st = document.createElement('style'); st.id = 'kz-app-novel'; r.appendChild(st); }
        if (st.textContent !== css) st.textContent = css;
      };
      put('kzsrc-host', '.dock{display:none!important}');
      put('kzmp-ui', '.b{display:none!important}');
      put('kztl-host', '.dock{display:none!important}');   // 丸いボタンは出さない。上のバーの「訳」で押す
      // 上のバー（「한」の左）に「訳」ボタン。イカ墨翻訳が「この話は訳せる」と判断したときだけ出す
      var th = document.getElementById('kztl-host'), tr = th && th.shadowRoot;
      var dock = tr && tr.querySelector('.dock'), fab = tr && tr.querySelector('.fab.main');
      var can = inReader && fab && dock && !dock.hidden && !fab.hidden;
      var bar = document.getElementById('topbar');
      var btn = document.getElementById('kz-app-tr');
      if (!btn && bar) {
        btn = document.createElement('button');
        btn.id = 'kz-app-tr';
        btn.title = '訳す（長押しで翻訳の設定）';
        btn.style.cssText = 'display:none;align-items:center;justify-content:center;gap:1px;min-width:36px;height:32px;padding:0 6px;border:0;border-radius:9px;background:transparent;color:inherit;font:700 13px/1 inherit;flex-shrink:0;';
        btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h9M8.5 3v2M6 5c.5 3 2.5 5.5 5 7M11 5c-.6 3.4-3 6.5-6.5 8"/><path d="M13 21l4-10 4 10M14.5 17.5h5"/></svg><span class="kz-app-tr-l"></span>';
        var lp = 0, long = false;
        var trRoot = function () { var h = document.getElementById('kztl-host'); return h && h.shadowRoot; };
        btn.addEventListener('pointerdown', function () { long = false; clearTimeout(lp); lp = setTimeout(function () { long = true; var r = trRoot(), g = r && r.querySelector('.fab.sub.gear'); if (g) g.click(); }, 600); });
        btn.addEventListener('pointerup', function () { clearTimeout(lp); });
        btn.addEventListener('pointercancel', function () { clearTimeout(lp); });
        btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
        btn.addEventListener('click', function () { if (long) { long = false; return; } var r = trRoot(), f = r && r.querySelector('.fab.main'); if (f) f.click(); });
        bar.insertBefore(btn, document.getElementById('topbar-ko') || null);
      }
      if (btn) {
        btn.style.display = can ? 'inline-flex' : 'none';
        if (can) {
          var busy = fab.classList.contains('busy'), orig = /原/.test(fab.textContent || '');
          var l = btn.querySelector('.kz-app-tr-l'), t = busy ? '…' : orig ? '原' : '';
          if (l.textContent !== t) l.textContent = t;
          btn.style.color = busy || orig ? '#0b8a8a' : '';
        }
      }
    };
    novelHide();
    watchHosts(novelHide);
    setInterval(novelHide, 700);
  }

  // イカ墨ノベルの画面からだけ使える：リディ・カカオを開く
  if (KZ_MAIN && location.host === 'ikazu23.github.io' && window.top === window.self) {
    window.kzApp = {
      version: 1,
      openBrowser: function (url) { N.open(T, String(url || '')); }
    };
    // 本棚の上に「訳」ボタン（リディ・カカオを開く）を足す。Web版のファイルは変えない
    var addBtn = function () {
      if (document.getElementById('lib-app-open')) return true;
      var bar = document.getElementById('library-topbar');
      if (!bar) return false;
      var b = document.createElement('button');
      b.className = 'lib-tb-btn'; b.id = 'lib-app-open'; b.title = 'リディ・カカオを開く（イカ墨翻訳）';
      b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h9M8.5 3v2M6 5c.5 3 2.5 5.5 5 7M11 5c-.6 3.4-3 6.5-6.5 8"/><path d="M13 21l4-10 4 10M14.5 17.5h5"/></svg>';
      b.onclick = function () { N.open(T, ''); };
      bar.insertBefore(b, bar.querySelector('.lib-tb-btn'));
      return true;
    };
    if (!addBtn()) { var tries = 0, tm = setInterval(function () { if (addBtn() || ++tries > 40) clearInterval(tm); }, 500); }
  }

  // ── 下のバーを、読んでいる間は隠す：スクロールの向きと、画面の下の方のタップをアプリに知らせる ──
  if (KZ_MAIN && location.host !== 'ikazu23.github.io' && window.top === window.self && N.scroll) {
    var lastY = new WeakMap(), acc = 0, lastDir = 0, lastSent = 0;
    var posOf = function (t) { return t === document || t === document.documentElement || t === document.body || !t ? (window.scrollY || document.documentElement.scrollTop || 0) : (t.scrollTop || 0); };
    document.addEventListener('scroll', function (e) {
      var t = e.target && e.target.nodeType === 1 ? e.target : document;
      var y = posOf(t), py = lastY.has(t) ? lastY.get(t) : y;
      lastY.set(t, y);
      var dy = y - py;
      if (!dy) return;
      acc = (acc > 0) === (dy > 0) ? acc + dy : dy;
      var dir = acc > 24 ? 1 : acc < -16 ? -1 : 0;
      if (dir && (dir !== lastDir || Date.now() - lastSent > 1500)) { lastDir = dir; lastSent = Date.now(); try { N.scroll(T, dir); } catch (err) { } }
    }, { capture: true, passive: true });
    var tx = 0, ty = 0, tt = 0;
    document.addEventListener('touchstart', function (e) { var p = e.touches && e.touches[0]; if (p) { tx = p.clientX; ty = p.clientY; tt = Date.now(); } }, { capture: true, passive: true });
    document.addEventListener('touchend', function (e) {
      var p = e.changedTouches && e.changedTouches[0]; if (!p) return;
      if (Date.now() - tt < 400 && Math.abs(p.clientX - tx) + Math.abs(p.clientY - ty) < 12 && p.clientY > innerHeight * 0.8) { try { N.scroll(T, -1); } catch (err) { } }
    }, { capture: true, passive: true });
  }

  var GM_info = { scriptHandler: 'IkasumiApp', version: '1.0', script: { name: 'イカ墨翻訳' } };
  var unsafeWindow = window;
  var runUser = function () {
    try {
      (function (GM_getValue, GM_setValue, GM_deleteValue, GM_listValues, GM_xmlhttpRequest, GM, GM_setClipboard, GM_registerMenuCommand, GM_info, unsafeWindow) {
/*__KZ_TRANSLATOR__*/
      })(GM_getValue, GM_setValue, GM_deleteValue, GM_listValues, GM_xmlhttpRequest, GM, GM_setClipboard, GM_registerMenuCommand, GM_info, unsafeWindow);
    } catch (e) {
      console.error(GROUP, e);
    }
  };
  // いちばん最初（document-start）に入れたときは、<html> ができるのを待ってから動かす（ページのスクリプトより前に動く）
  if (document.documentElement) runUser();
  else {
    var mo = new MutationObserver(function () { if (document.documentElement) { mo.disconnect(); runUser(); } });
    mo.observe(document, { childList: true });
  }
})();
