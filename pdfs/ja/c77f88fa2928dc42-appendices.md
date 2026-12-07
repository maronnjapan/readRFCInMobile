# private_key_jwt 開示通知の図の日本語訳

OpenID Foundation の 2025 年 1 月 24 日付の通知のうち、画像のためリーダーでは原文のまま表示する図 (付録 A の判断フロー図と、付録 B の図 1 ～ 4) の非公式訳です。本文の訳はリーダーの日本語版で読めます。AI による訳で、公式の訳ではありません。原文と食い違う場合は原文を優先してください。 [リーダーの日本語版](https://maronnjapan.github.io/readRFCInMobile/?pdf=local%3Ac77f88fa2928dc42&lang=ja) · [OpenID Foundation の公開通知](https://openid.net/notice-of-a-security-vulnerability/)

図の中の識別子 (POST、client_id、redirect_uri など) と変数名 (clientID、pkJWT など) は原文のままにしています。AS<sub>hon</sub> は正規の認可サーバー、AS<sub>att</sub> は攻撃者の制御下にある認可サーバー、C<sub>att</sub> は正規のクライアント C になりすます攻撃者です。リーダーの本文では、下付き文字を AShon のように続けて表示します。

## 付録 A: 実装者向けの判断フロー図 (原文 4 ページ)

### 図の上の枠

前提:

- クライアントは "aud" として複数の値を送信できる。
- 認可サーバー (AS) は、それらすべてを検証するわけではない。

注 1: この攻撃が成り立つには、悪意のある認可サーバーが、標的の認可サーバーにおける標的のクライアントの client_id を突き止めたうえで、クライアントに何も疑われずに、その client_id を悪意のある認可サーバーに登録できる必要がある (client_id を一元的に割り当てるエコシステムでは、これがより容易になる)。

### 判断の流れ

図の判断に上から順に番号を付け、文章にしたものです。「影響を受けない」は図の緑の枠 (You are not exposed) です。

1. エコシステムには少なくとも 2 つの認可サーバーと 1 つのクライアントがあり、それらの認可サーバーを異なる主体が管理しているか。
   - いいえ → 影響を受けない。
   - はい → 2 へ。
2. エコシステムは、クライアント認証に private_key_jwt をサポートしているか。図の補足: 少なくとも 1 つの認可サーバーと 1 つのクライアントが、private_key_jwt によるクライアント認証を使用できるか (エコシステムが今それを実際に使っているかどうかは問わない)。
   - いいえ → 影響を受けない。
   - はい → 3 へ。
3. 複数の認可サーバー向けの private_key_jwt の署名に、同じ鍵を使っているクライアントがあるか。
   - いいえ → 影響を受けない。
   - はい → 4 へ。
4. どのグラントを使っているか。
   - クライアントクレデンシャルグラント → 7 へ。
   - 認可コード、ハイブリッド → 5 へ。
5. すべてのフローで、事前に登録したリダイレクト URI を必須にしているか (認可サーバーで強制しているか)。
   - はい → 影響を受けない。
   - いいえ → 6 へ。
6. トークンエンドポイント以外のいずれかのエンドポイントで自身を認証するクライアントが、少なくとも 1 つあるか (FAPI では、PAR があるので「はい」)。
   - いいえ → 影響を受けない。
   - はい → 7 へ。
7. エコシステムは、アクセスできる相手を MTLS で制限しているか (信頼された CA が発行した証明書を使う)。
   - いいえ → 影響を受ける可能性がある (図の赤の枠)。
   - はい → 8 へ。
8. 認可サーバーの、認証を伴うすべてのエンドポイントで、MTLS を必須にしているか。
   - いいえ → 影響を受ける可能性がある (図の赤の枠)。
   - はい → 9 へ。
9. トランスポート層 (MTLS) と private_key_jwt の紐付けを常に必須にしているか。図の補足: RP の MTLS 証明書が、RP の client_id と一致する。
   - はい → 影響を受けない。
   - いいえ → 影響を受ける可能性がある。ただし、攻撃者が誰かは分かっており、攻撃者は管理下のエコシステムの中にいる (図の黄の枠)。

### 図の下の枠

影響を受ける可能性がある場合 (赤と黄の枠) は、次の対策につながります。

対策:

- クライアントは、private_key_jwt の aud として、認可サーバーの "issuer" か、private_key_jwt の送信先の正確なエンドポイントのどちらか 1 つの値を使用するものとする (SHALL)。

かつ

- 認可サーバーは、与えられたすべての aud の値が「自身を指すもの」であることを検証するものとする (SHALL)。

訳注: その後、RFC 10070 により、JWT によるクライアント認証では認可サーバーの発行者識別子を aud の唯一の値とし、認可サーバーはそうでない JWT を拒否することになった。 [RFC 10070 のセクション 4](https://www.rfc-editor.org/rfc/rfc10070.html#section-4)

## 付録 B の図 (原文 6 ～ 9 ページ)

番号は図の中のステップ番号です。本文の「ステップ 2」などは、図 4 の番号を指します。

### 図 1: 正規のクライアントが正規の認可サーバーに登録する (6 ページ)

クライアント C と認可サーバー AS<sub>hon</sub> の間のやり取りです。

1. C が、AS<sub>hon</sub> の登録エンドポイントに POST registrationEP<sub>AS-hon</sub> を送る。内容は redirect_uris: [...]、jwks_uri: jwksEP<sub>C</sub>、token_endpoint_auth_method: private_key_jwt など。
2. AS<sub>hon</sub> が、一意のクライアント識別子 clientID を選ぶ。
3. AS<sub>hon</sub> が 201 Created を返す。内容は client_id: clientID など。

### 図 2: 正規のクライアントが悪意のある認可サーバーに登録する (7 ページ)

クライアント C と攻撃者 (認可サーバー) AS<sub>att</sub> の間のやり取りです。

1. C が、AS<sub>att</sub> の登録エンドポイントに POST registrationEP<sub>att</sub> を送る。内容は図 1 と同じく redirect_uris: [...]、jwks_uri: jwksEP<sub>C</sub>、token_endpoint_auth_method: private_key_jwt など。
2. AS<sub>att</sub> が、AS<sub>hon</sub> と同じクライアント識別子を「選ぶ」。
3. AS<sub>att</sub> が 201 Created を返す。内容は client_id: clientID など。

### 図 3: 攻撃者が、オーディエンスの値が正規の認可サーバーのトークンエンドポイントである private_key_jwt アサーションを取得する (7 ページ)

クライアント C と攻撃者 (認可サーバー) AS<sub>att</sub> の間のやり取りです。

1. C が、AS<sub>att</sub> の PAR エンドポイントに POST parEP<sub>att</sub> を送る。内容は client_assertion: pkJWT (本文の式を参照) など。
2. AS<sub>att</sub> が 201 Created を返す。内容は request_uri: ...。

### 図 4: 攻撃者が、先に取得した private_key_jwt アサーションを使い、AS<sub>hon</sub> に対して C になりすます (9 ページ)

ブラウザー (正規のユーザー)、攻撃者 (クライアント) C<sub>att</sub>、認可サーバー AS<sub>hon</sub> の間のやり取りです。

1. 開始 (たとえば、ソーシャルエンジニアリング)。ブラウザーから C<sub>att</sub> へ。
2. C<sub>att</sub> が、AS<sub>hon</sub> の PAR エンドポイントに POST parEP<sub>AS-hon</sub> を送る。内容は client_assertion: pkJWT<sub>1</sub>、client_id: clientID、redirect_uri: redirectURI<sub>att</sub> など。
3. AS<sub>hon</sub> が 201 Created を返す。内容は request_uri: ...。
4. C<sub>att</sub> が、ブラウザーを authzEP<sub>AS-hon</sub>?client_id=clientID&request_uri=... にリダイレクトする。
5. ブラウザーが、AS<sub>hon</sub> の認可エンドポイントに GET authzEP<sub>AS-hon</sub>?client_id=clientID&request_uri=... を送る。
6. ユーザーの認証と同意 (この説明の範囲外)。
7. AS<sub>hon</sub> が、ブラウザーを redirURI<sub>att</sub>?code=ac にリダイレクトする。
8. ブラウザーが、C<sub>att</sub> のリダイレクトエンドポイントに GET redirURI<sub>att</sub>?code=ac を送る。
9. C<sub>att</sub> が、AS<sub>hon</sub> のトークンエンドポイントに POST tokenEP<sub>AS-hon</sub> を送る。内容は code: ac、client_id: clientID、client_assertion: pkJWT<sub>2</sub> など。
10. AS<sub>hon</sub> がレスポンスを返す。内容は access_token: at、id_token: idToken など。
