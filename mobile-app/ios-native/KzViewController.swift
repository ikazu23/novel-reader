import UIKit
import WebKit
import Capacitor

/// アプリの最初の画面（イカ墨ノベル）。Capacitor の画面に、イカ墨翻訳・ムンピアくん・イカ墨原文と、保存・通信のしくみを足す
class KzViewController: CAPBridgeViewController {
    private var kz: KzBridge?
    private var uiProxy: KzUIProxy?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let wv = bridge?.webView else { return }
        let b = KzBridge(webView: wv, isMain: true, host: self)
        b.onOpen = { [weak self] url in self?.openBrowser(url) }
        kz = b
        let ucc = wv.configuration.userContentController
        ucc.add(KzWeakHandler(b), name: "kz")
        let bridgeJS = KzInject.iosBridgeJS()
        if !bridgeJS.isEmpty {
            ucc.addUserScript(WKUserScript(source: bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        // イカ墨翻訳（ボタンを隠すしくみ入り）→ ムンピアくん → イカ墨原文 の順に入れる（イカ墨ノベルのページだけ）
        for name in [KzInject.translator, KzInject.munpia, KzInject.genbun] {
            let js = KzInject.build(token: b.token, name: name)
            if js.isEmpty { continue }
            let src = "if(location.hostname==='ikazu23.github.io'){\n" + js + "\n}"
            ucc.addUserScript(WKUserScript(source: src, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        // prompt（値を返すやりとり）だけ横取りして、ほかは Capacitor にそのまま渡す
        let p = KzUIProxy(original: wv.uiDelegate, bridge: b)
        uiProxy = p
        wv.uiDelegate = p
        wv.allowsBackForwardNavigationGestures = false
        KzInject.updateAsync()
    }

    /// リディ・カカオなどを開く画面
    func openBrowser(_ url: String) {
        let vc = KzBrowserViewController(startURL: url.hasPrefix("http") ? url : nil)
        vc.modalPresentationStyle = .fullScreen
        var top: UIViewController = self
        while let p = top.presentedViewController { top = p }
        top.present(vc, animated: true)
    }
}

/// WKUIDelegate の代わりに入って、kz の prompt だけ自分で答える。ほかは元の相手（Capacitor）に回す
final class KzUIProxy: NSObject, WKUIDelegate {
    weak var original: WKUIDelegate?
    let bridge: KzBridge

    init(original: WKUIDelegate?, bridge: KzBridge) {
        self.original = original
        self.bridge = bridge
        super.init()
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        if prompt.hasPrefix(KzBridge.promptPrefix) {
            completionHandler(bridge.handleSync(String(prompt.dropFirst(KzBridge.promptPrefix.count))))
            return
        }
        if let o = original, o.responds(to: #selector(WKUIDelegate.webView(_:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:))) {
            o.webView?(webView, runJavaScriptTextInputPanelWithPrompt: prompt, defaultText: defaultText, initiatedByFrame: frame, completionHandler: completionHandler)
        } else {
            completionHandler(nil)
        }
    }

    override func responds(to aSelector: Selector!) -> Bool {
        if super.responds(to: aSelector) { return true }
        return original?.responds(to: aSelector) ?? false
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        if super.responds(to: aSelector) { return nil }
        return original
    }
}
