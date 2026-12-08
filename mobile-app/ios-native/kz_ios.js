/* イカ墨ノベル（iPhone版）：Android版の window.kzNative と同じ形を、iPhoneのしくみで作る。
   値を返すもの（get・set・list など）は prompt で同期的にやりとりし、返さないものはメッセージで送る。
   ページのスクリプトより先（document start）に入るので、prompt と messageHandlers を先に握っておく */
(function () {
  if (window.kzNative) return;
  var H = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.kz;
  if (!H) return;
  var P = window.prompt.bind(window);
  var PRE = '\u0001kz:';
  function sync(op, a) { try { return P(PRE + JSON.stringify({ op: op, a: a })); } catch (e) { return null; } }
  function post(op, a) { try { H.postMessage({ op: op, a: a }); } catch (e) { } }
  var N = {
    get: function (t, k) { var r = sync('get', [t, k]); return r === null || r === undefined ? null : r; },
    set: function (t, k, v) { return sync('set', [t, k, v]) === '1'; },
    del: function (t, k) { sync('del', [t, k]); },
    list: function (t) { return sync('list', [t]) || '[]'; },
    clip: function (t, s) { post('clip', [t, String(s)]); },
    save: function (t, n, m, b) { post('save', [t, n, m, b]); },
    saveBegin: function (t, n, m) { var r = sync('saveBegin', [t, n, m]); var i = parseInt(r, 10); return isNaN(i) ? -1 : i; },
    saveChunk: function (t, id, b) { return sync('saveChunk', [t, id, b]) === '1'; },
    saveEnd: function (t, id, g) { post('saveEnd', [t, id, !!g]); },
    open: function (t, u) { post('open', [t, String(u || '')]); },
    back: function (t) { post('back', [t]); },
    scroll: function (t, d) { post('scroll', [t, d]); },
    abort: function (t, id) { post('abort', [t, id]); },
    xhr: function (t, id, j) { post('xhr', [t, id, j]); }
  };
  try { Object.defineProperty(window, 'kzNative', { value: N, writable: false, configurable: false }); } catch (e) { window.kzNative = N; }
})();
