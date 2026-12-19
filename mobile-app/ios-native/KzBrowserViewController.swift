import UIKit
import WebKit

/// リディ・カカオ・Postype・晋江・AO3・Munpia を開く画面。開いたページにイカ墨翻訳・イカ墨原文（Munpia はムンピアくんも）を差し込む。
/// 訳した話・原文は、イカ墨ノベルと同じ保存場所に入るので、ノベルに戻ると取り込まれる。
/// 画面：上のバー（＜／サイトの切り替え／↻／PC表示／🌐）＋ 下のタブバー（ノベル／原文／訳す／設定／メニュー）
final class KzBrowserViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private static let teal = UIColor(red: 0x11 / 255, green: 0xb8 / 255, blue: 0xb8 / 255, alpha: 1)
    private static let tealDark = UIColor(red: 0x0b / 255, green: 0x8a / 255, blue: 0x8a / 255, alpha: 1)
    private static let ink = UIColor(red: 0x2b / 255, green: 0x3a / 255, blue: 0x3a / 255, alpha: 1)
    private static let sub = UIColor(red: 0x6b / 255, green: 0x7a / 255, blue: 0x7a / 255, alpha: 1)
    private static let line = UIColor(red: 0xe6 / 255, green: 0xee / 255, blue: 0xee / 255, alpha: 1)
    private static let seg = UIColor(red: 0xee / 255, green: 0xf5 / 255, blue: 0xf5 / 255, alpha: 1)
    private static let rec = UIColor(red: 0xc4 / 255, green: 0x61 / 255, blue: 0x3a / 255, alpha: 1)

    /// サイト：表示名・最初に開くページ・ホスト名の終わり
    private static let sites: [(String, String, String)] = [
        ("リディ", "https://ridibooks.com/", "ridibooks.com"),
        ("カカオ", "https://page.kakao.com/", "kakao.com"),
        ("Postype", "https://www.postype.com/", "postype.com"),
        ("晋江", "https://www.jjwxc.net/", "jjwxc.net"),
        ("起点", "https://www.qidian.com/", "qidian.com"),
        ("AO3", "https://archiveofourown.org/", "archiveofourown.org"),
        ("Munpia", "https://www.munpia.com/", "munpia.com"),
    ]

    /// PC表示（UAがWindows）のときだけ、navigator の端末情報をPCのものにする
    private static let pcLookJS = """
    (function(){try{if(!/Windows NT/.test(navigator.userAgent))return;
    var v=(navigator.userAgent.match(/Chrome\\/(\\d+)/)||[])[1]||'120';
    var br=[{brand:'Chromium',version:v},{brand:'Google Chrome',version:v},{brand:'Not_A Brand',version:'24'}];
    var d={brands:br,mobile:false,platform:'Windows',
    getHighEntropyValues:function(){return Promise.resolve({brands:br,mobile:false,platform:'Windows',platformVersion:'10.0.0',architecture:'x86',bitness:'64',model:'',uaFullVersion:v+'.0.0.0',fullVersionList:br});},
    toJSON:function(){return {brands:br,mobile:false,platform:'Windows'};}};
    var P=Navigator.prototype;
    Object.defineProperty(P,'userAgentData',{get:function(){return d;},configurable:true});
    Object.defineProperty(P,'platform',{get:function(){return 'Win32';},configurable:true});
    Object.defineProperty(P,'maxTouchPoints',{get:function(){return 0;},configurable:true});
    }catch(e){}})();
    """

    private let startURL: String?
    private var wv: WKWebView!
    private var bridge: KzBridge!
    private let progress = UIProgressView(progressViewStyle: .bar)
    private var chips: [UIButton] = []
    private var pcButton: UIButton!
    private let bottomWrap = UIView()
    private let trCircle = UIControl()
    private let trLabel = UILabel()
    private let srcLabel = UILabel()
    private let srcIcon = UIImageView()
    private var bottomShown = true, busyNow = false
    private var timer: Timer?
    private var observers: [NSKeyValueObservation] = []
    private var lastOffsetY: CGFloat = 0
    private let prefs = UserDefaults.standard
    private lazy var mobileUA: String = {
        let v = UIDevice.current.systemVersion.replacingOccurrences(of: ".", with: "_")
        let short = UIDevice.current.systemVersion.split(separator: ".").prefix(2).joined(separator: ".")
        return "Mozilla/5.0 (iPhone; CPU iPhone OS \(v) like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/\(short) Mobile/15E148 Safari/604.1"
    }()
    private let desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    init(startURL: String?) {
        self.startURL = startURL
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white

        // ── 本文の画面 ──
        let conf = WKWebViewConfiguration()
        conf.websiteDataStore = .default()
        conf.allowsInlineMediaPlayback = true
        let ucc = WKUserContentController()
        conf.userContentController = ucc
        wv = WKWebView(frame: .zero, configuration: conf)
        bridge = KzBridge(webView: wv, isMain: false, host: self)
        bridge.onBack = { [weak self] in self?.dismiss(animated: true) }
        bridge.onScroll = { [weak self] dir in self?.showBottom(dir <= 0) }
        ucc.add(KzWeakHandler(bridge), name: "kz")
        let bridgeJS = KzInject.iosBridgeJS()
        if !bridgeJS.isEmpty { ucc.addUserScript(WKUserScript(source: bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        ucc.addUserScript(WKUserScript(source: Self.pcLookJS, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        // Munpia：ムンピアくんは、ページが本文を描く前（いちばん最初）に入れる必要がある
        let mp = KzInject.build(token: bridge.token, name: KzInject.munpia)
        if !mp.isEmpty {
            ucc.addUserScript(WKUserScript(source: "if(/(^|\\.)munpia\\.com$/.test(location.hostname)){\n" + mp + "\n}", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        // イカ墨翻訳を先に入れる（丸いボタンを隠すしくみが先に動くので、あとから出るボタンも見えない）→ イカ墨原文。ログインの画面には入れない
        let skip = "var h=location.hostname.toLowerCase();if(!/^https?:$/.test(location.protocol)||/^(accounts|login)\\./.test(h)||h==='ikazu23.github.io')return;"
        for name in [KzInject.translator, KzInject.genbun] {
            let js = KzInject.build(token: bridge.token, name: name)
            if js.isEmpty { continue }
            ucc.addUserScript(WKUserScript(source: "(function(){" + skip + "\n" + js + "\n})();", injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.allowsBackForwardNavigationGestures = true
        wv.customUserAgent = mobileUA
        wv.translatesAutoresizingMaskIntoConstraints = false

        // ── 上のバー ──
        let top = UIView()
        top.backgroundColor = .white
        top.translatesAutoresizingMaskIntoConstraints = false
        let back = iconButton("chevron.left", "ノベルに戻る") { [weak self] in self?.dismiss(animated: true) }
        let reload = iconButton("arrow.clockwise", "読み込み直す") { [weak self] in self?.wv.reload() }
        pcButton = iconButton("desktopcomputer", "PC表示の切り替え") { [weak self] in self?.togglePc() }
        let globe = iconButton("globe", "URLを開く") { [weak self] in self?.askUrl() }
        let sc = UIScrollView()
        sc.showsHorizontalScrollIndicator = false
        let segBox = UIStackView()
        segBox.axis = .horizontal
        segBox.spacing = 0
        segBox.isLayoutMarginsRelativeArrangement = true
        segBox.layoutMargins = UIEdgeInsets(top: 3, left: 3, bottom: 3, right: 3)
        segBox.backgroundColor = Self.seg
        segBox.layer.cornerRadius = 11
        segBox.translatesAutoresizingMaskIntoConstraints = false
        for (i, s) in Self.sites.enumerated() {
            let c = UIButton(type: .system)
            c.setTitle(s.0, for: .normal)
            c.titleLabel?.font = .boldSystemFont(ofSize: 13)
            c.setTitleColor(Self.sub, for: .normal)
            c.contentEdgeInsets = UIEdgeInsets(top: 0, left: 11, bottom: 0, right: 11)
            c.layer.cornerRadius = 8
            c.tag = i
            c.addAction(UIAction { [weak self] _ in self?.openSite(i) }, for: .touchUpInside)
            c.heightAnchor.constraint(equalToConstant: 30).isActive = true
            segBox.addArrangedSubview(c)
            chips.append(c)
        }
        sc.addSubview(segBox)
        let row = UIStackView(arrangedSubviews: [back, sc, reload, pcButton, globe])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = 2
        row.translatesAutoresizingMaskIntoConstraints = false
        top.addSubview(row)
        let lineV = UIView()
        lineV.backgroundColor = Self.line
        lineV.translatesAutoresizingMaskIntoConstraints = false
        progress.progressTintColor = Self.teal
        progress.trackTintColor = .clear
        progress.translatesAutoresizingMaskIntoConstraints = false

        view.addSubview(wv)
        view.addSubview(top)
        view.addSubview(lineV)
        view.addSubview(progress)
        NSLayoutConstraint.activate([
            top.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            top.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            top.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            top.heightAnchor.constraint(equalToConstant: 50),
            row.leadingAnchor.constraint(equalTo: top.leadingAnchor, constant: 4),
            row.trailingAnchor.constraint(equalTo: top.trailingAnchor, constant: -4),
            row.centerYAnchor.constraint(equalTo: top.centerYAnchor),
            back.widthAnchor.constraint(equalToConstant: 40), reload.widthAnchor.constraint(equalToConstant: 40),
            pcButton.widthAnchor.constraint(equalToConstant: 40), globe.widthAnchor.constraint(equalToConstant: 40),
            sc.heightAnchor.constraint(equalToConstant: 36),
            segBox.leadingAnchor.constraint(equalTo: sc.contentLayoutGuide.leadingAnchor),
            segBox.trailingAnchor.constraint(equalTo: sc.contentLayoutGuide.trailingAnchor),
            segBox.topAnchor.constraint(equalTo: sc.contentLayoutGuide.topAnchor),
            segBox.bottomAnchor.constraint(equalTo: sc.contentLayoutGuide.bottomAnchor),
            segBox.heightAnchor.constraint(equalTo: sc.frameLayoutGuide.heightAnchor),
            lineV.topAnchor.constraint(equalTo: top.bottomAnchor),
            lineV.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            lineV.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            lineV.heightAnchor.constraint(equalToConstant: 1),
            progress.topAnchor.constraint(equalTo: lineV.bottomAnchor),
            progress.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            progress.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            progress.heightAnchor.constraint(equalToConstant: 2),
            wv.topAnchor.constraint(equalTo: lineV.bottomAnchor),
            wv.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            wv.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            wv.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        buildBottomBar()

        observers.append(wv.observe(\.estimatedProgress, options: [.new]) { [weak self] w, _ in
            guard let self = self else { return }
            self.progress.setProgress(Float(w.estimatedProgress), animated: true)
            self.progress.isHidden = w.estimatedProgress >= 1
        })
        // 下へ読み進めている間は下のバーを引っこめ、上へ戻すと出す
        observers.append(wv.scrollView.observe(\.contentOffset, options: [.new]) { [weak self] sv, _ in
            guard let self = self else { return }
            let y = sv.contentOffset.y, dy = y - self.lastOffsetY
            if abs(dy) > 8 {
                if dy > 0 && y > 40 { self.showBottom(false) } else if dy < 0 { self.showBottom(true) }
                self.lastOffsetY = y
            }
        })

        var url = startURL ?? prefs.string(forKey: "kzb.last") ?? Self.sites[0].1
        if !url.hasPrefix("http") { url = Self.sites[0].1 }
        go(url)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.labelTick() }
    }
    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        timer?.invalidate()
        timer = nil
    }

    // MARK: 部品
    private func iconButton(_ symbol: String, _ desc: String, _ action: @escaping () -> Void) -> UIButton {
        let b = UIButton(type: .system)
        b.setImage(UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .medium)), for: .normal)
        b.tintColor = Self.ink
        b.accessibilityLabel = desc
        b.addAction(UIAction { _ in action() }, for: .touchUpInside)
        b.heightAnchor.constraint(equalToConstant: 42).isActive = true
        return b
    }

    private func tabItem(_ symbol: String, _ label: String, icon: UIImageView? = nil, text: UILabel? = nil, action: @escaping () -> Void) -> UIControl {
        let c = UIControl()
        let iv = icon ?? UIImageView()
        iv.image = UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .regular))
        iv.tintColor = Self.sub
        iv.contentMode = .center
        let tv = text ?? UILabel()
        tv.text = label
        tv.font = .systemFont(ofSize: 10.5)
        tv.textColor = Self.sub
        tv.textAlignment = .center
        let st = UIStackView(arrangedSubviews: [iv, tv])
        st.axis = .vertical
        st.alignment = .center
        st.spacing = 2
        st.isUserInteractionEnabled = false
        st.translatesAutoresizingMaskIntoConstraints = false
        c.addSubview(st)
        NSLayoutConstraint.activate([
            st.centerXAnchor.constraint(equalTo: c.centerXAnchor),
            st.centerYAnchor.constraint(equalTo: c.centerYAnchor),
            iv.heightAnchor.constraint(equalToConstant: 24),
        ])
        c.addAction(UIAction { _ in action() }, for: .touchUpInside)
        return c
    }

    private func buildBottomBar() {
        bottomWrap.translatesAutoresizingMaskIntoConstraints = false
        bottomWrap.clipsToBounds = false
        view.addSubview(bottomWrap)
        let tabs = UIView()
        tabs.backgroundColor = .white
        tabs.layer.shadowColor = UIColor.black.cgColor
        tabs.layer.shadowOpacity = 0.08
        tabs.layer.shadowRadius = 6
        tabs.layer.shadowOffset = CGSize(width: 0, height: -2)
        tabs.translatesAutoresizingMaskIntoConstraints = false
        bottomWrap.addSubview(tabs)

        let novel = tabItem("book", "ノベル") { [weak self] in self?.dismiss(animated: true) }
        // 原文：イカ墨原文の「原」（Munpia ではムンピアくんの「読」）。長押しは「挿絵あり」の印（Munpia はムンピアのメニュー）
        let src = tabItem("doc.text", "原文", icon: srcIcon, text: srcLabel) { [weak self] in self?.tapSource() }
        src.addGestureRecognizer(UILongPressGestureRecognizer(target: self, action: #selector(longSource(_:))))
        let spacer = UIView()
        let gear = tabItem("gearshape", "設定") { [weak self] in self?.js("window.__kzGear&&window.__kzGear()") }
        let menu = tabItem("line.3.horizontal", "メニュー") { [weak self] in self?.js("window.__kzMenu&&window.__kzMenu()") }
        let row = UIStackView(arrangedSubviews: [novel, src, spacer, gear, menu])
        row.axis = .horizontal
        row.distribution = .fill
        row.translatesAutoresizingMaskIntoConstraints = false
        tabs.addSubview(row)

        // 真ん中の丸い「訳す」（少し上に飛び出す）
        let grad = CAGradientLayer()
        grad.colors = [UIColor(red: 0x14 / 255, green: 0xc7 / 255, blue: 0xc7 / 255, alpha: 1).cgColor, Self.tealDark.cgColor]
        grad.startPoint = CGPoint(x: 0, y: 0)
        grad.endPoint = CGPoint(x: 1, y: 1)
        grad.frame = CGRect(x: 0, y: 0, width: 66, height: 66)
        grad.cornerRadius = 33
        trCircle.layer.addSublayer(grad)
        trCircle.layer.cornerRadius = 33
        trCircle.layer.borderColor = UIColor.white.cgColor
        trCircle.layer.borderWidth = 4
        trCircle.layer.shadowColor = UIColor.black.cgColor
        trCircle.layer.shadowOpacity = 0.18
        trCircle.layer.shadowRadius = 8
        trCircle.layer.shadowOffset = CGSize(width: 0, height: 3)
        trCircle.translatesAutoresizingMaskIntoConstraints = false
        let trIcon = UIImageView(image: UIImage(systemName: "character.bubble", withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .semibold)))
        trIcon.tintColor = .white
        trLabel.text = "訳す"
        trLabel.textColor = .white
        trLabel.font = .boldSystemFont(ofSize: 11.5)
        let cst = UIStackView(arrangedSubviews: [trIcon, trLabel])
        cst.axis = .vertical
        cst.alignment = .center
        cst.spacing = 1
        cst.isUserInteractionEnabled = false
        cst.translatesAutoresizingMaskIntoConstraints = false
        trCircle.addSubview(cst)
        trCircle.addAction(UIAction { [weak self] _ in self?.tapTranslate() }, for: .touchUpInside)
        trCircle.addGestureRecognizer(UILongPressGestureRecognizer(target: self, action: #selector(longTranslate(_:))))
        bottomWrap.addSubview(trCircle)

        NSLayoutConstraint.activate([
            bottomWrap.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomWrap.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomWrap.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            bottomWrap.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -90),
            tabs.leadingAnchor.constraint(equalTo: bottomWrap.leadingAnchor),
            tabs.trailingAnchor.constraint(equalTo: bottomWrap.trailingAnchor),
            tabs.bottomAnchor.constraint(equalTo: bottomWrap.bottomAnchor),
            tabs.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -60),
            row.leadingAnchor.constraint(equalTo: tabs.leadingAnchor),
            row.trailingAnchor.constraint(equalTo: tabs.trailingAnchor),
            row.topAnchor.constraint(equalTo: tabs.topAnchor),
            row.heightAnchor.constraint(equalToConstant: 60),
            spacer.widthAnchor.constraint(equalToConstant: 76),
            novel.widthAnchor.constraint(equalTo: src.widthAnchor),
            src.widthAnchor.constraint(equalTo: gear.widthAnchor),
            gear.widthAnchor.constraint(equalTo: menu.widthAnchor),
            trCircle.widthAnchor.constraint(equalToConstant: 66),
            trCircle.heightAnchor.constraint(equalToConstant: 66),
            trCircle.centerXAnchor.constraint(equalTo: bottomWrap.centerXAnchor),
            trCircle.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -18),
            cst.centerXAnchor.constraint(equalTo: trCircle.centerXAnchor),
            cst.centerYAnchor.constraint(equalTo: trCircle.centerYAnchor),
        ])
    }

    @objc private func longSource(_ g: UILongPressGestureRecognizer) { if g.state == .began { js("window.__kzSrcLong&&window.__kzSrcLong()") } }
    @objc private func longTranslate(_ g: UILongPressGestureRecognizer) { if g.state == .began { js("window.__kzLong&&window.__kzLong()") } }

    private func js(_ code: String) { wv.evaluateJavaScript(code, completionHandler: nil) }

    // MARK: 訳す・原文
    private func tapTranslate() {
        showBottom(true)
        wv.evaluateJavaScript("window.__kzTap?window.__kzTap():false") { [weak self] v, _ in
            if (v as? Bool) != true && (v as? NSNumber)?.boolValue != true {
                KzToast.show("このページでは、まだ翻訳の準備ができていません", in: self?.view)
            }
        }
    }
    private func tapSource() {
        showBottom(true)
        wv.evaluateJavaScript("window.__kzSrc?window.__kzSrc():''") { [weak self] v, _ in
            let s = v as? String ?? ""
            if s.isEmpty { KzToast.show("このページでは、まだ原文を取り出す準備ができていません", in: self?.view) }
        }
    }
    private func labelTick() {
        wv.evaluateJavaScript("window.__kzLabel?window.__kzLabel():''") { [weak self] v, _ in
            guard let self = self else { return }
            let s = v as? String ?? ""
            // 丸いボタンの状態（訳す／原文に戻す／訳している最中）を、真ん中のボタンに出す
            self.busyNow = s.contains("busy")
            if self.busyNow { self.trLabel.text = "訳し中"; self.showBottom(true) }
            else if s.contains("orig") { self.trLabel.text = "原文" }
            else { self.trLabel.text = "訳す" }
            self.trCircle.alpha = s.isEmpty ? 0.75 : 1
        }
        wv.evaluateJavaScript("window.__kzSrcState?window.__kzSrcState():'none'") { [weak self] v, _ in
            guard let self = self else { return }
            let s = v as? String ?? ""
            let rec = s.contains("rec")
            self.srcLabel.text = s.contains("mp") ? "読む" : rec ? "記録中" : "原文"
            let col = rec ? Self.rec : Self.sub
            self.srcLabel.textColor = col
            self.srcIcon.tintColor = col
        }
    }

    // MARK: 下のバー
    private func showBottom(_ show: Bool) {
        if !show && busyNow { return }       // 訳している間は出したまま
        if show == bottomShown { return }
        bottomShown = show
        UIView.animate(withDuration: 0.18) {
            self.bottomWrap.transform = show ? .identity : CGAffineTransform(translationX: 0, y: self.bottomWrap.bounds.height)
        }
    }

    // MARK: サイト・PC表示
    private func siteOf(_ url: URL?) -> Int {
        guard let h = url?.host?.lowercased() else { return -1 }
        for (i, s) in Self.sites.enumerated() where h == s.2 || h.hasSuffix("." + s.2) { return i }
        return -1
    }
    private func hostKey(_ url: URL?) -> String {
        let i = siteOf(url)
        return i >= 0 ? Self.sites[i].2 : (url?.host?.lowercased() ?? "")
    }
    private func isPc(_ url: URL?) -> Bool {
        let h = hostKey(url)
        if h.isEmpty { return false }
        if prefs.object(forKey: "kzb.pc:" + h) == nil { return h == "munpia.com" }   // Munpia は最初からPC表示
        return prefs.bool(forKey: "kzb.pc:" + h)
    }
    private func uaFor(_ url: URL?) -> String { isPc(url) ? desktopUA : mobileUA }
    private func openSite(_ i: Int) {
        var u = prefs.string(forKey: "kzb.last@" + Self.sites[i].2)
        // 前の版は並び順の番号で覚えていた：そのサイトのページのときだけ使う
        if u == nil, let old = prefs.string(forKey: "kzb.last:\(i)"), siteOf(URL(string: old)) == i { u = old }
        go(u ?? Self.sites[i].1)
    }
    private func go(_ s: String) {
        guard let u = URL(string: s) else { return }
        wv.customUserAgent = uaFor(u)
        wv.load(URLRequest(url: u))
    }
    private func markSite(_ url: URL?) {
        let cur = siteOf(url)
        for (i, c) in chips.enumerated() {
            let on = i == cur
            c.setTitleColor(on ? Self.tealDark : Self.sub, for: .normal)
            c.backgroundColor = on ? .white : .clear
        }
        let pc = isPc(url)
        pcButton.tintColor = pc ? Self.tealDark : Self.ink
        pcButton.alpha = pc ? 1 : 0.55
    }
    private func togglePc() {
        let url = wv.url
        let h = hostKey(url)
        if h.isEmpty { return }
        let now = !isPc(url)
        prefs.set(now, forKey: "kzb.pc:" + h)
        KzToast.show(now ? "PC表示にしました" : "スマホ表示にしました", in: view)
        wv.customUserAgent = uaFor(url)
        markSite(url)
        wv.reload()
    }
    private func askUrl() {
        let a = UIAlertController(title: "開くページのURL", message: nil, preferredStyle: .alert)
        a.addTextField { [weak self] t in
            t.text = self?.wv.url?.absoluteString
            t.keyboardType = .URL
            t.autocapitalizationType = .none
            t.clearButtonMode = .whileEditing
        }
        a.addAction(UIAlertAction(title: "やめる", style: .cancel))
        a.addAction(UIAlertAction(title: "開く", style: .default) { [weak self, weak a] _ in
            var u = (a?.textFields?.first?.text ?? "").trimmingCharacters(in: .whitespaces)
            if u.isEmpty { return }
            if !u.hasPrefix("http") { u = "https://" + u }
            self?.go(u)
        })
        present(a, animated: true)
    }

    // MARK: WKNavigationDelegate
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = action.request.url else { decisionHandler(.allow); return }
        let sch = (u.scheme ?? "").lowercased()
        if sch == "http" || sch == "https" {
            // PC表示にするサイトと、スマホ表示のサイトを行き来したら、見え方を切り替えて開き直す
            if action.targetFrame?.isMainFrame == true, (action.request.httpMethod ?? "GET") == "GET", webView.customUserAgent != uaFor(u) {
                decisionHandler(.cancel)
                webView.customUserAgent = uaFor(u)
                webView.load(action.request)
                return
            }
            decisionHandler(.allow)
            return
        }
        if sch == "about" || sch == "blob" || sch == "data" || sch == "javascript" { decisionHandler(.allow); return }
        // アプリを開く（kakaotalk: など）
        decisionHandler(.cancel)
        UIApplication.shared.open(u, options: [:], completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        markSite(webView.url)
        showBottom(true)
        if let s = webView.url?.absoluteString, s.hasPrefix("http") {
            prefs.set(s, forKey: "kzb.last")
            let i = siteOf(webView.url)
            if i >= 0 { prefs.set(s, forKey: "kzb.last@" + Self.sites[i].2) } // サイト名で覚える（並び順ではなく）
        }
    }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { markSite(webView.url) }

    // 画面の中身が落ちたとき：開き直す
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        KzToast.show("ページが重すぎて止まったので、開き直しました", in: view)
        webView.reload()
    }

    // MARK: WKUIDelegate
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // 新しいタブで開くリンクは、この画面で開く
        if action.targetFrame == nil, let u = action.request.url { webView.load(URLRequest(url: u)) }
        return nil
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        presentAlert(a) { completionHandler() }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "キャンセル", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        presentAlert(a) { completionHandler(false) }
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        if prompt.hasPrefix(KzBridge.promptPrefix) {
            completionHandler(bridge.handleSync(String(prompt.dropFirst(KzBridge.promptPrefix.count))))
            return
        }
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "キャンセル", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { [weak a] _ in completionHandler(a?.textFields?.first?.text ?? "") })
        presentAlert(a) { completionHandler(nil) }
    }
    private func presentAlert(_ a: UIAlertController, fallback: @escaping () -> Void) {
        var top: UIViewController = self
        while let p = top.presentedViewController { top = p }
        if top is UIAlertController { fallback(); return }
        top.present(a, animated: true)
    }

    deinit {
        timer?.invalidate()
        observers.forEach { $0.invalidate() }
        wv?.configuration.userContentController.removeScriptMessageHandler(forName: "kz")
    }
}
