# AI collaboration log

This log records how AI tools were used across the assessment, what they produced, where their output was challenged and how it was verified. The README has the summary; the design document's section 9 covers the design phase.

## Tools and roles

| Phase | Tool | Role |
|---|---|---|
| Domain research and first design | ChatGPT | Researcher and drafter |
| Design review | Claude | Independent critical reviewer |
| Implementation | Claude Code | Coding agent working in this repository |

## Phase 1: research and first design (ChatGPT)

Representative prompts and what came of them:

| Prompt (paraphrased) | Outcome | My decision |
|---|---|---|
| "I want to understand Keyloop's business and what they do with IT." | Overview of the DMS, Fusion, AWS hosting, partner APIs, VEGA analytics. | Context only. |
| "Do they have an Intelligent Inventory Dashboard?" | Vehicle Hub has stock search and slow-moving stock reporting; no public aging-action workflow found. | Scope the feature inside Vehicle Hub, not as a new product. |
| "What are the tech stacks?" | AWS and OpenAPI 3 confirmed; a Ho Chi Minh City Keyloop role names React, TypeScript, Node.js. Vehicle Hub's own stack unverified. | Treat internal stack as an assumption; align the prototype with React and TypeScript. |
| "Do they need this dashboard, given the three requirements?" | Requirement 1 mostly covered by Vehicle Hub; 2 is an enhancement; 3 is the main gap. | The manager's proposed action is the one new business record. |
| "As a CTO, produce the System Design Document." | First draft with diagram, components, flows, technologies, observability. | Accepted as a draft. |

Where the output was challenged:

- **JavaScript.** The first prototype used plain JavaScript for a no-build demo. I asked for TypeScript, given Keyloop's stack. It agreed and migrated.
- **Coverage.** I said the document did not cover the five required sections well. They were rewritten.
- **Thoroughness.** I asked for another review because the solution did not fully cover the requirements. It then found ages resetting on reload, conflicts discarding drafts, freshness that could never go stale and no checked-in tests.

## Phase 2: independent review (Claude)

I briefed Claude, gave it the design document and asked for a review against the brief.

| Finding | Action |
|---|---|
| Open questions were deferred to "discovery" instead of resolved as documented assumptions, which the brief asks for. | Added an Assumptions section to the design. |
| Service targets had no load figures. | Tied the targets to a stated scale. |
| The frontend, the implemented layer, had only a high-level diagram. | Added a component diagram of the prototype. |
| Test claims in the design were not backed by executed tests. | Rebuilt the implementation in this repository with CI, so every claim runs on each push. |

## Phase 3: implementation (Claude Code)

### Constraints given to the agent

- React and strict TypeScript, matching Keyloop's public stack.
- The review findings as acceptance criteria: typed contract, tests that prove behaviour, a design document that matches the code.
- Commit in meaningful steps with honest messages.

### Sequence and evidence

| Step | Commit | Evidence |
|---|---|---|
| Scaffold | `chore: scaffold ...` | Build passes with strict compiler options. |
| Rules, contract, mock, tests | `feat: add aging rule ...` | 32 tests pass. Mutation check: `>` to `>=` fails 5 tests; removing the version check fails 1. |
| UI | `feat: build Aging Stock dashboard UI` | Screenshots reviewed. Found and fixed stale history after a conflict and stale list after closing the editor. |
| Browser tests and CI | `test: add Playwright ...` | First run: 7 of 9 failed on label accessibility, a real defect, fixed. Then 9/9, and 27/27 with `--repeat-each=3`. |
| Documentation | `docs: ...` | Design updated to match the code and the review; OpenAPI checked for unresolved references. |
| Hardening | `feat: cross-tab write lock ...` | Cross-tab write lock, cross-tab refresh and a native modal dialog. +3 tests; the cross-tab test fails when its listener is removed. |

### Review loop on pull requests

After the first build I reviewed the running app from a dealer manager's point of view. Each finding became a pull request that the agent opened and I reviewed and merged.

| Pull request | Finding | Outcome |
|---|---|---|
| #1 Reserved vehicles | A reserved vehicle was flagged "Needs a plan" although a deal was in progress | **Sent back once**: the fix showed "No plan needed" next to an Add plan button. Revised so reserved vehicles cannot take a new plan, enforced in the API. Merged. |
| #2 Pagination | The footer did not say how many vehicles or pages there were | Range, "Page X of Y" and rows per page. Merged. |
| #3 Urgency tiers | A 91-day and a 245-day vehicle looked equally urgent | Aging, Overaged and Critical tiers. Merged. |
| #4 Summary cards | The figures were not clickable | Each figure opens the list it counts. Merged. |
| #5 Due date and target price | Plans had no deadline or target price | Built and tested, then **closed unmerged** as outside the brief. Recorded as a next step in the design. |

### Decisions the agent made that I reviewed

- Demo clock fixed to 3 Dec 2026 so ages are deterministic for reviewers, with `?today=` to move it.
- "Simulate feed outage" back-dates the last verification by three minutes so the stale state appears immediately; the real threshold stays 120 seconds and is unit-tested.
- Clearing a plan is allowed for any vehicle; recording a new plan requires an aging vehicle that is not reserved.
- A per-tab "Signed in as" switch exists only to demonstrate two-manager conflicts.

### Known limits

The prototype cannot prove shared persistence, server-side permissions, transactional writes or query performance at scale. These are listed as limitations in the README and as release gates in the design document.
