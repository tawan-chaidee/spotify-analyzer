# Deployment & Release Automation

Last verified: 2026-12-19 · Monorepo (`@spotify-suite/web` 0.5.2 · `@spotify-suite/core` 0.1.0 · `spotify-curate` 0.2.0)

## 1. Web App Deployment (`apps/web` → Cloudflare Workers)

Spotify Top Explorer (`apps/web`) builds to static HTML, CSS, and JavaScript. Cloudflare Workers serves those assets from `apps/web/dist/`. There is no Worker API entry point, database, session service, or server-side Spotify token exchange.

```text
GitHub main (changes in apps/web/** or packages/core/**)
  → GitHub Actions (.github/workflows/deploy.yml)
  → npm ci
  → npm run verify
  → npm run build:core && npm run build:web
  → wrangler deploy (workingDirectory: apps/web)
  → Cloudflare Worker static assets
```

Production URL: `https://spotify-analyzer.tawan-jhaidee.workers.dev/`

### Local development (`apps/web`)

```bash
npm install
npm run dev:web
```

- Local URL: `http://127.0.0.1:8000/`
- Local Spotify callback: `http://127.0.0.1:8000/callback`

| Command | Application mode | Data | Auth |
| --- | --- | --- | --- |
| `npm run dev:web` | Live | Spotify Web API | Real PKCE |
| `npm -w @spotify-suite/web run dev:demo` | Demo | Synthetic fixtures | None |
| `npm -w @spotify-suite/web run dev:mock-auth` | Mock auth | Synthetic fixtures | Browser mock |

### Build output & Wrangler config

- Vite writes the deployable bundle to `apps/web/dist/`.
- Live builds strip `test-fixtures/` from `dist/`.
- `apps/web/wrangler.jsonc` configures worker name `spotify-analyzer`, assets `./dist`, and SPA fallback.
- `apps/web/.env.example` documents `VITE_SPOTIFY_CLIENT_ID` (public) and `VITE_SITE_URL`.

---

## 2. CLI & Core Publishing (`packages/curate` + `packages/core` → npm)

`packages/curate` (experimental) and `packages/core` are published independently of the Svelte web app so CLI/skill users never install Svelte, Vite, or Playwright.

- Workflow: `.github/workflows/publish-curate.yml`
- Triggers:
  - Push tag `curate-v*` (e.g. `git tag curate-v0.2.0 && git push --tags`)
  - Manual `workflow_dispatch` (defaults to `dry_run: true`)
- Steps: `npm ci` → `npm run verify` → `npm publish --access public --provenance` for `@spotify-suite/core` and `spotify-curate` (skipped cleanly if `NPM_TOKEN` is not configured) → auto-generated GitHub Release on tags (isolated job with `contents: write`).

---

## 3. GitHub Actions & Branch Protection

| Workflow | Trigger | Required Secrets / Vars |
| --- | --- | --- |
| `.github/workflows/ci.yml` | Push to `main`, PRs (3 parallel jobs: `verify`, path-aware `e2e`, `audit`) | None |
| `.github/workflows/deploy.yml` | Push to `main` (`apps/web/**`, `packages/core/**`) or manual | Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` · Vars: `VITE_SPOTIFY_CLIENT_ID`, `VITE_SITE_URL` |
| `.github/workflows/publish-curate.yml` | Tag `curate-v*` or manual | Secret: `NPM_TOKEN` (optional; publishes with `--provenance` when set) |

- All third-party GitHub Actions are pinned to immutable 40-char commit SHAs and kept current via `.github/dependabot.yml` (weekly grouped updates for `npm` and `github-actions`).
- `main` is protected by a GitHub Branch Ruleset requiring PRs, squash-merge, up-to-date branches, and all 3 CI checks (`verify`, `e2e`, `audit`) with no admin bypass.
- PRs touching only `packages/curate/**` or docs automatically skip Chromium setup in the `e2e` job while still satisfying the required check.

---

## 4. Release Validation & Rollback

```bash
npm run verify                          # 76 unit & integration tests (core + web + curate)
npm -w @spotify-suite/web run test:e2e  # 19 Playwright browser & visual regression specs
npm run eval:agent                      # Optional live multi-turn DeepSeek evals (4 journeys)
```

To roll back production web, revert the commit on `main` and push—GitHub Actions rebuilds and redeploys automatically. User Spotify tokens live in the browser and are unaffected by rollbacks.
