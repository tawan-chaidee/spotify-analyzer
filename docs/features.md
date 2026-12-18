# Feature Map (`apps/web`)

Last verified: 2026-12-19 · Monorepo (`@spotify-suite/web` 0.5.2 · `@spotify-suite/core` 0.1.0)

This map connects user-visible web behavior to implementation and test locations under `apps/web/` (shared Spotify PKCE & HTTP transport live in `packages/core/`).

| Feature | Current behavior | Primary source | Verification |
| --- | --- | --- | --- |
| Startup bootstrap | Shows a loading page while checking shared data, OAuth callbacks, saved sessions, or logged-out state | `src/App.svelte`, `src/pages/LoadingPage.svelte` | `e2e/app.spec.ts`, `e2e/oauth.spec.ts` |
| BYO Spotify connection | User supplies a public Client ID and authorizes through Spotify PKCE | `src/services/auth.ts`, `src/services/spotify-app.ts`, `src/pages/auth/components/ClientIdSetup.svelte` | `tests/services/auth.test.ts`, `tests/components/client-id-setup.test.ts`, `e2e/oauth.spec.ts` |
| Owner Access | Secondary connection path for the deployment owner’s configured Client ID | `src/features/spotify/session.svelte.ts`, `.env.example` | `e2e/oauth.spec.ts`, `e2e/app.spec.ts` |
| Token lifecycle | Stores browser tokens, refreshes expiring access tokens, and retries an API request after a 401 | `src/services/auth.ts`, `src/api/spotify/client.ts` | `tests/services/auth.test.ts`, `tests/api/spotify/client.test.ts` |
| Track rankings | Top 50 tracks for 4 weeks, 6 months, and 1 year | `src/services/rankings.ts`, `src/services/dashboard.ts`, `src/pages/dashboard/listening/rankings/RankingList.svelte` | `tests/services/rankings.test.ts`, `tests/services/dashboard.test.ts`, `e2e/app.spec.ts` |
| Artist rankings | Top 50 artists for all three ranges with six-month versus one-year movement | `src/api/spotify/mappers.ts`, `src/services/dashboard.ts` | `tests/services/dashboard.test.ts`, `e2e/app.spec.ts` |
| Inferred album rankings | Groups top tracks by album and ranks with `Σ (N − track rank + 1)` | `src/services/albums.ts`, `src/services/dashboard.ts`, `src/pages/dashboard/listening/rankings/AlbumRankingMethod.svelte` | `tests/services/albums.test.ts`, `tests/services/dashboard.test.ts` |
| Listening spotlights | Shows the top track and top album for the selected range | `src/services/dashboard.ts`, `src/pages/dashboard/listening/overview/SpotlightGrid.svelte` | `tests/services/dashboard.test.ts`, visual tests |
| Listening statistics | Counts unique artists and albums, average duration, and explicit percentage | `src/services/dashboard.ts`, `src/pages/dashboard/listening/overview/StatsGrid.svelte` | `tests/services/dashboard.test.ts`, visual tests |
| Ranking insights | Shows cross-range overlap and release-year distribution for tracks | `src/services/dashboard.ts`, `src/pages/dashboard/listening/insights/InsightsPanel.svelte` | `tests/services/dashboard.test.ts` |
| Playlist library | Loads and paginates the user’s owned and followed playlists | `src/api/spotify/client.ts`, `src/features/dashboard/dashboard.svelte.ts`, `src/pages/dashboard/playlists/PlaylistWorkspace.svelte` | `tests/api/spotify/client.test.ts`, `e2e/app.spec.ts` |
| Playlist discovery | Search by name or owner, filter All/Owned/Followed, and sort by Spotify order/name/track count; shared dropdowns support mobile bottom sheets or popovers | `src/pages/dashboard/controls/PlaylistSelectors.svelte`, `src/ui/components/DropdownSelect.svelte`, `src/services/playlist-view.ts` | `tests/components/dropdown-select.test.ts`, `tests/services/playlist-view.test.ts`, `e2e/app.spec.ts` |
| Playlist details | Lazily loads playlist items for owned or collaborative playlists | `src/api/spotify/client.ts`, `src/pages/dashboard/playlists/PlaylistDetails.svelte` | `tests/api/spotify/client.test.ts`, `e2e/app.spec.ts` |
| Playlist permission recovery | Detects missing playlist scopes and offers a reconnect flow that returns to Playlist mode | `src/services/auth.ts`, `src/features/spotify/session.svelte.ts`, `src/App.svelte` | `e2e/app.spec.ts` |
| Ranking exports | Current and complete user-focused data as CSV or JSON without internal IDs, images, links, or technical flags | `src/services/export.ts`, `src/pages/dashboard/listening/exports/ExportPanel.svelte` | `tests/services/export.test.ts`, `e2e/app.spec.ts` |
| Playlist exports | Playlist-library metadata or selected-playlist tracks as CSV or JSON using readable names and rankings | `src/services/playlist-export.ts`, `src/pages/dashboard/playlists/PlaylistExportPanel.svelte` | `tests/services/playlist-export.test.ts`, `e2e/app.spec.ts` |
| Copy plus download | Exports download their file and copy content; clipboard failure does not block download | `src/services/export.ts`, `src/services/clipboard.ts` | `e2e/app.spec.ts` |
| Playlist filenames | Selected-playlist exports preserve the playlist name | `src/services/playlist-export.ts` | `e2e/app.spec.ts` |
| No-login sharing | Compresses track and artist snapshots into a share-safe URL fragment | `src/services/sharing/`, `src/App.svelte` | `tests/services/sharing.test.ts`, `e2e/share.spec.ts` |
| Shared dashboard | Opens the dashboard read-only without Spotify authentication | `src/App.svelte`, `src/pages/dashboard/DashboardPage.svelte` | `e2e/share.spec.ts` |
| Deterministic demo | Serves synthetic Spotify API data and artwork without credentials | `src/mocks/spotify-client.ts`, `public/test-fixtures/`, `scripts/` | `e2e/app.spec.ts`, `e2e/oauth.spec.ts` |
| Responsive visual system | Shared Svelte components and Spotify-aligned theme for desktop and mobile | `src/ui/components/`, `src/pages/`, `src/style.css`, `src/ui/styles.ts` | `e2e/visual.spec.ts` |
| Static deployment | Builds with Vite and deploys static assets through Cloudflare Workers | `.github/workflows/deploy.yml`, `apps/web/wrangler.jsonc` | GitHub Actions production run |

## Shared UI components

Prefer the existing components when extending a feature:

| Component | Use |
| --- | --- |
| `Button.svelte` | Native buttons and external links |
| `Card.svelte` | Bounded visual surfaces |
| `Panel.svelte` | Titled dashboard sections |
| `Selector.svelte` | Small mutually exclusive option groups |
| `InlineFeedback.svelte` | Success, information, warning, and error messages |
| `Artwork.svelte` | Spotify artwork with safe URL handling |
| `StatusBadge.svelte` | Compact status labels |
| `CheckboxField.svelte` | Native checkbox rows |

Typography and shared class helpers live in `src/ui/styles.ts`.

## Important product constraints

- Spotify’s top-items endpoint supports rolling approximate ranges, not calendar
  years.
- The app requests at most 50 top tracks and 50 top artists per range.
- Albums are inferred from top tracks and are not an official Spotify album
  ranking.
- Playlist items are available only for owned or collaborative playlists.
- The app does not create, edit, follow, or delete Spotify playlists.
- Shared snapshots do not include private playlist data.
