/* イカ墨ノベル（アプリ版）：イカ墨翻訳を動かすための GM_* の代わり。アプリがページに差し込む */
(function () {
  if (window.__kzShim) return;
  var N = window.kzNative;
  if (!N) return;
  var T = '__KZ_TOKEN__';
  window.__kzShim = true;
  try { delete window.kzNative; } catch (e) { /* 消せなくても合図がないと使えない */ }

  function parse(s) { if (s === null || s === undefined) return undefined; try { return JSON.parse(s); } catch (e) { return undefined; } }
  function GM_getValue(k, d) {
    var s = N.get(T, String(k));
    if (s === null || s === undefined) return d;
    var v = parse(s);
    return v === undefined ? d : v;
  }
  function GM_setValue(k, v) { N.set(T, String(k), JSON.stringify(v === undefined ? null : v)); }
  function GM_deleteValue(k) { N.del(T, String(k)); }
  function GM_listValues() { return parse(N.list(T)) || []; }

  // ── 通信（サイトの外へ） ──
  var cbs = {}, seq = 0;
  function b64ToBuf(b) {
    var bin = atob(b || ''), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }
  window.__kzX = function (id, json) {
    var o = cbs[id];
    if (!o) return;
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

  // ── メニュー（拡張機能のメニューの代わり。開く画面の「≡」から出す） ──
  var menu = [];
  function GM_registerMenuCommand(name, fn) { menu.push({ name: String(name), fn: fn }); return menu.length; }
  window.__kzMenu = function () {
    var old = document.getElementById('kz-app-menu');
    if (old) { old.remove(); return; }
    var ov = document.createElement('div');
    ov.id = 'kz-app-menu';
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.35);display:flex;align-items:flex-end;justify-content:center;';
    var box = document.createElement('div');
    box.style.cssText = 'background:#fff;color:#222;width:100%;max-width:520px;max-height:70vh;overflow:auto;border-radius:14px 14px 0 0;padding:8px 0 16px;font:14px/1.5 sans-serif;';
    var h = document.createElement('div');
    h.textContent = 'イカ墨翻訳のメニュー';
    h.style.cssText = 'padding:10px 16px;font-weight:bold;color:#11a0a0;';
    box.appendChild(h);
    if (!menu.length) {
      var e = document.createElement('div');
      e.textContent = 'このページでは、メニューはありません';
      e.style.cssText = 'padding:10px 16px;color:#888;';
      box.appendChild(e);
    }
    menu.forEach(function (m) {
      var b = document.createElement('button');
      b.textContent = m.name;
      b.style.cssText = 'display:block;width:100%;text-align:left;padding:12px 16px;border:0;border-top:1px solid #eee;background:none;color:#222;font:inherit;';
      b.onclick = function (ev) { ev.stopPropagation(); ov.remove(); try { m.fn(); } catch (err) { console.warn(err); } };
      box.appendChild(b);
    });
    ov.appendChild(box);
    ov.onclick = function () { ov.remove(); };
    box.onclick = function (ev) { ev.stopPropagation(); };
    (document.body || document.documentElement).appendChild(ov);
  };

  // ── ファイルの書き出し（アプリの中の画面は、ふつうのダウンロードができないので、アプリが「ダウンロード」フォルダに保存する） ──
  if (location.host !== 'ikazu23.github.io' && N.save && !HTMLAnchorElement.prototype.__kzDl) {
    var origClick = HTMLAnchorElement.prototype.click;
    var saveHref = function (a) {
      var href = a.href || '', name = a.getAttribute('download') || 'download';
      fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {
        var fr = new FileReader();
        fr.onload = function () {
          var d = String(fr.result || ''), i = d.indexOf(',');
          N.save(T, name, blob.type || 'application/octet-stream', i >= 0 ? d.slice(i + 1) : '');
        };
        fr.readAsDataURL(blob);
      }).catch(function (e) { console.warn('kz save', e); });
    };
    HTMLAnchorElement.prototype.click = function () {
      if (this.hasAttribute('download') && /^(blob|data):/.test(this.href || '')) { saveHref(this); return; }
      return origClick.apply(this, arguments);
    };
    HTMLAnchorElement.prototype.__kzDl = true;
  }

  // イカ墨ノベルの画面からだけ使える：リディ・カカオを開く
  if (location.host === 'ikazu23.github.io' && window.top === window.self) {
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

  var GM_info = { scriptHandler: 'IkasumiApp', version: '1.0', script: { name: 'イカ墨翻訳' } };
  var unsafeWindow = window;
  try {
    (function (GM_getValue, GM_setValue, GM_deleteValue, GM_listValues, GM_xmlhttpRequest, GM, GM_setClipboard, GM_registerMenuCommand, GM_info, unsafeWindow) {
/*__KZ_TRANSLATOR__*/
    })(GM_getValue, GM_setValue, GM_deleteValue, GM_listValues, GM_xmlhttpRequest, GM, GM_setClipboard, GM_registerMenuCommand, GM_info, unsafeWindow);
  } catch (e) {
    console.error('イカ墨翻訳', e);
  }
})();
