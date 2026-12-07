// Deterministic dev ports from a worktree name, so every worktree always maps
// to the same URL and the dashboard can discover instances without state.
// Both slots share the same offset, so they move together. portBase per slot
// comes from grove.config.jsonc.
// ponytail: 1-in-100 chance two worktrees hash to the same offset; grove-up
// surfaces the resulting port-in-use error rather than silently bumping (keeps
// ports stable). Rename the branch if it ever collides.
import type { GroveConfig, Ports } from './instances-utils.ts'
import { isSingleConfig } from './instances-utils.ts'

const SPAN = 100
const DASHBOARD_PORT_BASE = 4000
const DASHBOARD_PORT_SPAN = 100

function hashOffset(s: string, span: number): number {
  let hash = 0
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) % span
  }
  return ((hash % span) + span) % span
}

// Returns a discriminated Ports object: { kind: 'dual', be, fe } for two-slot
// configs, { kind: 'single', port } for single-process configs. The offset hash
// is identical in both modes so the same worktree always maps to the same port(s).
export function portsFor(name: string, config: GroveConfig): Ports {
  const offset = hashOffset(name, SPAN)
  if (isSingleConfig(config)) {
    return { kind: 'single', port: config.server.portBase + offset }
  }
  return {
    kind: 'dual',
    be: config.backend.portBase + offset,
    fe: config.frontend.portBase + offset,
  }
}

// Deterministic dashboard port per repo (PORT-5), so concurrent repos each get
// their own dashboard instead of colliding on a static port. Hashes the repo's
// *absolute path* (not just its basename) so two differently-located repos that
// happen to share a folder name still land on different ports.
export function dashboardPortFor(repoRoot: string): number {
  return DASHBOARD_PORT_BASE + hashOffset(repoRoot, DASHBOARD_PORT_SPAN)
}

// Every port dashboardPortFor can return, so the hub can probe for dashboards
// statelessly instead of keeping a registry (HUB-2).
export function dashboardPorts(): number[] {
  return Array.from({ length: DASHBOARD_PORT_SPAN }, (_, i) => DASHBOARD_PORT_BASE + i)
}

// The hub's fixed, memorable port (PORT-6). It sits outside the dashboard range,
// so no dashboard hash can ever land on it; $GROVE_HUB_PORT overrides it.
const HUB_PORT = 5050

export function hubPort(override: string | undefined): number {
  const port = Number(override) || HUB_PORT
  if (port >= DASHBOARD_PORT_BASE && port < DASHBOARD_PORT_BASE + DASHBOARD_PORT_SPAN) {
    const last = DASHBOARD_PORT_BASE + DASHBOARD_PORT_SPAN - 1
    throw new Error(
      `GROVE_HUB_PORT=${port} is inside the dashboard range ${DASHBOARD_PORT_BASE}-${last}`,
    )
  }
  return port
}

// The grove-url output line + exit code for the app's port (URL-2). The URL is
// always the real deterministic location (URL-1); liveness only adds a suffix and
// flips the exit code, so a caller can branch on up/down without parsing.
export function urlStatus(appPort: number, live: boolean): { line: string; code: number } {
  const url = `http://localhost:${appPort}`
  return live ? { line: url, code: 0 } : { line: `${url} (down)`, code: 1 }
}

// The `grove ports` line (URL-3): slot name → port, as one line of JSON.
export function portsJson(ports: Ports): string {
  return JSON.stringify(
    ports.kind === 'single' ? { server: ports.port } : { be: ports.be, fe: ports.fe },
  )
}
