# iPhone版：最初の画面を KzViewController にする・Info.plist に足す
import sys, re, plistlib, pathlib
app = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'mobile-app/ios/App/App')
sb = app / 'Base.lproj' / 'Main.storyboard'
s = sb.read_text(encoding='utf-8')
n = s.count('customClass="CAPBridgeViewController"')
s = re.sub(r'customClass="CAPBridgeViewController" customModule="Capacitor"( customModuleProvider="target")?',
           'customClass="KzViewController" customModule="App" customModuleProvider="target"', s)
assert 'KzViewController' in s, 'storyboard: CAPBridgeViewController not found'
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
with open(pl, 'wb') as f: plistlib.dump(d, f)
print('Info.plist patched')
