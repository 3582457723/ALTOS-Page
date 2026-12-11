# Stripe Checkout — 本番環境の設定・残作業

対象: ALTOS Development / Stripe live mode。テスト環境への接続は行わない。既存の独自銀行振込は別系統として維持する。現状は公開課金を無効化した状態。

## 登録済み商品・Configured prices

2026-12-10、本番Stripeの商品・Priceを照合済み。すべてactive、JPY、one_time。新規商品登録は行っていない。

| Edition | Product ID | Price ID | JPY | tax_behavior |
|---|---|---|---:|---|
| Standard | prod_VmanKhHBzkk718 | price_1Ul1bS3mT3MBVeYdx5LJPYlG | 1000 | unspecified |
| Pro | prod_VmaptgDkQhsyEj | price_1Ul1e33mT3MBVeYdJYMhn5y8 | 1500 | exclusive |
| SCreator | prod_VmavB78C7eNBQi | price_1Ul1jT3mT3MBVeYdJNSTmV6d | 1650 | exclusive |

サーバーの許可リストに固定済み。クライアントからPrice ID、金額、数量は受け取らない。追加5年サポートはStripe未登録のため、選択時はカード決済ボタンを無効にし、APIでも拒否する。Enterpriseは個別契約。
Stripe Tax Settingsはactive、既定tax_behaviorはinferred_by_currency。Standardの明示設定は未指定、ProとSCreatorは税別。既存商品・税設定を変更せず、Checkoutで最終金額を確認する。販売開始前に税込/税別表示と税登録、割引条件を確認すること。

## Configured Parameters

[payments/src/worker.mjs](payments/src/worker.mjs)

| Parameter | Value |
|---|---|
| ui_mode | hosted_page |
| mode | payment |
| billing_address_collection | auto |
| phone_number_collection.enabled | false |
| automatic_tax.enabled | true |
| allow_promotion_codes | true |
| submit_type | pay |
| saved_payment_method_options.payment_method_save | enabled |
| integration_identifier | hosted_web_0001 |
| origin_context | web |
| customer_creation | always |
| payment_method_collection | omitted (one-time payment) |

元のCheckout Studio設定を維持。SDKなし・APIバージョン固定なし。有効APIバージョンとの互換性を公開前に確認する。

## Values to configure

| Field | Current / Example | Required |
|---|---|---|
| DOMAIN | https://3582457723.github.io/ALTOS-Page/ | 実際のHTTPS公式サイトベース |
| SITE_BASE | 同上 | 公式サイトOrigin |
| TERMS_URL | 空 | 実在する販売条件・返金・問い合わせページの同一Origin HTTPS URL |
| STRIPE_SECRET_KEY | 未登録 | 本番用 sk_live_ 秘密鍵（Worker secret） |
| ALTOS_PAYMENT_API | 空 | デプロイしたWorkerのHTTPS Origin |
| STRIPE_CHECKOUT_ENABLED | false | すべての公開要件充足後にtrue |
| STRIPE_LIVE_APPROVED | false | 同上 |

success_urlとcancel_urlはDOMAIN配下の purchase/stripe-result/ に接続済み。success_urlにStripeのセッションIDテンプレートを維持するが、ブラウザはURLのIDを認証や入金確認に使用しない。照会は保存済みUUIDを使用する。秘密鍵はチャット、GitHub、ブラウザに載せない。

## Setup and next steps

1. Stripe本番アカウントの販売主体、本人確認、入金先、決済有効化、税登録、税込/税別価格を確認。
2. [既存Worker設定](payments/wrangler.example.toml) を実際の本番Worker・D1に合わせる。payments内で npx wrangler d1 migrations apply DB --remote を実行し、0002_stripe_checkouts.sqlを適用。npx wrangler secret put STRIPE_SECRET_KEY で本番秘密鍵を登録。既存の銀行振込テーブルと分離して保持する。
3. [docs/script/payment-config.js](docs/script/payment-config.js) の公開Worker Originを設定し、DOMAIN、SITE_BASE、TERMS_URLを正しいURLへ設定。
4. 本番公開前に署名検証付きWebhook、永続的な入金・返金・非同期決済記録、注文照合、ライセンス発行、問い合わせ対応を実装する。Webhook署名鍵は STRIPE_WEBHOOK_SECRET として登録。Stripeの最新状態・支払い金額・通貨・商品を照合すること。100%割引時の no_payment_required なども明示的に扱うこと。現在の結果画面はStripeの支払い状態を表示するだけで、商品提供は行わない。
5. 実際の決済は発生させず、モックによるテストとブラウザ検証を行う。注文照会トークンを紛失した場合の復旧、別タブや別端末からの重複購入、23時間経過した未確定リクエストの照合、アカウント認証、運用監視を追加。単一ブラウザの同じトークンでは同じセッションを再使用する。異なるトークンの重複注文まで防止するものではない。
6. 上記が完了してからのみSTRIPE_CHECKOUT_ENABLEDとSTRIPE_LIVE_APPROVEDをtrueにしてデプロイ。テストキー・テストセッションは拒否する。現時点では実課金を受け付けない。

## Flow

購入ページでエディションを選び、販売条件を確認してカード決済ボタンを押す。
POST /api/create-checkout-session に {"token":"UUID v4","edition":"standard","support":false} を送る。
サーバーがPrice IDを選択し、D1に照会トークンのSHA-256、商品、生成パラメータ、セッションIDを保存する。Stripeの冪等キーで同じリクエストを再試行し、保存済みSessionを再利用する。
購入者はStripe Checkoutに移動する。復帰先の /purchase/stripe-result/ では POST /api/stripe-status にトークンを渡し、保存済みの本番SessionをStripeから取得して状態を表示する。完了画面への遷移のみで支払い済みとしない。期限切れ時のみ新しいトークンで購入可能。既存銀行注文の入金状態は変更しない。

## Files

- [payments/src/worker.mjs](payments/src/worker.mjs)
- [payments/migrations/0002_stripe_checkouts.sql](payments/migrations/0002_stripe_checkouts.sql)
- [payments/test/stripe-checkout.test.mjs](payments/test/stripe-checkout.test.mjs)
- [payments/wrangler.example.toml](payments/wrangler.example.toml)
- [docs/purchase/index.html](docs/purchase/index.html)
- [docs/purchase/stripe-result/index.html](docs/purchase/stripe-result/index.html)
- [docs/script/stripe-checkout.js](docs/script/stripe-checkout.js)
- [.github/workflows/payment-tests.yml](.github/workflows/payment-tests.yml)

参考: [Stripe support](https://support.stripe.com) / [Stripe MCP](https://docs.stripe.com/mcp) / [Checkout API](https://docs.stripe.com/api/checkout/sessions/create) / [Fulfillment](https://docs.stripe.com/checkout/fulfillment)

## ALS 0.10.0 update
Webhook signature verification, private ALS bridge, automatic issuance and explicit customer claim are implemented in code; configuration, deployment and real end-to-end verification are not complete. Follow [payments/STRIPE_FULFILLMENT.md](payments/STRIPE_FULFILLMENT.md). The previous remaining-work list is historical where these features are concerned. Keep checkout disabled until all release requirements are satisfied.
