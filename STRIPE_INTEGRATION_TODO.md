# Stripe Checkout integration — remaining setup

Scenario B: the current main branch has the independent ALTOS Pay bank-transfer ledger, but no Checkout Session creation call. The old Stripe PR #29 was closed without merging. This integration adds a separate, disabled-by-default test endpoint to the existing Cloudflare Worker; it does not replace the bank-transfer flow.

## Values to Replace

The following values are placeholders or settings that must be reviewed before enabling Checkout.

**Files containing placeholders:**
- [payments/src/worker.mjs](payments/src/worker.mjs)

| Field | Current Value | What to Set |
|---|---|---|
| mode | `payment` | Keep for ALTOS one-time purchases; use `subscription` only for a recurring product with a recurring Stripe Price. |
| DOMAIN | `http://localhost:3000` (fallback; explicit configuration required) | The actual HTTPS site base, including the GitHub Pages repository path when applicable. Use the same origin as `SITE_BASE`. |
| success_url | `${DOMAIN}/success?session_id={CHECKOUT_SESSION_ID}` | Replace with an actual deployed success-page URL. Keep the literal session ID template. The page does not currently exist as part of this integration. |
| cancel_url | `${DOMAIN}` | Set the real return/purchase page URL, including any necessary path. |
| line_items[0][price] | `price_...` | Replace with a real test-mode Stripe Price ID from [Stripe Dashboard](https://dashboard.stripe.com/test/prices). For production, use the corresponding live Price and implement a server-side product allowlist. |
| line_items[0][quantity] | `1` | Confirm this matches the one-license purchase. |

The placeholder Price and missing DOMAIN deliberately cause HTTP 503 before contacting Stripe. The endpoint currently uses a single fixed Price and does not read a client-supplied price, amount, edition or quantity. Before wiring the real store to it, implement server-side mapping for Standard, Pro, SCreator and optional extended support.

## Configured Parameters

**Files containing Checkout Studio parameters:**
- [payments/src/worker.mjs](payments/src/worker.mjs)

| Parameter | Value |
|---|---|
| ui_mode | `hosted_page` |
| billing_address_collection | `auto` |
| phone_number_collection.enabled | `false` |
| automatic_tax.enabled | `true` |
| allow_promotion_codes | `true` |
| payment_method_collection | `always` in subscription mode only; omitted in payment mode as required by the supplied rule |
| submit_type | `pay` |
| saved_payment_method_options.payment_method_save | `enabled` |
| integration_identifier | `hosted_web_0001` |
| origin_context | `web` |

Additional API prerequisite: `customer_creation=always` in payment mode so customers can opt in to saving a payment method without an existing Stripe Customer ID. No previous parameters were removed.

## Setup and next steps

1. Prepare Stripe test mode and obtain the test secret key from [API keys](https://dashboard.stripe.com/test/apikeys). Never put a secret key in GitHub, HTML, browser JavaScript or chat.
2. Use the existing Worker configuration and setup in [payments/README.md](payments/README.md) and [payments/wrangler.example.toml](payments/wrangler.example.toml). The existing D1 and rate-limit bindings remain unchanged.
3. In the untracked Worker configuration, set `DOMAIN` to your deployed HTTPS site base and keep `STRIPE_CHECKOUT_ENABLED` disabled until the other placeholders are replaced. Set the secret with `npx wrangler secret put STRIPE_SECRET_KEY` in the payments directory. No new SDK or environment loader is needed; the Worker uses native fetch and form-encoded Stripe REST parameters. A publishable key is not required by this server-only hosted flow.
4. API version: no SDK is installed in this integration and no Stripe-Version header is sent. `hosted_page` is the requested default when an SDK version cannot be established. Verify the Stripe account's effective API version supports `hosted_page`, `integration_identifier` and `origin_context`. If later adopting an SDK below 21.0.0, follow the supplied rule and use `hosted`; SDK 21.0.0 or newer uses `hosted_page`. Do not guess or silently pin an API version.
5. Create test Prices in the Dashboard, configure Stripe Tax (registrations, product tax codes, inclusive/exclusive price behavior), and configure eligible promotion codes. The final total can differ from the original bank-order catalog because taxes and discounts are enabled.
6. After replacing placeholders, deploy a test Worker with `STRIPE_CHECKOUT_ENABLED="true"`. The endpoint deliberately rejects live secret keys. The existing purchase UI remains bank-transfer-only. Connect a separate card-checkout button and implement the real success/cancel destinations before offering this flow to customers.

### Flow and test

POST `/api/create-checkout-session` on the Worker with JSON `{"token":"4d2ca4e1-8385-4fb7-83e1-ec1302343210"}` (generate a fresh random UUID v4 per intended checkout and reuse it only for retries of that checkout). The existing CORS allowlist and order rate limiter apply. Send the configured site Origin and Content-Type: application/json. The endpoint calls Stripe server-side and returns JSON containing `session_id` and `url`; a browser client must navigate to that returned HTTPS Checkout URL. JSON is used rather than an HTTP redirect because the existing frontend and Worker are separate origins.

For a successful test, use Stripe's test card 4242 4242 4242 4242, any future expiration date and a test CVC (for example 123). For a declined test, use 4000 0000 0000 0002. Never use real card details in test mode. Test cancellation, retries, tax and discount calculations, and card-saving consent. See [Stripe testing](https://docs.stripe.com/testing).

### Before production or fulfillment

- This is a Session creation endpoint only. No Stripe webhook, fulfillment, customer-account mapping, or Stripe order tracking exists on current main. The bank-transfer schema has no Stripe customer/session mapping and cannot safely record Stripe totals with automatic taxes or promotion codes; it was not changed. Persist Stripe Customer/Session IDs against a future authenticated customer/order model, and retrieve them only for the authenticated owner. Subscription IDs are needed only if recurring products are added.
- Add a signature-verified webhook using `STRIPE_WEBHOOK_SECRET` (from [Webhooks](https://dashboard.stripe.com/test/webhooks)); verify session ownership, mode, payment status, currency, line items and final totals before idempotent fulfillment. Handle asynchronous payment methods and refunds. Do not mark orders paid or issue licenses from the success URL alone. Keep Stripe and bank orders distinct until the ledger explicitly supports both.
- Add access controls, bot protection, durable reconciliation, privacy notices and saved-payment consent handling, and review sales/return terms. Validate taxes, discounts and product prices with the business owner. Do not remove the test-key guard or enable live payments before completing this work and real integration tests.
- Existing independent payment behavior and schema remain unchanged; no API keys or actual payment resources have been created.

### Project structure

Modified:
- [payments/src/worker.mjs](payments/src/worker.mjs) — one additional server-side route and Checkout Session request.

New:
- [STRIPE_INTEGRATION_TODO.md](STRIPE_INTEGRATION_TODO.md) — this document.

Resources: [Stripe support](https://support.stripe.com), [Stripe MCP](https://docs.stripe.com/mcp), [Checkout Session API](https://docs.stripe.com/api/checkout/sessions/create), [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment).
