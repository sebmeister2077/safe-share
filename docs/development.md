# Development guide

Everything needed to build, run, test and ship safeshare. Commands are run inside `backend/` or `client/` (there is no root `package.json`). Examples use PowerShell; the primary dev environment is Windows.

## Prerequisites

- Node.js 20+ (CI uses 20; 22 also works) and npm.
- A Chromium-based browser for manual WebRTC testing.

## Setup

```powershell
cd backend; npm ci
cd ..\client; npm ci
```

### Environment variables

**Client** — `client/.env` (gitignored; values are baked in at build time, only `PUBLIC_*` reach the browser):

| Variable | Example | Notes |
| --- | --- | --- |
| `PUBLIC_API_URL` | `http://localhost:3000` | Signalling server. Also feeds the CSP `connect-src`. If unset (or `localhost` in production), the client uses `window.location.origin`. Production: `https://sahe-file-share.fly.dev`. |

**Backend** — process env or `backend/.env`:

| Variable | Example | Notes |
| --- | --- | --- |
| `PORT` | `3000` | |
| `NODE_ENV` | `production` | In production an unset `CLIENT_URL` denies every browser origin. |
| `CLIENT_URL` | `https://safeshare.live` | Comma-separated browser-origin allow-list for CORS **and** WebSocket upgrades. Unset outside production ⇒ any origin. |
| `CLIENT_IP_HEADER` | `Fly-Client-IP` | Header (set by the edge proxy, not spoofable) carrying the client IP for per-IP limits. Takes precedence over `TRUST_PROXY`. |
| `TRUST_PROXY` | `false` | `true` behind a single trusted proxy: use the right-most `X-Forwarded-For` hop. |
| `SMTP_URL` | `smtps://user:pass@smtp.example.com:465` | Secret (`fly secrets set`). Enables the hourly CSP-violation digest email; unset ⇒ the digest is only logged. Never logged. |
| `SMTP_FROM` | `safeshare <reports@safeshare.live>` | Optional sender address for the digest; defaults to `CSP_REPORT_EMAIL_TO`. |
| `CSP_REPORT_EMAIL_TO` | `security@safeshare.live` | Digest recipient (default `security@safeshare.live`). |
| `CSP_REPORT_EMAIL_ENABLED` | `false` | `false` turns the digest email off (reports are still accepted and the digest is logged). Any other value or unset ⇒ email is sent when `SMTP_URL` is set. |
| `POSTHOG_PROJECT_TOKEN` | `phc_…` | Enables the hourly usage totals (see [Usage analytics](#usage-analytics)). Unset ⇒ nothing is counted or sent. Only project tokens are accepted, never a personal `phx_` key. |
| `POSTHOG_HOST` | `https://eu.i.posthog.com` | PostHog ingestion host; must match the project's region (`https://us.i.posthog.com` for US). Default EU. |

## Running locally

```powershell
# terminal 1
cd backend; npm run start:dev          # http://localhost:3000, watch mode
# terminal 2
cd client; npm run dev                 # http://localhost:5173, Vite SSR dev server
```

Open `/share/<anything>` in one tab and paste the generated link into another. `npm run dev` does **not** apply the CSP plugin and has dev-only timing; use the preview flow below for anything security- or performance-sensitive.

## Production-like end-to-end run (preview)

This is the most faithful local test: production bundle, real SSR, the security-headers plugin (nonce CSP, HSTS) active.

```powershell
# backend, allowing only the preview origin
cd backend; npm run build
$env:CLIENT_URL = 'http://localhost:4173'; $env:NODE_ENV = 'production'; node dist/main.js

# client (separate terminal)
cd client; npm run build.client; npm run build.preview
npx vite preview --port 4173 --strictPort
```

Checks worth doing after relevant changes:

- `curl.exe -sI http://localhost:4173/share/x/` shows `content-security-policy` with a fresh `'nonce-…'` per request and `strict-transport-security`.
- Browser console on share/receive pages shows no `Content Security Policy` violations during a High-tier transfer (exercises McEliece/liboqs WASM).
- Origin enforcement: `curl.exe -s -o NUL -w "%{http_code}" -H "Origin: https://evil.example" "http://localhost:3000/socket.io/?EIO=4&transport=polling"` → `403`.
- Text transfer (relay and peer-to-peer), file transfer, receiver reload, backend restart (both sides should rejoin), wrong/expired code (receiver shows "link expired").

The text-transfer part of this is automated: `cd client; npm run test.e2e` (Playwright, Chromium) builds the preview, starts the backend on :3000 and the preview on :4173 (reusing servers already listening there — stop stale ones first), sends a secret from `/share/<id>` to the generated link in a second browser context, and fails on any CSP violation or page error. First run: `npx playwright install chromium`.

CSP reporting: pages report violations to `<PUBLIC_API_URL>/csp-report` (`report-to` in Chromium, `report-uri` elsewhere). Without `SMTP_URL` the backend logs one sanitized digest per hour. To exercise the endpoint by hand, POST one of the bodies from `backend/src/csp-report/csp-report.spec.ts` with `Content-Type: application/csp-report` (send it from a file with `--data-binary @file`; PowerShell strips quotes from inline JSON) and expect `204`.

## Tests, lint, type-check

| | Client | Backend |
| --- | --- | --- |
| Unit tests | `npm test` (Vitest; `src/**/*.test.ts`; config `vitest.config.mts` without Qwik plugins) | `npx jest --runInBand` (`src/**/*.spec.ts`; `src/...` alias mapped in `package.json`) |
| Type-check | `npm run build.types` | `npm run build` |
| Lint | `npx eslint "src/**/*.ts*"` — warnings are pre-existing; errors must be 0. `npm run lint` always exits 0, don't rely on it | `npm run lint` (applies fixes) |
| Audit | `npm audit --omit=dev --audit-level=high` | same |

Existing suites: `receiverAuth.test.ts` (MAC), `payload.test.ts` (multi-signature wire format incl. signer stripping, context binding, file metadata), `securityHeaders.test.ts` (CSP); `gateway.spec.ts` (join codes, room/role scoping, reconnect re-announce), `abuse-control.service.spec.ts` (client IP), `analytics.spec.ts` (totals contain only fixed fields, retry). Dilithium, Falcon and MAYO keygen/signing run in Vitest, so prefer real signatures over mocks (SPHINCS+ also works but takes ~5 s per signature).

## CI and deployment

- **CI** — `.github/workflows/ci.yml` on every PR and push to `main`: for each package `npm ci`, production audit, type-check, lint (client), tests, build; plus the Playwright `e2e` job.
- **Backend deploy** — `.github/workflows/main_sfs-dev-api.yml` on push to `main` touching `backend/**`: build, test, `flyctl deploy` (app `sahe-file-share`, config `backend/fly.toml`, secret `FLY_API_TOKEN`). Fly polls `GET /health` and restarts a hung machine. Set `SMTP_URL` (and optionally `SMTP_FROM`) with `fly secrets set` to email CSP digests.
- **Client deploy** — production is `https://safeshare.live`, deployed automatically by Vercel's git integration (confirmed by the owner; build settings live in the Vercel project). Responses reach users through Cloudflare, and the repo also keeps a Cloudflare Pages build (`adapters/cloudflare-pages`, `npm run deploy` → `wrangler pages deploy ./dist`). Keep security headers in the app (`routes/plugin@security-headers.ts`), not in host config. After a deploy, verify with `curl -I https://safeshare.live/`.
- Protocol changes (socket payloads, wire envelope, MAC input) require deploying backend and client together.
- Actions are pinned to commit SHAs. Dependabot version updates are disabled (no `.github/dependabot.yml`), so bump dependencies and action SHAs by hand: check `npm audit` in both packages and update the pinned SHAs periodically.

### CSP digest email

Free setup with Cloudflare Email Service (the domain's DNS is already on Cloudflare). On the free plan it only sends to **verified destination addresses**, which is all the digest needs; those sends don't count against any quota.

1. Dashboard → **Email Service → Email Routing → Destination Addresses**: add the inbox that should receive digests (e.g. a personal address) and click the verification link Cloudflare emails.
2. **Email Service → Email Sending**: onboard `safeshare.live` (Cloudflare adds the SPF/DKIM DNS records).
3. Create an API token with the **Email Sending: Edit** permission (account-owned recommended).
4. Set the secrets — the SMTP username is the literal `api_token`; the recipient must be the verified address from step 1 (a routed address such as `security@safeshare.live` is not one):
   ```powershell
   fly secrets set SMTP_URL="smtps://api_token:<API_TOKEN>@smtp.mx.cloudflare.net:465" SMTP_FROM="reports@safeshare.live" CSP_REPORT_EMAIL_TO="<verified inbox>"
   ```
   Secrets override the `CSP_REPORT_EMAIL_TO` default in `fly.toml`. Setting secrets restarts the machine.
5. Check `fly logs`: no "SMTP_URL not set" line at startup; after a report, an hourly `[safeshare] N CSP violation report(s)` line marks a sent digest.

Pause emails at any time with `fly secrets set CSP_REPORT_EMAIL_ENABLED=false` (reports keep being accepted and logged); `fly secrets unset CSP_REPORT_EMAIL_ENABLED` turns them back on.

### Usage analytics

The backend counts room and send activity and sends hourly totals to PostHog (`backend/src/analytics/`). No analytics script, cookie or CSP origin is added to the browser. Peer-to-peer sends never reach the server, so the sender's page reports two fixed labels over the existing socket: `content` (`text`/`file`, in `SendStarted` and `SendCompleted`) and `route` (`p2p`/`relay`, in `SendCompleted`).

| Event | Counts | Caveat |
| --- | --- | --- |
| `safeshare_connections` | Sockets opened | Reloads and reconnects count again; a normal transfer has two |
| `safeshare_rooms_created` | Rooms created | A sender reload or reconnect creates the room again; before the `/share` redirect, crawlers rendering the share page also created rooms (see [Crawlers and room pages](#crawlers-and-room-pages)) |
| `safeshare_receivers_joined` | Receivers admitted with a valid code | |
| `safeshare_joins_rejected` | Expired or invalid links | |
| `safeshare_sends_started` | Clicks on Send that began a transfer, by `encryption` (`fast`, `medium`, `high`) and `content` (`text`, `file`) | Includes sends that later fail or are cancelled |
| `safeshare_sends_completed` | Sends the sender's browser finished, by `content` and `route` (`p2p`, `relay`; files are always `p2p`) | Means "sent", not "decrypted by the receiver" |
| `safeshare_sends_cancelled` | Sends the sender aborted | Failed sends ≈ started − completed − cancelled |

An unrecognised label value is counted as `unknown` (e.g. a tab still running an older client).

#### Crawlers and room pages

Opening `/share/<id>` in any browser that runs JavaScript creates a room, and that includes JS-rendering crawlers. So the site never puts a room id in server-rendered HTML: links go to `/share` (`client/src/routes/share/index.tsx`), which redirects to a fresh `/share/<id>` with `Cache-Control: no-store`. The links also carry `rel="nofollow"`, and `client/public/robots.txt` disallows `/share` and `/receive/`. Cloudflare's managed robots.txt adds its rules in front of this file, and the longer `Disallow` path wins over its `Allow: /`. Until 2027-01 the header linked to a random `/share/<id>` on every render, which inflated `rooms_created` with rooms nobody joined.

Each event is one total for the hour, so **chart the sum of the `count` property**, not the number of events or unique users: *Insights → Trends → event → Property value (sum) → `count`*, with a breakdown by `encryption`, `content` or `route`.

Setup (the PostHog project can be shared with other apps: every event has the `safeshare_` prefix and `app: "safeshare"`):

1. Deploy the client first, so `/privacy` describes the totals before any are sent.
2. Copy the project token (`phc_…`) from PostHog *Settings → Project*, and check that `POSTHOG_HOST` in `fly.toml` matches the project's region.
3. `fly secrets set POSTHOG_PROJECT_TOKEN="phc_..."` (restarts the machine). `fly logs` then shows `[Analytics] Sending hourly totals to …`. The first totals arrive after an hour, or at the next restart.

A well-formed token from the wrong project or region is still answered with `200`, so if nothing shows up, check those first. Totals are kept in memory and retried while PostHog is unreachable; a crash loses at most the current hour plus anything still queued. `fly secrets unset POSTHOG_PROJECT_TOKEN` turns analytics off.

**Dashboard.** `backend/scripts/posthog-dashboard.mjs` creates a "safeshare usage" dashboard with a chart for every total above: texts vs files, peer-to-peer vs relay, encryption levels, send outcomes and success rate, rooms/joins/sends, connections, rejected joins. Running it again updates the charts it finds by name on that dashboard and never touches other dashboards. It needs a personal API key (*Settings → Personal API keys*) with only **Dashboard** and **Insight** read/write access; delete the key afterwards.

```powershell
cd backend
$env:POSTHOG_PERSONAL_API_KEY = Read-Host 'phx key'   # keeps the key out of the shell history
$env:POSTHOG_PROJECT_ID = '<number in your PostHog URL>'
# US projects only: $env:POSTHOG_APP_HOST = 'https://us.posthog.com'
node scripts/posthog-dashboard.mjs
Remove-Item Env:POSTHOG_PERSONAL_API_KEY
```

To count something new, add it to `backend/src/constants/analytics.ts`, add a chart to `backend/scripts/posthog-dashboard.mjs` and update `/privacy`. Never pass ids, IPs, sizes or client-supplied strings to `AnalyticsService`.

## Common tasks

**Add a socket event**
1. Add it to `backend/src/enums/SocketEventTypes.ts` and `client/src/enums/SocketEventTypes.ts`.
2. Handler in `backend/src/gateway/gateway.ts`: `abuseControl.consume` → `requireSenderRoom`/`requireReceiverRoom` → validate payload → emit within that room only. Add a rate limit in `backend/src/constants/abuse.ts` if the default doesn't fit.
3. Client listener registered before any emit; consider reconnect behaviour.
4. Test in `gateway.spec.ts`; document in `docs/room-lifecycle.md`.

**Add an encryption algorithm** — touch every place that switches on `EncryptionTypes`:
`enums/encryptionTypes.ts` (enum + label), `enums/encryptionDuration.ts` (tier mapping + cost estimate), `enums/encryptionFamilies.ts`, `utils/encryption/cryptoLazy.ts` (lazy loader), `encryptData.ts`, `decryptData.ts`; for KEMs also `handlePrepareEncription.ts` (`encryptionsThatRequireInput`), `prepareKeyGens.ts`, `kemCombiner.ts`, the public-key switch in `routes/share/[roomId]/index.tsx` and the two decrypt-option switches in `routes/receive/[roomId]/index.tsx`. CommonJS libraries must be added to `ssr.external` in `client/vite.config.ts`. Run a full transfer on every tier that includes it.

**Change a size limit** — edit both `client/src/constants/transportLimits.ts` and `backend/src/constants/transportLimits.ts`, and `docs/size-limits.md`.

**Change the look (colours, radii, type)** — edit the design tokens (CSS variables) in `client/src/global.css`. `tailwind.config.js` maps its theme onto those variables (`bg-bg-card`, `border-line`, `text-fg-secondary`, `text-accent-text`…), so Tailwind classes and component CSS stay in sync; don't hard-code colours. Styles shared by the share and receive pages live in `client/src/styles/room.css` (loaded with `useStylesScoped$` next to each page's own `styles.css`). Fonts (Inter, JetBrains Mono) are self-hosted through `@fontsource-variable/*`, imported in `root.tsx`. Qwik's automatic preloading of every font file is disabled (`disableFontPreload` in `vite.config.ts`); `components/router-head/router-head.tsx` preloads just the Inter Latin subset, so update that import if the body font changes. Keep muted text at WCAG AA contrast (≥ 4.5:1 on `--bg-card`) and use colour, not opacity, for inactive states.

## Troubleshooting

- **Edits from scripts show `?` instead of `—`, `…`, `→`:** PowerShell pipes re-encode non-ASCII. Write the script to a UTF-8 file and run it, or use an editor.
- **CRLF vs LF noise:** git stores LF, Windows checkouts use CRLF; expected.
- **"Lost connection to the server" toast:** socket.io gave up after 5 reconnect attempts; reload.
- **Receiver says the link expired:** codes last 5 minutes; copy a fresh link from the sender page.
- **Receive page says the link doesn't identify the sender:** the link lacks `fp`/`fp-mode` (e.g. hand-edited); signing is mandatory.
- **Preview returns 404 / connection refused right after start:** wait for `vite preview` to print its URL.
- **CSP blocks a `data:font/woff2` URL:** Vite inlines small assets as `data:` URIs, which `font-src 'self'` rejects. `build.assetsInlineLimit` in `client/vite.config.ts` keeps fonts as files; don't loosen the CSP instead.
- **`client/.vercel/output`** is a stale local artifact from an old Vercel adapter; ignore it.
