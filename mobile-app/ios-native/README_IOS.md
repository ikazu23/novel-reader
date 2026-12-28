# イカ墨ノベル iPhone版（自分用）

- GitHub の Actions →「Build iOS (unsigned IPA)」→ Run workflow で、署名なしの `ikasumi-novel.ipa` ができる（Artifacts）。
- AltStore（Windows の AltServer）か SideStore で、自分の Apple ID を使って入れる。無料の Apple ID だと 7日ごとに更新が必要。
- 中身：イカ墨ノベル（GitHub Pages）＋イカ墨翻訳・ムンピアくん・イカ墨原文（起動のたびに最新版を取りに行き、次の起動から使う）。
- しくみ：Android版の kzNative と同じ形を kz_ios.js で作る。値を返すもの（get/set/list/saveBegin/saveChunk）は prompt で同期、ほかは messageHandlers.kz。
  - KzStore：保存（Application Support/kzgm、Android と同じファイルの形）
  - KzBridge：保存・通信（Cookie 付き）・書き出し（共有シートで保存）
  - KzRootViewController：いちばん外側。時計・電池の下に収まるように KzViewController を置く（全面だと上のメニューが押せない）
  - KzViewController：最初の画面（Capacitor）にスクリプトを差し込む。prompt だけ横取り（KzUIProxy）
  - KzBrowserViewController：リディ・カカオ・Postype・晋江・AO3・Munpia を開く画面（上のバー・下のバー・PC表示）
- まだないもの：Googleドライブのログイン（iOS用のクライアントIDが要る）、画面を消しての読み上げ
