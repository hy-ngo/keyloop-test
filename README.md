# Intelligent Inventory Dashboard (Keyloop Scenario B)

An Aging Stock view for dealership managers: a filterable list of every vehicle in stock, automatic flagging of vehicles in stock for more than 90 days, and a workflow to record and track a proposed action for each aging vehicle (for example, Price Reduction Planned).

**Implemented layer:** frontend (React and strict TypeScript). The backend is mocked by an asynchronous adapter that implements the same contract as the proposed production API.

**Live demo:** https://hy-ngo.github.io/keyloop-test/ (synthetic data; plans are kept in your own browser). It is rebuilt from `main` on every merge.

| Deliverable | Where |
|---|---|
| System Design Document | [`docs/system-design.md`](docs/system-design.md), with diagrams in [`docs/diagrams/`](docs/diagrams) |
| API contract (OpenAPI 3) | [`docs/openapi.yaml`](docs/openapi.yaml) |
| AI Collaboration Narrative | [below](#ai-collaboration-narrative) |
| Tests | [`tests/`](tests) (unit and contract), [`e2e/`](e2e) (browser) |

## Quick start

Requires Node.js 20.19 or later (or 22.12 or later).

```bash
npm ci
npm run dev          # http://localhost:5173
```

The demo opens on the **Aging stock** view. Data is synthetic and plans are stored in your browser's localStorage.

## Build and test

```bash
npm run typecheck    # strict TypeScript
npm test             # 43 unit, contract and architecture tests (Vitest)
npm run build        # production build in dist/
npx playwright install chromium   # first time only
npm run test:e2e     # 18 browser scenarios (Playwright)
npm run check        # all of the above
```

To run the browser tests with an already installed Chrome instead of downloading Chromium:

```bash
CHROME_PATH=/path/to/chrome npm run test:e2e
```

CI runs the same steps, plus a dependency audit, on every pull request and push to `main` ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)). Merges to `main` also publish the live demo ([`.github/workflows/pages.yml`](.github/workflows/pages.yml)).

## What to try in the demo

1. **Aging stock.** Vehicles over 90 days, oldest first, tiered as Aging (91 to 120 days), Overaged (121 to 180) and Critical (181+), with the breakdown in the summary. The day-90 Kia Sportage (STK-10416) is not on this list; the day-91 Ford Puma (STK-10417) is. The reserved Toyota Yaris (STK-10421) is aging but shows "Reserved: deal in progress" and cannot take a new plan.
2. **Summary and filters.** Each summary figure opens the list it counts; "3 critical" opens the three oldest vehicles. Filter by make, model, branch and age band, and choose 10, 25 or 50 rows per page. **All stock** includes three vehicles with **Age unknown** (missing, malformed or future entry dates).
3. **Record a plan.** Select **Add plan**, choose an action, add a note and save. Reload the page: the plan, who set it and when are still there. Open it again to see the change history or clear it.
4. **Two managers.** Open the app in a second tab, switch **Signed in as** to Sam Patel, and edit the same vehicle in both tabs. A plan saved in one tab appears in the other within a second. If both edit at once, the second save shows a conflict with the other manager's plan next to the draft. Nothing is overwritten silently.
5. **Feed outage.** Select **Simulate feed outage**. Stock stays visible with a warning and saving is paused, without losing a draft. **Restore inventory feed** recovers.
6. **Time.** Ages come from a demo clock fixed to 17 Dec 2026 (London). Add `?today=2026-12-18` to the URL and the day-90 vehicle becomes aging.
7. **Logs.** Open the browser console: every API call logs a JSON event with operation, request ID, duration and outcome. Notes are never logged.

URL options: `?today=YYYY-MM-DD` sets the demo business date; `?latency=0` removes the simulated 250 ms network delay.

## Project structure

```
src/
  domain/          Pure business rules: aging and tiers, action codes, plan eligibility
  api/contract.ts  InventoryApi interface shared by the UI and every adapter
  api/mock/        Mock adapter and synthetic fixtures
  app/             React UI: views, filters, table, plan editor, refresh hook
  observability/   Structured logger
tests/             Aging rules and the adapter behavioural contract
e2e/               Playwright scenarios for the manager workflow
docs/              System design, diagrams, OpenAPI contract
```

The UI depends only on `InventoryApi` (demo-only controls come through an optional `DemoControls` interface). Replacing the mock with an HTTP adapter for the real Vehicle Hub API means implementing that interface and changing `src/app/demoApi.ts`; `tests/architecture.test.ts` keeps the views free of mock imports, and `tests/contract.test.ts` defines the behaviour both adapters must share.

## Limitations of the prototype

- Plans are stored per browser (localStorage). Shared persistence, permissions and the transactional guarantees described in the design need the real backend.
- Cross-tab writes are serialised with the browser's Web Locks API. In a browser without it, two saves in the same millisecond could both pass the version check. Production uses a conditional SQL update.
- Signed-in user, tenant and branch scope are simulated. In production they come from Keyloop identity.
- The mock filters an in-memory list. Query performance at real volumes must be proven against the inventory interface (see production readiness in the design).

## AI Collaboration Narrative

**Strategy.** I treated the AI agents the way I treat a delivery team: agree what "done" means, delegate the work, have someone other than the author review it, and accept nothing without evidence. I used ChatGPT Sol to research and draft the design, Claude Opus to review it against the brief, and Claude Code as the coding agent to build this repository under constraints I approved: React and strict TypeScript, business rules and the API contract before any UI, and no claim about the prototype's behaviour without a test behind it.

**Verification.**
- Rule tests were mutation-checked: breaking the aging rule (`>` to `>=`) or removing the version check makes them fail.
- The UI was reviewed by screenshot before browser tests were written, which found two defects (stale change history after a conflict, stale list after closing the editor).
- The first browser test run found a labelling defect that hurt accessibility. Fixed, then run three times in a row to rule out flakiness.
- After the first build, every change went through a pull request that I reviewed and merged. One went back for changes ("No plan needed" sat next to an Add plan button; the rule is now enforced in the API too), and one was closed unmerged as outside the brief.
- What a frontend prototype cannot prove (shared persistence, server-side permissions, performance at scale) is listed as a limitation and a production requirement, not presented as done.

**Quality.** Strict TypeScript, typed business outcomes the UI must handle explicitly, CI on every pull request, and commit messages that record what was found and how it was verified.
