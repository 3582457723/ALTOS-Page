# ALTOS Store — Stripe only

New sales use Stripe live Checkout. The old bank/test-order creation API is permanently retired (POST /orders returns 410); the old D1 order records, audit history and historical lookup remain. No new bank instructions are returned. Do not migrate or recharge old orders automatically.

The payment ledger verifies signed Stripe events and independently retrieves the current session, line items, PaymentIntent and refund state. It records each event atomically and then requests the existing private License Server to issue one perpetual consumer license for a reconciled paid single-product order. Retries re-use the same order. Zero-total orders need manual review. Additional support cannot be sold until the private license core supports multiple line items. Enterprise is not connected yet.

See [STRIPE_INTEGRATION_TODO.md](../STRIPE_INTEGRATION_TODO.md) and [STRIPE_FULFILLMENT.md](STRIPE_FULFILLMENT.md) for coordinated setup. Preserve existing D1 and Worker names; apply migrations in order. Checkout remains disabled until authorized production configuration and verification are complete. No live charges or sandbox Stripe connections are needed for offline mock tests.

Run node --test payments/test/*.test.mjs with Node 24.
