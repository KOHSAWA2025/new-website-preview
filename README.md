# Os' LAB official website

Next.js website in English (`/en`) and Japanese (`/ja`). Requires Node.js 20.9 or later.

## Run it locally

```sh
npm install
cp .env.example .env.local
npm run dev          # http://localhost:3000
```

With `MAIL_PROVIDER=outbox`, submitted forms send nothing. The emails are written to `.outbox/` as HTML and text files.

## Edit the content

All texts are in `content/*.yaml`, written as `English || 日本語`. Put a value in quotes if it contains a comma, colon or `#`.

| File | Contents |
| --- | --- |
| `pricing.yaml` | Membership prices (excluding tax), application fee, consumption tax rate and exchange rate. The only place to change them |
| `company.yaml` | Company information, carried over from the previous website |
| `cloud-lab.yaml` | Cloud Lab page, 13-stage procedure, service list |
| `precision-health.yaml` | Precision Health, 10-stage procedure, tiers, refund policy |
| `products.yaml` | Products. Add an entry to `items` and its page is created |
| `forms.yaml` | Form labels, confirmation messages and emails |
| `legal.yaml` | Privacy policy, legal notices, commercial transactions disclosure |
| `site.yaml` | Navigation, footer, address, division names |

`npm run check` finds missing translations and broken YAML. It also runs before every build.

The Os' Note legal pages under `/osnote/` are linked from the App Store. Their addresses must not change. Their texts are in `src/osnote/copy.ts`.

## Check before publishing

```sh
npm run typecheck
npm test
npm run build && npm start
node scripts/audit.mjs http://localhost:3000   # every page, four widths, all links; needs Google Chrome
```

## Publish on Vercel

Set these under Settings > Environment Variables: `MAIL_PROVIDER=smtp`, `INQUIRY_TO`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`. Until they are set, the forms show an error and accept nothing.

Structure and future integrations: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
