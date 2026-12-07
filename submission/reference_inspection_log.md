# Reference inspection log

This lists what was actually opened or run during the build. Live screenshots captured during this session are in `submission/references/`, with timestamps and HTTP status in `capture_log.json`.

| Reference | How it was inspected | Result |
|---|---|---|
| Master Specification v2 (docx, attachment 28560f6d) | Extracted to `reference/spec/master_spec_v2.txt`; used for module IDs (1–30 + 36), gates G01–G10, scorecard weights, solver rules | Inspected |
| Financial_Tests (ZIP) | Copied verbatim to `reference/Financial_Tests/`; `verify_fixture.py` run (`submission/logs/test-fixture.log`); CSV/JSON used by tests | Inspected and executed |
| Design 1 repo `ReplaceCashWorldCityEnvironment` @ f322ca9 | Shallow clone; read `public/cashworld/app.js` (77 KB), city JPEG pipeline, three r128 scene, feature inventory | Inspected (clone was later lost with /tmp; findings recorded in donor_mapping.csv) |
| Design 1 live (thirvive-design-1.vercel.app) | Reachable; before-screenshots recaptured to `submission/references/design1-before-*.png` | Inspected |
| Next01 repo `THIRVIVEDecisionOS` @ 1f61403 | Shallow clone; read HiGHS MILP, oracle and verifier | Inspected |
| Design 3 repo `ProfessionalFinancialDecisionGame2` @ a2c12b2 | Shallow clone; read util (sha256/prng) and beam search | Inspected |
| Design 7 HTML (attachment 8f1a59ce / ZIP) + live site | Opened HTML; screenshot of live site | Inspected |
| Design 3 and Design 5 live sites | Screenshots | Inspected (visual only) |
| Neon Cash World Operations Dashboard (PNG) | Viewed | Inspected |
| Realistic Smart City (attachment 3ac8fa8d) | Viewed; byte-compared with Design 1 `thirvive-city-1200.jpg` (identical) | Inspected |
| AI HQ holo-table (245b4527), Boardroom over city (94dff0e3) | Viewed | Inspected |
| WareTrack mp4 + frames | Frames viewed | Inspected |
| mini-ai-agency-office.vercel.app | Opened; screenshot | Inspected |
| makkook.ai/dios | Opened; screenshot | Inspected |
| highs.dev, developers.google.com/optimization | Opened (HiGHS API / status semantics; OR-Tools as alternative) | Inspected |
| agicap.com, kyriba.com | HTTP 403 from this environment (see capture_log.json) | Not accessible; not used |

Early-session reference screenshots were lost when `/tmp` was wiped; the set in `submission/references/` was recaptured in this session.
