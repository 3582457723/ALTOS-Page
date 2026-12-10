# ALTOS Store — Stripe only

新規の決済はStripe本番Checkoutに統一。以前の独自銀行振込・テスト注文の新規受付は廃止済み。旧注文テーブルと監査記録、管理者用照合ツールは過去の記録のために保持する。POST /orders は410、POST /status は過去の注文情報のみ返し、振込先は返さない。既に振込済みの利用者は運用担当者が照合し対応する。旧注文をStripeの注文へ自動移行したり、再請求したりしない。

本番の設定・残作業は [STRIPE_INTEGRATION_TODO.md](../STRIPE_INTEGRATION_TODO.md) を参照。実環境では既存D1を維持し、未適用マイグレーションを適用する。既存のWorker名・DB名を変更する必要はない。新しい決済は署名検証付きWebhookと商品提供の実装が完了するまで無効化する。

追加サポートは本番Stripe商品が登録された後に STRIPE_SUPPORT_PRICE_ID を設定。未登録時は購入不可。Enterpriseは個別相談の後Stripe請求書等へ統一する予定（未実装）。

検証: リポジトリルートで node --test payments/test/*.test.mjs。外部Stripeのテスト環境ではなくローカルのモックで検証する。
