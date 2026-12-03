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
7. Prototype and production readiness
8. How GenAI assisted the design phase
9. References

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
| Scale | Up to 50 branches and 5,000 vehicles in stock per dealer group, which sizes queries and 50-row pages. Peak load across all tenants is agreed with the platform team before the targets in section 6 are tested. |
| Keyloop internals | Vehicle Hub's internal stack and inventory contract are not public. Anything stated about them is an assumption to confirm with the Vehicle Hub and inventory owners; section 7 lists what production needs. |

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

The UI depends only on the `InventoryApi` contract; prototype-only controls (feed outage, reset, cross-tab updates) come through a separate optional `DemoControls` interface. Swapping the mock for an HTTP adapter changes one wiring file (`src/app/demoApi.ts`) and nothing in the views, which `tests/architecture.test.ts` enforces. The same behavioural test suite (`tests/contract.test.ts`) is written to run against either adapter.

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
| Vehicle Hub stock interface | Assumed owner: the inventory team. Supplies stock-entry dates, branch, price and availability for each stock episode. |
| Identity and entitlements | Assumed owner: the identity team. Supplies the user, tenant, branches and roles. The API applies them to every operation. |
| Action store | Persists current plans, append-only audit records and short-lived idempotency records. |
| Telemetry | Assumed: a platform team runs collection. The dashboard team owns alerts and first response; the inventory owner investigates upstream freshness incidents. |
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
| UI | React 18 and strict TypeScript | Keyloop's public engineering roles name React and TypeScript, so the code is familiar to Keyloop engineers; Vehicle Hub's own frontend stack is unconfirmed. Strict mode (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) catches the mistakes that matter here, such as treating an unknown age as a number or omitting the expected version on a save. |
| Build | Vite | Fast local builds and a static output that can be hosted anywhere. No server needed for the demo. |
| Mock backend | Asynchronous TypeScript adapter with localStorage | Implements the real semantics (paging, versions, idempotency, stale feed) without infrastructure, and lets two browser tabs demonstrate a real conflict. A JSON server would not model conditional writes. |
| Tests | Vitest for rules and contract; Playwright for browser workflows | Rules and contract run in about a second. Browser tests cover what managers actually do, including two tabs and a feed outage. |
| CI | GitHub Actions | Dependency audit, typecheck, unit and contract tests, build and end-to-end tests on every pull request and push to `main`. |
| Production UI and API runtime | Vehicle Hub's existing framework, design system and backend runtime | Inherits navigation, accessibility patterns, session handling and the release pipeline. A separate service is justified only if measured load or deployment needs require it. |
| Production interface | HTTPS, JSON REST, OpenAPI 3 | Three operations (list, save, history) fit plain HTTP, and Keyloop already publishes REST partner APIs such as Inventory Vehicles. A machine-readable contract supports validation and contract tests. |
| Production persistence | Approved relational store; PostgreSQL on Amazon RDS if a new store is needed | A unique episode key and a conditional update protect concurrent edits. One transaction keeps the action, audit and idempotency records consistent. Keyloop Cloud is publicly built on AWS. |
| Telemetry | OpenTelemetry with W3C Trace Context, exported to Keyloop's telemetry backend | Correlates browser, API and inventory calls without locking instrumentation to a vendor. |
| Delivery | Existing CI/CD, backward-compatible migrations, tenant feature flags | Lets a read-only slice ship first and a bad rollout be switched off per tenant. |

Polling and a relational store are starting points. They are revisited if measured latency, request volume or freshness misses the targets in section 6.

## 6. Observability and operations

| Signal | What is captured | How it is used |
|---|---|---|
| Structured logs | Request ID, operation, duration, outcome and a sanitised error code. Never notes, VINs, tokens or raw payloads. The prototype writes the same JSON events to the browser console, including client errors. | Find a support report by request ID (the UI shows a short reference when loading the list fails). Separate entitlement, inventory, conflict and storage failures. |
| Metrics | Request and error counts by operation and outcome; latency histograms for list and save; source verification lag; end-to-end stock update delay; conflicts counted separately from failures. Bounded labels only. | Dashboards for availability, latency and freshness side by side. |
| Traces | Context propagated from browser to API to inventory adapter and database. Spans for authorisation, stock lookup, batch action read and save transaction. Slow and failed traces retained. | Follow a slow list or failed save to the component responsible. |
| Business audit | Actor, episode, change, time and request ID, written in the save transaction. | Reconstruct who decided what when a change is disputed. |

**Proposed pilot service objectives** (at the scale assumed in section 1)

| Objective | Measurement |
|---|---|
| 99.9% monthly availability | Successful handling of valid list and save requests. Validation errors and edit conflicts are tracked separately and do not count as failures. |
| p95 list under 500 ms, save under 750 ms | API time for a 50-row page and representative saves at the agreed peak load. |
| 95% of stock changes visible within 60 seconds | From an upstream change to its appearance in an active browser. The stale banner appears after 120 seconds without verified source progress. |

Page the dashboard on-call for sustained error-budget burn or repeated save failures. On loss of source verification, alert the dashboard team and route to the inventory owner if upstream progress has stopped. Before enabling writes in the pilot, inject a failed save and a stopped feed in a test environment to prove correlation, alerting and the degraded UI.

**Security.** Tenant and branch scope come from trusted entitlements on every request, never from the browser. Permission tests cover cross-tenant IDs, branch transfers and users with several branches. Every write is validated server-side, including rules the UI also applies (eligibility, reserved vehicles, note length). In the browser, notes are rendered as text, the page ships a Content Security Policy, and stored data is treated as untrusted; the prototype tests each of these from the end user's side. Production hosting adds CSP and frame protection as response headers and keeps the dependency audit in CI.

## 7. Prototype and production readiness

| Quality | What the prototype does | What production needs before rollout |
|---|---|---|
| Scalability | Filtering, ordering and keyset paging happen behind the API; the UI renders 10, 25 or 50 rows a page. The mock scans an in-memory list. | Keep filtering and paging in the inventory query. Validate indexed queries and query plans at 5,000 vehicles and 50 branches. Prove the Needs a plan query before enabling that view. |
| Performance | Out-of-order responses are discarded; refresh pauses while the tab is hidden; one call per page. | Measure list and save against the p95 targets. Measure stock-change delay separately, since a fast response can still carry stale stock. |
| Reliability | Plans survive reload. Saves are serialised across tabs with Web Locks, and other tabs refresh as soon as a plan changes. Version checks reject stale edits and the editor keeps the draft. Retries reuse the idempotency key. Saves are blocked, and stock stays visible, while the feed is stale. Fixed entry dates and an injectable clock keep ages stable. | Enforce permissions, eligibility and versions server-side. One transaction for action, audit and idempotency record. Exercise timeouts, duplicates, stale stock, concurrent edits and sales during editing. |
| Maintainability | The UI depends only on the typed `InventoryApi` contract. Business rules live in pure functions. Outcomes are typed, not thrown. | Generate or check the HTTP adapter against `openapi.yaml`. Run `tests/contract.test.ts` against both adapters. |
| Observability | Every API call logs operation, request ID, duration and outcome; client errors are logged; notes are excluded (asserted by tests). | Export to Keyloop telemetry; dashboards for latency, failures, conflicts and freshness; prove a failed save can be traced and a stopped feed alerts. |

**Test evidence** · 43 unit and contract tests (architecture boundary, aging boundary, local midnight, leap years, bad dates, filters before paging, frozen cursors, transfers, versions, idempotency, cross-tab lock, eligibility, sold during edit, freshness, logging, untrusted stored data) and 18 Playwright scenarios covering the manager workflow, summary navigation, urgency tiers, reserved vehicles, paging, two-manager conflict, cross-tab refresh, keyboard and focus behaviour, feed outage, and end-user security checks (injected markup, Content Security Policy, tampered storage and crafted links). All run in CI on every pull request and push to `main`. The rule tests were checked by mutation: changing `>` to `>=` in the aging rule, or removing the version check, makes them fail.

## 8. How GenAI assisted the design phase

I used ChatGPT Sol as a research assistant and drafter, Claude Opus as an independent reviewer, and kept the decisions myself.

**Fitting the design to Keyloop.** I used ChatGPT Sol to learn the domain before designing: what a DMS does, where Vehicle Hub sits in Fusion's Supply area, and what Keyloop publishes about its stack (AWS hosting, REST partner APIs, React and TypeScript roles). That is why the feature is a module inside Vehicle Hub that reuses its inventory read path, identity and permissions, rather than a standalone service, and why the prototype is React and TypeScript.

**Edge cases.** ChatGPT Sol helped work through day 90 versus day 91, local midnight, branch transfers, a vehicle returning to stock and a sale while a manager is editing. Those cases produced the core rules: age is counted in calendar days in the group's time zone, plans attach to a stock episode rather than a VIN, and every save carries a version so nothing is overwritten silently.

**Where I overruled it.**
- It planned the prototype in plain JavaScript to avoid a build step. I required strict TypeScript, because the boundary between UI and backend needs a typed contract.
- Its first design covered the required sections thinly; I had diagram, components, data flow, technologies and observability rewritten against the brief.
- Its readiness assessment described what the design intended, not what the prototype proved. A second pass against the acceptance criteria found four real gaps: ages reset on reload, a conflict lost the manager's draft, inventory could never show as stale, and there were no tests. Each became a requirement with a test.

**Independent review.** Claude Opus, which had not written the design, reviewed it against the brief. It found open questions left undecided instead of recorded as assumptions, and claims about tests that had not been run. Both were fixed: section 1 lists the assumptions, and every claim about the prototype is now backed by a test in CI.

**Final fact-check.** Before submission Claude Opus checked every claim in the docs against the code and Keyloop's public pages. Ten were overstated. The most important was that the UI was said to depend only on the API contract while it still imported the mock; the code was changed to make the claim true and an architecture test now enforces it.

The dashboard itself uses a deterministic aging rule and records decisions made by managers.

## 9. References

- [Keyloop Vehicle Hub](https://keyloop.com/vehicle-hub): stock management, filtering and reporting.
- [Keyloop Supply](https://keyloop.com/supply): product context within Fusion.
- [Keyloop Cloud and AWS](https://keyloop.com/blog/company/keyloop-partners-with-aws-to-power-keyloop-cloud): Fusion hosting foundation.
- [Keyloop Inventory Vehicles API](https://developer.keyloop.io/console/inventory-vehicles/): an example of Keyloop's published REST partner interfaces (create, reserve and update prices). Internal Vehicle Hub contracts require confirmation.
