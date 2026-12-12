# Stripe Checkout — 本番環境の設定・残作業

対象: ALTOS Development / Stripe live mode。テスト環境への接続は行わない。新規決済はStripeのみ。旧銀行振込は新規受付停止、過去の注文照会のみ維持。現状は公開課金を無効化した状態。

## 登録済み商品・Configured prices

2026-12-10、本番Stripeの商品・Priceを照合済み。すべてactive、JPY、one_time。新規商品登録は行っていない。

| Edition | Product ID | Price ID | JPY | tax_behavior |
|---|---|---|---:|---|
| Standard | prod_VmanKhHBzkk718 | price_1Ul1bS3mT3MBVeYdx5LJPYlG | 1000 | unspecified |
| Pro | prod_VmaptgDkQhsyEj | price_1Ul1e33mT3MBVeYdJYMhn5y8 | 1500 | exclusive |
| SCreator | prod_VmavB78C7eNBQi | price_1Ul1jT3mT3MBVeYdJNSTmV6d | 1650 | exclusive |

サーバーの許可リストに固定済み。クライアントからPrice ID、金額、数量は受け取らない。追加5年サポートはStripe未登録。さらに現行License Serverは単一商品明細のみを検証するため、登録後も発行側が対応するまで販売を無効にする。Enterpriseは個別契約。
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
| adaptive_pricing.enabled | false（JPY照合のため） |
| payment_method_collection | omitted (one-time payment) |

元のCheckout Studio設定を維持。SDKなし・APIバージョン固定なし。有効APIバージョンとの互換性を公開前に確認する。

## Values to configure

| Field | Current / Example | Required |
|---|---|---|
| DOMAIN | https://3582457723.github.io/ALTOS-Page/ | 実際のHTTPS公式サイトベース |
| SITE_BASE | 同上 | 公式サイトOrigin |
| TERMS_URL | 空 | 実在する販売条件・返金・問い合わせページの同一Origin HTTPS URL |
| STRIPE_SECRET_KEY | 未登録 | 本番用 sk_live_ 秘密鍵（Worker secret） |
| STRIPE_WEBHOOK_SECRET | 未登録 | 本番Webhookの署名鍵 whsec_（Worker secret） |
| ALTOS_PAYMENT_API | 空 | デプロイしたWorkerのHTTPS Origin |
| STRIPE_CHECKOUT_ENABLED | false | すべての公開要件充足後にtrue |
| STRIPE_LIVE_APPROVED | false | 同上 |

success_urlとcancel_urlはDOMAIN配下の purchase/stripe-result/ に接続済み。success_urlにStripeのセッションIDテンプレートを維持するが、ブラウザはURLのIDを認証や入金確認に使用しない。照会は保存済みUUIDを使用する。秘密鍵はチャット、GitHub、ブラウザに載せない。

## Setup and next steps

1. Stripe本番アカウントの販売主体、本人確認、入金先、決済有効化、税登録、税込/税別価格を確認。
2. [既存Worker設定](payments/wrangler.example.toml) を実際の本番Worker・D1に合わせる。payments内で npx wrangler d1 migrations apply DB --remote を実行し、0002、0003、0004のStripeマイグレーションを適用。npx wrangler secret put STRIPE_SECRET_KEY で本番秘密鍵を登録。旧銀行振込テーブルを削除せず分離して保持する。
3. [docs/script/payment-config.js](docs/script/payment-config.js) の公開Worker Originを設定し、DOMAIN、SITE_BASE、TERMS_URLを正しいURLへ設定。
4. 本番WebhookをWorkerの /api/stripe-webhook に登録し、署名鍵を npx wrangler secret put STRIPE_WEBHOOK_SECRET で設定。署名検証、最新Session/PaymentIntent/商品明細/返金の照合、イベントID重複防止、DBの原子的更新、0円決済の記録を実装済み。正の金額の照合済みコンシューマー単品注文は既存の非公開License Serverへ発行を依頼。元のブラウザの照会トークンで受け取り可能。0円・追加サポートは自動発行対象外。返金実行、チャージバック解決、アカウント復旧、管理者画面は未実装。
5. 実際の決済は発生させず、モックによるテストとブラウザ検証を行う。注文照会トークンを紛失した場合の復旧、別タブや別端末からの重複購入、23時間経過した未確定リクエストの照合、アカウント認証、運用監視を追加。単一ブラウザの同じトークンでは同じセッションを再使用する。異なるトークンの重複注文まで防止するものではない。
6. 上記が完了してからのみSTRIPE_CHECKOUT_ENABLEDとSTRIPE_LIVE_APPROVEDをtrueにしてデプロイ。テストキー・テストセッションは拒否する。現時点では実課金を受け付けない。

## Webhook setup (live only)

Stripe Workbenchで本番のイベント送信先を作成し、WorkerのHTTPS URL + /api/stripe-webhook を指定。スナップショットイベントを選び、checkout.session.completed、checkout.session.async_payment_succeeded、checkout.session.async_payment_failed、checkout.session.expired、charge.refunded、refund.created、refund.updated、refund.failed、charge.dispute.created を購読する。署名鍵の登録前は新規Checkoutを有効にできない。生バイトHMAC-SHA256と300秒の時刻許容を使用する。通知時にはStripe APIの現在のオブジェクトを取得し、JPY、商品Price、数量、合計額、PaymentIntent、返金を照合。新規CheckoutのAdaptive Pricingを無効にしJPYで統一する。既存の非JPYセッション、不一致、100件超の返金、並行更新競合は自動確定せず再試行・手動照合。Webhookイベント台帳は顧客の氏名・住所・カード情報や生イベントを保存しない。返金の実行や権利取消は自動化していない。チャージバック発生時は既存の非公開ライセンスサービスへ確認保留を依頼する。解決・解除は手動確認。署名鍵・API鍵は公開しない。

## License fulfillment

[連携設定](payments/STRIPE_FULFILLMENT.md)を参照。STRIPE_FULFILLMENT_ENABLED、非公開サービスバインディング、ブリッジ秘密鍵を設定する。照合済み有償単品注文のみ発行対象。Webhook台帳への記録後に非公開コアへ連携し、失敗時は同じイベントの再送で再試行する。既存コア側でも独立してStripeを確認する。Webhookから資格情報を返さない。

## Flow

購入ページでエディションを選び、販売条件を確認してカード決済ボタンを押す。
POST /api/create-checkout-session に {"token":"UUID v4","edition":"standard","support":false} を送る。
サーバーがPrice IDを選択し、D1に照会トークンのSHA-256、商品、生成パラメータ、セッションIDを保存する。Stripeの冪等キーで同じリクエストを再試行し、保存済みSessionを再利用する。
購入者はStripe Checkoutに移動する。復帰先の /purchase/stripe-result/ では POST /api/stripe-status にトークンを渡し、保存済みの本番SessionをStripeから取得して状態を表示する。完了画面への遷移のみで支払い済みとしない。期限切れ時のみ新しいトークンで購入可能。旧銀行注文の入金状態は変更しない。POST /orders は旧設定に関係なく410を返し、新規の銀行振込はできない。過去の注文は /purchase/legacy/ で照会可能。振込先は表示しない。Enterpriseは契約相談後にStripe請求書等を使用する方針だが、請求書連携は未実装。

## Files

- [payments/src/worker.mjs](payments/src/worker.mjs)
- [payments/migrations/0002_stripe_checkouts.sql](payments/migrations/0002_stripe_checkouts.sql)
- [payments/migrations/0004_stripe_webhook.sql](payments/migrations/0004_stripe_webhook.sql)
- [payments/test/stripe-checkout.test.mjs](payments/test/stripe-checkout.test.mjs)
- [payments/wrangler.example.toml](payments/wrangler.example.toml)
- [docs/purchase/index.html](docs/purchase/index.html)
- [docs/purchase/stripe-result/index.html](docs/purchase/stripe-result/index.html)
- [docs/script/stripe-checkout.js](docs/script/stripe-checkout.js)
- [.github/workflows/payment-tests.yml](.github/workflows/payment-tests.yml)

参考: [Stripe support](https://support.stripe.com) / [Stripe MCP](https://docs.stripe.com/mcp) / [Checkout API](https://docs.stripe.com/api/checkout/sessions/create) / [Fulfillment](https://docs.stripe.com/checkout/fulfillment)
