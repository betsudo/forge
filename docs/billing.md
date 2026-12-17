# Billing — disabled preview capability

The preview has no checkout, paid entitlement or automatic payment collection. `BILLING_ENABLED` is explicitly `false` in the reviewed production configuration. Authenticated `GET /v1/billing` reports disabled; checkout routes refuse requests. Turning the flag on alone does not provision Stripe or grant storage: the unconfigured path fails closed.

Recommended first integration is [Stripe-hosted Checkout](https://docs.stripe.com/checkout/quickstart) and the customer portal, keeping payment details off Forge. Start with a Stripe sandbox. The owner must choose business country/legal entity, settlement currency, price/cadence, tax/refund terms and provide the relevant Stripe account and protected credentials. Do not create live billing, accept contracts or charge a customer as part of this placeholder.

Before enabling: server-owned price IDs; a stable authenticated account-to-customer mapping; no client-supplied owner or quota; verified raw-body [webhook signatures](https://docs.stripe.com/events/manage-webhook-endpoints#signature-errors); unique durable event IDs and idempotent transaction updates; tolerance for duplicate/out-of-order events; explicit subscription/entitlement lifecycle; a fail-closed kill switch. A checkout return URL is not proof of payment. Keep test/live keys and webhook secrets separate, redact logs, and test cancellation, failed payments, replay and lost responses before enabling the feature.

Storage accounting remains authoritative and independent of billing UI. A future paid plan must not erase existing usage or silently repoint immutable publications. Pricing, billing integration and legal approval remain separate launch gates.
