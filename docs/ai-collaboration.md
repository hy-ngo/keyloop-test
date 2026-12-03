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

- **JavaScript.** The first prototype used plain JavaScript for a no-build demo. I asked why not TypeScript, given Keyloop's stack. It agreed and migrated.
- **Coverage.** I said the document did not cover the five required sections well. They were rewritten.
- **Thoroughness.** I told it its suggestions "weren't very thorough against the requirements" and asked for another review. That review found ages resetting on reload, conflicts discarding drafts, freshness that could never go stale and no checked-in tests.

## Phase 2: independent review (Claude)

I gave Claude the brief (PDF) and the design document and asked for a review against the brief. Findings, ordered by impact:

1. The GenAI section required by the brief was missing. (I had asked ChatGPT to remove an earlier version.)
2. Open questions were deferred to "discovery" instead of resolved as documented assumptions, which the brief asks for.
3. Service targets had no load figures.
4. The frontend architecture, which is the implemented layer, was a four-box diagram.
5. The design document claimed a Playwright suite that, according to the transcript, had never been executed.
6. The demo link only worked for my ChatGPT account.

I also asked why the brief lists agentic coding tools. The answer: they are free, and every one of them is an agent that works on a repository, which signals that Keyloop wants to see an agent directed on a real codebase, with a visible process. That is why the implementation was restarted in this repository.

## Phase 3: implementation (Claude Code)

### Constraints given to the agent

- Use my personal GitHub account; build from scratch "the right way".
- Follow the review: React and strict TypeScript, typed contract, tests that prove behaviour, a design document that matches the code.
- Commit in meaningful steps with honest messages; do not recreate the earlier history.

### Sequence and evidence

| Step | Commit | Evidence |
|---|---|---|
| Scaffold | `chore: scaffold ...` | Build passes with strict compiler options. |
| Rules, contract, mock, tests | `feat: add aging rule ...` | 32 tests pass. Mutation check: `>` to `>=` fails 5 tests; removing the version check fails 1. |
| UI | `feat: build Aging Stock dashboard UI` | Screenshots reviewed. Found and fixed stale history after a conflict and stale list after closing the editor. |
| Browser tests and CI | `test: add Playwright ...` | First run: 7 of 9 failed on label accessibility, a real defect, fixed. Then 9/9, and 27/27 with `--repeat-each=3`. |
| Documentation | `docs: ...` | Design updated to match the code and the review; OpenAPI checked for unresolved references. |

### Decisions the agent made that I reviewed

- Demo clock fixed to 3 Dec 2026 so ages are deterministic for reviewers, with `?today=` to move it.
- "Simulate feed outage" back-dates the last verification by three minutes so the stale state appears immediately; the real threshold stays 120 seconds and is unit-tested.
- Clearing a plan is allowed for any vehicle; recording a new plan requires an aging vehicle.
- A per-tab "Signed in as" switch exists only to demonstrate two-manager conflicts.

### Cross-checking the earlier ChatGPT prototype

I gave the agent the ChatGPT source as a reference and asked it to take what was useful. It read the code without running it and compared it with this repository.

| Idea in the ChatGPT version | Decision | Reason |
|---|---|---|
| `navigator.locks` around the read-check-write | **Adopted** | Closes the cross-tab race that this repository had listed as a limitation. |
| Refresh on the browser `storage` event | **Adopted** | A plan saved in one tab shows in the other immediately, not after the 30 s poll. |
| Native `<dialog>` with focus returned to the opener | **Adopted** | Proper focus trap, Escape handling and inert background, replacing a hand-built overlay. |
| Free-text search and a sort toggle | Not adopted | Outside the brief; a sort toggle conflicts with the stable keyset order the paging relies on. |
| Offset paging, errors thrown as exceptions, last-updated only (no history), no idempotency | Not adopted | Weaker than the current cursor paging, typed outcomes, audit history and idempotent saves. |
| Clearing a plan requires the vehicle to still be aging | Not adopted | A manager should always be able to withdraw a plan. |

Evidence: one new contract test for the lock, two new browser tests (cross-tab refresh; Escape and focus return). The cross-tab test fails when the storage listener is removed.

### Known limits

The prototype cannot prove shared persistence, server-side permissions, transactional writes or query performance at scale. These are listed as limitations in the README and as release gates in the design document.
