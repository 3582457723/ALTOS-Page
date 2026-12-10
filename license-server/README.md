# ALTOS License Server (ALS) v0.1
ALTOS Pay の入金済み注文からライセンスを発行する独立 Cloudflare Worker。決済を行う Worker ではない。Standard / Pro / SCreator、買い切り、追加サポートを扱う。Enterprise 契約、次世代ライセンス・OSOSP/OASSP 発行は未実装。

## 起動手順（テスト専用）
1. ALTOS Pay のテスト用 D1 を準備。payments ディレクトリから `npx wrangler d1 migrations apply DB --remote` で 0002 を適用（先にバックアップ）。本番 DB には適用しない。
2. license-server に移動し wrangler.example.toml を wrangler.toml にコピー。ALTOS Pay のテスト DB と同じ ID を設定。SITE_BASE と固有の rate limit namespace を確認。
3. Node.js 24 を使い `node admin/generate-keys.mjs <リポジトリ外の新規ディレクトリ>` を実行。秘密鍵と導出秘密は安全な保管庫にバックアップ。Windows では ACL を別途設定。テストと本番で同じ鍵を使わない。
4. `npx wrangler secret put ALS_DERIVATION_SECRET` に derivation-secret.txt の内容、`npx wrangler secret put ALS_SIGNING_JWK` に signing-private.jwk の内容を対話入力。秘密をコマンド引数・ログ・Git に書かない。
5. ALS_ENABLED="true" として `npx wrangler deploy`。ALS_MODE="test"、ALS_LIVE_APPROVED="false" を維持。
6. ALTOS Pay の README に従いテスト注文を作り、管理者がテスト入金を確定。注文の照会 token を /v1/claim に POST する。現状の購入ページに発行 UI は未追加。
7. OS 側で暗号学的乱数32バイトを16進小文字で表した deviceSecret を生成し、OS の安全な保存領域に保存。/v1/activate に licenseKey と deviceSecret を送る。
8. signing-public.jwk を OS に信頼済み鍵として組み込み、src/verify.mjs を参考に ES256 署名・issuer・audience・mode・deviceHash・期限を検証。クライアントが実装されるまでは本番利用不可。

## API
全て POST, Content-Type: application/json, HTTPS。URL やログに認証情報を載せない。

| Path | Body | Result |
| --- | --- | --- |
| /v1/claim | token | 同じ入金済み注文に同じ licenseKey、edition、supportUntil |
| /v1/activate | licenseKey, deviceSecret | 署名済み証明書・有効期限 |
| /v1/refresh | licenseKey, deviceSecret | 登録済み端末の証明書更新・検証 |
| /v1/deactivate | licenseKey, deviceSecret | 対応する端末登録を解除（再送可） |

403: 未入金、失効、無効な認証情報。409: 未登録・別端末登録済み・導出鍵不一致。429: 制限超過。503: 設定不備。秘密値を共有しない。証明書は標準 ES256 compact JWS (JWT)、期限は30日、supportUntil と expiresAt は UTC ミリ秒、iat/exp は秒。サポート起算日は仮に入金確定日、通常25年・追加5年、うるう日は2月末に丸める。ライセンス自体は買い切りで期限なし。

## 管理者による失効
D1 にアクセスできる管理者が payments から実行する。対象注文IDを確認し、SQLの例の ID を差し替える。失効は不可逆。購入者の公開 API に失効や入金確定権限はない。
```sql
UPDATE licenses SET revoked_at=CAST(strftime('%s','now') AS INTEGER)*1000+999
WHERE id='ALT0123456789AB' AND mode='test' AND revoked_at IS NULL;
SELECT id,mode,revoked_at FROM licenses WHERE id='ALT0123456789AB';
```
端末紛失時には本人・購入確認後、管理者が license_devices の対象 license_id 行を削除できる。監査トリガーで記録。D1 管理者に対する改ざん防止ではない。実際に変更された行を確認すること。

## 制限と本番前の必須作業
- 1ライセンスにつきサーバー上の登録1台は暫定仕様。deviceSecret はインストール識別子でありハードウェア証明ではない。コピーや改造 OS を完全には防げない。
- オフライン証明書は30日。解除・失効しても既発行証明書は期限まで有効になり得る。時計巻き戻し対策、OS側の猶予・復旧ポリシー、長期オフラインやサービス終了時の恒久証明書は未実装。買い切り利用権を期限切れだけで消滅させない設計が必要。
- 照会トークンを持つ者はキーを再取得できる。導出秘密の紛失・変更により再取得不能になるため安易に変更しない。導出秘密のローテーション、漏洩時の再発行、利用者アカウント、購入トークン紛失時の回復は未実装。
- 署名鍵の安全な更新・鍵失効・OSの信頼鍵配布、管理権限分離、監視、バックアップ復旧、実機 D1/Workers・並行アクセス・ブラウザ・セキュリティ監査が必要。本番はテストと別 Worker / D1 / secret / 鍵。ALS_MODE=bank と ALS_LIVE_APPROVED=true を明示しない限り本番発行不可。
- 本番の公開・銀行入金・OS本体連携はこの変更では実施しない。

## テスト
リポジトリのルートで Node.js 24 を使用。
```sh
node --test license-server/test/*.test.mjs
```
Node SQLite と Web Crypto による Worker モック試験。Cloudflare 実環境の試験ではない。
