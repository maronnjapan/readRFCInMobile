# 仕様理解クイズ

Cloudflare Workers Paid・Hono・D1・Queuesで動く問題アプリ。API、PC・スマホ向け画面、作問ツール、問題データ、設定、テストをこのディレクトリで管理する。

7カテゴリ・4回答方式（選択式・並べ替え・記述式・コード実装）に対応し、すべて1問ずつ出題・保存する。疲れているときでも続けられる、短い選択式だけの「サクッと解くセット」も用意できる（[収録済みのセット](#サクッと解ける問題集)）。1セットの問題数に上限はない。実装問題はケース・制約・入出力例を提示し、PCではCodeMirror 6の補完・シンタックスハイライト付きエディタでコードを書く。JavaScript・TypeScriptの補完はWeb Worker内のTypeScript言語サービスで変数の型や標準API・Node.js APIを解析する。Pythonにも対応し、スマホ幅では同じ題材のコード読解・関数選択問題に切り替えて出題する。問題・選択肢のコードは構文強調し、スクロールして読める。[実装問題のサンプル](questions/spec/rfc-7591-implementation.json)と[形式・採点の説明](docs/quiz-service.md#実装問題)を参照する。

AIが作問するときの共通skillはリポジトリ直下の [skills/quiz-authoring/SKILL.md](../../skills/quiz-authoring/SKILL.md)。`.agents/skills/quiz-authoring`・`.claude/skills/quiz-authoring`の両方から同じファイルを参照する。

maronn-openid-connect から受け取った PR 情報は作問資料として保存する。資料から問題を作る方法は、ローカルの Claude Code・手作業・任意の AI API などから別途選ぶ。完成済みの問題 JSON があれば AI 作問なしで公開・回答でき、PR のコメントと Check に回答 URL を返せる。PR の変更ファイル数・問題数・対象リポジトリに独自の制限は設けない。初回の設定から PR 情報の送信・資料確認・問題作成・公開・画面確認まで順に進める場合は、[ステップごとの手順書](docs/pr-quiz-walkthrough.md)を参照する。[PR 連携](docs/pr-integration.md)と[問題ファイルだけで公開する手順](docs/question-files.md)には処理と形式の詳細をまとめている。接続設定の画面操作は [PR 連携の設定詳細](docs/pr-integration.md#接続設定の画面操作)、任意の AI 接続の準備は [AI 実行サーバーの説明](docs/ai-executor-preparation.md)に記載している。

## 収録している DPoP 問題集

[RFC 9449 DPoP の問題集（80 問）](docs/rfc-9449-dpop.md)は、保存済みの `rfcs/rfc9449.txt` を使った 4 セットです。選択式 68 問・並べ替え 4 問・記述式 8 問に、解説・採点基準・コミット固定の出典を付けています。自習用ページでは解答を折りたたんで表示します。

| セット | 問題データ |
| --- | --- |
| 1. 基本概念と proof の読み方 | [rfc-9449-01-foundations.json](questions/spec/rfc-9449-01-foundations.json) |
| 2. トークン発行と受信時の検証 | [rfc-9449-02-validation.json](questions/spec/rfc-9449-02-validation.json) |
| 3. nonce・認可コード・PAR | [rfc-9449-03-nonce-code.json](questions/spec/rfc-9449-03-nonce-code.json) |
| 4. 攻撃シナリオと実装レビュー | [rfc-9449-04-security.json](questions/spec/rfc-9449-04-security.json) |

仕様 ID は共通の `rfc-9449` です。mainに保存してデプロイすると、4ファイルが取り込み操作なしで `/quiz?spec=rfc-9449` に並び、ログインなしで回答できます。公開方法は[問題集の手順](docs/rfc-9449-dpop.md#問題アプリで使う場合)を参照してください。

[発展問題集（128 問）](docs/rfc-9449-dpop-advanced.md)は、要件の強さ・条件・主語の読み分けと、DPoP が土台にしている仕様を扱う 7 セットです。選択式 107 問・並べ替え 5 問・記述式 8 問・実装 8 問で、選択式の誤答は一か所だけ違うように作っています。RFC 9449 以外の出典は、`rfcs/` に保存した関連 RFC の本文（コミット `1ae11d196faad317d95d4d02e402621dcde76d49`）に固定しています。

| セット | 問題データ |
| --- | --- |
| 5. 精読 — 要件の強さ・条件・主語 | [rfc-9449-05-close-reading.json](questions/spec/rfc-9449-05-close-reading.json) |
| 6. JOSE の土台 — JWS・JWK・JWA・JWT | [rfc-9449-06-jose.json](questions/spec/rfc-9449-06-jose.json) |
| 7. 鍵の結び付け — JWK Thumbprint・cnf・introspection | [rfc-9449-07-key-binding.json](questions/spec/rfc-9449-07-key-binding.json) |
| 8. HTTP の細部 — メソッド・URI・認証ヘッダー | [rfc-9449-08-http.json](questions/spec/rfc-9449-08-http.json) |
| 9. 相互運用 — メタデータ・登録・PAR・PKCE | [rfc-9449-09-metadata-par.json](questions/spec/rfc-9449-09-metadata-par.json) |
| 10. 方式比較と脅威モデル — mTLS・Bearer・セキュリティ BCP | [rfc-9449-10-design-threats.json](questions/spec/rfc-9449-10-design-threats.json) |
| 11. 実装 — DPoP の処理を自分で書く | [rfc-9449-11-implementation.json](questions/spec/rfc-9449-11-implementation.json) |

7 ファイルの `status` は `published` です。main に反映してデプロイすると、基本の 4 セットと合わせて全 11 セット・208 問が取り込み操作なしで `/quiz?spec=rfc-9449` に並び、ログインなしで回答できます。実装問題は PC ではコード実装、スマホではコード読解で回答します。

## 収録している NIST SP 800-207 問題集

[NIST SP 800-207 ゼロトラストアーキテクチャの問題集（306 問）](docs/nist-sp-800-207.md)は、保存済みの `pdfs/NIST.SP.800-207.pdf` を前付けから付録 B まで問う 16 セットです。選択式 257 問・並べ替え 11 問・記述式 32 問・実装 6 問に、解説・採点基準・コミット固定の出典を付けています。節ごとの 14 セットで本文のすべての段落を扱い、残りの 2 セットで節をまたぐ総合演習と、信頼アルゴリズムなどのアクセス判断の実装（スマホではコード読解）を扱います。

| セット | 本書の範囲 | 問題データ |
| --- | --- | --- |
| 1. 背景・歴史・文書の位置付け | 前付け・概要・§1 | [nist-sp-800-207-01-background.json](questions/spec/nist-sp-800-207-01-background.json) |
| 2. 定義・PDP/PEP・ネットワークの前提 | §2・§2.2 | [nist-sp-800-207-02-definitions.json](questions/spec/nist-sp-800-207-02-definitions.json) |
| 3. ゼロトラストの 7 つの基本原則 | §2.1 | [nist-sp-800-207-03-tenets.json](questions/spec/nist-sp-800-207-03-tenets.json) |
| 4. 論理コンポーネントとデータソース | §3 | [nist-sp-800-207-04-components.json](questions/spec/nist-sp-800-207-04-components.json) |
| 5. ZTA の 3 つの方式 | §3.1・§3.2 冒頭 | [nist-sp-800-207-05-approaches.json](questions/spec/nist-sp-800-207-05-approaches.json) |
| 6. 4 つの展開モデル | §3.2.1〜§3.2.4 | [nist-sp-800-207-06-deployment-models.json](questions/spec/nist-sp-800-207-06-deployment-models.json) |
| 7. 信頼アルゴリズム | §3.3 | [nist-sp-800-207-07-trust-algorithm.json](questions/spec/nist-sp-800-207-07-trust-algorithm.json) |
| 8. コントロールプレーン・データプレーンとネットワーク要件 | §3.4 | [nist-sp-800-207-08-network.json](questions/spec/nist-sp-800-207-08-network.json) |
| 9. 展開シナリオとユースケース | §4 | [nist-sp-800-207-09-use-cases.json](questions/spec/nist-sp-800-207-09-use-cases.json) |
| 10. ZTA に関連する脅威 | §5 | [nist-sp-800-207-10-threats.json](questions/spec/nist-sp-800-207-10-threats.json) |
| 11. 既存の連邦ガイダンスとの関係 | §6 | [nist-sp-800-207-11-federal-guidance.json](questions/spec/nist-sp-800-207-11-federal-guidance.json) |
| 12. 移行の前提とアクター・資産の把握 | §7〜§7.3.2 | [nist-sp-800-207-12-migration-readiness.json](questions/spec/nist-sp-800-207-12-migration-readiness.json) |
| 13. プロセスの選定から展開・拡大まで | §7.3.3〜§7.3.7 | [nist-sp-800-207-13-migration-steps.json](questions/spec/nist-sp-800-207-13-migration-steps.json) |
| 14. 略語と現状のギャップ | 付録 A・付録 B | [nist-sp-800-207-14-gaps.json](questions/spec/nist-sp-800-207-14-gaps.json) |
| 15. 総合演習 — 設計・誤り発見・比較 | 全体 | [nist-sp-800-207-15-integrated.json](questions/spec/nist-sp-800-207-15-integrated.json) |
| 16. 実装 — アクセス判断を自分で書く | §3・§3.3 ほか | [nist-sp-800-207-16-implementation.json](questions/spec/nist-sp-800-207-16-implementation.json) |

PDF は行で引用できないため、出典には `node scripts/pdf-extract.mjs --text pdfs/NIST.SP.800-207.pdf` で取り出したテキスト [specs/nist-sp-800-207.txt](specs/nist-sp-800-207.txt)（1 行が 1 つの段落・箇条書き・見出し）の行範囲を使います。仕様 ID は、リーダーがこの PDF の「問題を解く」で渡す `pdf-0290d6ece2487428`（PDF の SHA-256 の先頭 16 文字）です。16 ファイルの `status` は `published` で、main に反映してデプロイすると、取り込み操作なしで `/quiz?spec=pdf-0290d6ece2487428` に並び、ログインなしで回答できます。

## 収録している RFC 10070 問題集

RFC 10070（JWT クライアント認証とアサーションによる認可グラントの更新）の問題集（63 問）は、保存済みの `rfcs/rfc10070.txt` を使った 3 セットです。選択式 55 問・並べ替え 3 問・記述式 4 問・実装 1 問に、解説・採点基準・コミット固定の出典を付けています。この RFC がどんな文書か、元になった仕様が何を定めていたか、aud（オーディエンス）の曖昧さからどんな攻撃が成り立つか、なぜ認可サーバーの発行者識別子だけを唯一の値にしたのか、移行で何に気を付けるかを、順に扱います。最後の記述式では、修正が必要だった理由を自分の言葉で説明します。問題文と解説の訳語は、収録済みの RFC 10070 の日本語訳（`rfcs/ja/rfc10070.json`）に合わせています。

| セット | 出典の範囲 | 問題データ |
| --- | --- | --- |
| 1. 土台 — アサーション・aud・発行者識別子と更新前のルール | RFC 7521・7523・7519・8414・9126、OpenID Connect Core 1.0 §9 | [rfc-10070-01-foundations.json](questions/spec/rfc-10070-01-foundations.json) |
| 2. 脆弱性 — aud の曖昧さで何が起きるか、なぜ発行者識別子なのか | RFC 10070 §1・§7、RFC 8414 §3.3 ほか | [rfc-10070-02-vulnerability.json](questions/spec/rfc-10070-02-vulnerability.json) |
| 3. 更新内容 — 4 つの RFC の変更・型付け・移行 | RFC 10070 §2〜§8 | [rfc-10070-03-updates.json](questions/spec/rfc-10070-03-updates.json) |

出典は、`rfcs/` に保存した RFC 10070 と関連 RFC の本文、および `specs/oidc-core-1_0-errata1.xml`（コミット `1f1df2da5f1a92bd7f185ca84bb50c556a5ad7ff`）に固定しています。攻撃の具体的な流れを扱う問題（主にセット 2）は、RFC 10070 が §1 と §7 で攻撃の説明として参照している、OpenID Foundation の開示文書 [private_key_jwt.Disclosure] の内容に沿っています。この文書はリポジトリに保存していないので、正解はシナリオと保存済みの RFC の本文から導けるようにし、開示文書に基づく説明には、その旨を解説に明記しています。出典には、RFC 10070 の該当箇所（§1 と、§9.2 の書誌情報）を付けています。

仕様 ID は `rfc-10070` です。3 ファイルの `status` は `published` で、main に反映してデプロイすると、取り込み操作なしで `/quiz?spec=rfc-10070` に並び、ログインなしで回答できます。リーダーで RFC 10070 を開いて「問題を解く」を押しても、同じ一覧が開きます。実装問題は、PC ではコード実装、スマホではコード読解で回答します。

## サクッと解ける問題集

疲れているときや集中できないときでも学習を途切れさせないための、短い選択式だけのセット（`effort: "quick"`）です。読んで考える上記の問題集の代わりではなく、同じ仕様に並べて収録しています。1 問で確かめる事実は 1 つだけで、「正しい」「誤り」の 2 択か 3 択を選ぶとすぐに採点します。記述式・並べ替え・シナリオの読解はありません。1 セット 20 問前後（各 1 点）です。問題は短い一方、解説は詳しめに書いてあります（正解の根拠、そう定められている理由、ほかの選択肢が何を指すか）。専門用語の説明は解説に挟まず、下の[用語集](#用語集)に置いています。固定版の出典も付いています。

| 仕様 | セット | 問題データ |
| --- | --- | --- |
| RFC 9449 DPoP | 1. 基本と用語 | [rfc-9449-quick-01-basics.json](questions/spec/rfc-9449-quick-01-basics.json) |
| | 2. DPoP proof の中身 | [rfc-9449-quick-02-proof.json](questions/spec/rfc-9449-quick-02-proof.json) |
| | 3. トークンの発行と利用 | [rfc-9449-quick-03-tokens.json](questions/spec/rfc-9449-quick-03-tokens.json) |
| | 4. nonce・認可コード・セキュリティ | [rfc-9449-quick-04-nonce-security.json](questions/spec/rfc-9449-quick-04-nonce-security.json) |
| NIST SP 800-207 | 1. 基本と用語 | [nist-sp-800-207-quick-01-basics.json](questions/spec/nist-sp-800-207-quick-01-basics.json) |
| | 2. 7 つの基本原則と前提 | [nist-sp-800-207-quick-02-tenets.json](questions/spec/nist-sp-800-207-quick-02-tenets.json) |
| | 3. コンポーネント・方式・展開モデル | [nist-sp-800-207-quick-03-components.json](questions/spec/nist-sp-800-207-quick-03-components.json) |
| | 4. 信頼アルゴリズム・脅威・移行 | [nist-sp-800-207-quick-04-trust-threats-migration.json](questions/spec/nist-sp-800-207-quick-04-trust-threats-migration.json) |
| RFC 10070 | 1. この RFC は何か・土台の用語 | [rfc-10070-quick-01-basics.json](questions/spec/rfc-10070-quick-01-basics.json) |
| | 2. 何が問題で、どう直したか | [rfc-10070-quick-02-vulnerability-fix.json](questions/spec/rfc-10070-quick-02-vulnerability-fix.json) |
| | 3. 各 RFC の更新・型付け・移行 | [rfc-10070-quick-03-updates.json](questions/spec/rfc-10070-quick-03-updates.json) |

11 ファイル（計 219 問）の `status` は `published` です。main に反映してデプロイすると、`/quiz?spec=rfc-9449`・`/quiz?spec=pdf-0290d6ece2487428`・`/quiz?spec=rfc-10070` の一覧の先頭に「サクッと」のラベル付きで並び、ログインなしで回答できます。形式の制約は[運用手順](docs/quiz-service.md#サクッと解くセット)、作り方の決まりは[作問 skill](../../skills/quiz-authoring/SKILL.md)にまとめています。

## 用語集

解説に出てくる専門用語を、専門用語を知らない人に向けて説明した、仕様ごとのファイルです。解説の文中に言い換えを挟むと読みにくくなるため、用語の説明はここにまとめています。同じ仕様の問題セットは、通常のセットも「サクッと」セットも、同じ用語集を使います。

| 仕様 | 用語集 | 語数 |
| --- | --- | --- |
| RFC 9449 DPoP | [rfc-9449.json](glossaries/rfc-9449.json) | 109 |
| NIST SP 800-207 | [pdf-0290d6ece2487428.json](glossaries/pdf-0290d6ece2487428.json) | 87 |
| RFC 10070 | [rfc-10070.json](glossaries/rfc-10070.json) | 99 |

- 問題に回答すると、解説の下に「用語集（N語）」が現れ、その問題の解説・問題文・選択肢に出てくる語の説明だけを並べます。解説の中の語（点線の下線）を選ぶと、その語の説明が開きます。
- 問題一覧の「用語集を見る」（`/quiz?glossary=<仕様ID>`）で、その仕様の用語をまとめて読めます。

形式と書き方は [共通skill](../../skills/quiz-authoring/SKILL.md#用語集)と [出題サービスの運用手順](docs/quiz-service.md#用語集)に定義しています。

## コードの入口

まず `worker/app.js` を読むと、画面・APIと認証の適用範囲が分かる。`worker/index.js` はWorkersのfetch・queue・scheduledの接続だけを担当する。

| 配置 | 役割 |
| --- | --- |
| `worker/app.js` | 画面・APIのHonoルート登録、レスポンスとエラー処理 |
| `worker/middleware.js` | Access認証、作問権限、同一オリジン確認、ID検証 |
| `worker/routes/pages.jsx` | Honoの画面ルートとフォーム操作。出題・結果のHTMLを返す |
| `worker/routes/` | 問題セット、回答、作問依頼、AI結果のJSON API |
| `worker/services/` | 問題公開、即時採点、記述式・実装採点依頼、AI結果保存 |
| `worker/jobs/` | QueueによるAI依頼とCronによる未完了ジョブの回復 |
| `worker/store.js`, `worker/question-files.js` | GitHubの問題ファイル・固定版メタデータとD1の回答取得 |
| `worker/contracts.js` | 問題・回答・採点結果の検証 |
| `worker/prompts.js` | システム指示、資料、回答、採点基準、出力形式を含むプロンプト全文の構築 |
| `worker/ai-executor*.js` | 共通AI APIへの接続と差し替え可能な認証 |
| `web/document.jsx`, `web/pages.jsx` | Hono JSXで描画するレイアウト・問題一覧・出題・結果画面 |
| `web/components/` | Hono JSXの問題表示・出典・並べ替えコンポーネント |
| `web/client.jsx` | Hono JSX DOMによる並べ替え操作と、フォーム送信・採点状況の更新 |
| `web/code-editor.js` | 遅延読込するCodeMirrorエディタ、コードの構文強調、タブ内の下書き保存 |
| `shared/` | サーバー・画面・作問ツールで共有する定義。`shared/glossary.js` は文中から用語集の語を見つける |
| `tools/authoring/` | 固定版の仕様・公開コードからの手動作問と公開 |
| `questions/` | GitHubで管理する正解・採点基準・出典付きの問題ファイル（出題の正本） |
| `glossaries/` | 仕様ごとの用語集。解説に出てくる専門用語を、専門用語を知らない人に向けて説明する |
| `specs/`, `mappings/`, `code-sources.yaml` | 対象仕様とコード参照の設定 |
| `migrations/` | D1マイグレーション |
| `scripts/deploy.mjs`, `scripts/destroy.mjs` | D1・Queues・Workerの一括デプロイ／作成リソースの削除 |
| `scripts/deployment.mjs`, `scripts/cloudflare.mjs` | Cloudflare API、所有情報の保存、Wrangler実行 |
| `test/`, `test-support/` | 単体テスト、Workers・D1・Queuesの統合テスト |
| `wrangler.jsonc`, `.dev.vars.example` | Workersの設定とローカル設定の例 |

画面もAPIもHonoのルートで処理する。画面はHono JSXでサーバー描画し、静的HTMLシェルを配信しない。画面のフォーム操作とJSON APIは同じサービスを使う。並べ替えはHono JSX DOMで操作し、JavaScriptなしでも通常のフォームと選択欄で回答できる。サービスはHonoのContextに依存しない。AI結果の受信ルートはジョブ専用トークンで認証し、利用者向けのAccess認証と分ける。

## 開発コマンド

リポジトリのルートで一度 `npm ci` を実行する。依存はnpm workspacesとルートのlockfileで管理する。その後はこのディレクトリで作業できる。

```sh
cd apps/quiz
npm test
npm run check:workers
cp .dev.vars.example .dev.vars   # 接続先と認証情報を設定する
npm run db:migrate:local
npm run dev
```

`npm run build` は `apps/quiz/dist/` を作成する。本文へ戻れるようにリーダーの公開ファイルも含める。公開済みの問題JSONは固定コミット情報とともに非公開のWorkerバンドルへ含め、DBへの問題本文の取り込みなしで出題する。別ブランチの固定版を公開するAPIも、DBへは版の参照と一覧用メタデータだけを登録する。正解・採点基準・出典本文はGitHubのファイルから読む。

画面のJavaScriptは `hono/jsx/dom` でバンドルし、HTMLはHonoがリクエストごとに描画する。全リクエストをHonoに通し、CSS・JavaScript・本文の取得はAssets bindingへ委譲する。Workerのソース、問題、採点基準、設定、テストは静的配信しない。RFC/PDF本文はリポジトリ共通の `rfcs/`・`pdfs/` を参照する。

問題のRFC出典リンクは、サイト内のリーダーで該当する段落・見出し・用語を開く（`/?rfc=番号#L開始行-L終了行`）。日本語表示でも原文と同じ箇所へ移動する。コード・PR差分の出典はGitHubの固定版を開く。

通常の出題・即時採点・記述式回答の保存にはAccess認証は不要。回答は匿名Cookieで所有者を確認してD1へ保存する。記述式・実装は1問ごとの保存後と結果画面で、回答例・解説・配点付き採点基準を折りたたみ表示から確認できる。実装では参考実装も表示し、確認にログインやAI採点は不要。記述式のAI採点を依頼するときだけ、専用ログイン画面で認証・認可し、匿名回答を引き継ぐ。作問・固定版の登録は管理操作として認証と作問権限を維持する。

作問CLIの `--path` は、実行ディレクトリによらずリポジトリのルートからのパスを指定する。

```sh
npm run author -- generate --spec rfc-7591
npm run author -- check --path apps/quiz/questions/spec/rfc-7591.json
npm run author -- publish --commit <40文字のSHA> --path apps/quiz/questions/spec/rfc-7591.json
```

本番への公開と削除は[デプロイとデストロイ](docs/deployment.md)、Access・作問・APIの一覧は[運用手順](docs/quiz-service.md)、外部AI APIとの接続と認証差し替えは[非同期AI実行契約](docs/ai-executor-contract.md)を参照する。


## プロンプトの責務

問題アプリがプロンプト全文を組み立て、ジョブ作成時に保存する。共通AI APIは完成済みの `system` と `messages` をそのままClaudeへ渡す。作問・採点のドメイン知識やテンプレートは共通APIへ持たせない。AIの返した文章のJSON解析と内容の検証も問題アプリが担当する。
