# Kindred Paws Studio

A responsive headless Shopify storefront for commissioned pet portraits. The project includes a Cloudflare Worker backend for Sites and a local Node 24 server that uses SQLite and private filesystem storage.

## Run locally

```sh
npm test
npm start
```

Visit http://localhost:3000. The local server initializes the schema and stores records under ignored `data/`. For a configured environment, use `node --env-file=.env src/local.js`. `npm run build` produces the Sites Worker in `dist/server/index.js`.

## Connect Shopify

1. Create the Classic Oil, Soft Watercolor, and Bold Acrylic products in Shopify. Create and publish three sizes for each on the storefront channel: 8 × 10, 12 × 16 and 16 × 20 inches.
2. Enable Shopify Payments or another supported payment provider and configure shipping, taxes, markets, and merchant policies in Shopify.
3. Set the environment variables from `.env.example` on the backend. Map all nine keys in `SHOPIFY_VARIANTS` to published ProductVariant GIDs. Keep credentials in deployment secrets.
4. Verify checkout using Shopify test mode. The storefront uses Shopify variant prices and availability in configured mode. Shopify owns payment processing and paid orders. The preview uses example USD prices and keeps checkout disabled.

The checkout includes the commission reference, pet name, and optional artist notes on each line item. For a paid order, staff can use that reference to retrieve the original photo, send the proof to the buyer, and fulfill after approval. The paid order and fulfillment records are in Shopify; proof review is a staff workflow.

## Studio operations

Set a secret `ADMIN_ACCESS_TOKEN` of at least 32 characters. Use an Authorization bearer header to access:

- `GET /api/admin/photo/{commission-reference}` to retrieve the private reference photo.
- `GET /api/admin/leads` to retrieve newsletter signups and timestamps. Follow `next` via the URL-encoded `after` query parameter to page through the export.

Newsletter signup stores consent and deduplicates the email address. Campaign sending is independent of the storefront. Apply `migrations/0001_initial.sql` to the hosted D1 database before serving traffic. The Worker expects D1 as `DB` and R2 as `BUCKET`. Keep uploaded references private and define a merchant retention policy before enabling public traffic.

## Launch content

The brand, pricing, gallery and promotional videos are sample storefront content. Portfolio imagery is generated and the clips are motion edits of those illustrative samples. Replace or supplement them with approved portfolio pieces and footage once artists are confirmed. The ordering flow draws on [Crown & Paw’s photo upload and proof process](https://crownandpaw.com/pages/lp) and [Shopify’s hosted checkout handoff](https://shopify.dev/docs/api/storefront/latest/mutations/cartcreate).
