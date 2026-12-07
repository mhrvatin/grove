// Launch the worktree's dev server(s) on deterministic ports (no arg = current
// worktree). Detached + logged; manage from `grove start` or stop with
// `grove down`. Orchestration only — git/fs/process I/O lives in lib/instances.ts,
// pure logic in lib/instances-utils.ts, all project facts in grove.config.jsonc.
// With --foreground the slots stay attached and grove runs until stopped
// (UP-7 to UP-10); its pure logic is in lib/foreground-utils.ts.
import { mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { type ForegroundEvent, foregroundExit, type SlotName } from '../lib/foreground-utils.ts'
import {
  type AttachedSlot,
  currentToplevel,
  ensureEnvFile,
  groveRoot,
  killProcessGroup,
  listWorktreeDirs,
  loadConfig,
  makeDualInstance,
  makeSingleInstance,
  portsInUse,
  readInstance,
  runPrestart,
  spawnAttached,
  spawnDetached,
  waitForPort,
  waitForPortAsync,
  writeInstance,
} from '../lib/instances.ts'
import { isSingleConfig, resolveEnv, resolveWorktreeDir } from '../lib/instances-utils.ts'
import { portsFor } from '../lib/port-utils.ts'
import { stopWorktree } from './down.ts'

type Launched = { slot: SlotName; proc: AttachedSlot }

export async function run(target: string, opts: { foreground?: boolean } = {}): Promise<void> {
  const foreground = opts.foreground ?? false
  const config = await loadConfig()

  const dir = resolveWorktreeDir(target, listWorktreeDirs(), currentToplevel())
  if (!dir) {
    console.error(`No worktree matching '${target}'`)
    process.exit(1)
  }
  const name = basename(dir)
  const root = groveRoot()
  mkdirSync(join(root, 'instances'), { recursive: true })
  mkdirSync(join(root, 'logs'), { recursive: true })
  ensureEnvFile(dir, config.envFile)

  const ports = portsFor(name, config)
  const busy = portsInUse(ports.kind === 'single' ? [ports.port] : [ports.be, ports.fe])
  if (busy.length > 0) {
    console.error(
      `Port ${busy[0]} already in use — is '${name}' already up? Stop it (grove down ${name}), or rename the branch if this is a hash collision.`,
    )
    process.exit(1)
  }

  // Listen for stop signals before any slot starts, so a Ctrl-C during startup
  // never leaves attached slots running without grove (UP-9).
  const stopSignal = foreground ? onStopSignal() : null

  // ponytail: shared DB across all instances; the additive-only migration rule
  // makes divergent-schema branches safe in practice. Per-worktree DB later if not.
  if (config.prestart) runPrestart(dir, config.prestart)

  const launched: Launched[] = []
  const launch = (slot: SlotName, cmd: string[], env: Record<string, string>, logFile: string) => {
    if (foreground) {
      const proc = spawnAttached(cmd, { cwd: dir, env, logFile, prefix: `[${slot}] ` })
      launched.push({ slot, proc })
    } else {
      spawnDetached(cmd, { cwd: dir, env, logFile })
    }
  }
  const waitFor = (port: number): Promise<number> =>
    foreground ? waitForPortAsync(port) : Promise.resolve(waitForPort(port))

  if (isSingleConfig(config)) {
    // Single-process mode (SvelteKit, Next.js, etc.): one server per worktree.
    if (ports.kind !== 'single') throw new Error('unreachable')
    const { port } = ports
    const serverLog = join(root, 'logs', `${name}-server.log`)
    launch('server', config.server.cmd, resolveEnv(config.server.env, ports), serverLog)
    const pid = await waitFor(port)
    const inst = makeSingleInstance({ name, dir, port, pid, log: serverLog })
    writeInstance(inst)
    if (pid === 0) {
      console.error(`⚠ ${name}: server did not bind within 30s — check logs: ${serverLog}`)
    }
    console.log(`▶ ${name} up at ${inst.url} — logs: ${serverLog}`)
  } else {
    // Dual-process mode: separate backend and frontend per worktree.
    if (ports.kind !== 'dual') throw new Error('unreachable')
    const { be, fe } = ports
    const beLog = join(root, 'logs', `${name}-be.log`)
    const feLog = join(root, 'logs', `${name}-fe.log`)
    // bun auto-loads the worktree's env file from its cwd.
    launch('be', config.backend.cmd, resolveEnv(config.backend.env, ports), beLog)
    launch('fe', config.frontend.cmd, resolveEnv(config.frontend.env, ports), feLog)
    const bePid = await waitFor(be)
    const fePid = await waitFor(fe)
    const inst = makeDualInstance({ name, dir, bePort: be, fePort: fe, bePid, fePid, beLog, feLog })
    writeInstance(inst)
    if (bePid === 0 || fePid === 0) {
      console.error(`⚠ ${name}: a server did not bind within 30s — check logs: ${beLog} / ${feLog}`)
    }
    console.log(`▶ ${name} up at ${inst.url} (api :${be}) — logs: ${beLog}`)
  }

  if (stopSignal) await supervise(name, launched, stopSignal)
}

function onStopSignal(): Promise<ForegroundEvent> {
  return new Promise((resolve) => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      process.on(signal, () => resolve({ kind: 'signal', signal }))
    }
  })
}

// `grove down` kills the slots before it removes the record, so a slot can exit
// a moment before its record goes. Wait this long before checking (UP-10).
const RECORD_SETTLE_MS = 500

// Run until a stop signal or a slot exit, then stop everything (UP-9, UP-10).
// Called only after writeInstance, so a missing record means a stop removed it.
// ponytail: a signal or a slot exit during the ~30s bind wait is acted on once
// the wait ends; grove does not cut the wait short.
async function supervise(
  name: string,
  launched: Launched[],
  stopSignal: Promise<ForegroundEvent>,
): Promise<never> {
  const slotExits = launched.map(({ slot, proc }) =>
    proc.exited.then(async (r): Promise<ForegroundEvent> => {
      await Bun.sleep(RECORD_SETTLE_MS)
      return {
        kind: 'slot',
        slot,
        exitCode: r.exitCode,
        signal: r.signal,
        recordGone: readInstance(name) === null,
      }
    }),
  )
  const ev = await Promise.race([stopSignal, ...slotExits])
  const { code, message } = foregroundExit(ev)
  if (message) console.error(message)
  if (readInstance(name)) stopWorktree(name)
  for (const { proc } of launched) killProcessGroup(proc.pid)
  await Promise.race([Promise.all(launched.map((l) => l.proc.exited)), Bun.sleep(5000)])
  process.exit(code)
}
