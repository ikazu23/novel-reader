# iPhone版：最初の画面を KzRootViewController（中に KzViewController を置く）にする・Info.plist に足す
import sys, re, plistlib, pathlib
app = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'mobile-app/ios/App/App')
sb = app / 'Base.lproj' / 'Main.storyboard'
s = sb.read_text(encoding='utf-8')
n = s.count('customClass="CAPBridgeViewController"')
s = re.sub(r'customClass="CAPBridgeViewController" customModule="Capacitor"( customModuleProvider="target")?',
           'customClass="KzRootViewController" customModule="App" customModuleProvider="target"', s)
assert 'KzRootViewController' in s, 'storyboard: CAPBridgeViewController not found'
sb.write_text(s, encoding='utf-8')
print('storyboard patched', n)
pl = app / 'Info.plist'
with open(pl, 'rb') as f: d = plistlib.load(f)
d['CFBundleDisplayName'] = 'イカ墨ノベル'
ats = d.get('NSAppTransportSecurity', {})
ats['NSAllowsArbitraryLoadsInWebContent'] = True   # サイトの中の http の画像なども出す
d['NSAppTransportSecurity'] = ats
d['UIFileSharingEnabled'] = False
d['ITSAppUsesNonExemptEncryption'] = False
# Googleログイン（ドライブ同期）：iOS用クライアントIDを逆にしたものを URL scheme に入れる
REV = 'com.googleusercontent.apps.1065503937621-c3s19u93r7g0nhjd8d858q3kftdm60ts'
types = d.get('CFBundleURLTypes', [])
if not any(REV in (t.get('CFBundleURLSchemes') or []) for t in types):
    types.append({'CFBundleURLName': 'google', 'CFBundleURLSchemes': [REV]})
d['CFBundleURLTypes'] = types
with open(pl, 'wb') as f: plistlib.dump(d, f)
print('Info.plist patched')

# AppDelegate：Googleのログインから戻ってきたURLを、先に Google に渡す
ad = app / 'AppDelegate.swift'
a = ad.read_text(encoding='utf-8')
if 'GIDSignIn' not in a:
    if 'import GoogleSignIn' not in a:
        a = a.replace('import Capacitor', 'import Capacitor\nimport GoogleSignIn', 1)
    m = re.search(r'(func application\(_ app: UIApplication, open url: URL[^{]*\{)(.*?)(return ApplicationDelegateProxy\.shared\.application\(app, open: url, options: options\))', a, re.S)
    assert m, 'AppDelegate: open url not found'
    a = a[:m.start(3)] + 'if GIDSignIn.sharedInstance.handle(url) { return true }\n        ' + a[m.start(3):]
    ad.write_text(a, encoding='utf-8')
print('AppDelegate patched')
