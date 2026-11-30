# November 30 sandbox repairs

The [original audit](README.md) records the starting state. This ledger covers all 47 repairs, the extracted itch archive, sharing on the public Vercel release and Build, Train and Course in iPhone Simulator Safari.

## Release blockers

| ID | Change | Acceptance evidence |
| --- | --- | --- |
| R1 | Both share routes serve the same preview. A fixed script fetches the model as data. | Chromium drew Pipit under the page’s script policy and downloaded the original weight payload through each route. |
| R2 | The production and development handlers use the application’s version-aware codec. | Native production-module and local fixtures cover model versions 1–3, clocks, specialist data and evaluation settings. Current Pipit passed both HTTP routes. |
| R3 | Navigation, setup, the inspector and the active transport now leave the viewport available for the creature. | At 390 × 844, Train grew from zero canvas height to 664 px. Build and Course also have 664 px. At 1280 × 720, Train grew from 197 to 572 px. Play, Stop, setup and inspector were exercised on the phone layout. |

[Phone Train](after-train-phone.png) · [Laptop Train](after-train-laptop.png) · [Phone Build](after-build-phone.png) · [HTTP regression](../../../scripts/smoke-share-http.mts)

## Editing and navigation

| ID | Change and check |
| --- | --- |
| E1 | Body-edit shortcuts follow the visible editor and its focus. A two-joint body survived Ctrl+A and Delete in Library, Tutorial and Trophies. |
| E2 | Undo restores the recorded body, controller bytes, binding, replay and label. Clearing Pipit and undoing reproduced its previous draft exactly. |
| E3 | Body and course drafts survive reload. Course replacement is undoable. One box, Gauntlet, then Undo gave obstacle counts of 1 → 7 → 1. |
| E4 | Staged training owns its base course only while active. Course edits and package changes clear the former stage selection and resolve the current course. |
| E5 | A drag snaps the original position plus total displacement. One pointer move and forty moves both translated a box from x=100 to x=110 and preserved its off-grid height of 11.4. Undo and dragging back to the starting point both restored x=100. |
| E6 | Generated lessons follow marker IDs. Editing, duplicating or removing checkpoints updates the sequence. Each surviving checkpoint appeared once and remained in the full course. |
| E7 | Empty Train offers Draw, Import and Try Pipit. Combat can use house entrants. Chrome opened both from fresh profiles. |
| E8 | Frame fits authored geometry and spawn. Touch pan/pinch, zoom controls and a keyboard cursor work in the editors. A two-finger gesture left the body unmodified. |
| E9 | Physics settle explicitly uses idle drive. Returning to Play best reinstates the trained policy. |
| E10 | Group movement clamps one translation vector at the floor. A two-unit vertical bone kept its length and its original Undo snapshot. |

[Workspace browser checks](../../../scripts/smoke-workspace-editor.mts) · [Selection and curriculum checks](../../../scripts/smoke-editor-selection.mts)

## Training and replay

| ID | Change and check |
| --- | --- |
| T1 | File and Library loads validate the incoming workspace before applying it. Play best restores its saved sensor layout. Pipit retained its 12 inputs. |
| T2 | A winner carries its evaluated body, runnable actuator rows and continuation data. A structurally mutated Motor Cart retained its wheel outputs through training, save, export, reimport and replay. |
| T3 | Solo and cohort spawns share the mass rules. Pipit’s published file carries the legacy foot mass explicitly. Ranked locomotion evaluations use independent worlds so packing and previous replays cannot change a result. Four identical policies matched joint-for-joint in a 20-second batch. |
| T4 | Winners retain their evaluation settings. Replay uses the same scorer and keeps base measurements alongside weighted fitness. Pipit and a non-default 60 Hz cart passed trajectory and score comparisons. |
| T5 | Leaving for Trophies pauses a run and displays a resume action. Chrome returned to Train, stopped the run and played the retained winner. |
| T6 | Headless and visible evaluations share the episode accumulator and surface inputs. Flat floor, raised platform and free-flight fixtures exercise the distinction. |
| T7 | New evaluations require supported touchdown after airtime for landing credit. The fixture distinguishes an airborne region crossing from landing. Saved evaluation versions govern legacy playback. |
| T8 | The versioned controller manifest describes the observation vector actually supplied to the network. Known-pose tests check channel meanings, units and ranges. |
| T9 | The viewer and verifier use the same gait criterion. The extracted viewer reported the gate at 10.98 s and the two-foot crossing at 12.467 s, with three checkpoints and 23 lifts. |
| T10 | Saved seed compatibility uses actuator identity. A permuted-row fixture checks the retained and reordered bindings. |

Train also offers **Compare** beside **Play best**. It runs winner and zero drive at the recorded settings and can repeat both on four shifted courses. Pipit’s 20-second original gave 43.40 m and 3/3 checkpoints for the winner, 0.40 m and 0/3 for zero drive. The stricter walking demo finishes when the two-foot gait criterion is met. [Comparison](after-compare-laptop.png) · [Evaluation checks](../../../scripts/smoke-evaluation-parity.mts) · [Walking verifier](../../../scripts/walker/verify.mts)

## Files and sharing

| ID | Change and check |
| --- | --- |
| L1 | Unreadable or unavailable data is guarded from writes. Library recovery downloads original bytes and offers a deliberate reset or retry. Browser fixtures recovered a model library and a body draft, including a failed write and later retry. |
| L2 | File export serializes the winner independently of local Save. With browser writes failing, Chromium downloaded a version-3 Pipit with its 12-input controller and 412 weights. |
| L3 | Train imports and exports experiment packs and named recipes. Disco imports its saved setups. A clean profile restored Pipit’s body, course, controls, evaluation metadata and weights from the pack. |
| L4 | The itch archive includes the Pipit model. The static build offers local file actions. The extracted archive played the walker, downloaded its model and opened its training workspace. |
| L5 | The trained shelf lists all records, supports search and makes body filtering explicit. The fifteenth of fifteen entries was searched and reopened. |
| L6 | Course and trained-model deletion identify the record and ask for confirmation. Browser tests cancelled and confirmed both actions and checked the stored results. |
| L7 | Save updates the originating course package. Save a copy creates a separate identity. Two saves and one copy yielded revisions 2 and 1 under different IDs. |
| L8 | A listing failure returns the working share and allows a retry against the same ID. Gallery reads retain continuation and order by listing time. Tests cover a failed second write and a three-page store. |

[File-action browser checks](../../../scripts/smoke-workspace-files.mts) · [Train files and recovery](../../../scripts/smoke-training-files-ui.mts) · [Sharing contract](../../../scripts/smoke-share.mts)

## Disco, Combat and trophies

| ID | Change and check |
| --- | --- |
| M1 | Solo controllers dispatch by task. A known dance network with the same input width as Boxing received audio observations and produced nonzero drive. |
| M2 | Mode changes preserve the installed reactive Disco drive provider. Multi-dancer and match transitions returned to working solo drive. |
| M3 | Recording follows the track that successfully loaded. Generated 8 s and 12 s tracks exercised rapid switches, a failed decode, recording and independent sample removal. |
| M4 | Race heats and rematches use the selected world and its spawn. The UI placed lanes at 96.5/103.5 on an authored course and −3.5/+3.5 on Flat Ground. |
| M5 | Both displays use the result’s winner and agree on a draw at displayed precision. Fixtures cover both winners and a draw. Both views agreed on a completed browser race. |
| M6 | Unhorse and knockback points require a scored interaction and subsequent effects. Mirrored zero-drive jousters timed out 93.28 m apart, earned zero opponent-caused points and drew. |
| M7 | Stopped boxing pairs freeze their scoring inputs. Exhibition and live count-outs agreed. A second pair ran 90 more steps without changing the terminal score. Simultaneous count-outs ended as draws. |
| M8 | Trophy eligibility permits deliberate feats on their named task and preserves off-task conditions for surprise feats. Positive episodes exercised all 100 goals through the evaluator, including the final award after 99 earlier discoveries. |
| M9 | Failed trophy writes retain a deduplicated session ledger and expose Retry. Five discoveries appeared once each during a real Pipit replay and survived reload after retry. |

[Match regressions](../../../scripts/smoke-specialist-matches.mts) · [Disco audio browser checks](../../../scripts/smoke-disco-files-ui.mts) · [Combat browser checks](../../../scripts/smoke-combat-ui.mts) · [Trophy checks](../../../scripts/smoke-trophies.mts)

## Accessibility, feedback and performance

| ID | Change and check |
| --- | --- |
| U1 | Share and discovery use native modal dialogs with managed focus. Share opened on its first control, wrapped Tab and Shift+Tab, and returned focus to Share trained inside the still-open inspector. |
| U2 | Header navigation supports keyboard traversal, goals expose their selected state and help text is associated with its control. The browser check navigated from Build to Train with Arrow Right. |
| U3 | All eight selected skills measured 7.97:1 text contrast in Chromium. With reduced motion enabled, Pipit’s Sprint Finisher award opened a focused dialog, displayed the award text and created no confetti canvas context. |
| U4 | Setup, Library and Train derive names and compatibility from the workspace. Imported Pipit shows its physical snapshot and available source information. A locally trained winner retained its original r1 source after the body advanced to r2. |
| U5 | A save failure stays in the active workspace and offers recovery or export. Failed body Save left Build usable and exported the same joints. |
| U6 | Tutorial has a lightweight entry at `?view=tutorial`. The replay, simulator and physics runtime load separately. Tutorial and Train requested no Disco audio. Disco requests track metadata when opened. |
| U7 | Headless evolution frees owned worlds on success, cancellation and callback error. Static editor canvases repaint on input, resize, state changes and sprite readiness. The lifetime and foreground renderer measurements are below. |

Build can now store selected assemblies and reinsert them after reload. Inserting a seven-joint, seven-bone, four-muscle assembly into Pipit produced 14 distinct joints, 14 bones and eight muscles. Attachment and drive-group fixtures check the remapping. The inspectors also offer actions for missing actuators, checkpoint order and spawn framing.

### Measurements and coverage

* **Cold load.** On this workstation, Chromium showed Tutorial controls in 550 ms after loading 231 kB of JavaScript (74 kB transferred). Pipit’s Train controls appeared in 1,013 ms after 2.52 MB (870 kB transferred), including the deferred 1.54 MB Rapier runtime. Opening the Disco inspector from a fresh visit took 975 ms and read 256 KiB from the optional track at the measurement point. Tutorial and Train made zero audio requests. These are single local observations. [Production and archive browser check](../../../scripts/smoke-static-build.mts)
* **Idle and lifetime.** Both editors produced zero idle paints across three three-second samples each. Build with Pipit used 21.698 ms of renderer task time over 9.034 s. Course with Gauntlet used 1.043 ms over 9.035 s. After 18 warmups, 40 completed runs, 40 cancellations and 40 progress-callback errors freed all 280 measured worlds. Post-GC JS heap moved from 15.481 to 15.723 MiB. [Measurement script](../../../scripts/profile-lifetimes.mjs)
* **Regression checks.** `npm run smoke:all` passed all 23 suites. The production build, API typecheck, sharing HTTP checks and browser runs for editing, file recovery, Combat and Disco also passed. `npm run smoke:static-build` opens the production distribution and an extracted copy of `solemn-sandbox-itch.zip`.
* **Initial scope.** The first pass used desktop Chromium, emulated touch, localhost HTTP handlers and an extracted static zip. The hosted and Safari follow-up below extends that coverage.

## Hosted sharing and mobile release checks

The public Vercel release trained a Simple Hopper with 412 weights and a fitness of 33.157570. Its unlisted version-1 share returned HTTP 201. In a separate browser profile the preview opened, the app confirmed the import, the replay advanced and a fresh export retained the winner’s weights. This older release rejected the version-3 Pipit file as unsupported.

The Vercel candidate shared version-3 Pipit through the Train inspector with public listing disabled. Its preview drew the creature and offered the original model download. A fresh visitor accepted the import, re-exported the same body, 412 weights, course and evaluation settings, then played the creature past one metre. The visitor’s saved-model library stayed empty. The candidate also reopened the public version-1 Hopper with all 412 weights. The previous public release returned HTTP 404 for this version-3 share before rollout. [Hosted preview screenshot](hosted-pipit-share.png) · [Hosted browser regression](../../../scripts/smoke-hosted-share.mts)

In Playwright WebKit 26.5 on Windows, tapping Train widened the 390 px workspace to 401 px, and tapping Course widened it to 449 px. The Build toolbar could stretch the 664 px viewport to 730 px. A touch tap had opened hover help. Help now follows mouse hover or keyboard focus, and the bubble fits the available space. Portrait checks at 320, 375 and 390 px and a landscape check at 664 px passed. The touch regression also authored a body with three joints, two bones and a muscle, trained and played a winner, and moved, undid and reloaded a course obstacle. [WebKit touch regression](../../../scripts/smoke-mobile-webkit.mts)

On the iPhone 17 Pro Simulator, Apple's Safari 26.5 WebDriver delivered a trusted bone drag from (129, 404) to (201, 332). Its pointer release reported (0, 0) while the corresponding touch-end retained (201, 332). A trusted WebKit regression reproduced the lost bone and a course obstacle jumping to the wrong position. The editors now use the last in-canvas contact when the release reports (0, 0), the canvas excludes that point, and the preceding contact was inside. The same Apple drag created the bone after the fix. A separate direct touchscreen run delivered both release events at (201, 332) and created the same bone. The regression also checks intentional drags outside the canvas and taps. [Touch input handling](../../../src/editor/EditorSurface.tsx)

### Public release

The deployment uses a snapshot of the local workspace. The optional Disco MP3 is a local asset. [Disco track notes](../../DISCO_TRACK.md)

Vercel promoted the reviewed source to production deployment `dpl_FCP8DPHNgFgGPn73rT2JuxfKsdHP`. All ten JavaScript and CSS bundles served by the public domain matched the tested build byte for byte. The version-3 Pipit link that previously returned HTTP 404 opened publicly, downloaded, re-exported with its 412 weights and played past one metre. The earlier version-1 Hopper also reopened in a clean browser and played. Its version-3 export retained all 412 original weights and its exact fitness. [Public sandbox](https://solemn-sandbox.vercel.app)

On the public site, Evolve fresh trained a new Pipit with fitness 5.274022 and weights distinct from the starter. Sharing returned HTTP 201. A clean browser downloaded and reopened an exact match for the original export, including all 412 weights, the body and the course. The replay travelled past one metre. The new share stayed out of the public gallery. The same test independently trained, shared and reopened a different winner on the protected preview.

In ordinary Safari 26.2 on an iPhone 17 Pro Simulator, touchscreen taps and drags completed Build, Train and Course on the protected candidate and on the public site. The public run placed three joints and dragged a bone into place. It evolved Pipit through generation 2, saved a winner with fitness 4.626 and recorded eight distinct joint poses during replay. Course went from three obstacles to four, Undo restored three, and the re-placed box at (17.5, 20) remained there after reload. All three workspaces fit the 402 × 714 px viewport. A separate Safari run also exercised keyboard activation of the toolbar. [Public touchscreen run](https://github.com/Jaytecit/Fresh-Start/actions/runs/46522775330) · [Preview touchscreen results](https://github.com/Jaytecit/Fresh-Start/actions/runs/46516841005) · [Keyboard and touch run](https://github.com/Jaytecit/Fresh-Start/actions/runs/46516240905)

[Build screenshot](safari-build.png) · [Train replay screenshot](safari-train.png) · [Restored Course screenshot](safari-course.png)

After verification, the temporary GitHub test branch and Actions secret were removed. Vercel's audit confirmed revocation of every temporary preview link. The public homepage and the newly trained creature's share page both returned HTTP 200 after cleanup.
