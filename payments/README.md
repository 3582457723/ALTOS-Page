# ALTOS Pay — 独自決済システム
Stripe 等の決済代行サービスを使用しない、独自の注文・決済台帳と銀行振込方式。購入画面から外部決済画面へのリダイレクトは不要。銀行の送金自体は既存の銀行サービスを利用し、入金照合は権限のある運用担当者が行う。カード決済、銀行API接続、自動入金検知、ライセンス発行、返金処理は未実装。

## テスト環境
1. Node.js 24 と Wrangler 4.36 以上を準備。payments に移動し `npx wrangler login`。
2. `npx wrangler d1 create altos-pay-test`。wrangler.example.toml を wrangler.toml にコピーし database_id、SITE_BASE、固有の rate limit namespace を設定。
3. `npx wrangler d1 migrations apply DB --remote`。
4. PAYMENT_ENABLED="true"、PAYMENT_MODE="test"、LIVE_APPROVED="false" として `npx wrangler deploy`。
5. docs/script/payment-config.js に Worker の HTTPS origin のみを設定。購入ページでテスト注文を作る。テスト注文には振込先を出さない。実際の入金は絶対にしない。

## 管理者操作
D1 にアクセスできる管理者だけが入金を確定できる。購入者用APIに入金確定エンドポイントは存在しない。
payments 内で次を実行する（例の注文番号は実際の注文番号に変更）。生成されたSQLを確認してから実行する。

```sh
node admin/order-sql.mjs confirm test ALT0123456789AB 1000 TESTREF001 > confirm.sql
npx wrangler d1 execute DB --remote --file confirm.sql
```

出力の SELECT で status=paid、金額と receipt_ref が一致したことを確認する。UPDATE が0件でもコマンド成功になり得る。取消は `node admin/order-sql.mjs cancel test ALT0123456789AB 1000` でSQLを生成する。生成SQLはコミットしない。Windows PowerShell 5.1ではリダイレクトがUTF-16になる場合があるため、UTF-8で保存する。
本番では mode=bank を指定し、銀行側の確定入金記録を確認してから、注文コード・円金額・一意の入金管理番号を照合する。個人情報や振込人名を receipt_ref に入れない。再利用された入金管理番号はDBが拒否する。期限切れ注文や過不足・誤振込は自動確定せず、別途銀行記録と照合して返金等を手動対応する。入金確定前の重複注文や誤振込は別注文で発生し得る。

## 本番の準備（未実施・未検証）
テスト環境とは別Workerと別D1を使う。販売主体・正規の受取口座・税を含む最終価格・振込手数料・提供時期・返品/返金条件・問い合わせ窓口・法令上必要な表示を整備し、監査と実環境のテストを行ってから有効化する。BANK_DETAILS_JSON は Wrangler の secret put で設定（bank,branch,type,number,holder の文字列。numberは7桁）。TERMS_URL は公式サイトと同一HTTPS origin の実際の販売条件ページ。PAYMENT_MODE=bank, PAYMENT_ENABLED=true, LIVE_APPROVED=true の全条件が必要。口座情報は購入者に表示するため、秘密情報として隠す仕組みではない。
本番の設定と公開は運用担当者が行う。銀行口座や規約の未設定状態では本番を有効にしない。

## 安全設計と制約
- JPYの6通りの価格はサーバー・DBで固定。注文参照コードと照会トークンを分離し、D1に照会トークンのSHA-256のみ保存。ブラウザには照会トークンを保存する。ブラウザデータ削除や別端末では照会できない。トークンを他者と共有しない。注文履歴/アカウントは未実装。
- 同じ照会トークンの再送は同一注文。別タブ同時作成など異なるトークンでの重複注文までは防げない。注文番号、入金管理番号にはDB一意制約。入金確定と監査記録は同一SQLトランザクションのトリガーで処理。
- 注文は3日間有効。振込先は注文時点の設定を保持。期限後は画面に振込先を表示しない。取消・確定済みの状態は変更不可。監査ログはアプリ操作の記録であり、D1管理者による直接変更に対して改ざん不能ではない。
- レート制限・CORSは認証の代替ではない。公開前にボット対策、アクセス制御、運用監視、バックアップ、復旧、管理者権限の最小化を追加する。
- 現時点ではテスト用コードと銀行振込の基盤のみ。クレジットカード網への接続や独自の資金移動機関の運営は行わない。

## テスト
ルートから `node --test payments/test/*.test.mjs`。Node SQLite による台帳・トリガー・入金確認試験とWorkerのモック環境試験。Cloudflare D1実機、ブラウザ、実銀行入金の検証は別途必要。
