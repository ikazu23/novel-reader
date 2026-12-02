# イカ墨ノベル アプリ版（イカ墨翻訳入り）

## 何が変わるか
- アプリの中身（イカ墨ノベル）は、毎回 GitHub Pages（ikazu23.github.io/novel-reader/）から読み込む → Web版と同じく自動で最新になる
- 本棚の上に「訳」ボタン（アプリが足す。Web版のファイルは変えない）→ サイトを開く画面
  - 上のバー：＜（ノベルに戻る）／リディ・カカオ・Postype・晋江・AO3・Munpia の切り替え／↻／🖥PC表示／🌐URL
  - 下のタブバー：ノベル／原文（イカ墨原文。Munpia ではムンピアくんの読みモード）／［訳す］／設定／メニュー
    下へ読み進めると引っこみ、上へ戻すか画面の下の方をタップすると出る
  - イカ墨翻訳・イカ墨原文・ムンピアくんの丸いボタンは隠す（メニューの「丸いボタンを出す／隠す」で出せる）
  - メニューに、イカ墨翻訳・イカ墨原文・ムンピアのメニューがまとめて出る
  - 開いたページにイカ墨翻訳とイカ墨原文が自動で入る（Firefox・拡張機能はいらない）。Munpia はムンピアくんも入る（Munpiaは最初からPC表示）
  - 保存はスクリプトごとに分けてある（拡張機能と同じ。設定がぶつからない）
  - PC表示はサイトごとに覚える
  - 訳した話は、ノベルに戻ると取り込まれる（同じアプリの中の同じ保存場所）
- イカ墨翻訳・ムンピアくんは、起動のたびに `https://ikazu23.github.io/novel-reader/app/` の
  `ikasumi-translator.user.js`・`ikasumi-munpia.user.js` を見に行き、アプリに入っている版より新しければ次から使う
- イカ墨ノベルの中の原文の話を開くと、イカ墨翻訳の「訳」ボタンが出る（ノベルの中で原文を訳せる）

## GitHub に置くファイル（novel-reader リポジトリ）
- `mobile-app/capacitor.config.json`（置きかえ）
- `mobile-app/www/index.html`（置きかえ。中身は「読み込み中」だけ）
- `mobile-app/native-patches/MainActivity.java`（置きかえ）
- `mobile-app/native-patches/patch_manifest.py`（置きかえ）
- `mobile-app/native-patches/KzStore.java`・`KzBridge.java`・`KzInject.java`・`KzBrowserActivity.java`（新しく）
- `mobile-app/kz/kz_shim.js`・`mobile-app/kz/translator.user.js`・`mobile-app/kz/munpia.user.js`・`mobile-app/kz/genbun.user.js`（新しく）
- `mobile-app/native-patches/res/drawable/kz_ic_*.xml`（アイコン8つ。新しく）
- `.github/workflows/build-android.yml`（置きかえ）
- （自動更新用・任意）`app/ikasumi-translator.user.js` … 配布版のイカ墨翻訳を、この名前で置く
- （自動更新用・任意）`app/ikasumi-munpia.user.js`・`app/ikasumi-genbun.user.js` … ムンピアくん・イカ墨原文を、この名前で置く

mobile-app の中を変えると、Actions の「Build Android APK」が自動で動く。終わったら Artifacts の ikasumi-novel-apk をダウンロードして入れる。
署名の鍵は今までと同じ（Secrets）なので、前のアプリの上から入れられる。

## 前のアプリの本
前のアプリは中身をアプリの中に持っていたので、本の保存場所が別になる。
入れかえる前に、前のアプリでドライブ同期（またはバックアップの書き出し）をしておく → 新しいアプリでドライブ同期すると戻る。

## 注意
- リディは「メールでログイン」を使う（アプリの中の画面では Google ログインは使えない）。カカオはメールでOK
- イカ墨ノベルのドライブ同期は、今まで通りアプリのGoogleログイン（ネイティブ）を使う
- Firefox のイカ墨翻訳の設定（APIキーなど）は引き継がれないので、アプリの「≡ 翻訳メニュー」や翻訳の設定から入れ直す
