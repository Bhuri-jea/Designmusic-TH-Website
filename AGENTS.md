# Design Music Website

## Project Commands

- Requires Node `24.x`; install locked dependencies with `npm ci --legacy-peer-deps`.
- Run the site with `npm run dev` and build it with `npm run build`.
- Preview a production build with `npm run preview`.
- Run Astro diagnostics with `npm run astro -- check`.
- Run native behavioral tests with `npm test`; no lint script is configured.

## Architecture

- Astro owns routes, server-side data loading, layouts, and page composition.
- Svelte 5 owns hydrated interactive components. Follow the existing `client:load` usage for browser-dependent widgets.
- [Layout.astro](src/layouts/Layout.astro) is the shared shell; [ProductLayout.astro](src/layouts/ProductLayout.astro) is the product detail shell.
- [cart.svelte.ts](src/store/cart.svelte.ts) exports the module-level cart singleton used by interactive purchase UI.
- Tailwind CSS 4 is loaded from [global.css](src/styles/global.css). Reuse existing utility classes such as `btn`, `card`, `badge`, and `alert`.
- Use Lucide Svelte icons from `lucide-svelte` where an icon is needed; follow [Navbar.svelte](src/components/Navbar.svelte) for the local pattern.

## Routing And Localization

- Supported locales are `en`, `ja`, `zh-CN`, and `th`. English is the unprefixed default; other locales use a URL prefix.
- Use [navigation.ts](src/utils/navigation.ts) for locale-aware links and [i18n/utils.ts](src/i18n/utils.ts) for translation lookup and fallback behavior.
- Localized home, about, and product-index routes live under `src/pages/[lang]/`; explicit locale pages also exist under `src/pages/ja/`, `src/pages/th/`, and `src/pages/zh-CN/`.
- Product detail paths use the database-backed renderer in `src/pages/[lang]/product/[slug].astro` and `src/pages/product/[slug].astro`. Published catalog products require no route edits or redeployment.
- Add UI strings to [ui.ts](src/i18n/ui.ts) for every supported locale when translations are available. English is the fallback for missing keys.

## Products And Content

- Supabase catalog tables and inventory are the authority for published product content, explicit SKU combinations, stock, prices, and packaged weight.
- Seller editing is at `/admin/products` and `/th/admin/products`; see [PRODUCT-MANAGEMENT.md](PRODUCT-MANAGEMENT.md).
- [products.ts](src/lib/products.ts) remains legacy reference content used by some collection views. Do not use its prices to authorize checkout.
- Preserve historical order snapshots and permanent SKU identities when changing the catalog. Archive products and SKUs instead of deleting them.
- Put static assets in `public/images/` and reference them with root-relative paths.

## Checkout And Auth

- Checkout is implemented in [checkout.ts](src/pages/api/checkout.ts) and requires `STRIPE_SECRET_KEY` for real Stripe requests.
- Treat all browser cart fields as untrusted. Checkout accepts canonical identifiers/options/quantity/locale/request key and derives prices on the server (en/zh-CN USD, ja JPY, th THB). Current pay-to-secure orders check stock before checkout and allocate atomically after verified payment; a paid shortage enters held seller review/refund. Preserve legacy order holds until verified resolution. A browser return never authorizes paid state; verified Stripe events or validated server-side provider reconciliation do.
- Auth uses `auth-astro` and stable Google provider subjects. Customer/admin APIs enforce server ownership/allowlists; `.env.example` documents protected configuration. Stock seeds remain zero until actual counts are known.

## Change And Validation Rules

- Payment team workflow: Aus (`docs/agents/Aus.md`, GPT-6.2 Sol) owns finance/payment decisions; Mai reviews customer scenarios and returns issues to Aus; Aus resolves and hands work to Pete for architecture, then Wal for implementation. See `docs/website-agent-plan.md` for current evidence and work status.
- The owner's 4 December 2026 instruction permits PC/Stripe access and website launch work for the Thailand business at `designmusic-th.com`. Do not cause real charges, refunds, transfers, payouts or paid-service costs. Use disposable test-mode transactions; open public payments only after launch readiness is evidenced and accepted by Aus. Existing authorization persists across handoffs.

- Keep edits focused and preserve the existing Astro/Svelte boundaries.
- When changing shared routes, translations, product metadata, or checkout, verify both the default English route and at least one prefixed locale.
- Run `npm run astro -- check` for type and Astro diagnostics, then `npm run build` for production-facing changes.
- Do not add secrets to source control; use `.env.example` as the reference for required environment variables.
