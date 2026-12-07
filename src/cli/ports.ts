// Print a worktree's ports as JSON (no arg = current worktree), derived
// statelessly from portsFor and printed whether or not the app is up (URL-3).
// Lets a script configure another tool with the right ports before `grove up`.
import { basename } from 'node:path'
import { currentToplevel, listWorktreeDirs, loadConfig } from '../lib/instances.ts'
import { resolveWorktreeDir } from '../lib/instances-utils.ts'
import { portsFor, portsJson } from '../lib/port-utils.ts'

export async function run(target: string): Promise<void> {
  const config = await loadConfig()
  const dir = resolveWorktreeDir(target, listWorktreeDirs(), currentToplevel())
  if (!dir) {
    console.error(`No worktree matching '${target}'`)
    process.exit(1)
  }
  console.log(portsJson(portsFor(basename(dir), config)))
}
