<!-- @cribl/apps:managed:begin -->
@AGENTS.md

## Claude Code — Capra pages

You do not have Capra memorized. Before any UI/page work:
1. WebFetch <https://capra.cribl.io/llms.txt>
2. Follow the absolute Page Templates URL from that index (WebFetch it).
3. Follow the absolute URL for the chosen template page.

Do not implement a page from generic React/frontend patterns. If the template is unclear, ask.

If WebFetch is unavailable, fall back to `curl -fsSL <url>` via Bash for the same fetches.
<!-- @cribl/apps:managed:end -->

## Smoke Testing Against Cribl Cloud

This project has three layers of smoke tests that run against a live cribl.cloud instance.
Credentials are in `.env.test` (gitignored, never committed).

### Layer 1: API Smoke Tests (fastest, no deploy needed)

Verifies every Cribl REST API endpoint the app depends on is reachable and returns the expected data shape.

```bash
npm run test:smoke:api
```

### Layer 2: Package + Deploy Tests

Builds the .tgz, uploads it to the Cribl instance, and verifies it installs.

```bash
npm run test:smoke:deploy
```

### Layer 3: E2E Browser Tests (Playwright)

Logs into cribl.cloud, navigates to the installed app, and verifies it renders correctly.
Requires `CRIBL_EMAIL` and `CRIBL_PASSWORD` in `.env.test`.

```bash
npm run test:e2e
```

### Run All Smoke Tests

```bash
npm run test:smoke    # Layers 1 + 2
npm run test:e2e      # Layer 3
```

### After Making UI Changes

Run at minimum Layer 1 to verify API contracts haven't broken. For visual changes, run Layer 3.
For deploy verification after any change, run Layer 2.

### Deploy Script

```bash
npm run deploy                        # deploys as 0.0.0-dev
npm run deploy -- --version 1.2.3     # deploys with explicit version
```
