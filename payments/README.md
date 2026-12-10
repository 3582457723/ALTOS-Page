# ALTOS Store: Stripe test checkout

この実装はテスト専用です。公開販売・本番キー・実際の課金・商品引渡し・ライセンス発行・返金連携は未対応です。
価格は既存サイトの予定価格（JPY、Standard 1000 / Pro 1500 / SCreator 1650、任意の5年延長500）。税・販売条件は確定前のためテストのみ。Enterpriseは従来の個別契約。

## 設定（Cloudflare Workers + D1 / Stripe テスト環境）

1. Node.js を用意し、リポジトリを取得。payments ディレクトリに移動し `npx wrangler login` を実行する（Wrangler 4.36 以上）。
2. `npx wrangler d1 create altos-orders-test` で**テスト専用** DB を作成。
3. wrangler.example.toml を wrangler.toml にコピーし、database_id を取得した UUID に置換。SITE_BASE は実際のサイトの HTTPS URL（末尾 / 必須、GitHub Pages のリポジトリパス込み）にする。rate limit namespace はアカウント内で固有にする。
4. `npx wrangler d1 migrations apply DB --remote`
5. `npx wrangler deploy`（初期状態は CHECKOUT_ENABLED=false）。
6. Stripe のテスト環境で秘密鍵 sk_test_... を取得し、`npx wrangler secret put STRIPE_SECRET_KEY` で入力（チャットや GitHub に貼らない）。
7. Stripe のテスト環境で Webhook の送信先を作成。Worker の HTTPS URL + /webhook、API バージョン 2026-11-18.endive、スナップショットイベント checkout.session.completed / checkout.session.async_payment_succeeded / checkout.session.expired を指定。
8. `npx wrangler secret put STRIPE_WEBHOOK_SECRET` でそのエンドポイントの whsec_... を入力。
9. wrangler.toml の CHECKOUT_ENABLED を "true" に変更し、`npx wrangler deploy`。
10. docs/script/payment-config.js の空文字に Worker の HTTPS origin のみ（パスなし）を設定してサイトを公開する。テスト決済と明記される。公開テストは第三者にも利用されるため、利用範囲を限定する場合は別のテストサイト/アクセス制御を使用する。

実際の秘密鍵、署名鍵、wrangler.toml、.dev.vars はコミットしない。本番キーはコード側でも拒否。

## テスト

`node --test payments/test/*.test.mjs` をリポジトリルートで実行。CI では JS の構文も確認する。モック DB テストは D1 実機試験の代替ではない。

Stripe のテストカード 4242 4242 4242 4242 と将来の有効期限・任意のテスト CVC で決済する。実カードは使用しない。6通りの金額、戻る・キャンセル・失敗・Webhook遅延・同一注文の再送・Stripe ダッシュボードと D1 の整合を実ブラウザで検証する。テストカードの詳細: https://docs.stripe.com/testing

## 仕組みと制約

- ブラウザは選択値とランダムな注文 ID のみを送る。カード入力は Stripe のホスト画面。サーバーが金額を計算し JPY 固定、決済は一回払い。注文 ID は照会用の能力トークンとして扱い、ブラウザの sessionStorage に保持。結果ページではリファラーを送信しない。D1 は注文 ID、商品、金額、状態、Stripe セッション ID、時刻のみを保持し、顧客情報を保存しない。
- Stripe API の冪等キーと D1 の一意制約で同一注文を再送しても重複セッションを作らない設計。注文 ID は同一タブ・同一選択で再利用。Stripe の冪等保持期限を超える古い未確定注文は再作成せず、管理者による照合が必要。
- Webhook の生バイト、HMAC-SHA256、時刻、テストモード、注文 ID、商品、金額、通貨、セッション ID を検証。署名済み paid イベントだけで注文を確定し、期限切れイベントで paid を上書きしない。
- キャンセルから戻っただけでは失敗確定ではない。期限内は同じ注文を再開できる。結果画面は Webhook による確定を待つ。タブのセッションが失われると購入者の注文照会はできない。
- CORS は設定済み origin のみに許可（認証の代替ではない）。Cloudflare の IP ベースの近似レート制限で過剰生成を軽減。一般公開前にはボット対策、運用監視、注文照合・復旧手順を強化する。カード以外の支払いは未提供。
- 未実装: 顧客アカウント、ライセンス・配布、返金・チャージバック反映、税、領収書・注文確認メールの ALTOS 側発行、注文管理画面、個人情報・販売規約の整備、全言語翻訳、永続的な購入者の注文照会。Stripe/Cloudflare 実環境のテスト完了と販売主体の確認前に本番解禁しない。

公式資料: https://docs.stripe.com/api/checkout/sessions/create / https://docs.stripe.com/checkout/fulfillment / https://docs.stripe.com/webhooks / https://developers.cloudflare.com/d1/
