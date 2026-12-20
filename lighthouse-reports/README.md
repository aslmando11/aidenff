# Lighthouse results

Lighthouse 12.8, run locally against `npm run serve` (gzip on, like Cloudflare Pages), logged out with no league loaded. Phone = Lighthouse mobile preset (slow 4G, mid-range phone); desktop = desktop preset.

| Page | Phone: perf / a11y / best practices / SEO | Desktop: perf / a11y / best practices / SEO |
|---|---|---|
| home | 97 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| myteams | 95 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| import-yahoo | 98 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| rankings | 98 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| startsit | 98 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| trade | 100 / 98 / 100 / 100 | 100 / 100 / 100 / 100 |
| waivers | 98 / 98 / 100 / 100 | 100 / 100 / 100 / 100 |
| players | 95 / 98 / 100 / 100 | 100 / 100 / 100 / 100 |
| draft | 98 / 98 / 100 / 100 | 100 / 100 / 100 / 100 |
| advisor | 100 / 98 / 100 / 100 | 100 / 100 / 100 / 100 |
| settings | 98 / 98 / 100 / 100 | 100 / 100 / 100 / 100 |

The accessibility points not at 100 come from one rule ("skip links are not focusable"). It mistakes the hash-route tab links (`#home`, `#trade`, …) for skip links. Those are normal navigation links, and the real skip link (`Skip to content`) works.

To run it yourself: `npx lighthouse http://localhost:8788/#home --view`.
