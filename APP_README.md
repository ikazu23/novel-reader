# イカ墨ノベル アプリ版（イカ墨翻訳入り）

## 何が変わるか
- アプリの中身（イカ墨ノベル）は、毎回 GitHub Pages（ikazu23.github.io/novel-reader/）から読み込む → Web版と同じく自動で最新になる
- 本棚の上に「訳」ボタン（アプリが足す。Web版のファイルは変えない）→ リディ・カカオを開く画面
  - 上のバー：◀ノベル／リディ／カカオ／↻／URL／≡ 翻訳メニュー
  - 開いたページにイカ墨翻訳が自動で入る（Firefox・拡張機能はいらない）
  - 訳した話は、ノベルに戻ると取り込まれる（同じアプリの中の同じ保存場所）
- イカ墨翻訳は、起動のたびに `https://ikazu23.github.io/novel-reader/app/ikasumi-translator.user.js` を見に行き、
  アプリに入っている版より新しければ次から使う（置いていなければ、アプリに入っている版を使う）

## GitHub に置くファイル（novel-reader リポジトリ）
- `mobile-app/capacitor.config.json`（置きかえ）
- `mobile-app/www/index.html`（置きかえ。中身は「読み込み中」だけ）
- `mobile-app/native-patches/MainActivity.java`（置きかえ）
- `mobile-app/native-patches/patch_manifest.py`（置きかえ）
- `mobile-app/native-patches/KzStore.java`・`KzBridge.java`・`KzInject.java`・`KzBrowserActivity.java`（新しく）
- `mobile-app/kz/kz_shim.js`・`mobile-app/kz/translator.user.js`（新しく）
- `.github/workflows/build-android.yml`（置きかえ）
- （自動更新用・任意）`app/ikasumi-translator.user.js` … 配布版のイカ墨翻訳を、この名前で置く

mobile-app の中を変えると、Actions の「Build Android APK」が自動で動く。終わったら Artifacts の ikasumi-novel-apk をダウンロードして入れる。
署名の鍵は今までと同じ（Secrets）なので、前のアプリの上から入れられる。

## 前のアプリの本
前のアプリは中身をアプリの中に持っていたので、本の保存場所が別になる。
入れかえる前に、前のアプリでドライブ同期（またはバックアップの書き出し）をしておく → 新しいアプリでドライブ同期すると戻る。

## 注意
- リディは「メールでログイン」を使う（アプリの中の画面では Google ログインは使えない）。カカオはメールでOK
- イカ墨ノベルのドライブ同期は、今まで通りアプリのGoogleログイン（ネイティブ）を使う
- Firefox のイカ墨翻訳の設定（APIキーなど）は引き継がれないので、アプリの「≡ 翻訳メニュー」や翻訳の設定から入れ直す
