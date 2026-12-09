# Graduates site

The landing page, deployed as a Cloudflare Worker with static assets only (no script, no bindings), named `graduates`. Plain HTML and CSS with one small script for the live class line; it loads nothing from any other domain except the Graduates API. `/privacy` and `/terms` redirect to the pages the API serves from `packages/shared/src/legal.ts`, the same text the app shows.

```bash
cd site && npx wrangler deploy
```

Run it from this folder, so wrangler reads `site/wrangler.jsonc`. `_headers` sets a strict content security policy and `_redirects` sends `/privacy` and `/terms` to the API.

Fraunces (`public/fonts/`) is licensed under the SIL Open Font License 1.1 (`public/fonts/OFL.txt`). The screenshots in `public/img/` come from the app on a development build.
