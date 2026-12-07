# Grove — Requirements Specification

Grove is a **project-agnostic worktree dev launcher + dashboard**. It launches a
backend + frontend per git worktree on deterministic ports, runs many worktrees'
apps at once, and gives a web control panel showing what's running where with
start/restart/stop controls and live logs.

It is a self-contained, standalone repo: no external project deps, all
project-specific facts isolated in one `grove.config.jsonc`. The
launcher CLIs stay on `node:*`/Bun built-ins; the dashboard is
a React + Vite + TypeScript SPA with its own pinned dependencies (DASH-18), shipped
prebuilt to `dist/` (DASH-20) and served by the same `Bun.serve`.

This file is the **contract** — the authoritative definition of correct behavior. It
lists *what must be true*; it does not record design *rationale*. Behavior that
matches a requirement is correct;
behavior that contradicts one is a bug — even if it "works". Change direction by
amending this spec (supersede, don't delete), not by editing code ad hoc.

Requirements use **SHALL** (mandatory), **SHOULD** (important, expected), and
**MAY** (optional). Grove is developer tooling, out of `docs/SPEC.md`'s scope, so it
carries no `// covers:` tags; its tests are colocated `*.test.ts` files.

## Scope & non-goals

In scope: launching/stopping per-worktree dev instances, deterministic port
assignment, stateless discovery, the dashboard, the log viewer, and the hub that
lists every running dashboard.

**Non-goals (deliberately deferred — do not build without a concrete need):**

- **Accessibility (a11y).** Grove is a single-developer localhost tool used by the
  one person running it on their own machine — there is no screen-reader, keyboard-
  only, or WCAG-contrast obligation. ARIA roles, accessible names for the status
  dots, `role=tablist` on the log tabs, and AA contrast audits are explicitly **not
  goals** and SHALL NOT be treated as bugs. (This is a deliberate scope decision,
  not an oversight — see the design doc's "What we deliberately did not do".)
- **Arbitrary N services.** Grove supports one slot (single-process mode, CFG-7)
  or two slots (dual-process mode, CFG-3) per worktree — not an arbitrary service list.
- **Auto-start on worktree creation** (a WorktreeCreate hook).
- **Crash auto-restart / log rotation.** Restart is the manual dashboard button;
  logs truncate on each start.
- **Per-worktree isolated databases.** Shared DB; the additive-only migration rule
  makes divergent-schema branches safe in practice.
- **npm publish / installable binary.** Grove is its own standalone repo with its own
  `package.json` and no external project deps, but it is not packaged for distribution
  (npm publish, a single binary). The dashboard depends on React/Vite (DASH-18); the
  old "only `node:*`/Bun built-ins" constraint is dropped for the frontend but kept
  for the launcher CLIs. A single installable binary, if ever wanted, comes from
  `bun build --compile` — not a language rewrite.

## Status values

| Status | Meaning |
|---|---|
| `Done` | Implemented and live. |
| `Deferred` | Intentionally postponed. |
| `Superseded by <ID>` | Replaced by a newer requirement; retained for provenance, text struck through. |

---

## 1. Configuration (`CFG`)

| ID | Status | Requirement |
|----|--------|-------------|
| CFG-1 | Done | All project-specific knowledge (commands, env, prestart, env-file) SHALL live in one `grove.config.jsonc`. The `grove-*.ts` scripts SHALL be project-agnostic and reference no project-specific facts. |
| CFG-2 | Done | The config SHALL be loaded canonically from the **main repo** (`grove.config.jsonc` at the main-repo root, resolved via the git common dir), never the invoking worktree's checked-out copy, so `grove up`, `grove down`, and the dashboard all agree on ports regardless of which worktree or branch invoked them. Bun parses `.jsonc` natively (comments stripped). |
| CFG-3 | Done | **Dual-process mode** (default): the config SHALL define two slots, `backend` and `frontend`, each with `{ portBase, cmd, env }` where `env` is a static `Record<string,string>`. Env values MAY contain `${be}` and `${fe}` placeholders, which `resolveEnv` SHALL interpolate to the worktree's resolved backend/frontend ports. |
| CFG-4 | Done | The config MAY define a `prestart` command array (e.g. `['just','migrate']`), run once before launch; omitting it SHALL skip the prestart step. |
| CFG-5 | Done | The config SHALL name an `envFile`; `grove up` SHALL symlink it into a worktree from the main repo if missing (so secrets track the source and are never copied into git). |
| CFG-6 | Done | Because config is loaded from the main repo (CFG-2), a branch whose changes *require* a config edit cannot be exercised from its own worktree — editing `grove.config.jsonc` is a main-branch change validated from the main checkout. This trade-off is accepted; port stability is worth it. |
| CFG-7 | Done | **Single-process mode**: as an alternative to `backend`+`frontend`, the config MAY define a single `server` slot `{ portBase, cmd, env }`. Grove infers the mode structurally — `server` present → single-process; `backend`+`frontend` present → dual-process; any other combination is a config error. In single-process mode `grove up` spawns one process, waits for one port, and writes one instance record; the dashboard shows one port and two log tabs (launch / server). Env values MAY contain `${port}`, which `resolveEnv` interpolates to the server's assigned port. Single-process mode is intended for full-stack frameworks (SvelteKit, Next.js, Remix, Nuxt, etc.) where one dev server handles both the API and the UI. |

## 2. Port derivation (`PORT`)

| ID | Status | Requirement |
|----|--------|-------------|
| PORT-1 | Done | Ports SHALL be derived deterministically from the worktree name: a hash of the name → an `offset` in `[0, 99]`, added to each slot's `portBase`. Both slots SHALL share the same offset so they move together. Same worktree → same URLs, always. |
| PORT-2 | Done | The default ranges (backend 8080–8179, frontend 5173–5272) SHALL NOT overlap each other or Postgres (5432). |
| PORT-3 | Done | Both `grove up` and the dashboard SHALL derive ports from the one `portsFor(name, config)` function — there SHALL be no separate port registry to drift. |
| PORT-4 | Done | A hash collision (≈1-in-100) SHALL surface as a clear "port in use" error at `grove up` rather than a silent port bump; the fix is to rename the branch. The dashboard MAY render both colliding worktrees as "running" (cosmetic; `grove up` refuses to start the second, so at most one is ever up). |
| PORT-5 | Done | The dashboard port SHALL be derived deterministically from the main repo root's absolute path (a PORT-1-style hash), added to a fixed base (`4000`), so concurrent dashboards for different repos never collide on a static port. `$DASHBOARD_PORT` SHALL override it. |
| PORT-6 | Done | The grove hub (HUB-1) SHALL listen on a fixed port, `5050`, outside the dashboard range `[4000, 4099]` (PORT-5), so no dashboard hash can ever land on it and no rehash is needed. `$GROVE_HUB_PORT` SHALL override it; an override inside the dashboard range SHALL be rejected as a start failure. A port clash (another tool on `5050`, or a `$DASHBOARD_PORT` set to the hub port) SHALL surface as a hub start failure, never as a silent port bump. |

## 3. Launch — `grove up [path-or-name]` (`UP`)

> **Interface change:** `grove up` is now `grove up` (subcommand of the single `grove` binary). Behavior is unchanged.

| ID | Status | Requirement |
|----|--------|-------------|
| UP-1 | Done | `grove up` with no arg SHALL target the current worktree; with an arg, the first worktree whose path or basename contains the arg as a substring. |
| UP-2 | Done | `grove up` SHALL ensure `config.envFile` exists in the target worktree (CFG-5) before launching. |
| UP-3 | Done | `grove up` SHALL precheck both ports and fail with a clear message naming the port if either already has a listener (already up, or a collision). |
| UP-4 | Done | `grove up` SHALL run `config.prestart` once (if defined) against the shared resources before launching the slots. Prestarts SHALL be safe to repeat (e.g. idempotent migrations). |
| UP-5 | Done | `grove up` SHALL launch each slot **detached** (surviving terminal close / SIGHUP), `cd`'d into the worktree, with `slot.env(ports)` exported and stdout+stderr redirected to that slot's log file (truncated on each start). |
| UP-6 | Done | `grove up` SHALL wait ~30s for each port to bind, capture the listening pid, and write `<.grove>/instances/<name>.json`. If a port never binds it SHALL record pid `0` and print a warning pointing at the logs. |
| UP-7 | Done | `grove up --foreground` SHALL launch the slots as UP-1 to UP-6 describe (same precheck, prestart, env, log files and instance record), except that each slot runs attached to grove instead of detached (UP-5), in its own process group, so a terminal Ctrl-C reaches only grove. Grove SHALL then keep running until the slots are stopped. It is meant for tools that supervise a long-running dev-server command, such as an editor's preview pane. |
| UP-8 | Done | In foreground mode each slot's stdout and stderr SHALL still go to its log file (UP-5), and SHALL also be copied to grove's stdout, one line at a time, with each line prefixed by the slot name (`[be] `, `[fe] ` or `[server] `). |
| UP-9 | Done | On `SIGINT`, `SIGTERM` or `SIGHUP`, foreground mode SHALL stop the instance as `grove down` does (DOWN-1 to DOWN-3), also signal each slot's process group, and exit `0`. |
| UP-10 | Done | If a slot process exits while foreground mode runs, grove SHALL stop the remaining slots as in UP-9, name the slot and its exit status, and exit non-zero. If the instance record is already gone when the slot exits (a `grove down` or a dashboard stop), grove SHALL exit `0` instead. |

## 4. Teardown — `grove down [name | --all]` (`DOWN`)

> **Interface change:** `grove down` is now `grove down` (subcommand of the single `grove` binary). Behavior is unchanged.

| ID | Status | Requirement |
|----|--------|-------------|
| DOWN-1 | Done | `grove down` SHALL read the instance file(s), kill the **listeners** on each recorded port plus the recorded pids (and their direct children), and remove the instance file. `--all` SHALL apply to every instance. |
| DOWN-2 | Done | Before signalling a stored pid, `grove down` SHALL guard `pid > 0` — a failed-bind instance is recorded with pid `0`, and `kill 0` / `pkill -P 0` target the whole process group. Pid-`0` instances rely on the port-based kill. |
| DOWN-3 | Done | `grove down` on an already-dead pid or missing instance SHALL be a no-op (just clear the file). |

## 5. Dashboard server — `grove start` / `grove stop` (`DASH`)

| ID | Status | Requirement |
|----|--------|-------------|
| DASH-1 | Superseded by DASH-1a | ~~`grove start` SHALL start a `Bun.serve` HTTP dashboard bound to `127.0.0.1` only, detached in the background. It SHALL be idempotent — if already listening on its port, just print the URL.~~ |
| DASH-1a | Superseded by DASH-1b | ~~`grove start` SHALL start a `Bun.serve` HTTP dashboard bound to `127.0.0.1` only, detached in the background. It SHALL be idempotent — if already listening on its port it is a silent no-op. `start`/`stop` SHALL be quiet on success (the URL is the fixed `localhost:PORT`); only a failure surfaces, as a single error line.~~ |
| DASH-1b | Superseded by DASH-1c | ~~`grove start` SHALL start a `Bun.serve` HTTP dashboard bound to `127.0.0.1` only, on the port from PORT-5, detached in the background. It SHALL be idempotent — if already listening on its port it is a no-op — but since the port is no longer a fixed well-known value, `start` SHALL always print `dashboard on http://localhost:<port>` on both the fresh-start and the already-running no-op path. `stop` SHALL stay quiet on success; only a failure surfaces, as a single error line.~~ |
| DASH-1c | Superseded by DASH-1d | ~~`grove start` SHALL start a `Bun.serve` HTTP dashboard bound to `127.0.0.1` only, on the port from PORT-5, detached in the background. It SHALL be idempotent — if already listening on its port it is a no-op — and SHALL always print `dashboard on http://localhost:<port>` on both the fresh-start and the already-running no-op path. `grove start` SHALL then ensure the hub is running (HUB-6) on both paths. A hub start failure SHALL NOT affect the dashboard. `stop` SHALL stay quiet on success; only a failure surfaces, as a single error line. `stop` SHALL NOT stop the hub.~~ |
| DASH-1d | Done | `grove start` SHALL start a loopback-only dashboard on the PORT-5 port, detached in the background. If a dashboard for the same repo is healthy, it SHALL be a no-op; if that dashboard responds with a broken page, it SHALL replace the listener using the current installation, including older dashboards whose `/api/meta` exposes only `repoName` if their listener's working directory matches the main repo. It SHALL NOT stop an unrecognized or unresponsive port holder. Before replacing a broken listener, a missing local `dist/index.html` SHALL fail loudly without stopping it (DASH-20). `start` SHALL print the dashboard URL on success and ensure the hub is running (HUB-6), even when the dashboard was already healthy. A hub failure SHALL NOT affect the dashboard. `stop` SHALL stay quiet on success and leave the hub running. |
| DASH-2 | Done | `grove start-stop` SHALL kill only the dashboard's own listener; it SHALL NOT touch running worktree instances. |
| DASH-3 | Done | The dashboard SHALL render one row per worktree showing: name, the URL as a link, a status dot (the three states — *running*, *failed*, *idle* — are defined by DASH-12), start/restart/stop buttons, and a logs toggle. |
| DASH-4 | Done | Discovery SHALL be stateless: worktrees from `git worktree list`, ports from `portsFor`, liveness from a port probe. Nothing to reconcile. |
| DASH-5 | Superseded by DASH-5b | ~~The dashboard SHALL poll a `GET /rows` fragment (~2s) and update in place, without a full-page reload, flicker, or scroll-position loss. Open log rows SHALL stay open across polls.~~ |
| DASH-5b | Done | The dashboard SHALL poll `GET /api/rows` (JSON, ~2s). React keyed reconciliation (rows keyed by worktree name) SHALL keep the table updating in place — no full-page reload, flicker, or scroll-position loss — and SHALL keep open log drawers open across polls. |
| DASH-5a | Superseded by DASH-11 | ~~State-changing actions (start/restart/stop) SHALL be issued via same-origin `fetch` and drive the same in-place refresh — never a full-page form POST/redirect — so open log rows and scroll position survive an action.~~ |
| DASH-6 | Done | The dashboard SHALL use the full page width. On narrow viewports it SHALL stack each worktree row into a block (so long branch names never overflow) rather than scroll a table horizontally. |
| DASH-7 | Superseded by DASH-17 | ~~A richer frontend (build step, multiple files, or a component framework) is deferred. Today the dashboard is a single server-rendered HTML string with a small inline poll script; that is sufficient until the UI outgrows it.~~ (Split into files by DASH-17; the build-step / framework deferral it also carried is restated there.) |
| DASH-8 | Superseded by DASH-11 | ~~State-changing POSTs (`/up`, `/down`, `/restart`) SHALL return `204 No Content` (not a redirect), since the client issues them via `fetch` (DASH-5) and refreshes the table itself.~~ |
| DASH-9 | Superseded by DASH-12 | ~~A row SHALL show one of three status states, by **both** a coloured dot and a text label (never colour alone): `live` (instance file present **and** a live port probe), `failed` (instance file present but **no** live port — grove up wrote the record on a no-bind, UP-6), and `stopped` (no instance file). A `failed` row SHALL offer a start action and point the user at the launch log.~~ |
| DASH-10 | Superseded by DASH-11 | ~~After a start or restart is issued, the originating row SHALL show a transient `starting…` pending state (a distinct dot + label, actions disabled) until a subsequent poll observes it `live` or `failed`, or a ceiling (~65s, just past grove up's worst-case bind wait — 30s per port, BE then FE sequentially, so ~60s for a two-port failure) lapses. This bridges the bind window; statelessness (DASH-4) means it is tracked client-side, not on the server.~~ |
| DASH-11 | Done | State-changing actions (start/restart/stop) SHALL update the table in place — no full-page reload, preserving scroll position and open log drawers (DASH-5, extended from polls to writes). After a start/restart the worktree's row SHALL show a *starting…* pending state until a subsequent `/api/rows` poll observes it *running* or *failed* (DASH-12). Because a fast-fail launch (e.g. the UP-3 port-in-use precheck) writes no instance file and so never reaches *failed*, a pending row that has neither gone live nor failed within a bind-timeout backstop (> grove up's worst-case sequential bind wait) SHALL flip to a *start failed* state pointing at the launch log. State-changing POSTs (`/api/{up,down,restart}`) SHALL return `204 No Content`; the SPA issues them via `fetch` and reconciles through the next `/api/rows` poll (the SPA has no no-JS fallback). |
| DASH-12 | Done | The dashboard SHALL distinguish three row states from stateless discovery: *running* (instance file present **and** a live port probe), *failed* (instance file present **but** the port probe is dead — a bind-timeout per UP-6, recorded with pid `0`, or a crashed slot), and *idle* (no instance file). A *failed* row SHALL be visually distinct from *idle* and SHALL offer restart/stop plus the logs toggle (not a bare "start"), so a failed or crashed start is never indistinguishable from a never-started worktree. |
| DASH-13 | Done | The dashboard header SHALL show a summary: the number of running worktrees and the total worktree count. The running count SHALL reflect the same live status as the row dots (instance file present **and** a live port probe) and SHALL stay current across the `GET /api/rows` poll. The client SHALL compute both counts from `/api/rows` (running = rows whose status is *live*; total = non-orphan rows). |
| DASH-14 | Done | When there are no worktrees, the dashboard SHALL render a teaching empty state (what grove is and how to start an instance) in place of the table, surviving the poll like a normal row. |
| DASH-15 | Done | An **orphaned** instance — an instance file whose worktree no longer exists (the worktree was removed) — SHALL render a distinct *worktree removed* row, so a removed worktree's leftover state is visible rather than silently vanishing. Orphan rows SHALL be excluded from the header running/total counts (DASH-13) — they are tombstones, not worktrees — and SHALL offer a single *clear* action that removes the stale instance record (the existing stop/`down` path). |
| DASH-16 | Done | The dashboard poll SHALL automatically stop an orphaned instance (DASH-15) on first detection — kill the listeners on its recorded ports and pids — so a removed worktree's servers free their ports without manual intervention. Each orphan SHALL be reaped at most once *per orphan episode* (tracked in-process) so the reaper never re-kills a port that another process later rebinds (the grove FE range starts at 5173, vite's default — a lingering tombstone must not SIGTERM an unrelated vite). A name leaves the reaped set once it is no longer an orphan — the instance is cleared, or its worktree is recreated — so a worktree removed → recreated → removed reaps fresh on each removal. **Limitations:** (1) detection is by git's worktree registry (`git worktree list`), so it catches a worktree removed via `git worktree remove` (the `ExitWorktree` path); a worktree directory deleted out-of-band is caught only once `git worktree prune` updates the registry. (2) Reaping is poll-driven and runs only while the dashboard is up; it is not tied to the instant of removal. |
| DASH-17 | Superseded by DASH-18 | ~~The dashboard's static assets SHALL live in real files — the stylesheet in `dashboard.css`, the client poll/morph script in `dashboard.client.js`, and the page skeleton in `dashboard.html` (with placeholders the server fills) — served by the same `Bun.serve` (the HTML references the CSS/JS by URL). The server source SHALL NOT embed the stylesheet or client script as an inline string literal. Per-request *dynamic* rendering — the `/rows` fragment (`renderRows`) and the header counts — legitimately stays in server code. This supersedes only DASH-7's "multiple files" deferral: a build step, bundler, transpiler, and component framework remain **deferred** — splitting files SHALL NOT introduce any of them; grove stays on `node:*`/Bun built-ins only (per the extraction non-goal).~~ |
| DASH-18 | Superseded by DASH-20 | ~~The dashboard SHALL be a React + Vite + TypeScript single-page app (the build-step / framework deferral DASH-17 carried from DASH-7 is intentionally dropped — see the standalone-repo non-goal). It SHALL build to `dist/` and be served as static assets by the same `Bun.serve` that exposes the JSON API, with any non-`/api` path that is not a real file falling back to `dist/index.html` (one screen, no client router). The build SHALL run on `grove start` *inside* `start()`, **after** the already-running no-op check (DASH-1b), so a running dashboard never rebuilds; `start()` runs `vite build` only (a type error SHALL NOT block viewing the dashboard — the full typecheck lives in `bun run build` / CI). The brand stylesheet (`dashboard.css`) is the DOM/style contract (status dots, 680px stacking, log drawer) — imported, not re-authored. Grove SHALL take no external project deps; its React/Vite deps SHALL be exact-pinned.~~ |
| DASH-19 | Superseded by DASH-19a | ~~`GET /api/meta` SHALL return `{ repoName }`, the basename of the main repo root (PORT-5's repo identity, DASH-20's `dist/` is shared across repos so only the running server process knows which one it's serving). The header wordmark SHALL render `Grove - <repoName>` (falling back to plain `Grove` before the fetch resolves), and the browser tab title (`document.title`) SHALL be set to the same `Grove - <repoName>` string once the fetch resolves. The background gradient's hue SHALL be hashed from `repoName` so two dashboards for different repos are visually distinguishable.~~ |
| DASH-19a | Superseded by DASH-19b | ~~`GET /api/meta` SHALL return `{ repoName, repoRoot }`: the basename and the absolute path of the main repo root (PORT-5's repo identity). DASH-20's `dist/` is shared across repos, so only the running server process knows which one it's serving, and the hub (HUB-2) uses this reply to identify a dashboard. The header wordmark SHALL render `Grove - <repoName>` (falling back to plain `Grove` before the fetch resolves), and the browser tab title (`document.title`) SHALL be set to the same `Grove - <repoName>` string once the fetch resolves. The background gradient's hue SHALL be hashed from `repoName` so two dashboards for different repos are visually distinguishable.~~ |
| DASH-19b | Done | `GET /api/meta` SHALL return `{ repoName, repoRoot, color }`: the basename and the absolute path of the main repo root (PORT-5's repo identity), and the repo's accent color from STATE-3 (`#rrggbb`, or `null` if `~/.groverc` cannot be read or written). DASH-20's `dist/` is shared across repos, so only the running server process knows which one it's serving, and the hub (HUB-2) uses this reply to identify a dashboard. The header wordmark SHALL render `Grove - <repoName>` (falling back to plain `Grove` before the fetch resolves), and the browser tab title (`document.title`) SHALL be set to the same `Grove - <repoName>` string once the fetch resolves. The background gradient SHALL use `color`, keeping the default gradient when it is `null`. The color SHALL be read on every request, so a hand edit shows on the next page load. |
| DASH-20 | Done | The dashboard SHALL be a React + Vite + TypeScript single-page app, served as static assets by the same `Bun.serve` that exposes the JSON API, with any non-`/api` path that is not a real file falling back to `dist/index.html` (one screen, no client router). Its build output SHALL ship **prebuilt and committed** to `dist/` at the grove repo root — `grove` is consumed as an external git dependency (`github:<owner>/grove#<sha>`), where devDependencies such as `vite` are never installed by the consumer's package manager, so a `vite build` invoked at runtime (DASH-18's contract) fails for every such consumer. `dist/` SHALL therefore be rebuilt (`bun run build:bundle`) and committed before any commit is tagged or pinned by a consumer. `start()` SHALL NOT build anything at runtime; a missing `dist/index.html` SHALL be treated as a packaging error and fail loudly rather than trigger a build. The brand stylesheet (`dashboard.css`) remains the DOM/style contract (status dots, 680px stacking, log drawer) — imported, not re-authored. Grove SHALL take no external project deps; its React/Vite deps SHALL remain exact-pinned devDependencies. |
| DASH-21 | Done | A `down` action SHALL surface failure feedback: if the POST rejects, the affected row SHALL show a *stop failed* phase (distinct from a successful stop, which shows none) until the action is retried. While a `down` (or orphan *clear*) POST is in flight for a row, its action buttons SHALL be disabled, so mashing *stop* cannot fire unguarded repeat POSTs (extends DASH-11's start/restart pending overlay to the stop path). |
| DASH-22 | Done | The dashboard SHALL track consecutive `/api/rows` poll failures and, once a small threshold is exceeded, SHALL replace the footer's *live · refreshing every 2s* text with a *stale* state — so a dead poll loop is never shown as live. The footer SHALL revert to *live* as soon as a poll succeeds. |
| DASH-23 | Done | The header SHALL offer *stop all*/*restart all* actions applying to every row whose effective status is *live*, in addition to the existing per-row actions (DASH-3), disabled when no row is live — so acting on many worktrees at once (the tool's core premise) does not require one click per row. |
| DASH-24 | Done | Each status dot SHALL carry a `title` attribute naming its state in plain text (*live*, *idle*, *starting…*, *failed*, *worktree removed*), so a state is discoverable on hover rather than by recalling a colour/animation mapping (DASH-9's original never-colour-alone intent, restated as a hover-discoverable label rather than a persistent one). |

## 6. Log viewer (`LOG`)

| ID | Status | Requirement |
|----|--------|-------------|
| LOG-1 | Superseded by LOG-1a | ~~Each instance SHALL expose three separate logs — `launch` (grove up's own stdout/stderr, for failed-start inspection), `BE`, and `FE` — never concatenated. `GET /api/logs/<name>` SHALL return them as distinct fields `{ up, be, fe }`.~~ |
| LOG-1a | Done | Each instance SHALL expose its logs as separate keyed fields — never concatenated — so each pane is independently scrollable. `GET /api/logs/<name>` SHALL return: dual mode → `{ up, be, fe }` (launch + BE + FE); single mode → `{ up, server }` (launch + server). The `launch` (`up`) log is always present regardless of mode. |
| LOG-2 | Done | The log viewer SHALL show **one** log at a time, switched by tabs, defaulting to BE (dual mode) or server (single mode). The selected tab SHALL survive the row-refresh poll. |
| LOG-2a | Superseded by LOG-2 | ~~The expanded log area shows the BE and FE logs as two side-by-side panes (plus a third launch pane), each independently scrollable.~~ |
| LOG-3 | Superseded by LOG-3a | ~~The BE log is pino one-line JSON (stdout is piped to a file, so pino-pretty's TTY transport is off). The viewer SHALL render each pino line as a human, local-time-stamped line (`HH:mm:ss.SSS LEVEL msg key=val`). Non-pino lines (banners, stack traces, plain text) SHALL pass through unchanged.~~ |
| LOG-3a | Superseded by LOG-3b | ~~The BE log is pino one-line JSON (stdout is piped to a file, so pino-pretty's TTY transport is off). The viewer SHALL render each pino line as a human, local-time-stamped line (`HH:mm:ss.SSS LEVEL msg key=val`). The level MAY be a number or a string label. A field holding a serialized error (an object with a `stack` string) SHALL be expanded onto indented lines below: its stack, its other fields as `key=val`, then each `cause` as `caused by:`. Non-pino lines (banners, stack traces, plain text) SHALL pass through unchanged.~~ |
| LOG-3b | Done | Slot output goes to files, not a terminal, so grove SHALL NOT make tools believe they write to one (no `FORCE_COLOR`). `GET /api/logs/<name>` SHALL return each log as a list of structured entries, one per line, and the SPA SHALL style them with CSS. A pino line (a JSON object with a numeric `time` and a numeric or string level) SHALL become `{ kind: 'pino', time, level, msg, fields, errors }`: `time` as local `HH:mm:ss.SSS`, `level` as an upper-case label, `fields` as `key`/`value` pairs without `pid` and `hostname`. A field holding a serialized error (an object with a `stack` string) SHALL become an entry in `errors` with its first stack line, the remaining frames and its other fields, followed by one entry per `cause` labelled `caused by`. A Vite-style timestamped line (`h:mm:ss AM [tag] (scope) text`, scope optional) SHALL become `{ kind: 'tagged', time, tag, scope, text }` with `time` as 24-hour `HH:mm:ss`, so it lines up with pino times. Every other line SHALL become `{ kind: 'text', text }` with terminal escape codes removed. |
| LOG-4 | Done | Logs SHALL be truncated on each start, with no rotation (logs are for short live-debug sessions). |

## 7. Security / trust boundary (`SEC`)

| ID | Status | Requirement |
|----|--------|-------------|
| SEC-1 | Done | The dashboard SHALL bind to `127.0.0.1` only — the kernel, not convention, keeps it off the LAN. |
| SEC-2 | Done | State-changing POSTs SHALL reject a present-but-cross-site `Origin` (CSRF). A missing `Origin` (non-browser client like curl) SHALL be allowed, since a remote attacker cannot forge it via a victim's browser. |
| SEC-3 | Superseded by SEC-3a | ~~Any `name` path segment SHALL be accepted only if it is the basename of an actual worktree — closing command injection (the name flows into a `just` recipe → shell) and path traversal (it flows into a log file path).~~ |
| SEC-3a | Done | A `name` path segment SHALL be accepted only if it is the basename of an actual worktree **or** the name of an existing instance record (so an orphan tombstone, whose worktree is gone, can still be cleared — DASH-15). Both are closed sets populated by grove from real worktree basenames, never from HTTP input, so the command-injection and path-traversal guards hold. |

## 8. Shared state & instance schema (`STATE`)

| ID | Status | Requirement |
|----|--------|-------------|
| STATE-1 | Superseded by STATE-1a | ~~All grove state SHALL live in a shared `.grove/` at the main repo root (`instances/<name>.json`, `logs/<name>-{be,fe,up}.log`, `logs/dashboard.log`), so the dashboard sees every instance regardless of which worktree it runs from. `.grove/` SHALL be gitignored.~~ |
| STATE-1a | Superseded by STATE-1b | ~~All grove state SHALL live in a shared `.grove/` at the main repo root: `instances/<name>.json`, `logs/<name>-up.log` (always), `logs/<name>-{be,fe}.log` (dual mode) or `logs/<name>-server.log` (single mode), and `logs/dashboard.log`. The dashboard sees every instance regardless of which worktree it runs from. `.grove/` SHALL be gitignored.~~ |
| STATE-1b | Superseded by STATE-1c | ~~All grove state SHALL live in a shared `.grove/` at the main repo root: `instances/<name>.json`, `logs/<name>-up.log` (always), `logs/<name>-{be,fe}.log` (dual mode) or `logs/<name>-server.log` (single mode), `logs/dashboard.log`, and `logs/hub.log` (in the repo whose `grove start` or `grove hub start` launched the hub). The dashboard sees every instance regardless of which worktree it runs from. `.grove/` SHALL be gitignored.~~ |
| STATE-1c | Done | All per-repo grove state SHALL live in a shared `.grove/` at the main repo root: `instances/<name>.json`, `logs/<name>-up.log` (always), `logs/<name>-{be,fe}.log` (dual mode) or `logs/<name>-server.log` (single mode), `logs/dashboard.log`, and `logs/hub.log` (in the repo whose `grove start` or `grove hub start` launched the hub). The dashboard sees every instance regardless of which worktree it runs from. `.grove/` SHALL be gitignored. The only machine-wide state is `~/.groverc` (STATE-3). |
| STATE-2 | Superseded by STATE-2a | ~~The instance record SHALL be `{ name, dir, url, bePort, fePort, bePid, fePid, beLog, feLog }`. The listening **port** (not pid or cmdline) is the canonical identity of a running slot, since slot cmdlines are identical across worktrees.~~ |
| STATE-2a | Done | The instance record is a discriminated union on `kind`. Dual mode: `{ kind: 'dual', name, dir, url, bePort, fePort, bePid, fePid, beLog, feLog }`. Single mode: `{ kind: 'single', name, dir, url, port, pid, log }`. The listening **port** (not pid or cmdline) is the canonical identity of a running slot. Old instance files without a `kind` field are treated as `'dual'` for backward compatibility. |
| STATE-3 | Done | Grove SHALL keep a machine-wide JSON file at `~/.groverc` (`$GROVE_RC` overrides the path) whose `colors` object maps each main repo root path to a `#rrggbb` dashboard accent color. When a repo has no valid entry, grove SHALL assign the least-used color from a fixed palette of 8 clearly distinct colors (earliest palette color on ties) and write it back, so no two repos share a color until more than 8 are recorded. Users MAY edit the file by hand; grove SHALL keep other keys and other repos' entries unchanged, and SHALL NOT overwrite a file it cannot parse. |

## 9. URL lookup — `grove url [name]` (`URL`)

> **Interface change:** `grove url` is now `grove url` (subcommand of the single `grove` binary). Behavior is unchanged.

| ID | Status | Requirement |
|----|--------|-------------|
| URL-1 | Done | `grove url` SHALL print the frontend URL of a worktree (no arg = current worktree; an arg resolves like UP-1). The URL SHALL be derived statelessly from `portsFor` (PORT-1/3), never guessed or scanned, so it is correct even when the server is down. |
| URL-2 | Done | `grove url` SHALL report liveness from a port probe (DASH-4): when the frontend port has a listener it SHALL print the bare URL and exit `0`; when it does not it SHALL print the URL with a ` (down)` suffix and exit non-zero. This makes it the single sanctioned way for an agent to find the running app and branch on up/down without parsing or guessing ports. |
| URL-3 | Done | `grove ports [name]` SHALL print the worktree's ports as one line of JSON (an arg resolves like UP-1): `{"be":<port>,"fe":<port>}` in dual mode, `{"server":<port>}` in single mode. The ports SHALL come from `portsFor` (PORT-3), and it SHALL exit `0` whether or not anything is listening, so a script can use the ports to set up a tool before the app starts. |

## 10. Hub — `grove hub start` / `grove hub stop` (`HUB`)

The hub is one fixed URL that lists every running grove dashboard on the machine,
so the user never needs to know a repo's dashboard port.

| ID | Status | Requirement |
|----|--------|-------------|
| HUB-1 | Done | The hub SHALL be a `Bun.serve` HTTP server bound to `127.0.0.1` only (like SEC-1), on the port from PORT-6. It SHALL accept only `GET` and `HEAD`; any other method SHALL get `405`. It has no state-changing actions. `GET /api/hub` SHALL return `{ hub: 'grove' }` so grove can tell its hub from another process on the hub port, and `GET /favicon.ico` SHALL return a bare `404` without probing. |
| HUB-2 | Done | The hub SHALL discover dashboards statelessly: on each request it SHALL probe `GET /api/meta` on every port in the dashboard range (PORT-5) in parallel, with a short timeout. A port SHALL count as a dashboard only if it replies with the DASH-19b shape including `{ repoName, repoRoot }` (both strings). There SHALL be no registry file. A dashboard on a `$DASHBOARD_PORT` outside the range, or running a grove version whose `/api/meta` lacks `repoRoot`, is not listed. |
| HUB-3 | Done | `GET /` SHALL return an HTML page listing every discovered dashboard, sorted by repo name, each showing its repo name as a link to `http://localhost:<port>/`, its repo path, and its port. With none running, it SHALL say so. |
| HUB-4 | Done | `GET /<repoName>` (a trailing slash is ignored) SHALL redirect with `302` to `http://localhost:<port>/` when exactly one discovered dashboard has that repo name. When several do, it SHALL return `200` with a page listing each match with its path. When none do (including a malformed percent-encoding), it SHALL return `404` with the full index. The hub SHALL redirect, never proxy, so each dashboard's same-origin check (SEC-2) is unchanged. The redirect target uses `localhost`, which `isSameOrigin` expects. |
| HUB-5 | Done | The hub SHALL HTML-escape every probed value and the request path before rendering, because any local process can answer on a probed port. As a backstop, its HTML responses SHALL send `X-Content-Type-Options: nosniff` and a Content-Security-Policy that allows only inline styles. Redirect targets SHALL come only from probed ports, never from the request, so the hub is not an open redirect. |
| HUB-6 | Done | `grove hub start` SHALL start the hub detached in the background. It SHALL be idempotent — a no-op if a grove hub (identified by `GET /api/hub`, HUB-1) already holds its port — and SHALL then print `hub on http://localhost:<port>`. If another process holds the port, it SHALL fail (PORT-6). `grove start` SHALL call the same logic (DASH-1c). The hub SHALL keep running until `grove hub stop`, which SHALL be quiet on success and SHALL NOT kill a process on the hub port that is not a grove hub. A start or stop failure SHALL surface as a single error line. |
