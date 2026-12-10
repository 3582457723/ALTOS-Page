# Stripe Checkout — 本番環境の設定・残作業

対象: ALTOS Development / Stripe live mode。テスト環境への接続は行わない。
既存の銀行振込機能は変更しない。実課金開始前に下記の条件を満たすこと。

## Values to Replace

対象: [payments/src/worker.mjs](payments/src/worker.mjs)

| Field | Current Value | What to Set |
|---|---|---|
| mode | payment | 買い切りのため維持 |
| DOMAIN | http://localhost:3000 (fallback only) | 実際のHTTPS公式サイトURL、リポジトリパス込み |
| success_url | DOMAIN + /success?session_id={CHECKOUT_SESSION_ID} | 実在する決済結果ページ。テンプレートを維持 |
| cancel_url | DOMAIN | 実在する購入ページ |
| STRIPE_PRICE_ID | price_... (fallback only) | 本番Stripe Price ID。環境変数に設定 |
| line_items[0][quantity] | 1 | 1ライセンス |

現状は単一Priceのエンドポイント。3エディションと追加サポートのサーバー側Price対応表を作成してから販売すること。

## Configured Parameters

対象: [payments/src/worker.mjs](payments/src/worker.mjs)

| Parameter | Value |
|---|---|
| ui_mode | hosted_page |
| mode | payment |
| billing_address_collection | auto |
| phone_number_collection.enabled | false |
| automatic_tax.enabled | true |
| allow_promotion_codes | true |
| payment_method_collection | always (subscription only) |
| submit_type | pay |
| saved_payment_method_options.payment_method_save | enabled |
| integration_identifier | hosted_web_0001 |
| origin_context | web |
| customer_creation | always (payment only) |

元のCheckout Studio設定を維持。Stripeの本番向けplannerは hosted_web_0002 / hosted を提案したが、元の明示指定を優先し変更していない。SDKを使用せずAPIバージョンを固定していないため、アカウントの有効なAPIバージョンでこれらの値を利用できることを確認する。

## Setup and next steps

1. [Stripe Dashboard](https://dashboard.stripe.com/) の ALTOS Development 本番アカウントで、販売主体、本人確認、入金先、決済有効化状況を確認。
2. 本番商品・JPY Priceを作成し、Standard / Pro / SCreator / 追加サポートの対応を確定。税の扱い、Stripe Tax登録、税コード、割引条件を確定。
3. [既存Worker設定](payments/wrangler.example.toml) に DOMAIN、STRIPE_PRICE_ID を設定。payments ディレクトリで npx wrangler secret put STRIPE_SECRET_KEY を実行し、本番秘密鍵を直接登録する。秘密鍵はGitHub、ブラウザ、チャットに載せない。sk_test_ はコードが拒否する。
4. 既存CORSとレート制限を維持。アカウント認証または安全な注文照会トークン、D1の永続的な注文操作ID、Stripe Session ID、リクエストパラメータの保存、再試行時の重複防止を実装する。現状はStripeの冪等キーのみであり、長期の重複防止には不足する。
5. 購入画面のStripeボタン、成功・取消ページ、署名検証付きWebhook、決済照合、返金対応、ライセンス発行を接続。Webhook秘密鍵は STRIPE_WEBHOOK_SECRET としてWorkerに登録。成功URLだけで入金確定しない。
6. 本番APIへ課金せず、モックによる自動テストを実施し、注文所有権、税・割引、同一注文の再送、重複・順不同Webhook、通信失敗、非同期決済を検証する。実カードによる試験は今回実施しない。
7. 以上を満たした後にのみ STRIPE_CHECKOUT_ENABLED="true" と STRIPE_LIVE_APPROVED="true" を設定し、Workerをデプロイ。現在はデフォルトで無効。両方のフラグ、本番秘密鍵、実Price、HTTPS DOMAINが必須。Stripeから返るsessionも livemode=true および cs_live_ を検証する。

## Flow

POST /api/create-checkout-session に {"token":"UUID v4"} を送る。既存のサイトOriginとJSON Content-Typeが必要。Workerが本番Stripe Checkout Sessionを作成し、session_id と url をJSONで返す。購入画面は将来このURLへ遷移する。現時点で購入画面との接続、Webhook、注文台帳へのStripe ID保存は未実装。銀行振込台帳にはStripeの税・割引後の金額を記録する仕組みがないため混在させない。

## Files

- [payments/src/worker.mjs](payments/src/worker.mjs)
- [STRIPE_INTEGRATION_TODO.md](STRIPE_INTEGRATION_TODO.md)

参考: [Stripe support](https://support.stripe.com) / [Stripe MCP](https://docs.stripe.com/mcp) / [Checkout API](https://docs.stripe.com/api/checkout/sessions/create) / [Fulfillment](https://docs.stripe.com/checkout/fulfillment)
