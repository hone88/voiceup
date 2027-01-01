# VOICEUP

思いついた「欲しい」「困った」を、声でそのまま投稿できるWebアプリ。
広島工業大学での学内実証用プロトタイプ。

- 声で投稿（ブラウザの音声認識。iPhoneは Siri と音声入力がオンのとき動作）
- 投稿前の確認、匿名 or ニックネーム
- みんなの声（新着／共感順、カテゴリ絞り込み）、「わかる」で共感
- 返信（「わたしも」「アイデア」「使いたい」の種類つき、声でも返信できる）
- 自分の投稿に返信がつくと、開いたときに通知が出る
- 自分の投稿・返信の削除、他人の投稿・返信の通報

Firebaseを設定するまでは「お試しモード」で動き、投稿はその端末の中だけに保存されます。

## お題で声を集める

`odai.js` にお題を1行足すと、そのお題専用の入口ができます。

- アプリ：`https://hone88.github.io/voiceup/?o=お題のID` で開くと、お題が上に大きく出て「声で答える」から投稿できます。投稿にはお題のIDが付き、「このお題の声 ○件」で数が見られます。
- ポスター：`https://hone88.github.io/voiceup/poster/?o=お題のID` を開いて「印刷する（A4）」。QRはアプリのお題入口につながります。`poster/` だけで開くとお題の一覧が出ます。
- お店ごとに数を分けたいときは、お店ごとにIDを分けて足す（例：`{ id: "cafe-abc-menu", q: "このお店に…", place: "カフェABC", ... }`）。
- お題の投稿を受け付けるには `firestore.rules` の更新が必要です（main に入ると自動で反映）。反映前でも、投稿はお題なしで届きます。

QRコードは qrcode-generator 2.0.4（MIT, Kazuhiko Arase）を `vendor/qrcode.mjs` に置いて使っています。

- 共有用リンク：`https://hone88.github.io/voiceup/o/お題のID/` は、LINEやXのプレビューにお題が出るページです。開くとアプリのお題入口に移ります。お題の画面の「友だちにも聞く」もこのリンクを送ります。`odai.js` を変えたら `node tools/make-odai-pages.mjs` を実行して、できたファイルもコミットしてください。

- 声のレポート：`report/?o=ID` を開くと、そのお題の声の数・答えた人数・「わかる」の合計と、声の一覧が1枚にまとまります。団体のミーティングで見せたり、A4で印刷して配ったりできます。

## Firebaseのつなぎ方（約10分）

1. **プロジェクトを作る**
   [Firebaseコンソール](https://console.firebase.google.com/) → 「プロジェクトを追加」→ 名前を `voiceup` などにして作成（Googleアナリティクスはオフでよい）。

2. **Webアプリを登録して設定値をコピー**
   プロジェクトのトップ → `</>`（ウェブ）アイコン → アプリ名 `voiceup` で登録。
   表示される `firebaseConfig = { ... }` の中身を、このリポジトリの `firebase-config.js` に貼る。

3. **匿名ログインをオンにする**
   左メニュー「構築 > Authentication」→「始める」→「Sign-in method」→「匿名」を有効にして保存。

4. **データベースを作る**
   「構築 > Firestore Database」→「データベースの作成」→ ロケーションは `asia-northeast1（東京）` → 本番環境モードで作成。

5. **セキュリティルールを貼る**
   Firestore の「ルール」タブを開き、このリポジトリの `firestore.rules` の中身をまるごと貼って「公開」。

6. **公開URLを許可する**
   「Authentication > 設定 > 承認済みドメイン」に `hone88.github.io` を追加。

これで、公開ページを開いた全員の投稿と共感がリアルタイムで共有されます。

## 通報の確認

通報は Firestore の `reports` コレクションに入ります（アプリ上には表示されません）。
Firebaseコンソールの Firestore 画面から確認し、問題のある投稿は `posts` から削除してください。

## ルールを更新したとき

`firestore.rules` を変えたら、Firestore の「ルール」タブに中身をまるごと貼り直して「公開」してください。

## 声を文字にする仕組み

iPhoneでは、録音した声を Firebase AI Logic（Gemini Developer API）で文字にしています。
Firebaseコンソールで「AI Logic」を有効にし、App Check の設定（または一時的に適用をオフ）が必要です。
Firebase の SDK は `vendor/firebase.js` にまとめて置いています（firebase 13.4.0 を esbuild で1ファイルにしたもの）。

App Check は Fraud Defense（reCAPTCHA Enterprise）で登録済み。サイトキーは app.js の RECAPTCHA_SITE_KEY。
