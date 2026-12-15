/* イカ墨ノベル（PC版）：Android版の window.kzNative と同じ形を、Windows（WebView2）のしくみで作る。
   値を返すもの（get・set・list など）はアプリの部品を直接呼んで同期的にやりとりし、返さないものはメッセージで送る。
   ページのスクリプトより先に入る。いちばん外のページだけ */
(function () {
  if (window.top !== window.self || window.kzNative) return;
  var W = window.chrome && window.chrome.webview;
  if (!W) return;
  var S = null;
  try { S = W.hostObjects && W.hostObjects.sync && W.hostObjects.sync.kz; } catch (e) { S = null; }
  if (!S) return;
  function post(op, a) { try { W.postMessage(JSON.stringify({ op: op, a: a })); } catch (e) { } }
  function call(fn) { try { return fn(); } catch (e) { return null; } }
  var N = {
    // 値がないときは "0"、あるときは "1"＋値 が返ってくる（空の文字と「ない」を分けるため）
    get: function (t, k) { var r = call(function () { return S.Get(String(t), String(k)); }); return typeof r === 'string' && r.charAt(0) === '1' ? r.slice(1) : null; },
    set: function (t, k, v) { return call(function () { return S.Set(String(t), String(k), String(v)); }) === '1'; },
    del: function (t, k) { call(function () { return S.Del(String(t), String(k)); }); },
    list: function (t) { return call(function () { return S.List(String(t)); }) || '[]'; },
    clip: function (t, s) { post('clip', [t, String(s)]); },
    save: function (t, n, m, b) { post('save', [t, n, m, b]); },
    saveBegin: function (t, n, m) { var r = call(function () { return S.SaveBegin(String(t), String(n || ''), String(m || '')); }); var i = parseInt(r, 10); return isNaN(i) ? -1 : i; },
    saveChunk: function (t, id, b) { return call(function () { return S.SaveChunk(String(t), String(id), String(b || '')); }) === '1'; },
    saveEnd: function (t, id, g) { post('saveEnd', [t, id, !!g]); },
    open: function (t, u) { post('open', [t, String(u || '')]); },
    back: function (t) { post('back', [t]); },
    scroll: function (t, d) { },
    abort: function (t, id) { post('abort', [t, id]); },
    xhr: function (t, id, j) { post('xhr', [t, id, j]); }
  };
  try { Object.defineProperty(window, 'kzNative', { value: N, writable: false, configurable: false }); } catch (e) { window.kzNative = N; }
  // Googleのログイン（ドライブ同期）は、いつものブラウザで開いてもらう（アプリの中の画面ではGoogleがログインさせてくれないことがあるため）
  var P = { version: 1, login: function (u) { post('ext', ['', String(u || '')]); } };
  try { Object.defineProperty(window, 'kzPc', { value: P, writable: false, configurable: false }); } catch (e) { window.kzPc = P; }
})();
