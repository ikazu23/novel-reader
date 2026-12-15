# イカ墨ノベル（PC版・Windows）

## 作り方
1. GitHub の「Actions」→「Build Windows (PC版)」→「Run workflow」
2. 終わったら、下の「Artifacts」の **ikasumi-novel-windows** をダウンロード
3. 解凍すると `IkasumiNovel.exe` が1つだけ入っている。好きな場所に置いて開く（友達に渡すときも、これ1つでいい）
   - 部品（WebView2 のDLL）は exe の中に入っていて、最初に開いたときに `%LOCALAPPDATA%\IkasumiNovel\lib` に取り出して使う
   - 「Windows によって PC が保護されました」と出たら「詳細情報」→「実行」（自分で作ったアプリなので署名がないため）
   - スタートメニューやタスクバーに置くなら、`IkasumiNovel.exe` を右クリック →「スタートにピン留めする」

## 中身
- イカ墨ノベル（Web版と同じページ）を、Edge の部品（WebView2）で開く。Chrome とは別に動く
- 本棚の「訳」ボタンで、リディ・カカオ・Postype・晋江・AO3・Munpia を開く画面が出る
  - 上のバーの「訳す」「原文」「⚙ 設定」「≡ メニュー」で、イカ墨翻訳・イカ墨原文・ムンピアくんを使う
  - 「訳す」を右クリック＝この話の「挿絵あり」の切り替え、「原文」を右クリック＝イカ墨原文／ムンピアのメニュー
  - 訳した話・原文は「◀ ノベル」で戻ると、イカ墨ノベルに入る
- スクリプト（イカ墨翻訳など）は、起動のたびに GitHub Pages の最新版を取りに行き、次の起動から使う
- Googleのログイン（ドライブ同期）は、いつものブラウザで開く。終わると「イカ墨ノベルを開きますか？」と出るので「開く」
- データの置き場所：`%LOCALAPPDATA%\IkasumiNovel`（本・設定は WebView2 フォルダ、訳の保存は kzgm フォルダ）

## 消すとき
- 解凍したフォルダを消す
- データも消すなら `%LOCALAPPDATA%\IkasumiNovel` も消す
- ログインから戻る仕組みの登録（レジストリ `HKEY_CURRENT_USER\Software\Classes\ikasumi-novel`）は残っても害はない
