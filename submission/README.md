# THIRVIVE NEXT: Design 1 Evolution (candidate submission)

**"Your business. Optimized."** An adaptive, optimization-native Financial Decision OS. Design 1's city-first Cash World is evolved into real-time 3D, driven by one canonical financial model and a formal solver.

> Status: working prototype, **not deployed** (deployment was not authorized). Synthetic data only. Visual quality **requires an independent reviewer**. The self-assessment in `evaluation_scorecard.csv` is provisional.

## 1. Candidate identity
| Item | Value |
|---|---|
| Repository | This Figma Make workspace (isolated candidate; donors untouched), branch `main` |
| Base commit | `8540066` (scaffold bootstrap); history in `diff_manifest.txt` |
| Stack | React 19, React Router 8 (data mode), zustand, three 0.187 + @react-three/fiber 9 + drei 10 + postprocessing, Tailwind v4, Vite 8, HiGHS 1.16 (WASM, Web Worker) |
| Build | `pnpm install --frozen-lockfile && pnpm run build` |
| Checks | `pnpm run typecheck` · `pnpm test` (Python fixture verifier + 21 Node core tests) · `node tests/e2e/{flow,interact,tour}.mjs` with the dev server running |
| Preview | Supervised dev server in the Make workspace. No public URL (not deployed). |
| Toolchain measured | Node 22.23.5, pnpm 10.34.3, headless Chromium (SwiftShader WebGL2) |

## 2. What is in the app
Six destinations share one model:
- **Cash World**: default; real 3D city with 11 districts. Includes Cash Now (13 weeks), Cash Ahead (12 months), Strategic Outlook (36 months), Why, Evidence, Data Health, Events, Changes, the Financial Time Machine and transaction tracking.
- **Decision Lab**: CORE (formal solve), Parallel Worlds (3D), Strategy, Funding, Simulate, Compare, Stress, Chain Reaction and Plan.
- **AI Headquarters**: explorable 3D office with six specialists. Includes the Mathematical AI Board, Ask (EN/AR, optional consented voice), Squad and MCP.
- **Missions**: six data-driven missions with evidence-based milestones.
- **Decision Operations**: Action Depot (exact payloads and hashes), Outcomes (synthetic bank receipts), Register, Verified Memory, Outbox, and Audit & Replay (hash chain).
- **Workspace**: profile and policy guardrails, data editor, CSV/XLSX import, connections, privacy, model explorer, settings, new workspace.

**Signature behaviours:**
- Every KPI, label, chart, 3D height and flow derives from the current immutable snapshot.
- Any material change commits a new snapshot. It invalidates stale plans and pending approvals, re-solves in a worker, and rejects stale solver responses by hash.

## 3. Results (fixture TV-PYC-91-v1, unchanged)
| Check | Result | Evidence |
|---|---|---|
| Baseline | Opening 240,000; Safety low **−35,000 on D40 (week 6)**; reserve 30,000 | test-core.log T01 |
| Eight combinations | none −35k, A −10k, B −17k, C −23k, AB +8k, AC +2k, BC −5k, ABC +20k. Exact match to `expected_results.csv` (costs and endings included) | solver_results.json, test-fixture.log |
| Strict solve | **INFEASIBLE** (HiGHS; oracle agrees) | solver_results.json |
| Diagnostic | **A+B+C, low +20,000, gap 10,000, cost 1,100**, labelled *PARTIAL — TARGET UNMET*. Never shown as success. | UI screenshots 01, 10 |
| Optional F | Disabled by default. When enabled: ABCF **OPTIMAL 35,000**, cost 2,100, repayment 16,000 on D75, ending 67,900. Conditional scenario only. | solver_results.json runWithOptionalF |
| Post-settlement regression | Receipt of 20,000 on D40, then: B+C = **+15,000**; stale plan → Needs Refresh; pending B/C approvals invalidated; duplicate callback ignored; **5,000 outstanding**; A re-drafted for 5,000; edit after approval invalidates it (T09) | e2e-flow.json (13/13 via the real UI), test-core.log |

Other workspaces (each objective inferred from data):

| Workspace | Inferred mission | Result |
|---|---|---|
| Cairo Clinic | recover_revenue | R1+R3+R7 = 125,000 within 12 h capacity |
| Nile Distribution | optimize_expenses | X1+X3 |
| Pyramid Software | afford_hire | H1+H3 (beam finds only H1) |
| Alexandria Coffee | prepare_expansion | E1, no debt |
| Red Sea Travel | survive_decline | P-03+R1, PARTIAL (the overdraft's own D87 repayment re-creates the low) |

## 4. Verification run in this session
| Check | Outcome | Log |
|---|---|---|
| Typecheck (`tsc --noEmit`) | exit 0 | logs/typecheck.log |
| Production build | exit 0 (warning: chunks > 500 KB) | logs/build.log |
| Clean-room install → typecheck → build → core tests | all exit 0 | logs/clean-install.log |
| Supplied Python fixture verifier | PASS (2/2) | logs/test-fixture.log |
| Core tests (Node test runner) | 21/21 pass | logs/test-core.log |
| E2E governance loop (browser) | 13/13 pass | logs/e2e-flow.json |
| E2E interaction (picking, zoom, keyboard, time, reconciliation, deep link, CSV import) | 10/10 pass | logs/e2e-interact.json |
| Route sweep desktop 1440×900 | 42 routes, 0 console errors; 8-step board; 6 datasets | logs/tour-desktop.json |
| Route sweep mobile 390×844 | 42 routes, 0 console errors | logs/tour-mobile.json |
| Route sweep Arabic RTL | see logs/tour-ar.json | logs/tour-ar.json |

## 5. Performance (measured, labelled)
Measured in a cloud container, headless Chromium, **CPU-only SwiftShader WebGL**. This is not a physical device or GPU.

| Metric | 1440×900 | 390×844 |
|---|---|---|
| Load event | 4.2 s | 2.5 s |
| First CORE run visible (worker incl. HiGHS WASM init) | 6.9 s | 3.3 s |
| Solver round-trip in browser (fixture) | 773 ms | 481 ms |
| FPS (5 s sample, Cash World) | 1.5 | 2.5 |
| JS heap | ≈101 MB | ≈98 MB |
| CORE fixture run in Node (MILP / oracle / beam / alternatives) | 226 ms (58 / 3.7 / 3.9 / 126) | — |

FPS on GPU hardware was not measured.

## 6. Evidence index
- `screenshots/final/desktop`, `screenshots/final/mobile`, `screenshots/final/ar`: Cash World, district, Cash Core, transaction tracking, horizons, Why, Data Health, Lab tabs, Parallel Worlds, Stress, Chain Reaction, HQ, AI Board in session and complete, Ask, Squad, MCP, Missions, Ops, Workspace, plus the five other datasets.
- `screenshots/design1-before-after.png`: Design 1 live (before) vs THIRVIVE NEXT (after). Raw captures are in `references/`.
- `video/thirvive-walkthrough.mp4` (and `.webm`): scripted walkthrough covering tracking, Time Machine, Lab, HQ board, approval, execution, receipt and re-optimization, and Arabic. Recorded headless on SwiftShader, so motion is choppy.
- `solver_results.json`, `acceptance_gates.csv`, `evaluation_scorecard.csv`, `original_module_traceability.csv`, `donor_mapping.csv`, `added_merged_removed.md`, `reference_inspection_log.md`, `asset_provenance.md`, `limitations.md`, `diff_manifest.txt`, `logs/`.

## 7. Evaluation mission script (spec D07): where each step lives
1. **Detect W6**: Cash World analyst and KPI "Next pressure", D40 / week 6.
2. **Inspect D40 obligations and evidence**: scrub the Time Machine to D40, then use the Payroll & Tax district, the line inspector, and Evidence.
3. **Simulate A+B**: Lab → Compare or Simulate, conditional scenario (low +8,000, gap 22,000).
4. **Optimize ABC**: Lab → CORE (strict INFEASIBLE; diagnostic ABC).
5. **Block false success**: PARTIAL — TARGET UNMET labels throughout; Missions show `target_unmet`.
6. **Disable A**: Lab → Strategy or Funding availability toggles (BC −5,000).
7. **Compare F scenario**: Lab → Funding / Parallel Worlds (ABCF 35,000, repayment D75).
8. **Approve draft**: Ops → Action Depot.
9. **Verify partial settlement**: Ops → Outcomes (20,000 received, 5,000 outstanding).
10. **Replay**: Ops → Audit & Replay, or the Time Machine version selector.

Steps 1, 4, 5, 8, 9 and 10 are automated in the e2e suites. Steps 3, 6 and 7 are covered by core tests (T02/T04/T05/T06) and are present in the UI, but were not clicked through by an automated browser test.

## 8. Limitations and next steps
See `limitations.md`. Next steps:
- A backend with authentication and tenant isolation (pilot gate T13).
- Live connectors.
- A server-side LLM provider behind the existing deterministic tool layer.
- GPU-device performance measurement.
- Code-splitting.
- Board-camera focus.
- Full Arabic narration.
- An independent visual review.
