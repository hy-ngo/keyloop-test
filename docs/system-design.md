# Intelligent Inventory Dashboard
## System design for Keyloop Vehicle Hub (Scenario B)

**Status** · Submitted for the Keyloop technical assessment · December 2026

**Decision** · Add an Aging Stock view and action workflow to Vehicle Hub. Reuse its inventory read path, identity, permissions and deployment pipeline. Keep inventory and pricing with their existing owners. The new module owns one new business record: a manager's proposed action for a vehicle, and its history.

**Part 2 choice** · The **frontend** is implemented in full (React and strict TypeScript). The backend is mocked by an asynchronous adapter that implements the same contract a production HTTP adapter would. See the repository README for how to run and test it.

## Contents

1. Requirements and assumptions
2. Architecture and component roles
3. Data model and API contract
4. Data flows
5. Technologies and trade-offs
6. Observability and operations
7. Delivery plan and release gates
8. Prototype and production readiness
9. How GenAI assisted the design phase
10. Glossary and references

## 1. Requirements and assumptions

### Requirements from the brief

| # | Requirement | How this design meets it |
|---|---|---|
| 1 | Filterable list of all vehicles in a dealership's inventory (make, model, age) | Server-side filters for make, model, branch and age band, with stable keyset paging. An **All stock** view lists every vehicle in the caller's scope. |
| 2 | Automatically identify and prominently display aging stock (more than 90 days) | Age is computed from the stock-entry date on every read. Aging vehicles get a tiered badge (Aging, Overaged, Critical), a highlighted row and their own default view. The summary shows aging counts by tier, and each figure opens the list it counts. |
| 3 | Log and persist a status or proposed action for each aging vehicle | A manager records a proposed action with an optional note. It is stored with who changed it and when, plus an append-only history. |

### Assumptions

The brief leaves these points open. Each is a deliberate choice, recorded so reviewers can challenge it.

| Topic | Assumption |
|---|---|
| Aging threshold | "More than 90 days" means **91 or more completed calendar days**. Day 90 is not aging. |
| Urgency tiers | Aging stock is tiered so the oldest vehicles stand out: **Aging** 91 to 120 days, **Overaged** 121 to 180, **Critical** 181 or more. Each tier has a text label, not colour alone. Thresholds are constants to tune with pilot dealers. |
| How days are counted | Calendar dates in the dealer group's time zone (Europe/London in the demo): `business date − stock-entry date`. Age changes at local midnight, not 24 hours after arrival. |
| What resets the clock | A branch transfer inside the group keeps the original stock-entry date. A genuine sale and later reacquisition starts a new **stock episode** with a new date and empty history. |
| Bad dates | Missing, malformed or future entry dates show as **Age unknown** and are excluded from aging counts, so bad data never hides a vehicle or inflates the count. |
| Current stock | Vehicles in stock or reserved. Sold and incoming vehicles are excluded. |
| Who can act | Managers with access to the vehicle's branch. Plans can be recorded only for aging vehicles; clearing a plan is always allowed. |
| Reserved vehicles | A reserved vehicle has a customer deal in progress. It still counts as aging but is not flagged as needing a plan and cannot take a new one; the API enforces this. A plan recorded before the reservation can still be cleared. If the deal falls through, the vehicle returns to stock and is flagged again. |
| Action codes | Price Reduction Planned, Marketing Push, Transfer to Another Branch, Send to Auction, Return to Supplier, Under Review. To be validated with pilot managers. |
| Side effects | Saving a plan records a decision only. It never changes a price or a listing; those stay in Vehicle Hub's existing pricing workflow. |
| "Real-time" | The list refreshes every 30 seconds while the tab is visible and when the tab regains focus, and shows when inventory was last verified. Push (SSE or WebSocket) is not needed for a decision workflow that changes a few times a day, and polling reuses the existing read path. |
| Scale for targets | Up to 50 branches and 5,000 vehicles in stock per dealer group, 200 concurrent managers at peak, 50-row pages. |
| Keyloop internals | Vehicle Hub's internal stack and inventory contract are not public. Anything stated about them is an assumption and is listed as a discovery gate in section 7. |

## 2. Architecture and component roles

### Implemented prototype (frontend with mocked backend)

![Prototype architecture: the UI depends only on the InventoryApi contract, implemented by the mock adapter](diagrams/prototype-architecture.svg)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
flowchart LR
    subgraph Browser
        APP["App shell<br/>views, filters, paging"]
        HOOK["useInventory<br/>refresh, stale responses"]
        EDIT["ActionEditor<br/>draft, conflict, retry"]
        CONTRACT["InventoryApi contract<br/>(TypeScript interface)"]
        MOCK["MockInventoryApi<br/>filters, cursors, versions,<br/>idempotency, feed state"]
        DOMAIN["Domain rules<br/>aging tiers, action codes,<br/>plan eligibility"]
        STORE[("localStorage<br/>plans, history, keys")]
        FIX["Synthetic fixtures"]
        LOG["Structured console logs"]
    end
    APP --> HOOK --> CONTRACT
    EDIT --> CONTRACT
    CONTRACT -.implemented by.-> MOCK
    MOCK --> DOMAIN
    MOCK --> FIX
    MOCK --> STORE
    MOCK --> LOG
```

</details>

The UI depends only on the `InventoryApi` contract. Swapping the mock for an HTTP adapter changes one wiring file (`src/app/demoApi.ts`) and nothing in the views. The same behavioural test suite (`tests/contract.test.ts`) is written to run against either adapter.

### Proposed production integration

![Proposed production integration inside Vehicle Hub](diagrams/production-architecture.svg)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
flowchart TD
    UI["Vehicle Hub browser"] -->|HTTPS list and save| API["Dashboard API module"]
    API -->|Resolve caller scope| ID["Keyloop identity and entitlements"]
    API -->|Scoped reads and eligibility checks| ADP["Inventory adapter"]
    ADP -->|Read| SRC["Vehicle Hub stock interface"]
    API -->|Query and transact| DB[("Actions, audit and idempotency records")]
    UI -.->|Client signals| OBS["Keyloop telemetry"]
    API -.->|Logs, metrics and traces| OBS
```

</details>

The dashboard module and inventory adapter run inside the existing Vehicle Hub backend deployment. The adapter is the seam between this feature and the inventory contract. The feature reads stock facts and writes only to its own action store.

### Component roles

| Component | Role |
|---|---|
| Vehicle Hub browser (built) | Renders the summary, views, filters, pages, age badges, freshness status and the plan editor. Refreshes the visible list and keeps a manager's draft when a save fails or conflicts. |
| Dashboard API module | Authorises each request, applies the aging rule, assembles paged results and coordinates plan writes. |
| Inventory adapter | Translates filters, episode IDs, status and freshness between the dashboard contract and the stock interface. |
| Vehicle Hub stock interface | Owned by the inventory team. Supplies stock-entry dates, branch, price and availability for each stock episode. |
| Identity and entitlements | Owned by the identity team. Supplies the user, tenant, branches and roles. The API applies them to every operation. |
| Action store | Persists current plans, append-only audit records and short-lived idempotency records. |
| Telemetry | Platform team runs collection. The dashboard team owns alerts and first response; the inventory team investigates upstream freshness incidents. |
| Mock adapter, fixtures, localStorage (prototype only) | Stand in for the API, stock interface and action store with the same semantics: filtering before paging, versions, idempotency and a controllable feed. |

## 3. Data model and API contract

| Record | Fields and rules |
|---|---|
| Stock episode | Tenant ID, episode ID, vehicle ID, stock number, branch, stock-entry date, make, model, year, status, price and currency. A VIN identifies a car; it cannot identify a stock episode. |
| Current action | Key: tenant ID + episode ID. Action code, note (up to 500 characters), state (active or cleared), actor, timestamp, version. No row means version 0. Clearing keeps a row with the cleared state so versions stay monotonic. |
| Action history | One append-only entry per accepted change: previous and new state, actor, timestamp, request ID. Access restricted; notes and actor data follow Keyloop's retention policy. |

**List** · `GET /inventory?view=&make=&model=&branch=&age=&cursor=&pageSize=` returns rows with days in stock, aging flag, current action, total count, summary counts, the business date and inventory freshness. Paging uses a keyset on (stock-entry date, episode ID), oldest first, unknown dates last. The cursor freezes the business date and is bound to the filters, so a page turn across midnight or a changed filter cannot skip or repeat rows. Actions for a page are fetched in one batch.

**Save** · `PUT /inventory/{episodeId}/aging-action` with action code (or null to clear), note, expected version and an idempotency key. The service checks branch access, confirms with fresh inventory that the episode is current and aging, then performs a conditional write on the expected version. In one transaction it writes the action, appends the audit entry and stores the idempotency result. Outcomes: `saved`, `conflict` (with the current version), `stale-inventory`, `not-eligible`, `invalid`.

The full contract is in [`openapi.yaml`](openapi.yaml). The TypeScript equivalent the UI uses is `src/api/contract.ts`.

## 4. Data flows

### List and refresh

![List and refresh: one scoped stock query and one batch read of plans per page](diagrams/list-and-refresh-sequence.svg)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
sequenceDiagram
    participant UI as Browser
    participant API as Dashboard API
    participant INV as Inventory adapter
    participant DB as Action store
    UI->>API: GET /inventory with filters and cursor
    Note over API: Resolve tenant and branch scope, compute business date
    API->>INV: Scoped stock query with age cut-off, ordered and paged
    INV-->>API: Stock page and verified source timestamp
    API->>DB: Batch read actions for the returned episodes
    DB-->>API: Current actions and versions
    API-->>UI: Rows, next cursor, counts and freshness
```

</details>

The browser refreshes the current page every 30 seconds while the tab is visible and on returning to the tab. Responses that arrive out of order are discarded. If a refresh fails, the last good result stays on screen with an error message.

The **Needs a plan** view (aging vehicles without an active plan) must apply the no-plan filter before paging and counting. The mock does this. In production it depends on the stock interface supporting a join or a shared read model, so the view is gated until that query is proven at representative volumes.

### Save or clear a plan

![Save or clear a plan: idempotent retry, freshness and eligibility checks, conditional write with audit](diagrams/save-sequence.svg)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
sequenceDiagram
    participant UI as Browser
    participant API as Dashboard API
    participant INV as Inventory adapter
    participant DB as Action store
    UI->>API: PUT aging-action (code, note, expectedVersion, Idempotency-Key)
    Note over API: Authenticate, resolve scope, authorise the episode
    API->>DB: Look up idempotency key
    alt Same key and payload seen before
        DB-->>API: Recorded result
        API-->>UI: Original result (safe retry)
    else New request
        API->>INV: Fresh check: episode current, aging, not reserved
        alt Freshness cannot be verified
            API-->>UI: stale-inventory (draft kept)
        else Not eligible
            API-->>UI: not-eligible (sold, not aging or reserved)
        else Eligible
            API->>DB: BEGIN, conditional write on expectedVersion
            alt Version has moved on
                DB-->>API: No row updated
                API-->>UI: conflict with the current plan
            else Version matches
                API->>DB: Append audit entry, store idempotency result, COMMIT
                API-->>UI: saved with the new version
            end
        end
    end
```

</details>


1. The manager edits the draft. The browser sends the episode ID, action, note, expected version and an idempotency key. A retry of the same draft reuses the key; any edit creates a new one.
2. The API authenticates the caller, derives scope and authorises the episode. A replay of an accepted request returns the recorded result.
3. A new write requires a fresh inventory check that the episode is current and aging. If freshness cannot be verified, the API returns `stale-inventory` and the UI keeps the draft.
4. The action store writes on the expected version, appends the audit entry and records the idempotency result in one transaction.
5. On `conflict`, the UI shows the latest saved plan beside the manager's draft. The manager chooses to keep their draft (saving over the newer version) or take the saved plan. Nothing is overwritten silently.
6. If the vehicle sells while the editor is open, the save returns `not-eligible` and the vehicle leaves the active list on the next refresh.

### Inventory integration failure path

Reuse the existing read interface if it meets the scoped query and freshness targets. If it cannot, confirm source identity and ownership first. A supported snapshot plus an ordered change feed would allow a local projection that backfills from a consistent cursor, deduplicates changes, handles deletes and reconciles against the source. Projection infrastructure is introduced only after the upstream contract is confirmed and the gap measured.

## 5. Technologies and trade-offs

| Layer | Choice | Why |
|---|---|---|
| UI | React 18 and strict TypeScript | Keyloop's public engineering roles name React and TypeScript, so the code is familiar to the team that would own it. Strict mode (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) catches the mistakes that matter here, such as treating an unknown age as a number or omitting the expected version on a save. |
| Build | Vite | Fast local builds and a static output that can be hosted anywhere. No server needed for the demo. |
| Mock backend | Asynchronous TypeScript adapter with localStorage | Implements the real semantics (paging, versions, idempotency, stale feed) without infrastructure, and lets two browser tabs demonstrate a real conflict. A JSON server would not model conditional writes. |
| Tests | Vitest for rules and contract; Playwright for browser workflows | Rules and contract run in about a second. Browser tests cover what managers actually do, including two tabs and a feed outage. |
| CI | GitHub Actions | Typecheck, unit and contract tests, build and end-to-end tests on every push. |
| Production UI and API runtime | Vehicle Hub's existing framework, design system and backend runtime | Inherits navigation, accessibility patterns, session handling and the release pipeline. A separate service is justified only if measured load or deployment needs require it. |
| Production interface | HTTPS, JSON REST, OpenAPI 3 | Two operations fit plain HTTP. Keyloop already publishes partner APIs as OpenAPI 3. A machine-readable contract supports validation and contract tests. |
| Production persistence | Approved relational store; PostgreSQL on Amazon RDS if a new store is needed | A unique episode key and a conditional update protect concurrent edits. One transaction keeps the action, audit and idempotency records consistent. Keyloop Cloud is publicly built on AWS. |
| Telemetry | OpenTelemetry with W3C Trace Context, exported to Keyloop's telemetry backend | Correlates browser, API and inventory calls without locking instrumentation to a vendor. |
| Delivery | Existing CI/CD, backward-compatible migrations, tenant feature flags | Lets a read-only slice ship first and a bad rollout be switched off per tenant. |

Polling and a relational store are starting points. They are revisited if measured latency, request volume or freshness misses the targets in section 6.

## 6. Observability and operations

| Signal | What is captured | How it is used |
|---|---|---|
| Structured logs | Request ID, operation, duration, outcome and a sanitised error code. Never notes, VINs, tokens or raw payloads. The prototype writes the same JSON events to the browser console, including client errors. | Find a support report by request ID (the UI shows a short reference on failures). Separate entitlement, inventory, conflict and storage failures. |
| Metrics | Request and error counts by operation and outcome; latency histograms for list and save; source verification lag; end-to-end stock update delay; conflicts counted separately from failures. Bounded labels only. | Dashboards for availability, latency and freshness side by side. |
| Traces | Context propagated from browser to API to inventory adapter and database. Spans for authorisation, stock lookup, batch action read and save transaction. Slow and failed traces retained. | Follow a slow list or failed save to the component responsible. |
| Business audit | Actor, episode, change, time and request ID, written in the save transaction. | Reconstruct who decided what when a change is disputed. |

**Proposed pilot service objectives** (at the scale assumed in section 1)

| Objective | Measurement |
|---|---|
| 99.9% monthly availability | Successful handling of valid list and save requests. Validation errors and edit conflicts are tracked separately and do not count as failures. |
| p95 list under 500 ms, save under 750 ms | API time for a 50-row page and representative saves at 200 concurrent managers. |
| 95% of stock changes visible within 60 seconds | From an upstream change to its appearance in an active browser. The stale banner appears after 120 seconds without verified source progress. |

Page the dashboard on-call for sustained error-budget burn or repeated save failures. On loss of source verification, alert the dashboard team and route to the inventory owner if upstream progress has stopped. Before enabling writes in the pilot, inject a failed save and a stopped feed in a test environment to prove correlation, alerting and the degraded UI.

**Security.** Tenant and branch scope come from trusted entitlements on every request, never from the browser. Permission tests cover cross-tenant IDs, branch transfers and users with several branches. Every write is validated server-side, including rules the UI also applies (eligibility, reserved vehicles, note length). In the browser, notes are rendered as text, the page ships a Content Security Policy, and stored data is treated as untrusted; the prototype tests each of these from the end user's side. Production hosting adds CSP and frame protection as response headers and keeps the dependency audit in CI.

## 7. Delivery plan and release gates

Team shape, ownership, timeline, risks and ways of working are in [`delivery-plan.md`](delivery-plan.md). The stages and release gates are:

| Stage | Work and exit condition |
|---|---|
| Discovery | Vehicle Hub, inventory and identity owners confirm the runtime, the authoritative stock-entry date, an episode ID that survives branch transfers, branch-scoped queries and a measurable freshness signal. Agree action codes with pilot managers. |
| Read-only slice | Ship the aging view behind a flag with real data. Reconcile day 90 versus day 91, time zones, transfers, re-entry, unknown dates and counts against the dealers' own aging review. |
| Action workflow | Add transactional writes, audit and conflict handling. Test concurrent managers, duplicate retries, permission changes, stale stock and sales during editing. Verify the latency and freshness objectives under load. |
| Pilot and rollout | Enable selected branches. Watch freshness, errors and adoption. Expand by tenant once gates pass. Roll back by disabling the flag; committed plans are kept. |

### What I'd validate with dealers next

These came out of reviewing the prototype from a dealer manager's point of view. They are deliberately outside this release because each extends the data model beyond the brief. Each is a hypothesis to test with pilot managers before building.

| Idea | Hypothesis | How we would know |
|---|---|---|
| Due date on a plan, with overdue plans listed | Plans without a deadline are not followed up | Share of plans actioned by their due date; aging vehicles whose plan went stale |
| Target price for a price reduction | Managers want to record the intended price, not just the intent | How often notes already contain a price; time from plan to price change |
| Cost of holding stock and capital tied up | Managers prioritise by money at risk, not by days | Order in which managers act on vehicles when the figure is shown |
| Demand signals (views, leads, test drives) | They tell a price problem from an exposure problem | Change in the mix of actions chosen once signals are visible |
| Price against market | Over-priced vehicles age fastest | Correlation between market position and days to sell |
| Bulk actions | Managers batch decisions such as auction lots | Frequency of the same action on several vehicles in one session |

The first two were built and tested on a branch ([pull request #5](https://github.com/hy-ngo/keyloop-test/pull/5)) and then held back to keep this release to the brief; the code is ready if pilots confirm the need.

**Success measures** · Weekly active managers, share of aging vehicles with a recorded plan, time from becoming aging to first plan. Compare stock turn against a pre-pilot baseline over a longer period, allowing for seasonality and stock mix.

## 8. Prototype and production readiness

| Quality | What the prototype does | What production needs before rollout |
|---|---|---|
| Scalability | Filtering, ordering and keyset paging happen behind the API; the UI renders 10, 25 or 50 rows a page. The mock scans an in-memory list. | Keep filtering and paging in the inventory query. Validate indexed queries and query plans at 5,000 vehicles and 50 branches. Prove the Needs a plan query before enabling that view. |
| Performance | Out-of-order responses are discarded; refresh pauses while the tab is hidden; one call per page. | Measure list and save against the p95 targets. Measure stock-change delay separately, since a fast response can still carry stale stock. |
| Reliability | Plans survive reload. Saves are serialised across tabs with Web Locks, and other tabs refresh as soon as a plan changes. Version checks reject stale edits and the editor keeps the draft. Retries reuse the idempotency key. Saves are blocked, and stock stays visible, while the feed is stale. Fixed entry dates and an injectable clock keep ages stable. | Enforce permissions, eligibility and versions server-side. One transaction for action, audit and idempotency record. Exercise timeouts, duplicates, stale stock, concurrent edits and sales during editing. |
| Maintainability | The UI depends only on the typed `InventoryApi` contract. Business rules live in pure functions. Outcomes are typed, not thrown. | Generate or check the HTTP adapter against `openapi.yaml`. Run `tests/contract.test.ts` against both adapters. |
| Observability | Every API call logs operation, request ID, duration and outcome; client errors are logged; notes are excluded (asserted by tests). | Export to Keyloop telemetry; dashboards for latency, failures, conflicts and freshness; prove a failed save can be traced and a stopped feed alerts. |

**Test evidence** · 42 unit and contract tests (aging boundary, local midnight, leap years, bad dates, filters before paging, frozen cursors, transfers, versions, idempotency, cross-tab lock, eligibility, sold during edit, freshness, logging, untrusted stored data) and 18 Playwright scenarios covering the manager workflow, summary navigation, urgency tiers, reserved vehicles, paging, two-manager conflict, cross-tab refresh, keyboard and focus behaviour, feed outage, and end-user security checks (injected markup, Content Security Policy, tampered storage and crafted links). All run in CI on every push. The rule tests were checked by mutation: changing `>` to `>=` in the aging rule, or removing the version check, makes them fail.

## 9. How GenAI assisted the design phase

I used AI as a research assistant and drafter, and a second AI as an independent reviewer. I kept the decisions.

**Research.** Before designing, I used AI to understand Keyloop's business and what Vehicle Hub does publicly, keeping verified facts apart from assumptions. That showed stock search and slow-moving stock reports already exist, but no workflow for recording a manager's decision. So the feature is an aging view inside Vehicle Hub, and the manager's plan is the one new business record.

**Edge cases.** AI helped work through day 90 versus day 91, branch transfers, return to stock and a sale during editing. Those cases drove two decisions: plans attach to a stock episode rather than a VIN, and every save carries a version so nothing is overwritten silently.

**Challenge and review.** I sent the first draft back where it did not meet the brief or Keyloop's stack, for example moving the prototype to TypeScript. A separate AI that had not written the design then reviewed it against the brief; its findings led to the assumptions in section 1, the load figures behind the targets in section 6 and the prototype diagram in section 2.

**Trust.** Statements about Keyloop's internal systems are treated as assumptions unless public material supports them; they are the discovery gates in section 7. Behaviour is proven by tests in CI, not by an AI's description of its own work.

The dashboard itself uses a deterministic aging rule and records decisions made by managers.

## 10. Glossary and references

| Term | Meaning |
|---|---|
| Stock episode | One continuous period a vehicle is held in a dealer group's stock. Transfers keep it; a sale and reacquisition start a new one. |
| Business date | Today's date in the dealer group's time zone. |
| Aging | More than 90 completed days in the current stock episode. Tiered as Aging (91 to 120), Overaged (121 to 180) and Critical (181 or more). |
| Plan / proposed action | A manager's recorded decision for an aging vehicle, such as Price Reduction Planned. |
| Needs a plan | Aging vehicles that are not reserved and have no active plan. |
| Freshness | When the inventory source was last verified. Stale after 120 seconds without verification. |

**Public references**

- [Keyloop Vehicle Hub](https://keyloop.com/vehicle-hub): stock management, filtering and reporting.
- [Keyloop Supply](https://keyloop.com/supply): product context within Fusion.
- [Keyloop Cloud and AWS](https://keyloop.com/blog/company/keyloop-partners-with-aws-to-power-keyloop-cloud): Fusion hosting foundation.
- [Keyloop Inventory Vehicles API](https://developer.keyloop.io/console/inventory-vehicles/): an example of Keyloop's published OpenAPI 3 partner interfaces. Internal Vehicle Hub contracts require confirmation.
