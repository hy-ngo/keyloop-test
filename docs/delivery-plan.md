# Delivery plan: leading this with a team

The prototype shows the product and its rules. This page covers how I would take it to production as an engineering manager: who does what, in what order, what could go wrong, and how we would know it is working. Durations are planning estimates to be refined in discovery.

## Outcome

Dealer managers in pilot branches review aging stock weekly in Vehicle Hub and record a plan for most aging vehicles, with no new incidents in inventory or pricing. Target: pilot in about 10 weeks, then rollout by tenant.

## Team and ownership

| Role | Allocation | Owns |
|---|---|---|
| Engineering manager (me) | Part time | Delivery plan, cross-team dependencies, risk, quality bar, stakeholder updates |
| Tech lead / backend engineer | Full time | API module, inventory adapter, action store, data model, migrations |
| Frontend engineer | Full time | Aging view and editor in the Vehicle Hub UI framework; contract tests against the API |
| QA engineer | Half time | Test strategy, acceptance and regression suites, pilot reconciliation |
| Product designer | Quarter time | Workflow validation with dealer managers, design-system fit |
| Product manager (partner) | Part time | Action codes, success measures, pilot dealer selection |

**Dependencies outside the team:** inventory team (stock-entry date, episode ID, freshness signal), identity team (branch-scoped entitlements), platform team (telemetry, CI/CD, feature flags). Each gets a named contact and an agreed date in week 1; these are the critical path.

## Milestones

| # | Milestone | Weeks | Exit criteria |
|---|---|---|---|
| 1 | Discovery | 1 to 2 | Inventory owner confirms the authoritative entry date, an episode ID that survives transfers, branch-scoped queries and a freshness signal. Action codes agreed with three pilot managers. Assumptions in design §1 confirmed or changed. |
| 2 | Read-only slice | 3 to 5 | Aging view behind a flag with real data. Counts reconcile with each pilot dealer's own aging report, including day 90 and day 91, transfers and unknown dates. |
| 3 | Action workflow | 6 to 8 | Transactional saves, audit and conflict handling. Concurrency, retry, permission and stale-feed tests pass. p95 latency and freshness targets met at the assumed load. Failed-save and stopped-feed drills completed. |
| 4 | Pilot | 9 to 12 | Selected branches live. Weekly review with pilot managers. Adoption and error metrics within agreed thresholds for three consecutive weeks. |
| 5 | Rollout | After pilot | Expand by tenant behind flags. Roll back by turning the flag off; recorded plans are kept. |

Milestone 2 ships value early and is the cheapest place to find disagreements about how age is counted.

## Top risks

| Risk | Impact | Mitigation | Owner |
|---|---|---|---|
| No stable episode ID across branch transfers | Plans attach to the wrong vehicle or ages reset | Confirm in week 1; fall back to an adapter-side mapping agreed with the inventory team | Tech lead |
| Inventory interface cannot filter "no plan" before paging | Needs a plan view shows wrong pages and counts | Ship the core aging list first; gate that view until the query is proven or a read model is approved | Tech lead |
| No measurable freshness signal | Managers act on sold vehicles | Make it a release gate for writes; read-only slice can ship without it | EM with inventory team |
| Entry dates are wrong in source data | Aging list is not trusted | Show "Age unknown" rather than guess; report data-quality counts to the inventory team | QA |
| Managers do not adopt it | Feature exists but changes nothing | Co-design with pilot managers; measure weekly use and plan coverage from day one | PM |
| Scope drifts into automatic price changes | Pricing incidents, longer delivery | Explicit non-goal: plans record decisions only; pricing stays in its own workflow | EM |

## Non-goals for this release

Automatic price or listing changes, demand forecasting and purchase recommendations, push notifications, and mobile-specific layouts. Each is a reasonable follow-up once the core workflow is adopted.

## Ways of working

**Definition of done:** reviewed pull request; behaviour covered by tests; contract tests pass against the real adapter; telemetry and alerts in place for new operations; docs updated; behind a feature flag.

**Using AI in the team.** The same rules I used on this assessment:

- Agents may draft code, tests and documents; an engineer reviews and owns every change that merges.
- The author and the reviewer are different, whether human or agent. An agent does not approve its own work.
- Every behaviour claim needs a test. New tests are checked for the ability to fail.
- No customer or dealer data goes into tools that are not approved for it.
- Prompts, specs and agent instructions that shape the code live in the repository, so the process is reviewable.
- AI-assisted commits are attributed, so reviewers know where to look harder.

**Cadence:** weekly demo to product and pilot dealers; weekly written update covering progress against milestones, risks and decisions needed; dependency check-in with inventory and identity teams until milestone 3.

## How we know it is working

| Area | Measure |
|---|---|
| Product | Weekly active managers; share of aging vehicles with a plan; days from becoming aging to first plan; stock turn against a pre-pilot baseline |
| Service | Availability, p95 latency and freshness against the objectives in design §6 |
| Delivery | Lead time for changes, change failure rate, escaped defects per milestone |
