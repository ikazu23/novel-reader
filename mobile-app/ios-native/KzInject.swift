import Foundation

/// ページに差し込むもの（GM_* の代わり＋イカ墨翻訳・ムンピアくん・イカ墨原文）を作る。
/// スクリプトは GitHub Pages の最新版を起動のたびに裏で取りに行き、次の起動から使う（取れなければアプリに入っている版）。
enum KzInject {
    static let updateBase = "https://ikazu23.github.io/novel-reader/app/"
    static let translator = "translator", munpia = "munpia", genbun = "genbun"

    static func remoteName(_ name: String) -> String {
        name == munpia ? "ikasumi-munpia.user.js" : name == genbun ? "ikasumi-genbun.user.js" : "ikasumi-translator.user.js"
    }
    static func guardOf(_ name: String) -> String { name == munpia ? "__kzShimM" : name == genbun ? "__kzShimG" : "__kzShim" }
    static func nsOf(_ name: String) -> String { name == munpia ? "mp" : name == genbun ? "gb" : "" }

    private static func bundleFile(_ path: String) -> String {
        guard let base = Bundle.main.resourceURL else { return "" }
        return (try? String(contentsOf: base.appendingPathComponent(path), encoding: .utf8)) ?? ""
    }
    private static var cacheDir: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("kz", isDirectory: true)
    }
    private static func cachedURL(_ name: String) -> URL { cacheDir.appendingPathComponent(name + ".user.js") }

    static func iosBridgeJS() -> String { bundleFile("kz/kz_ios.js") }
    private static var shimText: String?
    static func shim() -> String {
        if let s = shimText { return s }
        let s = bundleFile("kz/kz_shim.js")
        shimText = s
        return s
    }

    /// 1.2.3 の形の版を比べる（a が新しければ正）
    static func cmpVer(_ a: String, _ b: String) -> Int {
        let x = a.split(separator: "."), y = b.split(separator: ".")
        for i in 0..<max(x.count, y.count) {
            let p = i < x.count ? Int(x[i].filter { $0.isNumber }) ?? 0 : 0
            let q = i < y.count ? Int(y[i].filter { $0.isNumber }) ?? 0 : 0
            if p != q { return p - q }
        }
        return 0
    }
    static func versionOf(_ code: String) -> String {
        guard let r = code.range(of: "//\\s*@version\\s+(\\S+)", options: .regularExpression) else { return "0" }
        let line = String(code[r])
        return line.split(whereSeparator: { $0 == " " || $0 == "\t" }).last.map(String.init) ?? "0"
    }
    private static func looksOk(_ code: String) -> Bool {
        code.count > 10000 && code.contains("==UserScript==") && code.contains("==/UserScript==")
    }

    /// 使うスクリプト：取ってきた版とアプリに入っている版の、新しい方
    static func script(_ name: String) -> String {
        let b = bundleFile("kz/\(name).user.js")
        if let d = try? String(contentsOf: cachedURL(name), encoding: .utf8), looksOk(d), cmpVer(versionOf(d), versionOf(b)) >= 0 { return d }
        return b
    }

    /// 差し込む文（毎回の合図入り）
    static func build(token: String, name: String) -> String {
        let s = shim(), code = script(name)
        if s.isEmpty || code.isEmpty { return "" }
        return s.replacingOccurrences(of: "__KZ_TOKEN__", with: token)
            .replacingOccurrences(of: "__KZ_GUARD__", with: guardOf(name))
            .replacingOccurrences(of: "__KZ_MAIN__", with: name == translator ? "true" : "false")
            .replacingOccurrences(of: "__KZ_NS__", with: nsOf(name))
            .replacingOccurrences(of: "/*__KZ_TRANSLATOR__*/", with: code)
    }

    /// 最新のスクリプトを取りに行く（起動のたび・裏で）
    static func updateAsync() {
        for name in [translator, munpia, genbun] {
            let t = Int(Date().timeIntervalSince1970 / 600)
            guard let url = URL(string: updateBase + remoteName(name) + "?t=\(t)") else { continue }
            var req = URLRequest(url: url)
            req.timeoutInterval = 30
            URLSession.shared.dataTask(with: req) { data, resp, _ in
                guard let data = data, (resp as? HTTPURLResponse)?.statusCode == 200 else { return }
                let code = String(decoding: data, as: UTF8.self)
                guard KzInject.looksOk(code), KzInject.cmpVer(KzInject.versionOf(code), KzInject.versionOf(KzInject.bundleFile("kz/\(name).user.js"))) >= 0 else { return }
                try? FileManager.default.createDirectory(at: KzInject.cacheDir, withIntermediateDirectories: true)
                try? data.write(to: KzInject.cachedURL(name), options: .atomic)
            }.resume()
        }
    }
}
