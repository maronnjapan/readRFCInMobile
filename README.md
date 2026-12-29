# readRFCInMobile

RFC をスマートフォンでも読みやすく表示するリーダーです。閲覧機能はビルド不要の静的サイトとして使えます。Cloudflare Workers Paid で動かすと、読んだ文書から AI に理解度確認の問題を作らせ、回答・採点できます。
RFC 番号を入力すると rfc-editor.org から本文を取得し、固定幅 72 桁のプレーンテキストを構造解析してスマホ向けに再レイアウトします。
NIST SP や論文などの PDF も、段組を解いて同じ形式で表示できます（後述）。

## できること

- **RFC 番号で読み込み**: `?rfc=9110` のような URL、またはホーム画面の入力欄から開けます。
- **スマホ向けレイアウト**: 段落は画面幅で折り返し、見出し・リスト・定義リスト・参考文献を HTML の構造に変換します。
- **図表は原文のまま**: ASCII アートは等幅・横スクロールで崩さずに表示します。xml2rfc v3 形式の罫線テーブルは HTML の表に変換します。
- **ナビゲーション**: 目次シート、現在位置のハイライト、読書位置の記憶、スクロール進捗バー、先頭へ戻るボタン。
- **リンク化**: `[RFC2119]` のような引用は参考文献へ、`RFC 9110` や `Section 4.1 of [RFC7231]` は該当 RFC・該当セクションへ飛べます。
- **表示設定**: 文字サイズ、テーマ（自動 / ライト / ダーク / セピア）、コードブロックの折り返し。
- **オフライン対応**: 一度読んだ RFC は Service Worker がキャッシュします。ホーム画面に追加して PWA として使えます。
- **GitHub への保存**: 閲覧画面の「GitHub に保存」から RFC を `rfcs/`、PDF を `pdfs/`、テキストと Markdown を `texts/` に保存できます。
- **廃止・更新の表示**: rfc-editor.org のメタデータが取得できる場合、「この RFC は RFC XXXX により廃止されています」と先頭に表示します。
- **PDF の再レイアウト**: 端末の PDF ファイル、PDF の URL、arXiv の ID から開き、2 段組や見出し・参考文献を解析して RFC と同じ表示にします。図・表・数式は元のページから切り出した画像で表示します。
- **テキストと Markdown** はファイルの URL から読めます。本文を貼り付けて同じブラウザに保存することもできます。
- **日本語訳への切り替え**: GitHub に翻訳ファイル (`rfcs/ja/`・`pdfs/ja/`・`texts/ja/`) を置くと、RFC・PDF・保存したテキスト (Internet-Draft など) を原文と日本語訳で切り替えて読めます。見た目 (見出し・目次・コード・表・図) は原文と同じです（後述）。
- **理解度を確認** (Workers 版): 文書の「問題を解く」や PR のリンクから、用語の平易な説明・知識・フロー構築・設計・誤り発見・比較の問題に回答できます。スマホで選択・並べ替え・記述を行え、回答・採点結果・根拠は問題セットの版にひも付けて保存します。

[RFC 9449 DPoP の問題集（80 問）](apps/quiz/docs/rfc-9449-dpop.md)を収録しています。基本概念、トークン発行・検証、nonce・認可コード・PAR、攻撃シナリオの 4 段階で学べます。GitHub 上で解答を開いて自習でき、問題アプリへ取り込むための JSON・解説・採点基準・固定版の出典も付いています。続きの[発展問題集（128 問）](apps/quiz/docs/rfc-9449-dpop-advanced.md)では、要件の強さ・条件の読み分けから、JOSE・JWK Thumbprint・HTTP・URI の正規化・メタデータ・PAR・mTLS・セキュリティ BCP といった関連仕様、DPoP の処理の実装まで扱います。基本・発展ともに公開済みの問題データ（`published`）で、main のデプロイ時に全 11 セット・208 問が `/quiz?spec=rfc-9449` に並びます。

[NIST SP 800-207 ゼロトラストアーキテクチャの問題集（306 問）](apps/quiz/docs/nist-sp-800-207.md)も収録しています。前付けから付録 B まで、節ごとの 14 部で本文のすべての段落を問い、節をまたぐ総合演習と、信頼アルゴリズムなどのアクセス判断を実装する問題（スマホではコード読解）で仕上げます。問題文と解説の訳語は、収録済みの日本語訳に合わせています。公開済みの問題データ（`published`）で、main のデプロイ時に全 16 セットが `/quiz?spec=pdf-0290d6ece2487428` に並び、リーダーでこの PDF を開いて「問題を解く」を押しても同じ一覧が開きます。出典は、PDF から取り出して `apps/quiz/specs/nist-sp-800-207.txt` に保存したテキストの行に固定しています。

[RFC 10070 の問題集（63 問）](apps/quiz/README.md#収録している-rfc-10070-問題集)も収録しています。RFC 10070 は、JWT によるクライアント認証（private_key_jwt など）の aud の決まりにあった脆弱性に対処するために、RFC 7521・7522・7523・9126 を更新した RFC です。元になった仕様が何を定めていたか、aud の曖昧さからどんな攻撃が成り立つか、なぜ認可サーバーの発行者識別子だけを使うことにしたのか、移行で何に気を付けるかを、3 セットで順に学べます。公開済みの問題データ（`published`）で、main のデプロイ時に `/quiz?spec=rfc-10070` に並び、リーダーで RFC 10070 を開いて「問題を解く」を押しても同じ一覧が開きます。

疲れているときや集中できないときでも続けられるよう、RFC 9449・NIST SP 800-207・RFC 10070 には、短い選択式だけの[「サクッと」セット](apps/quiz/README.md#サクッと解ける問題集)（RFC 9449 と NIST SP 800-207 は各 4 セット・80 問、RFC 10070 は 3 セット・59 問）も収録しています。1 問で確かめる事実は 1 つで、2 択か 3 択を選ぶとすぐに採点します。問題一覧では「サクッと」のラベルを付けて、通常のセットより先に並べます。

解説に出てくる専門用語は、仕様ごとの[用語集](apps/quiz/README.md#用語集)で説明しています。回答した後の解説の下に、その問題で使った語の説明が並び、解説の中の語を選ぶとその説明が開きます。問題一覧の「用語集を見る」から、まとめて読むこともできます。

対応フォーマットは、ページ区切り付きの旧来形式（RFC 791 や RFC 2616 など）と、ページ区切りなしの xml2rfc v3 形式（RFC 8650 以降）の両方です。

## 使い方

### 1. Cloudflare Workers Paid で出題・採点する

問題アプリのコード・設定・画面・問題データ・作問ツール・テストは [apps/quiz/](apps/quiz/README.md) にまとめています。問題はGitHubのJSONファイルで管理し、DBへ問題本文を保存せず出題します。画面とAPIをHonoで構成し、画面はHono JSXでサーバー描画、並べ替えはHono JSX DOMで操作します。仕様のみの問題と PR 固有の問題に対応し、問題・仕様・コードの版をコミット SHA で固定します。通常の回答はログイン不要です。選択式・並べ替えは1問ずつ即時採点し、記述式は回答を保存できます。記述式のAI採点を依頼するときだけ認証・認可を行います。並べ替えはタップと上下ボタンで操作でき、設計の記述は短い箇条書きでも回答できます。

ケース・制約・入出力例を満たす実装問題も作成できます。PCではCodeMirrorの補完・構文強調付きエディタで解答し、スマホ画面ではコードを読んで関数や処理を選びます。実装のAI採点はケースとコードの静的な照合で、利用時にログインします。AI向けの作問形式は [共通skill](skills/quiz-authoring/SKILL.md)にまとめ、`.agents`・`.claude`の両方から同じファイルを参照します。

作問情報の受信は資料保存までを担当し、問題の作成方法はローカルの Claude Code・手作業・別途の AI API などから選べます。[所定の形式の問題 JSON](apps/quiz/docs/question-files.md)を用意すれば、AI 作問を使わず公開・回答できます。PR 連携では公開後に元の PR へ回答 URL を返します。maronn-openid-connect の PR 情報を送り、資料保存・問題作成・main への反映を経て画面に表示する操作は、[ステップごとの手順書](apps/quiz/docs/pr-quiz-walkthrough.md)を参照してください。

ログイン後の記述式・実装の AI 採点と、任意の手動 AI 作問には、別サービスの共通 AI 実行 API を HTTPS + API キーで使います。呼び出し認証は独立したアダプタにし、将来の OAuth + DPoP へ差し替えられる構成です。共通 API 用のキーはサーバーの Secrets に保存し、Claude キーは共通 API 側だけに置きます。AI 実行の依頼と結果の受信は別エンドポイントです。作問・採点のプロンプトは資料・回答・採点基準まで問題アプリで組み立て、共通 AI API へ完成済みの system と messages を渡します。

```sh
npm ci
npm test
npm run check:workers    # デプロイせずビルドを確認
```

リポジトリの Secret `CLOUDFLARE_API_TOKEN` を使い、`main` 更新時にテスト → D1・Queue作成／再利用 → DBマイグレーション → Worker公開を実行します。手元でも `npm run deploy:workers` で同じ処理を実行できます。削除対象の確認は `npm run destroy:workers`、実際の削除は `npm run destroy:workers -- --confirm spec-understanding-quiz` です。このデプロイが作成したDBを削除すると回答・採点結果も失われます。

トークン権限、CI設定、削除・途中失敗からの復旧は [デプロイとデストロイ](apps/quiz/docs/deployment.md)、Access 認証・共通 AI API の接続、手動作問・公開、PR のリンクと Check は [出題サービスの運用手順](apps/quiz/docs/quiz-service.md) を参照してください。共通 API 側の実装担当者向けには [非同期 AI 実行契約](apps/quiz/docs/ai-executor-contract.md) を用意しています。

### 2. GitHub Pages で閲覧機能を公開する

1. リポジトリの **Settings → Pages → Build and deployment → Source** を **GitHub Actions** にします。
2. `main` ブランチに push すると `.github/workflows/deploy-pages.yml` がテストを実行し、サイトを公開します。
3. `https://<ユーザー名>.github.io/readRFCInMobile/?rfc=9110` のように開きます。

### 3. 閲覧機能だけを手元で動かす

```sh
npm run serve      # http://localhost:8080 で静的配信 (python3 が必要)
npm ci             # テスト・Workers 開発用の依存パッケージ (Node 22 以降)
npm test           # パーサー・レンダラー・出題 API などのテスト
```

GitHub Pages や `npm run serve` では静的な閲覧機能を利用できます。出題 API を使う場合は上記の Workers 版を起動してください。

## PDF を読む

ホーム画面の「URL から読む」または「PDF ファイルを選ぶ」から開きます。

- **PDF ファイルを選ぶ**: 端末に保存した PDF を開きます。どのサイトの PDF でも確実に開ける方法です。
- **URL / arXiv ID**: `https://arxiv.org/abs/1706.03762` や `1706.03762`、`arXiv:1706.03762` のように入力します。arXiv はブラウザからの直接取得を許可しているので、そのまま開けます。ほかのサイト（NIST など）はブラウザからの取得を許可していないことが多く、その場合は PDF を端末に保存してからファイルとして開くか、開けなかった画面の「GitHub に保存して読む」で GitHub Actions に取得させてください（[PDF を GitHub に保存する](#pdf-を-github-に保存する)）。
- 開いた PDF は端末内 (IndexedDB) に最大 12 件保存され、「最近読んだもの」から開き直せます。表示設定の「キャッシュを削除」で消えます。URL は `?pdf=<URL>`（ファイルは `?pdf=local:<ID>`）の形になります。
- 「GitHub に保存」で `pdfs/` に保存した PDF は、キャッシュを消しても、ほかの端末からでも「GitHub に保存済み」から読めます。

主な対象は、2 段組の論文（IEEE・ACM・USENIX・arXiv の LaTeX）と、NIST SP のような Word 由来の 1 段組の文書です。

- 段組（段間の縦の空白）を見つけて、左の段 → 右の段の順に読みます。題名や全幅の図など段をまたぐ行はその位置のまま残します。
- 見出しは PDF のしおり（アウトライン）、Tagged PDF のタグ（H1〜H6）、文字の大きさ・書体・番号（`2.1` `IV.` `A.`）の順に手がかりにします。
- 毎ページ同じ位置に出る行（ランニングヘッダー、ページ番号、NIST の「This publication is available free of charge…」）は取り除きます。
- 段・ページをまたいだ段落をつなぎ、行末のハイフンで分かれた語を直します（`attacker-controlled` のような複合語は残します）。
- 参考文献（`[1]` `[SP800-63]` など）を解析し、本文の `[3]` `[3, 12]` から飛べるようにします。脚注は小さな注として表示します。
- 図・表は、ページに描かれた線・塗り・画像の位置をまとめて範囲を決め、元のページを切り出した画像で表示します。図の中のラベルは本文に混ぜず、1 枚の図は 1 枚の画像にして、キャプション（`Figure 1:` `Table 2.` `図 1:` など）と組にします。リンクの下線、見出しの帯、文中のコードの背景色のような飾りは図にしません。
- 数式と、描かれた線や画像の位置が分からない図は、キャプションと周りの余白から範囲を決めます。ページの先頭や末尾にある図は、ほかのページで本文が始まる・終わる位置までを範囲にします。本文の幅からはみ出した図は、はみ出した分まで広げて切り出します。画像はタップで拡大できます。Tagged PDF の表は HTML の表にします。

苦手なもの:

- スキャンした画像だけの PDF（文字の情報がないので表示できません）。
- 段落中の数式（記号が崩れることがあります）、3 段以上の段組、段落の横に置かれた注。
- 自動判定なので、文書によっては見出しや段落の区切りを誤ることがあります。その場合はページ末尾のリンクから元の PDF を参照してください。

PDF の読み込みには [PDF.js](https://mozilla.github.io/pdf.js/)（`vendor/pdfjs/`、Apache License 2.0）を使い、PDF を開いたときにだけ読み込みます。日本語などの CMap を使う PDF では、必要なデータを jsDelivr から取得します。

解析結果を手元で確認するには:

```sh
node scripts/pdf-extract.mjs --text paper.pdf          # 解析結果をテキストで表示
node scripts/pdf-extract.mjs --html paper.pdf > a.html # HTML で出力
node scripts/pdf-extract.mjs paper.pdf > paper.json    # 文字と絵の位置情報 (テスト用データ)
```

## テキスト・Markdown を読む、保存する

- ホーム画面の「URL から読む」に `.txt` や `.md` の直接 URL、または IETF Datatracker の RFC・Internet-Draft の URL を入力します。GitHub 上のファイルは「Raw」で開いた URL を使います。RFC の閲覧画面からは、末尾の「原文の配置で読む」でも開けます。
- 「文章を貼り付けて保存」を開き、形式を選んで本文を入力し、「このブラウザに保存して開く」を押します。題名を省略すると本文の先頭行が題名になります。
- 保存した文章は、ホーム画面の「このブラウザに保存済み」から同じブラウザで開き直せます。文章を消すには、閲覧画面の「削除」を使います。

テキストは等幅で表示し、改行・空行・インデント・IETF の改ページを保ちます。幅の広い図表は横にスクロールできます。Markdown は見出しやリンクなどを書式付きで表示します。

ホーム画面の「URL を GitHub に保存」または閲覧画面の「GitHub に保存」から Issue を作成できます。Issue を送信すると GitHub Actions が元のファイルを `texts/` に保存します。すでに保存されている文書は、閲覧画面の「保存済みファイルを GitHub で開く」から確認できます。第02版の Workload Authorization Grant は公式テキストを収録しています。

貼り付けた文章は、入力欄の「GitHub に保存」を開き、「添付用ファイルをダウンロード」で書き出します。「GitHub で Issue を作成」から、そのファイルを Issue の本文に添付して送信します。保存した文書はリポジトリとサイトで公開され、ホーム画面の「GitHub に保存済み」から別の端末でも読めます。

## 日本語訳を表示する

GitHub に翻訳ファイルを置くと、その文書を原文と日本語訳で切り替えて読めます。`rfcs/`・`pdfs/`・`texts/` に保存した文書はもちろん、rfc-editor.org から読んだ RFC や端末のファイルとして開いた PDF でも、対応する翻訳ファイルがあれば切り替えられます。翻訳ファイルは自分で用意します（アプリが翻訳することはありません）。

| 文書 | 翻訳ファイルの場所 |
| --- | --- |
| RFC | `rfcs/ja/rfcNNNN.json`（例: `rfcs/ja/rfc7591.json`） |
| PDF | `pdfs/ja/<ID>.json`。ID は PDF ファイルの SHA-256 の先頭 16 文字（小文字の 16 進）で、同じファイルなら URL から開いても、端末のファイルとして開いても、`pdfs/` に保存したものを開いても同じです |
| 保存したテキスト | `texts/ja/<保存したファイル名から拡張子を除いたもの>.json`（例: `texts/ja/draft-carleton-workload-authz-grant-02.json`）。RFC と同じ体裁の `.txt`（Internet-Draft など）が対象です |

`texts/` のテキストは、翻訳ファイルがあるときだけ RFC と同じ構造（見出し・段落・目次）に組み直して表示します。そのため、翻訳ファイルのないテキストが原文の配置のまま表示されるのと比べて、段落の折り返しなど体裁が少し変わります。図（ASCII アート）とコード・JSON の例は原文の配置のまま `pre` で表示します。図は、はみ出す場合にその枠の中だけが横にスクロールし、コードは既定で折り返します（RFC と同じく、表示設定の「コードとテキストの折り返し」で変えられます）。見出しを読み取れないテキストは、翻訳ファイルがあっても原文の配置のまま表示し、その旨を知らせます。ブラウザに貼り付けて保存したテキストも、GitHub に保存済みの文書と本文が同じなら、その翻訳ファイルで切り替えられます。読んでいた位置は、組み直した表示と配置を保った表示で別々に覚えます。ホーム画面の「GitHub に保存済み」の一覧には、テキストの日本語訳の印は付きません（RFC と PDF だけです）。ひな形の作成は `node scripts/translation.mjs template text draft-carleton-workload-authz-grant-02.txt`、検査は `check` です。

翻訳ファイルがある文書を開くと、上部のバーに「日本語」（日本語訳を表示中は「原文」）、題名の下に「原文 / 日本語訳」の切り替えが出ます。切り替えても読んでいた箇所はそのままです。次に翻訳のある文書を開くときは最後に選んだほうで表示します（表示設定の「日本語訳がある文書」でも選べます）。`?rfc=7591&lang=ja` のように URL で指定することもできます。

### 見た目が原文と同じになる仕組み

翻訳ファイルは、原文の見出し・段落・箇条書き・定義リスト・表のセル・図表の説明などの文字列 (`src`) と、その訳文 (`dst`) を並べた JSON です。表示するときは原文を解析した構造をそのまま使い、文字列だけを訳文に置き換えます。

- 見出しの番号、目次、コードブロック、ASCII アート、表の組み方は原文と同じです。
- PDF の図・表・数式は、元の PDF から切り出した画像をそのまま使います。
- 参考文献、コード、著者の連絡先は訳さず、原文のまま表示します。
- 訳文のない (`dst` が空の) 項目は原文のまま表示するので、少しずつ訳せます。題名の下に「翻訳済み 40%」のように表示されます。

### 翻訳ファイルの作り方

1. ひな形を作ります（どちらも同じものができます）。
   - アプリ: 文書の末尾の「翻訳用ファイル (JSON) を書き出す」。PDF はこの方法が手軽です。`texts/` のテキストは、翻訳ファイルを置いたあとの書き出し（既存の訳文を引き継ぎます）だけで、最初のひな形はコマンドで作ります。
   - コマンド: `node scripts/translation.mjs template rfc 7591`、`node scripts/translation.mjs template pdf paper.pdf`（URL や `pdfs/` に保存したファイルも可）、`node scripts/translation.mjs template text draft-carleton-workload-authz-grant-02.txt`（`texts/` に保存したテキスト）
2. 各項目の `dst` に、`src` の訳文を書き込みます。`src` は変更しないでください。
3. GitHub の `rfcs/ja/rfc7591.json`、`pdfs/ja/<ID>.json`、`texts/ja/<ファイル名>.json` に置きます（GitHub の画面の「Add file → Upload files」でも構いません）。サイトの再デプロイが終わると切り替えられるようになります。

```json
{
  "format": "rfcreader-translation",
  "version": 1,
  "lang": "ja",
  "source": { "type": "rfc", "number": 7591, "title": "OAuth 2.0 Dynamic Client Registration Protocol" },
  "note": "（任意）題名の下に表示する注記。翻訳者や翻訳した日など。URL はリンクになります",
  "segments": [
    {"src": "OAuth 2.0 Dynamic Client Registration Protocol", "dst": "OAuth 2.0 動的クライアント登録プロトコル"},
    {"src": "Abstract", "dst": "概要"},
    {"src": "This specification defines mechanisms for dynamically registering ...", "dst": "この仕様は、OAuth 2.0 クライアントを認可サーバーに動的に登録する仕組みを定義する。..."}
  ]
}
```

訳文の書き方:

- `[RFC6749]` のような引用、`RFC 6749`、URL は、そのまま書けば原文と同じくリンクになります。
- 節や図表への参照は「セクション 4.1」「4.1 節」「付録 A」「図 1」「表 2」と書くとリンクになります。ほかの RFC の節は「[RFC6749] のセクション 4.1」「RFC 6749 の 4.1 節」と書きます。
- 要件のキーワードは「しなければならない (MUST)」のように原語を括弧で残すと、原文と同じく太字になります。
- 改行を含む `src`（行ごとに並べた部分）は、`dst` も `\n` で区切ると行ごとに表示します。

確認と更新:

```sh
node scripts/translation.mjs check               # 形式の誤りと、訳した項目の数を表示
node scripts/translation.mjs template rfc 7591   # 既存のファイルの訳文を引き継いで、足りない項目を足す
```

`check` は、原文に見つからない訳文も一覧にします。アプリの更新で段落の区切りが変わった場合などに起こるので、`template` で作り直して足りない項目を訳してください（原文に見つからなくなった訳文も、作業が失われないようファイルの末尾に残ります）。

翻訳ファイルは、表示設定の「キャッシュを削除」や Issue の `delete rfc` / `clear rfcs` / `delete pdf` / `clear pdfs` では削除されません。不要になったら GitHub 上で削除してください。リポジトリが公開されていれば翻訳ファイルも誰でも読めるので、論文などを訳す場合は元の文書のライセンスを確認してください。

### 収録済みの日本語訳

このリポジトリには、次の 12 件の日本語訳を収録しています。OIDF の通知は、本文と付録をすべて日本語で読めます。画像になっている図（付録 A の判断フロー図と付録 B の図 1 ～ 4）はリーダーでは原文のまま表示し、図の中の文字の訳は別のページにまとめています。

| 文書 | 翻訳ファイル | 原文の利用条件 |
| --- | --- | --- |
| [RFC 7521](https://www.rfc-editor.org/rfc/rfc7521) Assertion Framework for OAuth 2.0 Client Authentication and Authorization Grants | `rfcs/ja/rfc7521.json` | IETF Trust の Legal Provisions Relating to IETF Documents の条件で公開された文書で、翻訳を作ることが認められています |
| [RFC 7522](https://www.rfc-editor.org/rfc/rfc7522) Security Assertion Markup Language (SAML) 2.0 Profile for OAuth 2.0 Client Authentication and Authorization Grants | `rfcs/ja/rfc7522.json` | IETF Trust の Legal Provisions Relating to IETF Documents の条件で公開された文書で、翻訳を作ることが認められています |
| [RFC 7523](https://www.rfc-editor.org/rfc/rfc7523) JSON Web Token (JWT) Profile for OAuth 2.0 Client Authentication and Authorization Grants | `rfcs/ja/rfc7523.json` | IETF Trust の Legal Provisions Relating to IETF Documents の条件で公開された文書で、翻訳を作ることが認められています |
| [RFC 7591](https://www.rfc-editor.org/rfc/rfc7591) OAuth 2.0 Dynamic Client Registration Protocol | `rfcs/ja/rfc7591.json` | IETF Trust の Legal Provisions Relating to IETF Documents の条件で公開された文書で、翻訳を作ることが認められています |
| [RFC 7638](https://www.rfc-editor.org/rfc/rfc7638) JSON Web Key (JWK) Thumbprint | `rfcs/ja/rfc7638.json` | IETF Trust の Legal Provisions Relating to IETF Documents の条件で公開された文書で、翻訳を作ることが認められています |
| [RFC 9101](https://www.rfc-editor.org/rfc/rfc9101) The OAuth 2.0 Authorization Framework: JWT-Secured Authorization Request (JAR) | `rfcs/ja/rfc9101.json` | IETF Trust の Legal Provisions Relating to IETF Documents の条件で公開された文書で、翻訳を作ることが認められています |
| [RFC 9126](https://www.rfc-editor.org/rfc/rfc9126) OAuth 2.0 Pushed Authorization Requests | `rfcs/ja/rfc9126.json` | IETF Trust の Legal Provisions Relating to IETF Documents の条件で公開された文書で、翻訳を作ることが認められています |
| [RFC 9449](https://www.rfc-editor.org/rfc/rfc9449) OAuth 2.0 Demonstrating Proof of Possession (DPoP) | `rfcs/ja/rfc9449.json` | IETF Trust の Legal Provisions Relating to IETF Documents の条件で公開された文書で、翻訳を作ることが認められています |
| [RFC 10070](https://www.rfc-editor.org/rfc/rfc10070) Updates to OAuth 2.0 JSON Web Token (JWT) Client Authentication and Assertion-Based Authorization Grants | `rfcs/ja/rfc10070.json` | IETF Trust の Legal Provisions Relating to IETF Documents の条件で公開された文書で、翻訳を作ることが認められています |
| [NIST SP 800-207](https://doi.org/10.6028/NIST.SP.800-207) Zero Trust Architecture（`pdfs/NIST.SP.800-207.pdf`） | `pdfs/ja/0290d6ece2487428.json` | 米国政府 (NIST) の刊行物で、米国内では著作権による保護を受けません |
| [OpenID Foundation の `private_key_jwt` 脆弱性に関する開示通知](https://openid.net/notice-of-a-security-vulnerability/)（2025 年 1 月 24 日付） | [リーダー用の翻訳ファイル](pdfs/ja/c77f88fa2928dc42.json)・[図の訳](pdfs/ja/c77f88fa2928dc42-appendices.md) | 原文の権利は OpenID Foundation に帰属します |
| [draft-carleton-workload-authz-grant-02](https://datatracker.ietf.org/doc/draft-carleton-workload-authz-grant/) Workload Authorization Grant（Internet-Draft。`texts/draft-carleton-workload-authz-grant-02.txt`） | `texts/ja/draft-carleton-workload-authz-grant-02.json` | BCP 78 と IETF Trust の Legal Provisions Relating to IETF Documents の適用を受ける Internet-Draft です（原文の「Copyright Notice」を参照）。作業中の文書で、内容は変更・撤回されることがあります |

OIDF の通知は 2025 年 2 月 25 日に一般公開されました。通知で述べられている勧告と更新予定は当時の内容です。現在の `aud` の要件は RFC 10070 を参照してください。通知に「RFC 9191」とある JAR の仕様は RFC 9101 です。 [RFC 10070](https://www.rfc-editor.org/rfc/rfc10070) · [RFC 9101](https://www.rfc-editor.org/rfc/rfc9101)

AI が作成した翻訳で、公式の訳ではありません。正確さが必要な場面では原文を参照してください。誤訳や不自然な箇所は、JSON の `dst` を直接直せます。

- RFC の要件キーワードは「しなければならない (MUST)」のように原語を残してあり、原文と同じく太字で表示されます。
- Internet-Draft の訳は、2026 年 11 月 2 日付の第 02 版に対するものです。保存した原文が更新されると、`node scripts/translation.mjs check` が `source.sha256` の違いで知らせます。
- 参考文献の書誌情報（著者・題名・URL）と、略語・人名だけの項目は、原文のまま表示します。

## 本文の取得元

次の順に試し、最初に成功したものを使います。

1. 表示設定で指定した「取得元 URL テンプレート」（任意。`{n}` が番号に置き換わります）
2. このサイト自身の `rfcs/rfcNNNN.txt`（GitHub に格納するパターン）
3. `https://www.rfc-editor.org/rfc/rfcNNNN.txt`
4. `https://www.ietf.org/rfc/rfcNNNN.txt`

ブラウザから rfc-editor.org に直接アクセスできない環境（CORS の制限など）では、次の「GitHub に格納するパターン」を使ってください。

## GitHub に格納するパターン

`rfcs/` ディレクトリに `rfcNNNN.txt` を置くと、ネットワークに関係なくそのテキストから表示します。
`rfcs/index.json` に載っている RFC はホーム画面の「GitHub に保存済み」に一覧表示されます（日本語訳のあるものには「日本語訳」と付きます）。`index.json` は GitHub Pages に公開するときにも作り直すので、GitHub の画面から直接ファイルを置いた場合も一覧に出ます。

### 方法 0: アプリの「GitHub に保存」ボタン (Issue 経由、推奨)

1. 閲覧画面の「GitHub に保存」を押すと、タイトルに `save rfc 9110` が入った Issue の作成画面が開きます（読み込みに失敗した画面では「GitHub に保存して読む」）。
2. 「Submit new issue」を押すと `.github/workflows/store-rfc.yml` が起動し、rfc-editor.org から本文を取得して `rfcs/rfc9110.txt` にコミットし、サイトを再デプロイして Issue を自動で閉じます。結果は Issue にコメントされます。
3. 以後その RFC は `rfcs/` から読み込まれ、閲覧画面に「GitHub に保存済み」と表示されます。

表示設定の「キャッシュを削除」が消すのは、ブラウザに保存した本文キャッシュ、端末に保存した PDF、最近読んだ履歴だけです。GitHub (`rfcs/`, `pdfs/`) に保存した RFC テキストと PDF は削除されず、その後も「GitHub に保存済み」に表示され、そこから読み込まれます。
保存したテキストを削除したいときは、下のコマンドをタイトルにした Issue を作成してください。

Issue のタイトルで使えるコマンド:

| タイトル | 動作 |
| --- | --- |
| `save rfc 9110` / `save rfc 9110, 6749` | 取得して保存 |
| `delete rfc 9110` | 指定した RFC を削除 |
| `clear rfcs` | すべて削除 |

安全のため、リポジトリのオーナー・メンバー・コラボレーターが作成した Issue だけを処理します（他のユーザーの Issue は無視され、通常の Issue として残ります）。
ブラウザ側にトークンは保存しません。Issue を作成するリポジトリは `index.html` の `<meta name="github-repo">` で指定します（空の場合は `*.github.io` の URL から推定します）。

### 方法 A: GitHub Actions から取得する

**Actions → "Fetch RFC text into rfcs/" → Run workflow** を開き、RFC 番号（例: `9110 6749`）を入力して実行します。
rfc-editor.org から本文を取得して `rfcs/` にコミットします。

### 方法 B: 手元のスクリプトで取得する

```sh
node scripts/fetch-rfc.mjs 9110 6749       # rfcs/rfc9110.txt などを保存し index.json を更新
node scripts/fetch-rfc.mjs --delete 9110   # 削除
node scripts/fetch-rfc.mjs --clear         # すべて削除
node scripts/fetch-rfc.mjs --reindex       # index.json だけ作り直す
```

取得した後に commit / push してください。

### 方法 C: 自分でファイルを置く

`rfcs/rfcNNNN.txt` を置き、`node scripts/fetch-rfc.mjs --reindex` で `index.json` を更新します。

## PDF を GitHub に保存する

PDF はリポジトリの `pdfs/` に保存し、`pdfs/index.json` に一覧（題名・ページ数・元の URL・内容のハッシュ）を載せます。
保存した PDF はホーム画面の「GitHub に保存済み」に表示され、元のサイトや端末のキャッシュに関係なく `pdfs/` から読み込みます。
ブラウザから取得できないサイト（NIST など）の PDF も、GitHub Actions が代わりに取得するので読めるようになります。

> 保存した PDF はリポジトリと GitHub Pages のサイトで公開されます（公開リポジトリなら誰でも見られます）。再配布してよい PDF だけを保存してください。

### アプリの「GitHub に保存」ボタン (Issue 経由、推奨)

- **URL や arXiv ID で開いた PDF**: 閲覧画面の「GitHub に保存」（読み込みに失敗した画面では「GitHub に保存して読む」）を押すと、タイトルに `save pdf <URL>` が入った Issue の作成画面が開きます。「Submit new issue」を押すと、GitHub Actions が PDF を取得して `pdfs/` にコミットし、サイトを再デプロイして Issue を閉じます。
- **端末のファイルとして開いた PDF**: 「GitHub に保存」を押すと、タイトルが `save pdf` の Issue の作成画面が開きます。本文に同じ PDF ファイルを添付して（ドラッグ＆ドロップ、貼り付け、または添付のボタンから選択）送信すると、GitHub Actions が添付ファイルを `pdfs/` に保存します。ブラウザにトークンを置かない方針なので、ファイルは Issue の添付として GitHub に渡します。添付し忘れたときは、Issue を編集して添付するともう一度処理します。

保存が終わると、閲覧画面に「GitHub に保存済み」と表示されます。同じ内容の PDF は二重に保存しません。
ファイルとして保存した PDF は、内容のハッシュ（`?pdf=local:<ID>` の ID）で見分けるので、別の端末で同じファイルを開いても保存済みとして扱います。

Issue のタイトルで使えるコマンド:

| タイトル | 動作 |
| --- | --- |
| `save pdf https://arxiv.org/abs/1706.03762` | URL から取得して保存（arXiv は `save pdf 1706.03762` のように ID でも可。スペース区切りで複数指定可） |
| `save pdf` ＋ 本文に PDF ファイルを添付 | 添付したファイルを保存 |
| `delete pdf arxiv-1706.03762` | 指定した PDF を削除（`pdfs/` のファイル名。`.pdf` は省略可。元の URL でも指定できます） |
| `clear pdfs` | すべて削除 |

ファイル名は、arXiv なら `arxiv-<ID>.pdf`、ほかは URL や添付ファイルの名前から付けます。保存できるのは 1 ファイル 50 MB までです（Issue に添付できるファイルは GitHub の制限で 25 MB まで）。
RFC と同じく、リポジトリのオーナー・メンバー・コラボレーターが作成した Issue だけを処理します。

### 手元のスクリプトで保存する

```sh
node scripts/fetch-pdf.mjs https://arxiv.org/abs/1706.03762  # URL (arXiv の ID も可) から取得して保存
node scripts/fetch-pdf.mjs ~/Downloads/paper.pdf             # 手元のファイルを保存
node scripts/fetch-pdf.mjs --delete arxiv-1706.03762         # 削除
node scripts/fetch-pdf.mjs --clear                           # すべて削除
node scripts/fetch-pdf.mjs --reindex                         # index.json を pdfs/ の中身に合わせる
```

保存した後に commit / push してください。

### 自分でファイルを置く

GitHub の画面（`pdfs/` を開いて **Add file → Upload files**）や git で `pdfs/` に PDF を置くこともできます。
デプロイのたびに `deploy-pages.yml` が公開する `index.json` を `pdfs/` の中身に合わせる（題名を解析して追加し、無くなったものを外す。リポジトリの `index.json` は書き換えません）ので、置いた PDF もそのまま「GitHub に保存済み」に表示されます。
手元の `npm run serve` で確認するときは `node scripts/fetch-pdf.mjs --reindex` を実行してください。

## ファイル構成

```
index.html            アプリのシェル (ホーム画面・リーダー・設定シート)
styles.css            モバイルファーストのスタイル (ライト / ダーク / セピア)
src/rfc-parser.js     RFC テキスト → 構造 (見出し・段落・リスト・図表・参考文献)
src/pdf-extract.js    PDF (PDF.js) → 文字の位置・大きさ・書体、絵の位置、タグ構造、しおり
src/pdf-graphics.js   PDF.js の描画命令 → 線・塗り・画像の位置 (図の範囲を決める手がかり)
src/pdf-layout.js     文字と絵の位置 → RFC と同じ構造 (段組・見出し・段落・図表・参考文献の判定)
src/pdf-reader.js     PDF.js の遅延読み込み、図の切り出し描画、端末内への保存 (IndexedDB)
src/render.js         構造 → HTML (リンク化、目次生成)
src/translation.js    翻訳ファイルの検査・ひな形の作成と、構造の文字列だけを訳文に置き換える処理
src/app.js            画面遷移、取得、設定、原文と日本語訳の切り替え、履歴、Service Worker 登録
apps/quiz/            Hono + Workers の問題アプリ（画面・API・設定・作問・問題・テスト）
vendor/pdfjs/         PDF.js 6.4.299 (legacy ビルド)
sw.js                 オフラインキャッシュ
rfcs/                 格納済みの RFC テキストと index.json
rfcs/ja/              RFC の日本語訳 (rfcNNNN.json)
pdfs/                 格納済みの PDF と index.json
pdfs/ja/              PDF の日本語訳 (<SHA-256 の先頭 16 文字>.json)
texts/                格納済みのテキスト・Markdown と index.json
texts/ja/             テキストの日本語訳 (<ファイル名から拡張子を除いたもの>.json)
scripts/fetch-rfc.mjs RFC テキストの取得・削除スクリプト
scripts/fetch-pdf.mjs PDF の取得・保存・削除スクリプト
scripts/issue-command.mjs  Issue のタイトル (と本文の添付ファイル) をコマンドとして実行 (Actions から使用)
scripts/lib/rfc-store.mjs  rfcs/ の保存・削除・index.json 更新
scripts/lib/pdf-store.mjs  pdfs/ の保存・削除・index.json 更新
scripts/translation.mjs    翻訳ファイルのひな形の作成・検査
scripts/lib/translation-store.mjs  rfcs/ja/・pdfs/ja/・texts/ja/ のひな形の作成・検査 (translation.mjs とテストから使用)
scripts/lib/translation-index.mjs  index.json に載せる日本語訳の題名の読み込み
scripts/pdf-extract.mjs    PDF の解析結果の確認、テスト用データの作成
scripts/build-assets.mjs  配信する静的ファイルを dist/ にコピー
test/                 パーサー・レンダラー・保存処理・PDF 解析・翻訳のテスト (test/fixtures/ にテスト用の RFC テキスト、fixtures/pdf/ に PDF とその生成スクリプト)
.github/workflows/    Workers・Pagesへのデプロイ、Workersの手動削除、手動作問、RFC・PDFの保存ワークフロー
```

## 解析の仕組み (概要)

1. フォームフィード (`\f`) や `[Page N]` を手がかりにページヘッダー・フッターを取り除き、ページをまたいだ段落を連結します。
2. 先頭のヘッダーブロック（`Request for Comments:` / `Category:` / 著者 / 日付）とタイトルをメタデータとして抜き出します。
3. 空行で区切られたブロックごとに、見出し・目次・図表キャプション・罫線テーブル・ASCII アート・参考文献・リスト・定義・コード・段落を判定します。
   コードかどうかは、インデントだけでなく `=` や `{` などの記号、行の長さ、列揃えといった内容の特徴で判定します（v3 形式ではコードも本文と同じインデントのため）。
   JSON・HTTP メッセージ・改行された JWT は形でコードと判定し、空行を挟んで続く同じ例（HTTP のヘッダーと本文など）は 1 つのコードブロックにまとめます。記号を含んでいても大半が英文のブロックは段落として扱います。
4. 定義リストやリストの項目の後に続く、より深いインデントの段落・箇条書き・コードは、その項目の説明として入れ子にします。
5. 段落は 1 行に連結してブラウザに折り返しを任せ、図表とコードは等幅のまま残します。

ヒューリスティックなので、珍しいレイアウトの RFC では段落とコードの判定を誤ることがあります。その場合は「原文ヘッダー」や本文末尾のリンクから rfc-editor.org の原文を参照してください。

## ライセンス

このリポジトリのコードは MIT ライセンスです。`rfcs/` と `test/fixtures/` 以下の RFC 本文は IETF Trust の著作物で、RFC の再配布条件に従って無改変で収録しています。`pdfs/` に保存した PDF の権利はそれぞれの著作者にあります。`rfcs/ja/`・`pdfs/ja/`・`texts/ja/` の翻訳ファイルは利用者が用意するもので、原文の著作権はそれぞれの権利者にあります（収録している RFC 7521・RFC 7522・RFC 7523・RFC 7591・RFC 7638・RFC 9101・RFC 9126・RFC 9449・RFC 10070、Internet-Draft の draft-carleton-workload-authz-grant-02 と NIST SP 800-207 の日本語訳は、上の「収録済みの日本語訳」のとおり、原文の利用条件の範囲で作成したものです）。OIDF の `private_key_jwt` 脆弱性に関する開示通知の日本語訳では、原典として OpenID Foundation の公開通知を参照しています。`test/fixtures/pdf/` の PDF はテスト用に作った架空の文書です。`vendor/pdfjs/` は Mozilla の PDF.js で、Apache License 2.0 です（`vendor/pdfjs/LICENSE`）。
