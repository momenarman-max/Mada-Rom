# Engineering notes for Mada ROM

## STACK

[Package scripts](../package.json) run a Next.js App Router application with React and TypeScript on Node 24. The [measurement view](../components/measure.tsx) uses a local camera. [Geometry](../lib/geometry.ts), [tracking](../lib/tracking.ts) and [trial selection](../lib/trial.ts) are independent from [account and record storage](../lib/server). The Node route supports SQLite and PostgreSQL.

## DAILY

Agent Sort identified four routine references for this workspace.

| Reference | Where to use it |
| --- | --- |
| Ponytail | Keep the single application and one clinic route small |
| frontend-patterns | Bilingual forms and measurement states in app and components |
| backend-patterns | Scoped account, patient and session queries in lib/server |
| verification-loop | Run the test, typecheck and build scripts after edits |

## LIBRARY

The project shortlist contains eleven specialist references. Hallmark, Impeccable, Unslop and UI UX Pro Max support design and accessibility reviews. The Matt Pocock workflows grill-me and implement-spec cover requirements and implementation. Find Skills, Agent Sort and Graphify support discovery, task selection and code navigation. Bun and the Next.js Turbopack guide remain available if the runtime or bundler changes.

## INSTALL PLAN

Retain the existing skill library. Graphify was run in an isolated tools folder on source code only. It produced the local [interactive graph](../graphify-out/graph.html) and [report](../graphify-out/GRAPH_REPORT.md). These generated files are outside version control. No global hooks or skill replacements are required to run the application. No pre-existing language rules were removed.

## VERIFICATION

- See the [verification report](verification.md) for the 42 passing Node tests and 50 passing browser cases. Six WebKit camera cases could not run in this Windows build. Coverage includes owner isolation, recovery, cookie expiry, input checks, the 264 choices across movements, sides and modes, reference matching and version history, signed geometry, visibility, [marker detection](marker-model.md) and trial stability on both normal and slow feeds.
- Production compilation and type checking passed. A browser run against a separate database created a therapist and a test patient, measured a simulated elbow from 20° to 120° with a visibility gap, saved 100° of excursion, exported a coded workbook and CSV, printed a long report and reopened the history. A second synthetic visit gave a change of +8° with the other side and PROM excluded from the comparison.
- An artificial camera feed without a visible person yielded no angle in automatic pose and hand modes. Both models loaded from the local origin. Browser policy blocked attempted library telemetry. Preserve the same-origin connection policy when deploying.
- The main screen was reviewed in Arabic and English. Hallmark rendered five viewport captures. Impeccable's manual check returned no findings. Additional browser checks covered widths from 320 to 1250 pixels, zoom, camera denial and tab changes.
- Clinical accuracy, performance on patients and identity tracking with overlapping hands remain unverified. The prototype uses published descriptive bands only in matching groups. The clinical rule list starts empty. Clinical approval, validation data and a reviewed deployment are still required before clinical use.
