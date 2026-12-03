# Intelligent Inventory Dashboard (Keyloop Scenario B)

An Aging Stock view for dealership managers: a filterable list of every vehicle in stock, automatic flagging of vehicles in stock for more than 90 days, and a workflow to record and track a proposed action for each aging vehicle (for example, Price Reduction Planned).

**Implemented layer:** frontend (React and strict TypeScript). The backend is mocked by an asynchronous adapter that implements the same contract as the proposed production API.

**Live demo:** https://hy-ngo.github.io/keyloop-test/ (synthetic data; plans are kept in your own browser). It is rebuilt from `main` on every merge.

| Deliverable | Where |
|---|---|
| System Design Document | [`docs/system-design.md`](docs/system-design.md), with diagrams in [`docs/diagrams/`](docs/diagrams) |
| API contract (OpenAPI 3) | [`docs/openapi.yaml`](docs/openapi.yaml) |
| AI Collaboration Narrative | [below](#ai-collaboration-narrative), with the full log in [`docs/ai-collaboration.md`](docs/ai-collaboration.md) |
| Delivery plan for a team | [`docs/delivery-plan.md`](docs/delivery-plan.md) |
| Tests | [`tests/`](tests) (unit and contract), [`e2e/`](e2e) (browser) |

## Quick start

Requires Node.js 20 or later.

```bash
npm ci
npm run dev          # http://localhost:5173
```

The demo opens on the **Aging stock** view. Data is synthetic and plans are stored in your browser's localStorage.

## Build and test

```bash
npm run typecheck    # strict TypeScript
npm test             # 42 unit and contract tests (Vitest)
npm run build        # production build in dist/
npx playwright install chromium   # first time only
npm run test:e2e     # 18 browser scenarios (Playwright)
npm run check        # all of the above
```

To run the browser tests with an already installed Chrome instead of downloading Chromium:

```bash
CHROME_PATH=/path/to/chrome npm run test:e2e
```

CI runs the same steps, plus a dependency audit, on every push and pull request ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)). Merges to `main` also publish the live demo ([`.github/workflows/pages.yml`](.github/workflows/pages.yml)).

## What to try in the demo

1. **Aging stock.** Vehicles over 90 days, oldest first, tiered as Aging (91 to 120 days), Overaged (121 to 180) and Critical (181+), with the breakdown in the summary. The day-90 Kia Sportage (STK-10416) is not on this list; the day-91 Ford Puma (STK-10417) is. The reserved Toyota Yaris (STK-10421) is aging but shows "Reserved: deal in progress" and cannot take a new plan.
2. **Summary and filters.** Each summary figure opens the list it counts; "3 critical" opens the three oldest vehicles. Filter by make, model, branch and age band, and choose 10, 25 or 50 rows per page. **All stock** includes three vehicles with **Age unknown** (missing, malformed or future entry dates).
3. **Record a plan.** Select **Add plan**, choose an action, add a note and save. Reload the page: the plan, who set it and when are still there. Open it again to see the change history or clear it.
4. **Two managers.** Open the app in a second tab, switch **Signed in as** to Sam Patel, and edit the same vehicle in both tabs. A plan saved in one tab appears in the other within a second. If both edit at once, the second save shows a conflict with the other manager's plan next to the draft. Nothing is overwritten silently.
5. **Feed outage.** Select **Simulate feed outage**. Stock stays visible with a warning and saving is paused, without losing a draft. **Restore inventory feed** recovers.
6. **Time.** Ages come from a demo clock fixed to 3 Dec 2026 (London). Add `?today=2026-12-04` to the URL and the day-90 vehicle becomes aging.
7. **Logs.** Open the browser console: every API call logs a JSON event with operation, request ID, duration and outcome. Notes are never logged.

URL options: `?today=YYYY-MM-DD` sets the demo business date; `?latency=0` removes the simulated 250 ms network delay.

## Project structure

```
src/
  domain/          Pure business rules: aging calculation, action codes
  api/contract.ts  InventoryApi interface shared by the UI and every adapter
  api/mock/        Mock adapter and synthetic fixtures
  app/             React UI: views, filters, table, plan editor, refresh hook
  observability/   Structured logger
tests/             Aging rules and the adapter behavioural contract
e2e/               Playwright scenarios for the manager workflow
docs/              System design, OpenAPI contract, AI collaboration log
```

The UI depends only on `InventoryApi`. Replacing the mock with an HTTP adapter for the real Vehicle Hub API means implementing that interface and changing `src/app/demoApi.ts`; `tests/contract.test.ts` defines the behaviour both adapters must share.

## Key decisions

- **Aging = 91+ completed calendar days** in the dealer group's time zone. Day 90 is not aging. Bad or missing dates are shown as "Age unknown" and never counted as aging.
- **Plans attach to a stock episode, not a VIN.** A branch transfer keeps the age and the plan; a sale and reacquisition starts fresh.
- **No silent overwrites.** Every save carries the version it was based on. A stale version returns a conflict and the editor keeps the manager's draft.
- **Safe retries.** Each save carries an idempotency key. Retrying the same draft after a timeout cannot create a duplicate change.
- **Freshness is shown, not assumed.** The page shows when inventory was last verified. If verification stops, stock stays visible but saving is paused.
- **Saving a plan has no side effects.** Price changes stay in Vehicle Hub's pricing workflow.

The reasoning, assumptions and production design are in the [System Design Document](docs/system-design.md).

## Limitations of the prototype

- Plans are stored per browser (localStorage). Shared persistence, permissions and the transactional guarantees described in the design need the real backend.
- Cross-tab writes are serialised with the browser's Web Locks API. In a browser without it, two saves in the same millisecond could both pass the version check. Production uses a conditional SQL update.
- Signed-in user, tenant and branch scope are simulated. In production they come from Keyloop identity.
- The mock filters an in-memory list. Query performance at real volumes must be proven against the inventory interface (see the release gates in the design).

## Security

A frontend prototype cannot prove authorisation; tenant and branch scope must be enforced by the backend, as the design describes. What the browser can be held to is tested from the end user's side:

- **Injected markup does not run.** A note containing `<img onerror>` and `<script>` is saved, reloaded and shown as plain text, with no script execution or dialog (browser test).
- **Content Security Policy.** The built page only allows same-origin scripts, styles and requests, and the full workflow runs with no policy violations (browser test). Hosting should also send CSP and `X-Frame-Options` as headers, which a meta tag cannot set.
- **Untrusted local data.** Corrupt or hand-edited browser storage, including an injected action label, is ignored rather than rendered (unit and browser tests).
- **Crafted links.** Invalid `?today=` and `?latency=` values fall back to safe defaults (browser test).
- **No sensitive data in logs.** Notes never appear in operational logs (unit and browser tests).
- **Dependencies.** `npm audit` runs in CI and fails on high-severity issues.

## AI Collaboration Narrative

**Strategy.** I treated the AI agents the way I treat a delivery team: agree what "done" means, delegate the work, have someone other than the author review it, and accept nothing without evidence. I used one agent to research and draft the design, a second to review it against the brief, and a coding agent to build this repository under constraints I approved: React and strict TypeScript, business rules and the API contract before any UI, and no claim in the docs without a test behind it.

**Verification.**
- Rule tests were mutation-checked: breaking the aging rule (`>` to `>=`) or removing the version check makes them fail.
- The UI was reviewed by screenshot before browser tests were written, which found two defects (stale change history after a conflict, stale list after closing the editor).
- The first browser test run found a labelling defect that hurt accessibility. Fixed, then run three times in a row to rule out flakiness.
- After the first build, every change went through a pull request that I reviewed and merged. One went back for changes ("No plan needed" sat next to an Add plan button; the rule is now enforced in the API too), and one was closed unmerged as outside the brief, with the idea recorded in the design instead.
- What a frontend prototype cannot prove (shared persistence, server-side permissions, performance at scale) is listed as a limitation and a release gate, not presented as done.

**Quality.** Strict TypeScript, typed business outcomes the UI must handle explicitly, CI on every push, and commit messages that record what was found and how it was verified.

How I would run this with an engineering team is in [`docs/delivery-plan.md`](docs/delivery-plan.md). A short log of each phase is in [`docs/ai-collaboration.md`](docs/ai-collaboration.md).
