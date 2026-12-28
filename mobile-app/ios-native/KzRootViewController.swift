import UIKit
import WebKit

/// アプリのいちばん外側の画面。
/// イカ墨ノベル（KzViewController）を、時計・電池の下（切り欠きのある機種では横も）に収まる大きさで置く。
/// そのまま全面に出すと、上のメニューが時計や電池の下にもぐって押せないため。
final class KzRootViewController: UIViewController {
    private let main = KzViewController()
    private var timer: Timer?
    private var barColor = ""
    private var lightText = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.systemBackground
        addChild(main)
        guard let v = main.view else { return }
        v.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(v)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            v.topAnchor.constraint(equalTo: safe.topAnchor),
            v.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            v.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            v.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        main.didMove(toParent: self)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in self?.syncBar() }
        syncBar()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        timer?.invalidate()
        timer = nil
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { return lightText ? .lightContent : .darkContent }

    /// ページのいちばん上に見えている色（"r,g,b"）
    private static let colorJS = """
    (function(){try{var e=document.elementFromPoint(innerWidth/2,2);while(e){var m=getComputedStyle(e).backgroundColor.match(/[0-9.]+/g);if(m&&m.length>=3&&(m.length<4||+m[3]>0.95))return m.slice(0,3).join(',');e=e.parentElement;}}catch(x){}return '';})()
    """

    /// 時計の後ろの色を、ページの上の色に合わせる（暗い色なら時計の字を白くする）
    private func syncBar() {
        guard UIApplication.shared.applicationState == .active, let wv = main.webView else { return }
        wv.evaluateJavaScript(KzRootViewController.colorJS) { [weak self] result, _ in
            guard let self = self, let s = result as? String, !s.isEmpty, s != self.barColor else { return }
            let c = s.split(separator: ",").compactMap { Double($0) }
            guard c.count == 3 else { return }
            self.barColor = s
            self.view.backgroundColor = UIColor(red: CGFloat(c[0] / 255), green: CGFloat(c[1] / 255), blue: CGFloat(c[2] / 255), alpha: 1)
            let light = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114 < 128
            if light != self.lightText {
                self.lightText = light
                self.setNeedsStatusBarAppearanceUpdate()
            }
        }
    }
}
