# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Web viewer/editor for MS Project files. Schedules are planned in MS Project and Excel export loses the task hierarchy; this app shows the hierarchy (grid + Gantt), offers basic filters and edits, and exports Excel with outline groups or MS Project XML. UI text, README and user-facing errors are in Portuguese (pt-BR); code and comments are in English.

Naming: the repository/package/compose service is `mpp-viewer`; the UI brand is still "Cronograma" (page title, Welcome screen, FastAPI title, Excel sheet name — `App.test.tsx` asserts the sheet name). Browser storage keys are prefixed `mpp-viewer:` (`lib/storage.ts`); changing the prefix drops users' saved session and preferences. Licensed GPL-3.0-or-later (`LICENSE`); new dependencies must be GPL-3-compatible (MPXJ is LGPL).

## Commands

Frontend (`frontend/`, Node 20+):

```bash
npm run dev                         # Vite on :5173, proxies /api to BACKEND_URL (default http://localhost:8081)
npm run build                       # tsc -b && vite build → frontend/dist
npm run lint                        # oxlint
npm test                            # vitest run (jsdom)
npx vitest run src/lib/lib.test.ts  # one file
npx vitest run -t "collapses a phase"   # one test by name
npx tsc -b                          # type-check app + tests
```

Backend (`backend/`, Python 3.10+, **requires Java 8+** for MPXJ):

```bash
python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
uvicorn app.main:app --reload --port 8081   # GET /api/health should report "ready": true (or: make run)
make install                                # requirements-dev.txt (adds ruff)
make format                                 # ruff: sort imports + format
make lint                                   # ruff check (incl. docstrings) + format --check, no changes
```

The Makefile uses `backend/.venv/bin/python` when it exists, otherwise `python3`; override with `make lint PYTHON=...`. Ruff config is in `backend/pyproject.toml` (line length 120; FastAPI's `File(...)`/`Depends(...)` defaults are whitelisted for bugbear B008). `requirements-dev.txt` is for development only — the Docker image installs `requirements.txt`.

Whole app: `docker compose up --build` → http://localhost:8081 (multi-stage: Node builds `frontend/dist`, Python + JRE serves API and static files).

Claude's sandbox has no Java and no Docker daemon: real `.mpp` conversion and container builds can't be run here, and they shouldn't be installed — the user runs those steps. `frontend/public/exemplo.xml` ("Abrir projeto de exemplo") exercises everything except `.mpp` conversion without the backend.

## Architecture

**The single format is MSPDI (MS Project XML).** `.mpp` is proprietary and no JS library reads it, so the backend's only job is conversion: `backend/app/converter.py` runs MPXJ (Java, via JPype; JVM started once in the FastAPI lifespan) with `UniversalProjectReader` → `MSPDIWriter`. Class lookups try `org.mpxj.*` then `net.sf.mpxj.*` (package renamed in MPXJ 14). Errors become `ConversionError(message, status)` with pt-BR messages. `.xml` files are parsed directly in the browser (`state/useOpenFile.ts`); any other extension goes to `POST /api/convert`. New import formats belong in the backend; the frontend must stay MSPDI-only. MPXJ can't write `.mpp`, so edits go back to Project as XML.

**Round-trip export edits the original XML in place** (`lib/mspdi.ts` `exportMspdi`). It diffs the edited tasks against the parsed original and patches the original DOM so data the app doesn't model (baselines, custom fields, calendars) survives. MSPDI is schema-ordered: new elements must be inserted through `XmlEditor` with the matching `*_ORDER` map (TASK_ORDER, LINK_ORDER, …), never appended. Units: durations are `PT#H#M#S`; `LinkLag` is in tenths of minutes; link `Type` 0=FF 1=FS 2=SF 3=SS; changing a start writes ConstraintType 4 (start no earlier than), as Project does when a bar is dragged. Project-summary/IsNull/level-0 tasks are skipped on parse but kept in the XML.

**Tasks are a flat array with an outline `level`, like Project itself.** Hierarchy is derived, not stored: `lib/tree.ts` `buildRows` computes parent/children/outline numbers, and every structural op (indent, outdent, move, insert, remove) operates on the flat array with Project's semantics (a subtree moves with its parent). After an edit, `rollup(tasks, indices, cal)` recomputes summary dates/percent only along the affected ancestor chains.

**Dates** (`lib/dates.ts`) use integer epoch days for arithmetic; task fields stay `YYYY-MM-DDTHH:mm:ss` strings. Durations are working days computed against the project `WorkCalendar` (weekdays + non-recurring exceptions; recurring exceptions are ignored). `lib/schedule.ts` `applyEdit` defines how start/finish/duration edits interact. Successors are **not** rescheduled — Project recalculates on open.

**State** (`state/store.ts`, zustand) holds `doc` (original XML + parsed project), `tasks`, `resources`, UI state and history. All data mutations go through `commit()`, which pushes a `{tasks, resources}` snapshot onto `past` (undo/redo, limit 100) and marks `dirty`. Derived data (rows, filter result, visible rows, uid→ID maps) is computed once in `state/view.tsx` `ViewProvider` and read via `useView()` — don't recompute it in components. Filters (`lib/filters.ts`) keep ancestors of matches visible as context (`shown` = 1 match / 2 context). The session autosaves to IndexedDB (`lib/storage.ts`).

**Grid and Gantt are virtualized and scroll-synced** (`components/Workspace.tsx`): fixed `ROW_H`/`HEADER_H` from `components/columns.ts`; in the split view the Gantt is the vertical scroll master and the grid (`overflow-y: hidden`) forwards wheel events. Both use `overflow-x: scroll` so their heights stay equal. Only rows in the window (+ overscan) render, so tests must not expect off-screen rows in the DOM.

Excel export (`lib/excel.ts`, exceljs loaded via dynamic import) maps task level to Excel row `outlineLevel` (max 7) and exports only the filtered rows when a filter is active.

## Conventions

- Python: every module, class and function (private ones included) has a Google-style docstring written in Portuguese (`Args:`, `Returns:`, `Raises:`, `Yields:`); ruff's `D` rules with `convention = "google"` enforce it. Everything else in Python — identifiers, comments, log messages, internal file names — is in English; only user-facing `ConversionError` messages are pt-BR. Run `make format` and `make lint` after editing the backend.
- TypeScript with `erasableSyntaxOnly` and `verbatimModuleSyntax` (no enums/namespaces/parameter properties; use `import type`).
- Tailwind v4: design tokens are CSS variables in `src/index.css` (light + `.dark`), used as `bg-(--token)`; dark mode is the `.dark` class set by `state/theme.ts`.
- oxlint's react-refresh rule: component files export only components — shared constants/hooks live in separate modules (`styles.ts`, `columns.ts`, `useView.ts`).
- Tests: `src/lib/lib.test.ts` (pure logic) and `src/App.test.tsx` (full app in jsdom with stubbed ResizeObserver/matchMedia/scrollTo, loads `public/exemplo.xml`). Test files are excluded from `tsconfig.app.json` and type-checked by `tsconfig.test.json`.
- Never commit real schedules or anything identifying the company or people behind them: `*.mpp`/`*.mpt` are gitignored, and sample data (`exemplo.xml`, tests) must stay fictitious.
- Git: work on a branch off `main` and merge it back (fast-forward) when done; don't push unless asked.
- `frontend/public/exemplo.xml` was generated by a script that is not in the repo; edit it directly if the sample needs changes, and update the counts asserted in `App.test.tsx`.
