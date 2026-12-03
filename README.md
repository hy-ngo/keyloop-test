# Intelligent Inventory Dashboard (Keyloop Scenario B)

An Aging Stock view for dealership managers: a filterable list of every vehicle in stock, automatic flagging of vehicles in stock for more than 90 days, and a workflow to record and track a proposed action for each aging vehicle (for example, Price Reduction Planned).

**Implemented layer:** frontend (React and strict TypeScript). The backend is mocked by an asynchronous adapter that implements the same contract as the proposed production API.

| Deliverable | Where |
|---|---|
| System Design Document | [`docs/system-design.md`](docs/system-design.md) |
| API contract (OpenAPI 3) | [`docs/openapi.yaml`](docs/openapi.yaml) |
| AI Collaboration Narrative | [below](#ai-collaboration-narrative), with the full log in [`docs/ai-collaboration.md`](docs/ai-collaboration.md) |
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
npm test             # 33 unit and contract tests (Vitest)
npm run build        # production build in dist/
npx playwright install chromium   # first time only
npm run test:e2e     # 11 browser scenarios (Playwright)
npm run check        # all of the above
```

To run the browser tests with an already installed Chrome instead of downloading Chromium:

```bash
CHROME_PATH=/path/to/chrome npm run test:e2e
```

CI runs the same steps on every push ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

## What to try in the demo

1. **Aging stock.** Vehicles over 90 days, oldest first, with a red badge and highlighted row. The day-90 Kia Sportage (STK-10416) is not on this list; the day-91 Ford Puma (STK-10417) is.
2. **Filters.** Make, model, branch and age band. Switch to **All stock** to see every vehicle, including three with **Age unknown** (missing, malformed or future entry dates).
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

## AI Collaboration Narrative

### Strategy

I used AI in three distinct roles and kept the decisions with me.

1. **Research and design (ChatGPT).** Domain research on Keyloop and Vehicle Hub first, with verified facts kept apart from assumptions, then the architecture and edge cases. Details are in section 9 of the design document.
2. **Independent review (Claude).** I gave Claude the brief and the design and asked for a critical review against the brief. It found the missing GenAI section, open questions left as "discovery items" instead of stated assumptions, targets without load figures, and a demo link reviewers could not open. I also asked why Keyloop listed agentic coding tools; the answer was that they want to see an agent directed on a real codebase, with the process visible. That led me to start this repository from scratch.
3. **Implementation (Claude Code as coding agent).** The agent worked in this repository under constraints I set from the review: React and strict TypeScript to match Keyloop's stack, a typed contract between UI and backend, the review findings as acceptance criteria, small reviewable commits, and nothing reported as done unless a test proved it.

### How the work was ordered

Contract and rules came before UI, so the UI could only be built on behaviour that already had tests:

1. Scaffold with strict compiler settings.
2. Domain rules and the `InventoryApi` contract, then the mock adapter, then **32 tests**, before any UI.
3. UI built against the contract, then reviewed visually with screenshots.
4. Browser tests for each workflow the brief and the review called for.

### How the output was verified

- **Mutation checks.** All 32 tests passed on the first run, which is a warning sign rather than a success. The agent deliberately broke the aging rule (`>` to `>=`) and removed the version check: 5 tests and 1 test failed respectively, then the code was restored. This proved the tests guard the rules that matter.
- **Visual review.** Screenshots of the list, the editor and a two-tab conflict were inspected before writing browser tests. That review found two bugs: the change history stayed stale after a conflict, and the list kept old data after closing the editor.
- **Browser tests as a check on the UI.** The first Playwright run failed 7 of 9 tests because the filter labels gave the selects the wrong accessible name ("Model Choose a make first"). This was a real accessibility defect, fixed with explicit label associations.
- **Flakiness check.** The browser suite was run three times in a row (27/27) before committing.
- **Cross-checking another AI's work.** I gave the agent the earlier ChatGPT prototype as reference. It adopted three ideas that were better than its own (Web Locks for cross-tab writes, refreshing other tabs on storage changes, a native modal dialog with focus return) and explained why the rest was weaker (no idempotency, no audit history, offset paging, errors as exceptions). Each adopted idea has a test, and the cross-tab test was checked by disabling the listener and watching it fail.
- **No unverified claims.** Things the prototype cannot prove (shared persistence, server-side permissions, real query performance) are listed as limitations and release gates, not presented as done.

### Ensuring quality

- Strict TypeScript, including `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- Business outcomes are typed results, so the UI must handle conflict, stale inventory and ineligible vehicles explicitly.
- Tests assert behaviour from the brief and the design, not implementation details.
- Every commit message records what changed, what was found and how it was verified. The commit history is the audit trail of the collaboration.

The full log, with the prompts and decisions at each step, is in [`docs/ai-collaboration.md`](docs/ai-collaboration.md).
