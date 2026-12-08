import UIKit
import WebKit

/// ページの中の window.kzNative（kz_ios.js）の相手。合図（token）が合わないものは何もしない。
/// 値を返すもの（get・set・list・saveBegin・saveChunk）は prompt で受け取り（handleSync）、返さないものはメッセージで受け取る。
final class KzBridge: NSObject, WKScriptMessageHandler {
    static let promptPrefix = "\u{1}kz:"

    let token: String
    let isMain: Bool
    weak var webView: WKWebView?
    weak var host: UIViewController?
    var onOpen: ((String) -> Void)?
    var onBack: (() -> Void)?
    var onScroll: ((Int) -> Void)?

    private var tasks: [Int: URLSessionDataTask] = [:]
    private let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.httpShouldSetCookies = false
        c.httpCookieAcceptPolicy = .never
        c.timeoutIntervalForRequest = 300
        c.timeoutIntervalForResource = 600
        return URLSession(configuration: c)
    }()

    init(webView: WKWebView, isMain: Bool, host: UIViewController) {
        self.token = UUID().uuidString.replacingOccurrences(of: "-", with: "") + String(Int.random(in: 100000...999999))
        self.webView = webView
        self.isMain = isMain
        self.host = host
        super.init()
    }

    private func ok(_ a: [Any]) -> Bool { (a.first as? String) == token }
    private func str(_ a: [Any], _ i: Int) -> String { i < a.count ? (a[i] as? String ?? (a[i] as? NSNumber)?.stringValue ?? "") : "" }
    private func int(_ a: [Any], _ i: Int) -> Int { i < a.count ? ((a[i] as? NSNumber)?.intValue ?? Int(a[i] as? String ?? "") ?? -1) : -1 }
    private func bool(_ a: [Any], _ i: Int) -> Bool { i < a.count ? ((a[i] as? NSNumber)?.boolValue ?? false) : false }

    // MARK: 値を返すもの（prompt）
    func handleSync(_ json: String) -> String? {
        guard let d = json.data(using: .utf8),
              let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
              let op = o["op"] as? String, let a = o["a"] as? [Any], ok(a) else { return nil }
        let s = KzStore.shared
        switch op {
        case "get": return s.get(str(a, 1))
        case "set": return s.set(str(a, 1), str(a, 2)) ? "1" : "0"
        case "del": s.del(str(a, 1)); return "1"
        case "list": return s.listJson()
        case "saveBegin": return String(saveBegin(name: str(a, 1)))
        case "saveChunk": return saveChunk(id: int(a, 1), b64: str(a, 2)) ? "1" : "0"
        default: return nil
        }
    }

    // MARK: 返さないもの（メッセージ）
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let o = message.body as? [String: Any], let op = o["op"] as? String, let a = o["a"] as? [Any], ok(a) else { return }
        switch op {
        case "clip": UIPasteboard.general.string = str(a, 1)
        case "save":
            let data = Data(base64Encoded: str(a, 3), options: .ignoreUnknownCharacters) ?? Data()
            let id = saveBegin(name: str(a, 1))
            if id > 0, let h = saveFiles[id] { h.write(data) }
            saveEnd(id: id, good: id > 0)
        case "saveEnd": saveEnd(id: int(a, 1), good: bool(a, 2))
        case "open": if isMain { onOpen?(str(a, 1)) }
        case "back": if !isMain { onBack?() }
        case "scroll": onScroll?(int(a, 1))
        case "abort": let id = int(a, 1); tasks[id]?.cancel()
        case "xhr": xhr(id: int(a, 1), json: str(a, 2))
        default: break
        }
    }

    // MARK: 書き出し（少しずつ一時ファイルに書いて、最後に「共有」から保存してもらう）
    private var saveSeq = 0
    private var saveFiles: [Int: FileHandle] = [:]
    private var saveURLs: [Int: URL] = [:]

    private func saveBegin(name: String) -> Int {
        var fn = name.isEmpty ? "download" : name
        for ch in ["\\", "/", ":", "*", "?", "\"", "<", ">", "|"] { fn = fn.replacingOccurrences(of: ch, with: "_") }
        saveSeq += 1
        let id = saveSeq
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("kzsave/\(id)", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let u = dir.appendingPathComponent(fn)
        FileManager.default.createFile(atPath: u.path, contents: nil)
        guard let h = try? FileHandle(forWritingTo: u) else { return -1 }
        saveFiles[id] = h
        saveURLs[id] = u
        return id
    }
    private func saveChunk(id: Int, b64: String) -> Bool {
        guard let h = saveFiles[id], let d = Data(base64Encoded: b64, options: .ignoreUnknownCharacters) else { return false }
        h.write(d)
        return true
    }
    private func saveEnd(id: Int, good: Bool) {
        let h = saveFiles.removeValue(forKey: id)
        try? h?.close()
        guard let u = saveURLs.removeValue(forKey: id) else {
            KzToast.show("保存できませんでした", in: host?.view)
            return
        }
        guard good else {
            try? FileManager.default.removeItem(at: u)
            KzToast.show("保存できませんでした：\(u.lastPathComponent)", in: host?.view)
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let host = self.host else { return }
            let vc = UIActivityViewController(activityItems: [u], applicationActivities: nil)
            vc.popoverPresentationController?.sourceView = host.view
            vc.popoverPresentationController?.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.maxY - 80, width: 1, height: 1)
            var top: UIViewController = host
            while let p = top.presentedViewController { top = p }
            top.present(vc, animated: true)
        }
    }

    // MARK: 通信（GM_xmlhttpRequest の代わり。サイトのログイン情報（Cookie）も付ける）
    private func xhr(id: Int, json: String) {
        guard let d = json.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
              let us = o["url"] as? String, let url = URL(string: us), url.scheme == "https" || url.scheme == "http" else {
            reply(id, ["error": "bad url"])
            return
        }
        var req = URLRequest(url: url)
        let method = ((o["method"] as? String) ?? "GET").uppercased()
        req.httpMethod = method
        let timeout = (o["timeout"] as? NSNumber)?.doubleValue ?? 0
        req.timeoutInterval = timeout > 0 ? timeout / 1000 : 300
        var hasCookie = false
        if let h = o["headers"] as? [String: Any] {
            for (k, v) in h {
                if k.lowercased() == "cookie" { hasCookie = true }
                req.setValue((v as? String) ?? "\(v)", forHTTPHeaderField: k)
            }
        }
        if let body = o["data"] as? String, method != "GET", method != "HEAD" { req.httpBody = Data(body.utf8) }
        let rt = (o["responseType"] as? String) ?? ""
        let binary = rt == "arraybuffer" || rt == "blob"
        let anonymous = (o["anonymous"] as? NSNumber)?.boolValue ?? false
        let start: (URLRequest) -> Void = { [weak self] r in
            guard let self = self else { return }
            let task = self.session.dataTask(with: r) { [weak self] data, resp, err in
                DispatchQueue.main.async { self?.finish(id: id, data: data, resp: resp, err: err, binary: binary) }
            }
            self.tasks[id] = task
            task.resume()
        }
        if anonymous || hasCookie { start(req); return }
        DispatchQueue.main.async {
            WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
                let host = url.host?.lowercased() ?? ""
                let path = url.path.isEmpty ? "/" : url.path
                let now = Date()
                let ms = cookies.filter { c in
                    var dom = c.domain.lowercased()
                    if dom.hasPrefix(".") { dom.removeFirst() }
                    let hostOk = host == dom || host.hasSuffix("." + dom)
                    let pathOk = path.hasPrefix(c.path.isEmpty ? "/" : c.path)
                    let secOk = !c.isSecure || url.scheme == "https"
                    let alive = c.expiresDate.map { $0 > now } ?? true
                    return hostOk && pathOk && secOk && alive
                }
                var r = req
                if let ck = HTTPCookie.requestHeaderFields(with: ms)["Cookie"], !ck.isEmpty { r.setValue(ck, forHTTPHeaderField: "Cookie") }
                start(r)
            }
        }
    }

    private func finish(id: Int, data: Data?, resp: URLResponse?, err: Error?, binary: Bool) {
        tasks.removeValue(forKey: id)
        var res: [String: Any] = [:]
        if let e = err as? URLError {
            if e.code == .cancelled { res["aborted"] = true }
            else if e.code == .timedOut { res["timeout"] = true }
            else { res["error"] = e.localizedDescription }
            reply(id, res)
            return
        } else if let e = err {
            res["error"] = e.localizedDescription
            reply(id, res)
            return
        }
        let h = resp as? HTTPURLResponse
        let bytes = data ?? Data()
        res["status"] = h?.statusCode ?? 200
        res["statusText"] = HTTPURLResponse.localizedString(forStatusCode: h?.statusCode ?? 200)
        res["finalUrl"] = resp?.url?.absoluteString ?? ""
        var hs = ""
        for (k, v) in h?.allHeaderFields ?? [:] { hs += "\(String(describing: k).lowercased()): \(v)\r\n" }
        res["headers"] = hs
        if binary {
            res["b64"] = bytes.base64EncodedString()
            res["type"] = (h?.allHeaderFields["Content-Type"] as? String) ?? resp?.mimeType ?? ""
        } else {
            var enc = String.Encoding.utf8
            if let name = resp?.textEncodingName {
                let cf = CFStringConvertIANACharSetNameToEncoding(name as CFString)
                if cf != kCFStringEncodingInvalidId { enc = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(cf)) }
            }
            res["text"] = String(data: bytes, encoding: enc) ?? String(decoding: bytes, as: UTF8.self)
        }
        reply(id, res)
    }

    private func reply(_ id: Int, _ res: [String: Any]) {
        // 結果をJSONの文字にして、さらにJSの文字列として渡す（["..."] の両端を取る）
        guard let d = try? JSONSerialization.data(withJSONObject: res),
              let inner = String(data: d, encoding: .utf8),
              let q = try? JSONSerialization.data(withJSONObject: [inner]), let arr = String(data: q, encoding: .utf8),
              arr.count >= 2 else { return }
        let quoted = String(arr.dropFirst().dropLast())
        let js = "window.__kzX&&window.__kzX(\(id),\(quoted))"
        DispatchQueue.main.async { [weak self] in self?.webView?.evaluateJavaScript(js, completionHandler: nil) }
    }
}

/// WKUserContentController がつかんで離さないので、間に入れて弱く持つ
final class KzWeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(ucc, didReceive: message)
    }
}

/// 画面の下に少し出るお知らせ
enum KzToast {
    static func show(_ text: String, in view: UIView?, seconds: Double = 2.5) {
        DispatchQueue.main.async {
            guard let v = view ?? UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.windows.first(where: { $0.isKeyWindow }) }).first else { return }
            let l = PaddingLabel()
            l.text = text
            l.numberOfLines = 0
            l.textAlignment = .center
            l.font = .systemFont(ofSize: 14)
            l.textColor = .white
            l.backgroundColor = UIColor(white: 0.1, alpha: 0.88)
            l.layer.cornerRadius = 12
            l.clipsToBounds = true
            l.translatesAutoresizingMaskIntoConstraints = false
            v.addSubview(l)
            NSLayoutConstraint.activate([
                l.centerXAnchor.constraint(equalTo: v.centerXAnchor),
                l.widthAnchor.constraint(lessThanOrEqualTo: v.widthAnchor, constant: -40),
                l.bottomAnchor.constraint(equalTo: v.safeAreaLayoutGuide.bottomAnchor, constant: -110)
            ])
            l.alpha = 0
            UIView.animate(withDuration: 0.2) { l.alpha = 1 }
            DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
                UIView.animate(withDuration: 0.3, animations: { l.alpha = 0 }) { _ in l.removeFromSuperview() }
            }
        }
    }
}

final class PaddingLabel: UILabel {
    var inset = UIEdgeInsets(top: 9, left: 14, bottom: 9, right: 14)
    override func drawText(in rect: CGRect) { super.drawText(in: rect.inset(by: inset)) }
    override var intrinsicContentSize: CGSize {
        let s = super.intrinsicContentSize
        return CGSize(width: s.width + inset.left + inset.right, height: s.height + inset.top + inset.bottom)
    }
    override func textRect(forBounds bounds: CGRect, limitedToNumberOfLines n: Int) -> CGRect {
        let r = super.textRect(forBounds: bounds.inset(by: inset), limitedToNumberOfLines: n)
        return r.inset(by: UIEdgeInsets(top: -inset.top, left: -inset.left, bottom: -inset.bottom, right: -inset.right))
    }
}
