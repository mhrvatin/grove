// Shapes shared across the dashboard SPA. ApiRow mirrors the server's
// grove-dashboard-utils ApiRow DTO by hand (not imported) so the browser bundle
// never pulls in node:path via the server utils.

export type RowStatus = 'live' | 'failed' | 'idle' | 'orphaned'

// The client-side overlay (DASH-11) adds a 'starting' phase RowStatus never reports.
export type EffectiveStatus = RowStatus | 'starting'

export type ApiRow = {
  name: string
  url: string
  // `mode` drives which port fields to render and which log tabs to show.
  mode: 'dual' | 'single'
  // Populated in dual mode:
  bePort?: number
  fePort?: number
  // Populated in single mode:
  port?: number
  status: RowStatus
  orphaned: boolean
}

// Structured log entries (LOG-3b). Mirrors LogEntry in src/lib/log-utils.ts by
// hand; keep the two in sync.
export type LogField = { key: string; value: string }
export type LogError = { label: string; head: string; stack: string[]; fields: LogField[] }
export type LogEntry =
  | {
      kind: 'pino'
      time: string
      level: string
      msg: string
      fields: LogField[]
      errors: LogError[]
    }
  | { kind: 'text'; text: string; tone?: 'error' | 'warn' | 'frame' }
  | { kind: 'tagged'; time: string; tag: string; scope?: string; text: string }

// Keyed logs GET /api/logs/<name> returns (LOG-1a), each parsed server-side.
// dual mode → { up, be, fe }; single mode → { up, server }.
export type Logs = { up: LogEntry[]; be?: LogEntry[]; fe?: LogEntry[]; server?: LogEntry[] }

// GET /api/meta (DASH-19b) — the repo this dashboard instance is serving, since
// the built SPA in dist/ is shared across all repos and only the running server
// process knows which one it is. repoRoot also lets the grove hub identify it.
// color is the repo's ~/.groverc accent (#rrggbb), or null if that file is unusable.
export type Meta = { repoName: string; repoRoot: string; color: string | null }
