# 仕様理解クイズ：配置と運用

## 実装範囲と配置

問題アプリは `apps/quiz/` に集約し、画面・フォーム操作・APIをHonoで構成する。画面HTMLはHono JSXでサーバー描画し、並べ替えはHono JSX DOMで操作する。配置と処理の入口は [アプリのREADME](../README.md) を参照する。この文書のファイルパスとコマンドは、特記しない限り `apps/quiz/` を起点とする。`--path` と出典のファイルパスはリポジトリのルートから指定する。既存の RFC/PDF は共通資料としてルートに置き、`specs/index.json` で ID・状態・版を定義する。チャットや Claude キーは含めない。

| 保存先 | 内容 |
| --- | --- |
| `specs/index.json` | 仕様 ID、題名、提案中／採用済み／草案／廃止済み、本文パス |
| `code-sources.yaml` | 公開コードのリポジトリ、標準ブランチ、仕様 ID、許可パス |
| `mappings/` | 関連仕様・参照先と検索語。例示設定は対象製品に合わせて変更する |
| `questions/spec/` | main で管理する仕様そのものの問題 |
| `questions/pr/` | 専用ブランチに保存する PR 固有の問題 |
| `glossaries/` | 仕様ごとの用語集（`<仕様 ID>.json`）。解説に出てくる専門用語の説明 |
| `.authoring-work/` | 固定コミットで取得したコード。Git 管理・静的配信の対象外 |
| D1 | 問題の固定版への参照と一覧用メタデータ、利用者ごとの回答、即時採点の点数、非同期採点ジョブ、採点理由・出典・実行設定の履歴 |

問題本文・正解・採点基準・出典本文の正本はGitHubのJSONファイルとする。`npm run build` は公開済みのJSONとそのファイルの固定コミットを `.wrangler/question-catalog.json` にまとめ、Worker内へバンドルする。mainへ追加してデプロイすれば、DBへの取り込みなしで問題一覧に表示される。別ブランチや過去の版の公開APIは固定コミットへの参照だけをDBへ登録し、問題本文をGitHubから取得する。D1の `question_sets` は既存の参照・PR連携用のスキーマを維持するが、本文・正解・採点基準の保存には使用しない。

PDF の文書を出題対象にするときは、リポジトリのルートで `node scripts/pdf-extract.mjs --text pdfs/<ファイル>.pdf` を実行し、出力を `specs/<名前>.txt` に保存して `specs/index.json` に登録する。PDF は行で引用できないため、出典にはこのテキスト（1 行が 1 つの段落・箇条書き・見出し）の行範囲を使う。仕様 ID は `pdf-<PDF の SHA-256 の先頭 16 文字>` にする。リーダーの「問題を解く」がこの ID で問題一覧を開く。例: NIST SP 800-207 は `specs/nist-sp-800-207.txt`、仕様 ID `pdf-0290d6ece2487428`。

問題ファイルでは `questions` と `solutions` を分離する。静的配信の `dist/` には問題ファイルや採点基準をコピーせず、出題 API も各問題への回答前にその正解・採点基準・出典本文を返さない。公開問題リポジトリ自体には解答があるため、練習用の設計である。

記述式・実装は各問題の回答を保存した時点で、その問題の回答例・解説・配点付き採点基準を確認できる。実装では構文強調付きの参考実装も表示する。保存直後の画面と全問回答後の結果画面から「回答例・採点基準を確認」を開く。ログイン・AI採点依頼は不要で、確認だけではAIジョブを作らない。回答APIの`solutions`にも保存済みの記述式・実装だけを含め、未回答の問題やコード読解用の正解は含めない。保存済みの回答は変更できない。

## 問題のカテゴリと回答方式

カテゴリ（何を確かめるか）と回答方式（どう答えるか）を分ける。

| category | 目的・例 | 基本の回答方式 |
| --- | --- | --- |
| `vocabulary` | 用語を平易な説明に置き換える。例: redirect_uri → 認可コードなどを渡すリダイレクト先のURL。対訳・翻訳問題にはしない | 選択式 |
| `knowledge` | 要件・概念・条件を確認する | 選択式 |
| `flow` | 手順・処理フローを組み立てる | 並べ替え |
| `design` | ユースケースの制約を満たす設計と理由を答える | 記述式、または設計案の選択式 |
| `debugging` | 不具合・仕様違反を見つけ、原因や修正を特定する | 選択式 |
| `comparison` | 似た概念・方式を比較し、使い分ける | 選択式 |
| `implementation` | 具体的なケース・制約・入出力例を満たす関数を実装する | PCではコード実装、スマホではコード読解・選択式 |

解説（`solutions[id].explanation`）は詳しめに、専門用語を知らない人が読んでも分かるように書く。正解となる事実と節番号に加えて、そう定められている理由や目的、誤答が誤りである理由を、出典に書いてある範囲で3〜6文・200〜450文字を目安に説明する。専門用語・略語・仕様の識別子の説明は、解説の文中に括弧で挟まず、仕様ごとの[用語集](#用語集)に書く。書き方は [共通skill](../../../skills/quiz-authoring/SKILL.md#解説の書き方)に定義している。

`questions[].type` は `choice` / `ordering` / `written` / `implementation`。旧ファイルで `category` がない場合は `knowledge` として扱う。`vocabulary` には `term`、`design`・`debugging`・`implementation` には具体的な `scenario` が必要。記述式・実装には任意の `answerHint` を付けられる。設計の採点基準では文章量を評価せず、短い箇条書きや制約を満たす代替案も評価する。

並べ替えは `items: [{ "id": "send", "text": "登録要求を送る" }, ...]` に2〜8個の異なる項目を持ち、`solutions[id].answer` に全項目IDの正しい順序を保存する。同じ制約を満たす複数の順序がある場合は、追加の完全な順序を `acceptedOrders` に列挙できる。いずれかに一致すれば満点、それ以外は0点。正解・許容順序は採点前の出題データに含めない。

### サクッと解くセット

疲れているときや集中できないときでも学習を続けられるよう、認知負荷の低いセットを通常のセットとは別に用意できる。問題セットの最上位に `"effort": "quick"` を指定する（省略時は `standard`）。`validateSet` は次の形式を検査し、満たさないファイルを公開しない。

| 項目 | 制約 |
| --- | --- |
| 回答方式 | すべて `choice`（即時採点）。記述式・並べ替え・実装は含めない |
| カテゴリ | `vocabulary` / `knowledge` / `comparison`。`scenario` は付けない |
| 選択肢 | 2〜4個、各50文字以内 |
| 問題文 | 100文字以内 |
| 解説 | 120〜600文字。問題は短くするが、解説は詳しめに、専門用語を知らない人にも分かる言葉で書く。用語の説明は用語集に置く |

1問で確かめる事実を1つに絞る、肯定形で尋ねる、といった内容の決まりは [共通skill](../../../skills/quiz-authoring/SKILL.md#サクッと解くセットeffort-quick)に定義している。問題一覧では「サクッと」のラベルを付けて通常のセットより先に並べ、開始画面では短い説明だけを表示する。出典の固定と解説は通常のセットと同じで、AI採点は使わない。

### 用語集

解説は専門用語を知らない人に向けて書くが、用語の説明を文中に挟むと 1 文が長くなり、かえって読みにくい。そこで、用語の説明は仕様ごとの用語集 `glossaries/<仕様 ID>.json` に分けて書き、画面で解説と並べて表示する。

```json
{
  "format": "quiz-glossary",
  "version": 1,
  "spec": "rfc-9449",
  "terms": [
    { "term": "認可サーバー", "aliases": ["AS"], "description": "利用者のログインと同意を受け付けて、トークンを発行するサーバーです。どのアプリに、どこまでの操作を許すかを決める役目を持ちます。" }
  ]
}
```

| 項目 | 制約 |
| --- | --- |
| ファイル名 | `<spec の値>.json`。問題セットの `spec.id` と同じ値にする |
| `terms` | 1〜500語 |
| `term` | 1〜100文字。解説で使う表記と同じにする |
| `aliases` | 任意。8個まで。略語や別の書き方。ほかの語と重複できない |
| `description` | 40〜600文字 |

`validateGlossary`（`worker/contracts.js`）が検査し、`npm run build` が `.wrangler/glossary-catalog.json` にまとめて Worker 内へバンドルする。問題と同じく、main へ追加してデプロイすれば表示される。

- 回答後の解説（即時採点の結果、記述式・実装の回答例）の下に「用語集（N語）」を置き、その問題の解説・問題文・選択肢に出てくる語だけを並べる。回答前には表示しない。
- 解説の中の語は、用語集のその語へのリンクにする（点線の下線）。選ぶと用語集を開いて、その語へ移動する。
- `/quiz?glossary=<仕様 ID>` で、その仕様の用語をまとめて表示する。仕様で絞り込んだ問題一覧（`/quiz?spec=<仕様 ID>`）からリンクする。

語は表記が完全に一致するところだけを拾う（`shared/glossary.js`）。長い語を優先し、英数字だけの語は、直前が英数字・`_`・`-` のところと、直後が英数字・`_` のところでは拾わない（`nonce` は `DPoP-Nonce` の中では拾わない）。「」で引用した英文の中でも拾わない。説明の書き方は [共通skill](../../../skills/quiz-authoring/SKILL.md#用語集)に定義している。

画面はスマホを主な利用環境とし、1列表示、44px以上のタッチ領域、16px以上の入力文字を使う。並べ替えは候補をタップして順に追加し、上下ボタン・「外す」で修正できる。ドラッグ操作は不要で、キーボードでも操作可能。途中の並べ替えは同じタブの下書きへ保存し、採点済み回答はサーバーから復元する。長い用語も画面幅で折り返す。

### 実装問題

`category`・`type`はともに`implementation`とし、`scenario`にケースと制約を、`prompt`に実装する関数やエラー処理を指定する。`implementation`には次を持たせる。

| 項目 | 内容 |
| --- | --- |
| `language` | `javascript` / `typescript` / `python` |
| `starterCode` | 関数のひな形（1〜12000文字） |
| `cases` | 1〜8件の`{name,input,expected}`。名前は重複させず、入出力を文字列で具体的に示す |
| `mobile` | `{prompt,code,options}`。同じケースを題材に、コードを読んで関数や処理を2〜8個の選択肢から選ぶ |

`solutions[id]`には`explanation`、配点の合計が問題の配点に一致する`rubric`、`referenceCode`（参考実装）、`mobileAnswer`（0始まり）、`mobileExplanation`を保存する。これらは未回答の出題データや静的アセットに含めない。全項目を含む例は [RFC 7591の実装問題](../questions/spec/rfc-7591-implementation.json)を参照する。

PCではCodeMirror 6を遅延読込し、構文強調・字下げ・括弧補完を提供する。JavaScript・TypeScriptの補完は、別のWeb Worker内のTypeScript言語サービスでローカル変数・型・文字列や配列のメソッド・ブラウザとNode.jsのAPIを解析し、選択した候補のシグネチャも表示する。必要な型定義も同じ配信元に含め、解析のために回答コードを外部へ送信しない。Ctrl+Spaceで補完、Tabで字下げ、Escの後にTabでエディタから移動できる。下書きはタブ内のsessionStorageに保存し、送信成功時に削除する。JavaScriptなし、またはエディタを読み込めない場合はPCの通常入力欄で回答できる。提出コードは16000文字まで、全回答のJSONは40000文字まで。問題・保存済みのコードとコード選択肢は構文強調し、インデントを保ったまま横・縦にスクロールして読める。

幅767px以下では「コード読解・選択式で始める」を表示し、コード入力を求めず1問ずつ即時採点する。開始時に`implementationMode`（`code` / `reading`、APIの既定値は`code`）をD1に保存する。再開時も同じ形式を使い、PC形式の回答をスマホで開いた場合は、読解形式の新しい回答を始める導線を表示する。`0005_implementation_mode.sql`で既存回答は`code`として引き継ぐ。

PCの実装も記述式も1問ずつ保存し、全問の回答が揃った後、独立した採点依頼で既存の共通AI APIに渡す。AIはケース・制約・採点基準・出典に照らしてコードを静的に評価し、参考実装と異なる有効なコードも認める。コードを実行するテスト環境は含まないため、実行成功やテスト合格を保証する採点ではない。コードの保存は匿名でも利用でき、AI採点にはログインが必要。

AI向けの作問手順はルートの [共通skill](../../../skills/quiz-authoring/SKILL.md)にまとめている。`.agents/skills/quiz-authoring`と`.claude/skills/quiz-authoring`は同じ実体へのシンボリックリンクなので、問題形式を変更したときは実体だけを更新する。

## Cloudflare Workers Paid の初期設定

Node.js 22 以降を使用する。リポジトリのSecret `CLOUDFLARE_API_TOKEN` を登録すると、`main` の更新時にD1・Queues・Workerをデプロイする。手元で実行する場合も、トークンを環境変数へ設定して以下を実行する。リソースの手動作成や `database_id` の書き換えは不要。

```sh
npm ci             # リポジトリのルートで実行
npm run deploy:workers
```

[デプロイとデストロイ](deployment.md)にトークン権限、CIのVariables・Secrets、削除、途中失敗からの復旧手順をまとめている。D1の実ID入り設定は `.wrangler/quiz-deploy/` へ生成する。以下のWorker設定はCIのVariablesまたはCloudflareの管理画面で設定でき、再デプロイ時も維持する。既定値を変更する場合は `wrangler.jsonc` を編集する。

- `APP_ORIGIN`: 公開する出題サービスの HTTPS オリジン
- `AI_EXECUTOR_URL`: 共通 AI API の HTTPS エンドポイント（例: `https://ai-api.example.com/v1/requests`）
- `AI_EXECUTOR_TRANSPORT=https`, `AI_EXECUTOR_AUTH=api-key`: 現在の共通 AI API 呼び出し方式
- `QUESTION_REPOSITORY`: 問題を読む公開リポジトリ
- `QUESTION_DEFAULT_BRANCH`: 定番問題を管理する標準ブランチ（既定 `main`）。仕様問題の公開時は、そのコミットが標準ブランチの履歴に含まれることを確認する
- `ACCESS_ISSUER`, `ACCESS_AUD`: Cloudflare Access アプリの issuer と Application Audience
- `AUTHOR_SUBJECTS` または `AUTHOR_EMAILS`: 作問・公開を許可する Access の subject／メールアドレス。Access Service Token は JWT の `sub` が空なので、署名検証した `common_name` に `service:` を付けた値（例: `service:abc123.access`）を `AUTHOR_SUBJECTS` に含める
- 共通 AI API の接続先は [非同期 AI 実行契約](ai-executor-contract.md) に対応させる
- `AUTHORING_PROFILE`, `GRADING_PROFILE`: 共通 API 側で承認された Claude の実行設定

通常の問題一覧・回答画面・即時採点・記述式回答の保存にはAccess認証を要求しない。Access未設定でも利用できる。Cloudflare Accessの保護対象は以下に絞り、許可利用者のAllowポリシーと作問用Service TokenのService Authポリシーを設定する。

- `/quiz/ai-grading`: 記述式AI採点のためのログイン画面
- `/quiz/attempts/*/grading-requests`、`/api/attempts/*/grading-requests`: AI採点依頼
- `/api/authoring/requests`、`/api/authoring/requests/*`、`/api/question-sets/import`: 作問・固定版登録の管理操作

**以前の設定で `/quiz`・`/quiz/*`・`/api/*` 全体を保護している場合は、そのAccessアプリの対象パスを変更する。WorkerのデプロイはAccess設定を変更しない。** `/api/ai/results` はAccessで保護せず、Worker内のジョブ専用トークン認証を使う。保護する操作ではAccess JWTの署名・issuer・audience・有効期限・subjectをWorker自身でも検証し、作問・登録には追加で作問権限を確認する。未設定時・未認証時に匿名の有料実行へフォールバックしない。

`AI_EXECUTOR_API_KEY` はCIのSecretまたはCloudflareのWorker Secretへ登録する。`AI_CALLBACK_SECRET` は初回デプロイでランダムな64桁のhex値を生成し、Worker Secretへ保存する。既存の値は更新しない。自分で指定する場合は32文字以上のSecretを設定する。

`npm run deploy:workers` は既存環境の更新時もWorkerの公開前にリモートDBマイグレーションを実行する。`0002_choice_answers.sql` は1問ごとの選択式回答を保存し、`0003_instant_answers.sql` は選択式・並べ替えに共通のJSON回答テーブルを追加して旧回答を引き継ぐ。更新中に旧 Worker が保存した回答も、次の読み込み時に引き継ぐ。`0006_written_answer_progress.sql` は記述式・実装の途中保存用カラムを追加する。最後の1問の保存と全体の完了状態は同じ更新で確定する。

`0004_anonymous_file_quizzes.sql` は匿名回答の所有者情報を追加する。既存データは削除しない。新しいWorkerは旧問題キャッシュを参照せず、過去の問題本文も固定コミットのGitHubファイルから読む。新規登録では問題本文・正解・採点基準をDBへ保存しない。

`AI_EXECUTOR_API_KEY` は共通 AI API へのサーバー間認証にだけ使用し、`Authorization: Bearer` で送る。Claude キーは **共通 AI API 側だけ**に登録する。共通 API はキーごとに許可操作・利用上限を管理し、推論完了を待たず依頼を永続化して `202` を返し、完了時に別リクエストで結果を返す。

認証アダプタは `fetch(request, send) -> Promise<Response>` の契約で差し替える。OAuth + DPoP の実装は利用側が用意し、`worker/ai-executor-auth.js` へ接続する。詳細は [差し替え契約](ai-executor-contract.md#認証アダプタの差し替え) を参照する。

Service binding を使用する場合は、標準の HTTPS 設定から明示的に変更する。

```json
{
  "services": [{ "binding": "AI_EXECUTOR", "service": "ai-execution-api" }],
  "vars": { "AI_EXECUTOR_TRANSPORT": "service-binding", "AI_EXECUTOR_AUTH": "service-binding" }
}
```

上記は `wrangler.jsonc` へ追加・統合する設定差分。共通 API を非公開 Worker とし、binding で許可した実行元だけを受け付ける。API キー未設定や認証方式の誤記を理由にこの方式へ自動変更することはない。

ローカル開発は `npm run db:migrate:local` と `npm run dev` を使う。通常回答はAccess設定なしで確認できる。AI採点・作問は `.dev.vars.example` を `.dev.vars` にコピーして設定し、対応するAccess・共通AI APIの開発環境に接続する。依存サービスを使用せず確認する場合は、統合テストのモックを使う。有料AI操作の認証を省略する本番コード用スイッチは設けていない。

## 資料の準備と、別途の作問

完成済みの問題 JSON があれば、AI 作問 API を使わず公開・回答できる。[問題ファイルだけで公開する手順](question-files.md)と[PR 連携](pr-integration.md)を参照する。

`prepare` は取得した全文資料を `apps/quiz/materials/` へ保存し、AI や出題 API を呼ばない。ローカルの Claude Code・手作業・外部の AI API などで、その資料から問題を別途作る。次の `generate` は、既存の共通 AI API で候補を作る場合だけ明示的に実行する任意の操作。

仕様だけの場合、コードの取得は不要。

```sh
node tools/authoring/quiz.mjs generate --spec rfc-7523
# 既定は7問・全7カテゴリ。カテゴリを絞る場合:
node tools/authoring/quiz.mjs generate --spec rfc-7591 --count 3 --categories vocabulary,knowledge,flow
node tools/authoring/quiz.mjs generate --spec rfc-7591 --count 2 --categories knowledge,implementation
```

公開コードや PR も参照する場合:

```sh
node tools/authoring/quiz.mjs generate --spec rfc-7523 --source reader --ref main
node tools/authoring/quiz.mjs generate --spec rfc-7523 --source reader --pr 42
node tools/authoring/quiz.mjs prepare --source maronn-openid-connect --pr 194
node tools/authoring/quiz.mjs prepare --spec rfc-6749 --source maronn-openid-connect --pr 194 --paths packages/core/src/
# 保存した資料から任意の AI 作問を依頼する場合だけ:
node tools/authoring/quiz.mjs generate --materials apps/quiz/materials/pr/owner/repo/194/material.json
```

任意の AI 作問・固定版の手動登録に使う環境変数（資料保存と、main に保存した問題の出題には不要）:

- `QUIZ_API_URL`: 出題 Worker の HTTPS URL
- `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`: 作問用 Access Service Token。CLI は Access の入口へ送り、Claude キーは扱わない
- `QUESTION_REPOSITORY`: 仕様・問題リポジトリ（省略時は本リポジトリ）
- `GITHUB_TOKEN`: 公開資料の取得用（任意。指定した場合も GitHub だけに送る）

ツールは仕様を `git show <固定SHA>:<path>` で読み、コードの標準ブランチや PR の base/head を開始時に SHA へ解決する。取得先が公開リポジトリかを確認し、PR の変更一覧と前後コード・関連テストを読む。PR のリポジトリ・ディレクトリを許可リストで制限しない。取得したコードを実行したり、そのコードの CI を権限付きで実行したりしない。

PR の対象パスは任意指定で、既定は変更ファイル全体。8ファイル分割は行わない。取得できる全文コード・本文・議論・差分は資料 JSON の `files` に保存する。AI 用の `context.references` は行番号付きの抜粋で、仕様も検索語に関連する抜粋を最大6か所選ぶ。全文資料と抜粋を区別し、API が省略した箇所を確認済みにしない。PR 以外のコード候補の自動選択は最大10ファイル。ベクトル化・ベクトル DB は使用しない。

生成候補にはカテゴリ、回答方式、正解、配点付き採点基準、解説、固定版の出典と参照理由、仕様・実装の不整合を記録する。任意の AI 作問では指定カテゴリを各1問以上含むことを結果受信時に検証する。問題数は正の整数で、指定カテゴリ数以上を選ぶ。問題セットの問題数・出典数に上限はない。ただし1回の AI 作問の出力は8000トークンまで（[AI 実行 API との契約](ai-executor-contract.md)）なので、問題数が多いと出力が途中で切れて失敗する。その場合は範囲を分けて依頼する。`generate --effort quick` はサクッと解くセットを依頼し（既定は10問・`vocabulary,knowledge,comparison`）、候補を `questions/spec/<仕様ID>-quick.json` に保存する。形式を満たさない候補は失敗として扱う。AI 作問候補は `draft` で保存し、自動公開しない。資料を受け取る CI は作問を開始しない。

## レビュー・固定版の公開

1. 候補の問題、選択肢、正解、記述式の配点・採点基準、出典の行、不整合を確認する。
2. `node tools/authoring/quiz.mjs check --path apps/quiz/questions/spec/rfc-7523.json` で形式を検査する。
3. 内容を確認して `status` を `published` にする。定番問題・PR 問題とも main、または固定版を公開する専用ブランチへコミット・push する。
4. mainの公開済みファイルはデプロイ時に自動で出題される。別ブランチや過去の固定版を追加登録する場合は、その **40文字のコミット SHA** とパスを指定する。

```sh
node tools/authoring/quiz.mjs publish --commit <40文字のSHA> --path apps/quiz/questions/spec/rfc-7523.json
# PR の場合: --path apps/quiz/questions/pr/owner/repository/42/<資料ID>.json
```

取り込みは同じリポジトリ・コミット・パスなら同じ出題セットになり、後からブランチやファイルを変更しても既存回答の版は変わらない。更新版は新しいセットとして公開する。ファイル移動前の `questions/spec/`・`questions/pr/` のパスも、固定SHAによる取り込みに対応する。RFC 7523の従来形式、従来6カテゴリの [RFC 7591サンプル](../questions/spec/rfc-7591.json)、ケースに基づく [RFC 7591実装問題](../questions/spec/rfc-7591-implementation.json)を収録している。

GitHub Actions の **Prepare quiz materials or publish a quiz** は、`prepare` で資料保存、`publish` で作成済み固定版の公開を行う。旧 `operation=generate` は資料保存の互換入力。資料保存のジョブは AI・Access の Secrets を参照しない。任意の AI 作問は、独立した **Generate a draft quiz with AI (optional)** から手動で実行する。手動公開と任意の AI 作問に使う `quiz-authoring` Environment には main のブランチ制限と上記 Access の2つの Secrets、`QUIZ_API_URL` の Variable を設定する。

通常の `pull_request` 検証ワークフローは `contents: read` のみで、AI 実行用 Environment・Secrets・Service Token を参照しない。`pull_request_target` や PR 更新による有料処理の自動開始は使用しない。

## 回答・採点

`/quiz` からログインなしで公開セットを選択する。選択式・並べ替えは1問ずつ表示し、「採点する」で回答を保存して、即座に正誤・点数・解説を表示する。「次の問題へ」で結果を確認しながら進み、即時採点の問題が終わったら記述式の回答に進む。本文画面の「問題を解く」は対応する仕様 ID で一覧を絞る。

選択式・並べ替えとスマホ向けのコード読解は1問ごとのAPIで保存済み正解と照合し、記述式・実装や残りの問題の回答を待たず、同じリクエストで結果を返す。未回答の問題の正解・解説は返さない。AI採点が必要な問題のないセットは最後の1問で採点が完了する。途中で画面を閉じても、回答済みの結果と未回答の続きへ戻れる。

記述式・実装もログインなしで1問ずつ表示・保存できる。「この問題の回答を保存」で確定し、「次の問題へ」で進む。途中で閉じても保存済み回答を保ち、次の未回答問題から再開する。保存済みの問題はURLで確認できる。保存やログインだけではAIを実行しない。全問の保存後にAI採点を希望する場合は「ログインして記述式・実装をAI採点」から認証・認可し、引き継いだ回答を確認して「記述式・実装のAI採点を依頼」を押す。認証済みの採点依頼APIでQueueに投入し、GitHubの採点基準・出典本文・回答を含むプロンプトを問題アプリが組み立て、共通AI APIがそのままClaudeへ渡して採点する。Access未設定時は回答保存済みとAI採点が利用できない旨を表示する。記述式だけ・実装だけのセットも利用できる。受付・結果受信・利用者の回答送信はすべて別エンドポイント。

匿名回答は32バイトのランダムな `__Host-quiz-session` Cookie（Secure・HttpOnly・SameSite=Lax）で所有者を確認し、Cookie値のSHA-256だけをDBへ保存する。同じブラウザで回答・結果へ戻れ、Cookieを削除すると匿名回答は開けなくなる。別の匿名セッションやIDだけを知る利用者には回答を返さない。AI採点の初回依頼では所有している匿名回答をAccessのsubjectへひも付け、認証済みの本人は別ブラウザからも開ける。元のブラウザからも引き続き結果を確認できる。送信後の内容変更は `409`、同じ内容の再送は同じ結果になる。再回答する場合は新しい回答を開始する。記述式の失敗時も回答を保持し、利用者が採点を再依頼できる。採点結果・profile・promptVersion・実際のモデル・利用量・参照版を履歴に保存する。

採点は参考情報であり、マージ条件として強制しない。AI の点数や理由は出典と照合できるようにしている。API応答と利用者ごとの画面HTMLは `no-store` とし、Service Workerも `/api/`・`/quiz` をキャッシュしない。

## PR のリンク・Check

GitHub App を対象コードリポジトリへインストールし、**Checks: write、Pull requests: write** を付与する。Worker に以下を設定すると、公開・回答保存・採点完了時に Queue 経由で同期する。

```sh
npx wrangler secret put GITHUB_APP_ID
npx wrangler secret put GITHUB_INSTALLATION_ID
npx wrangler secret put GITHUB_APP_PRIVATE_KEY
```

秘密鍵は PKCS#8 PEM (`BEGIN PRIVATE KEY`)。GitHub の RSA PEM が PKCS#1 の場合は、手元で `openssl pkcs8 -topk8 -nocrypt -in app.pem -out app-pkcs8.pem` として変換する。インストールトークンは対象リポジトリ・必要権限に絞って発行する。

- PR の Conversation に出題 URL を表示する。
- 作問時の `headSha` に Check を作り、常に `neutral` の参考情報として回答・採点済み件数を表示する。
- 公開するのは集計件数だけで、利用者名や記述式の回答本文は投稿しない。
- コメントと Check は識別子を記録して更新する。再配信時も既存 ID／マーカーから再利用する。
- GitHub App 未設定時でも出題・採点は独立して利用可能。公開 API は `prIntegration: not_configured` を返す。PR 連携を使う運用では必ず App を設定する。

## Honoの画面ルート

| 画面ルート | 動作 |
| --- | --- |
| `GET /quiz[?spec=ID]` | 問題一覧のHTML |
| `GET /quiz?glossary=ID` | 仕様の用語集のHTML。用語集のない仕様は404 |
| `GET /quiz?set=ID` | 問題セットと自分の回答履歴 |
| `GET /quiz?attempt=ID[&question=ID]` | 1問の出題・即時採点の解説・記述式・結果 |
| `POST /quiz/attempts` | 回答開始 |
| `POST /quiz/attempts/:id/instant-answers` | 選択式・並べ替えの回答と即時採点 |
| `POST /quiz/attempts/:id/answers` | 記述式・実装コードの保存 |
| `GET /quiz/ai-grading?attempt=ID` | AI採点のためにログインし、自分の保存済み回答を表示 |
| `POST /quiz/attempts/:id/grading-requests` | 認証・認可が必要な非同期AI採点依頼 |

通常の画面・回答操作は匿名セッションで所有者を確認し、AI採点だけAccess認証も要求する。通常のフォームには303リダイレクトを返し、ブラウザの送信補助には遷移先JSONを返す。画面の状態とHTMLはHonoが描画する。静的な `quiz.html` は生成せず、旧URLは `/quiz` へリダイレクトする。

## API と検証

| API | 用途 |
| --- | --- |
| `GET /api/quiz/config` | 匿名でも取得できるログイン状態・作問権限 |
| `GET /api/question-sets[?spec=ID]` | 公開セット一覧 |
| `GET /api/question-sets/:id` | 正解・採点基準を含まない出題データ |
| `POST /api/question-sets/import` | 作問権限で作成済みの公開用固定版を登録。AI 作問の履歴は不要 |
| `POST /api/authoring/requests` | 作問権限で生成を依頼、`202` |
| `GET /api/authoring/requests/:id` | 作問権限で候補・状態を取得 |
| `GET/POST /api/question-sets/:id/attempts` | 自分の回答履歴／回答開始。POSTは任意の`{"implementationMode":"code"}` / `{"implementationMode":"reading"}`で実装問題の形式を指定 |
| `GET /api/attempts/:id` | 自分の回答・途中経過・採点結果 |
| `POST /api/attempts/:id/instant-answers` | 選択式・並べ替えを1問保存し即時採点。`{ "questionId": "client-sub", "answer": 0 }` / `{ "questionId": "registration-order", "answer": ["prepare", "send", "register", "receive"] }` |
| `POST /api/attempts/:id/choice-answers` | 既存クライアント用の互換エンドポイント（同じ処理） |
| `POST /api/attempts/:id/answers` | 選択式・並べ替え・コード読解の完了後、記述式・実装コードを1問ずつ保存。`{ "answers": { "audience-validation": "回答本文" } }`。従来の複数問の一括保存も可能 |
| `POST /api/attempts/:id/grading-requests` | 認証・認可が必要な記述式・実装の非同期採点依頼、`202` |
| `POST /api/ai/results` | ジョブ専用トークンで AI の結果を受付 |

選択式・並べ替えはセット内の即時採点の問題順に受け付け、同じ回答の再送は同じ結果を返す。並べ替えは全項目が1回ずつ含まれることも検証する。回答後の変更や未回答の問題を飛ばす送信は `409`。`GET /api/attempts/:id` の `answers` と `results` は途中経過も返し、`completed` が全問の回答保存済み、`status: graded` が全問の採点完了を表す。

新しい AI ジョブは利用者ごとに60秒あたり5回の近似上限（Cloudflare の各拠点）を設ける。共通 API 側のモデル・頻度・支出制限も併用する。Workers Paid、D1、Queues、Claude の費用はそれぞれの契約に従う。

```sh
npm test
npm run check:workers
node tools/authoring/quiz.mjs check --path apps/quiz/questions/spec/rfc-7523.json
node tools/authoring/quiz.mjs check --path apps/quiz/questions/spec/rfc-7591.json
```

統合テストは workerd・D1・Queue・HTTPS / Service binding・Access の実際の署名検証を使い、共通 AI API と GitHub のネットワーク応答を置き換える。API キーの送信と、認証アダプタの差し替えも検証する。実際の Claude 実行や本番 Access / GitHub App の接続確認は、各サービスの設定後に実施する。画面HTMLはHonoが描画する。CSS・ブラウザ用JavaScriptなどの配信対象は `scripts/build.mjs` で管理し、リーダーの公開ファイルはルートの `scripts/build-assets.mjs` から組み立てる。
