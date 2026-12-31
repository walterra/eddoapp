# UI E2E Tests (Playwright)

Browser tests in `e2e/ui/` drive the real Eddo UI against dev-mode servers.

## Running the full suite (CI and self-contained local runs)

```bash
pnpm test:e2e:ui:install   # one-time: downloads the Chromium browser
pnpm test:e2e:ui           # starts CouchDB testcontainer + servers, runs all specs
```

`scripts/run_ui_e2e_tests.ts` owns the lifecycle: CouchDB testcontainer,
`COUCHDB_URL` export, and teardown. Playwright starts the Vite (5173) and
web-api (3000) dev servers, reusing servers already running on those ports.

## Running individual specs against a persistent stack

For iterative work (and parallel runs), keep one stack up and point Playwright
at it. Ports are configurable via `E2E_API_PORT` and `E2E_VITE_PORT`.

```bash
# CouchDB (unique container name avoids clashing with other sessions)
docker run -d --name eddo-e2e-coverage-db -p 15984:5984 \
  -e COUCHDB_USER=admin -e COUCHDB_PASSWORD=testpassword couchdb:3

# web-api on 3100
PORT=3110 NODE_ENV=development \
  COUCHDB_URL=http://admin:testpassword@localhost:15984 \
  VITE_DEV_SERVER_URL=http://localhost:5200 \
  pnpm --filter @eddo/web-api dev

# Vite on 5200
pnpm --filter @eddo/web-client exec vite --port 5200 --strictPort

# run specs
E2E_API_PORT=3110 E2E_VITE_PORT=5200 pnpm exec playwright test \
  --config e2e/playwright.config.ts e2e/ui/<spec>.spec.ts
```

Playwright reuses the running servers automatically. Each spec creates its own
user via `createTestUser` (`e2e/helpers/test_data.ts`) so tests stay isolated
on a shared instance.

## Conventions

- One spec file per feature area; helper modules under `e2e/helpers/`.
- Seed data through the REST API (`seedTodo`), never through the UI, unless
  the UI flow itself is under test.
- Authenticate pages with `authenticatedPage` (pre-seeded token) unless the
  auth flow is under test.
- Assert on user-visible text and roles, not implementation details.

## Visual regression tracking (CI only)

Every UI e2e test imports `test` and `expect` from `e2e/helpers/test.ts`.
On CI, the extended fixture captures:

- a screen after each `page.goto` and `page.reload`;
- a final screen after the test;
- additional named screens through `captureScreen(page, 'name')` when a test
  needs a specific intermediate state.

Each test's screens are composed into one lossless PNG contact sheet. CI
compares the sheets with `e2e/visual/baseline/` using `pixelmatch` with a zero
threshold and writes diff images and `report.json`/`report.md` under
`e2e/.visual/current/`. Any changed pixel, missing baseline, or removed test
fails the UI e2e job. Failed tests remain in artifacts but are not used to
update baselines.

UI tests fix the browser clock to `2026-01-15T12:00:00.000Z` with
`clock.setFixedTime`, and use UTC with the `en-US` locale. The Node-side
`e2e/helpers/test_data.ts` fixtures use the same instant for seeded todos, so
week labels, due dates, and completion or time-tracking timestamps are
reproducible across runs. The browser uses single-thread software rasterization,
disables partial raster and Skia runtime optimizations, hides scrollbars, and fixes
the viewport and device pixel ratio for stable screenshots. Smooth scrolling is
also disabled so captures wait for a stable scroll position. Every test records a
final tile, even when it duplicates an earlier screen, so contact-sheet dimensions
do not depend on capture timing.
Dynamic text (dates, times, durations, and week labels) and the graph canvas are masked during capture as an additional guard.
Run-varying auth and ID inputs are masked; the health screenshot uses a fixed
response after the real endpoint is checked. Mark additional run-varying
regions with `data-visual-ignore`. Local runs do not capture screens or write
baselines.

CI compare runs also write `e2e/.visual/current/index.html`. Download and extract
the `visual-regression-<run_id>` artifact, then open `index.html` for side-by-side,
slider-overlay, and pixel-diff views. The report stages its images in
`report-images/`, so it works offline from the extracted artifact folder.

### Updating baselines

Dispatch `.github/workflows/visual-baseline.yml` with `publish=true`. The
workflow runs the suite on `main`, generates contact sheets, and opens a
baseline update PR. It never pushes directly to `main`. Review the UI change
and the contact sheets before merging that PR.

For the initial bootstrap, dispatch the same workflow with `publish=false` and
`ref` set to the branch containing this infrastructure. Download the
`visual-baseline` artifact and commit `e2e/visual/baseline/` to that branch.
Afterward, normal CI runs compare against the committed sheets.
