// Dev-only preview of the dashboard's log viewer against fixture logs. It needs
// no consumer repo, no worktrees and no running slots. It serves a fake JSON API
// from the log files in a folder and starts Vite (with HMR) proxying /api to it.
//
// The first argument is the logs folder; it defaults to fixtures/logs. Point it
// at a real `.grove/logs` folder to preview real output. Each `<name>-server.log`
// becomes one single-mode row. The `log-preview` entry in .claude/launch.json
// starts it on port 5190.
// ponytail: not part of the grove binary and not in SPEC.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseLog } from '../lib/log-utils.ts'

const groveDir = join(import.meta.dir, '..', '..')
const logsDir = resolve(process.argv[2] ?? join(groveDir, 'fixtures', 'logs'))
// Outside the dashboard range [4000, 4099] (PORT-5) so the hub never lists it.
const API_PORT = 4190
const UI_PORT = 5190

// DNS rebinding guard: a page on another site that rebinds its name to
// 127.0.0.1 still sends its own name as Host. The Vite proxy keeps the
// browser's Host, so the UI port's names are allowed too.
const ALLOWED_HOSTS = new Set(
  [API_PORT, UI_PORT].flatMap((p) => [`127.0.0.1:${p}`, `localhost:${p}`]),
)

function names(): string[] {
  return readdirSync(logsDir)
    .filter((f) => f.endsWith('-server.log'))
    .map((f) => f.slice(0, -'-server.log'.length))
    .sort()
}

function read(file: string): string {
  const path = join(logsDir, file)
  return existsSync(path) ? readFileSync(path, 'utf8') : '(no log)'
}

Bun.serve({
  hostname: '127.0.0.1',
  port: API_PORT,
  fetch(req) {
    if (!ALLOWED_HOSTS.has(req.headers.get('host') ?? '')) {
      return new Response('forbidden', { status: 403 })
    }
    const [, api, action, name] = new URL(req.url).pathname.split('/')
    if (api !== 'api') return new Response('not found', { status: 404 })
    if (action === 'meta') {
      // No real path: the preview has no repo, and the path would leak the folder.
      return Response.json({ repoName: 'log-preview', repoRoot: 'log-preview', color: null })
    }
    if (action === 'rows') {
      return Response.json(
        names().map((n) => ({
          name: n,
          url: 'http://localhost:0',
          mode: 'single',
          port: 0,
          status: 'live',
          orphaned: false,
        })),
      )
    }
    if (action === 'logs' && name && names().includes(name)) {
      // Read on every request, so editing a fixture shows on the next poll.
      return Response.json({
        up: parseLog(read(`${name}-up.log`)),
        server: parseLog(read(`${name}-server.log`)),
      })
    }
    return new Response('not found', { status: 404 })
  },
})

console.log(`log preview API on http://127.0.0.1:${API_PORT}, logs from ${logsDir}`)
const vite = Bun.spawn([process.execPath, 'x', 'vite', '--port', String(UI_PORT), '--strictPort'], {
  cwd: groveDir,
  env: { ...process.env, GROVE_DEV_API_PORT: String(API_PORT) },
  stdout: 'inherit',
  stderr: 'inherit',
})
process.on('SIGINT', () => vite.kill())
process.on('SIGTERM', () => vite.kill())
await vite.exited
process.exit(vite.exitCode ?? 0)
