// Pure logic for `grove up --foreground` (UP-7 to UP-10). The process and
// signal I/O lives in lib/instances.ts and cli/up.ts.

export type SlotName = 'be' | 'fe' | 'server'

// Prefix each complete line of `chunk` (UP-8). A trailing partial line is
// returned as `rest` and carried into the next call, so a line split across
// two pipe reads is still prefixed once.
export function prefixLines(
  carry: string,
  chunk: string,
  prefix: string,
): { out: string; rest: string } {
  const text = carry + chunk
  const end = text.lastIndexOf('\n')
  if (end === -1) return { out: '', rest: text }
  const out = text
    .slice(0, end)
    .split('\n')
    .map((line) => `${prefix}${line}\n`)
    .join('')
  return { out, rest: text.slice(end + 1) }
}

export type ForegroundEvent =
  | { kind: 'signal'; signal: string }
  | {
      kind: 'slot'
      slot: SlotName
      exitCode: number | null
      signal?: string | null
      // The instance record was removed before the slot exited, so a `grove
      // down` or a dashboard stop ended it (UP-10).
      recordGone: boolean
    }

// How foreground mode ends, given what ended it (UP-9, UP-10).
export function foregroundExit(ev: ForegroundEvent): { code: number; message: string } {
  if (ev.kind === 'signal') return { code: 0, message: '' }
  if (ev.recordGone) return { code: 0, message: '' }
  const status = ev.signal ? `signal ${ev.signal}` : `code ${ev.exitCode}`
  return { code: 1, message: `✗ ${ev.slot} exited (${status}); stopping` }
}
