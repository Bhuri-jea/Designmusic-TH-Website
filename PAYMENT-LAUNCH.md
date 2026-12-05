# Payment recovery changes — 18 November 2026

This branch fixes checkout attempt identity (shipping and international recipient/address), restart after provider-confirmed expiry, frozen approved catalog quote prices/names, quote lifetime validation before order linking, automatic shipping request size, twenty-line order/quote persistence, cancellation/restock recovery, external partial-refund adoption, and fair payment reconciliation.

The existing pay-to-secure policy is preserved: competing successful payments can put the unallocated order into seller review/refund. This change does not promise stock before payment or enable additional Stripe payment methods.

## Rollout

1. Back up the database and apply `supabase/migrations/202611180001_payment_launch_recovery.sql` before deploying this branch. The code depends on its reconciliation column/RPC and cancellation guards. The migration deliberately aborts if the preserved order constructor differs from the expected source; investigate drift rather than bypassing the guard.
2. Deploy the matching application revision. Check English and Thai checkout, shipping changes, corrected international addresses, expired sessions, manual quotes, cancellation and partial-refund recovery.
3. Confirm the deployment uses the intended live restricted key and matching webhook signing secret. Stripe Account status and live webhook destination were inspected as Active; that does not establish the deployed key/secret pair matches.
4. Complete checkout, signed delivery, stock allocation, shipment details, notification and refund checks with disposable orders in the isolated sandbox. The owner has prohibited real-money testing. After opening to real customers, observe the first genuine order through reconciliation.

No production migration, live charge, refund, or settings change was performed as part of this code change. Previously linked quotes without known sessions require seller investigation; do not clear uncertain payment links automatically.

## 5 December cancellation guard

The follow-up `202612040001_cancellation_restock_review.sql` has been applied to the Design Music production database. Supabase recorded it as version `20261204170856` (`cancellation_restock_review`). Do not replay it on that database under the filename's different version. The six-argument function was verified with confirmation defaulting to false and execution limited to the service role. Existing calls without confirmation can continue ordinary recovery. If payment arrived during cancellation, the seller must review restock through the updated interface before the refund can proceed.

Before the follow-up, the production function body matched the November migration. The earlier production migration history was empty even though the corresponding schema was present. Check the current schema and migration history together before applying any missing migration.

Supabase recorded `202612050001_quote_approval_service.sql` as version `20261205032358` (`quote_approval_service`). The deployed approval function now includes the carrier in new quote notification payloads. Execution remains restricted to the service role. Do not replay the migration on that database under the filename's different version.

## Verification

Use Node 24, `npm ci --legacy-peer-deps`, `npm test`, `npm run astro -- check`, and `npm run build`.

The new transactional SQL acceptance fixture is `supabase/tests/payment-launch-recovery.sql`. It covers external partial-refund adoption, exactly-once stock restoration, delayed payment/restock review, refund preparation guards, scheduler recovery guards, twenty-line persistence and RPC privileges. Run against a disposable database with the committed migrations applied.

Local SQL verification used disposable databases and dummy roles. Replay excludes the obsolete duplicate `202610120003_bookings.sql` and sample-stock `202610120003_inventory_one_each.sql`. The December follow-up also tested both cancellation/payment lock orderings with independent native PostgreSQL connections. The current payment recovery, refund acceptance and pay-to-secure stock fixtures pass.

The existing pickup-location test had an obsolete map URL and was aligned with the current configured workshop URL.

## Checkout pause and deployed account diagnostic — 5 December 2026

`PAYMENT_CHECKOUT_ENABLED` is a server-only control. Live checkout is enabled only when the normalized environment value is exactly `true`; test checkout defaults to enabled when unset. Explicit false or any other nonblank value pauses both modes with HTTP 503 `checkout_paused`. `getEnv` trims whitespace and treats blank values as unset, so a blank test-mode value follows the enabled default. This flag gates new checkout, manual shipping-quote payment and owned-order resume after authentication and ownership checks. It does not gate signed Stripe events, reconciliation, refunds, seller tools, or order history. Existing Stripe-hosted URLs and requests already in flight may still complete.

### Pause deployment procedure

1. Deploy a fresh application revision with `PAYMENT_CHECKOUT_ENABLED=false` in each intended Vercel environment. Environment changes only affect newly deployed revisions.
2. Check older routable deployments and aliases for an older checkout path before announcing the pause. Do not assume the latest deployment replaced every alias.
3. Privately compare open Stripe Checkout Sessions in the intended account with local pending orders that have attached sessions and orders whose session/payment outcome is uncertain. Preserve uncertain hosted links for seller investigation; do not expire, unlink, or rewrite them automatically.
4. Keep signed webhook delivery and scheduled reconciliation running. Watch them until pending and uncertain orders reach a verified terminal state; investigate exceptions or missing signed deliveries before enabling checkout again.
5. The local `.env.example` uses `PAYMENT_CHECKOUT_ENABLED=false`. To resume live checkout, set it exactly to `true` with the approved live payment configuration and deploy a fresh revision after the pause checks are complete.

The seller-only `GET /api/admin/stripe-account-status` diagnostic uses the deployed `STRIPE_SECRET_KEY` and reports a narrow projection against the owner-selected account reference embedded in server code. It remains available while checkout is paused. Expected production evidence is matching account, live mode, matching mode, `TH`, `thb`, enabled charges and payouts, active card payments, and clear requirements. The endpoint returns unknown (`null`) when evidence is incomplete; unknown does not count as a match or a launch recommendation. Keep checkout paused until Aus reviews the capability/requirements evidence and matching webhook signing configuration. No account ID, provider requirement details, secret, or blanket readiness verdict is returned to the browser.

No checkout pause deployment or production account endpoint request was performed as part of this code change. Deployment alias checks, private Session reconciliation and acceptance of the account diagnostic remain rollout actions.

The dependency update removes the previously flagged `proxy-addr` and `shell-quote` critical findings. The npm lockfile is the source for installs. The override keeps `@vercel/routing-utils` on patched `path-to-regexp` 6.3.0 until its upstream dependency pin is updated. Both the full npm audit and the production-only audit reported zero known vulnerabilities on 19 November 2026.

## Google Apps Script scheduler check

On 6 December 2026, the Apps Script execution history for `DesignMusic website` showed 50 consecutive successful time-driven executions of `processWebsiteJobs`, spaced five minutes apart. The latest displayed run logged zero claimed, sent, failed or deferred outbox jobs. This establishes that the trigger resumed reaching the website after the generic Google server error reported on 3 December. The notification gives no specific cause. No manual production job was run and no trigger code was changed.

For a recurring failure, open **My Executions** in Google Apps Script and compare the failed run's Cloud logs with adjacent runs. The scheduler logs sanitized job counts. A scheduler HTTP error identifies the website response status. A request failure without an HTTP status requires checking Google Apps Script service health and the website request logs for the same time. Keep the normal five-minute trigger in place while investigating recurring failures.
