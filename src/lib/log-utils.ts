// Pure log model for the dashboard's log viewer (LOG-3b). The dashboard reads a
// slot's log file and sends it to the SPA as structured entries, so the browser
// styles them with CSS instead of the server baking in terminal escape codes.
// Shape is mirrored, not imported, by web/types.ts (keeps the bundle node-free).

export type LogField = { key: string; value: string }

// One serialized error, flattened: `label` is the field name (`err`) or
// `caused by` for each link of the cause chain. `head` is the `Name: message`
// line, `stack` the remaining stack lines, `fields` any extra properties.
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
  | { kind: 'text'; text: string; tone?: TextTone }
  // A tool's own timestamped line, such as Vite's `10:26:51 AM [vite] (ssr) ...`.
  // `time` is 24-hour `HH:mm:ss` so it lines up with pino times.
  | { kind: 'tagged'; time: string; tag: string; scope?: string; text: string }

// A hint for styling a plain-text line, since its colors were removed.
export type TextTone = 'error' | 'warn' | 'frame'

const PINO_LEVELS: Record<number, string> = {
  10: 'TRACE',
  20: 'DEBUG',
  30: 'INFO',
  40: 'WARN',
  50: 'ERROR',
  60: 'FATAL',
}

// Same on every line of a local dev process, so they only add noise.
// ponytail: hard-coded, not configurable; pino-pretty users drop these too.
const IGNORED_FIELDS = new Set(['pid', 'hostname'])

// CSI sequences (colors, cursor moves, line clears) and OSC sequences (titles,
// hyperlinks). Tools such as SvelteKit emit these even when stdout is a file.
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching ESC is the point
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g

export function stripAnsi(s: string): string {
  return s.replace(ANSI, '')
}

type Fields = Record<string, unknown>

function pad(n: number, len = 2): string {
  return String(n).padStart(len, '0')
}

function isErrorLike(v: unknown): v is Fields {
  return typeof v === 'object' && v !== null && typeof (v as Fields)['stack'] === 'string'
}

function toFields(o: Fields): LogField[] {
  return Object.entries(o).map(([key, v]) => ({
    key,
    value: typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v),
  }))
}

function errorChain(label: string, err: Fields): LogError[] {
  const { type, message, stack, name: _name, cause, ...props } = err
  const text = stack || `${type ?? 'Error'}: ${message ?? ''}`
  const [head = '', ...rest] = String(text).split('\n')
  const own: LogError = { label, head, stack: rest.map((l) => l.trim()), fields: toFields(props) }
  return isErrorLike(cause) ? [own, ...errorChain('caused by', cause)] : [own]
}

function levelName(level: unknown): string | undefined {
  if (typeof level === 'number') return PINO_LEVELS[level] ?? String(level)
  if (typeof level === 'string') return level.toUpperCase()
  return undefined
}

// Pino writes one-line JSON (not pino-pretty) when stdout is a file. A line is
// treated as pino only if it parses as an object with a numeric `time` and a
// level; everything else (banners, stack traces, plain text) is a text entry.
// SvelteKit prints failed requests as `[500] GET /`; Node prints stack frames
// as indented `at ...` lines. ponytail: two regexes, not a per-tool parser.
function toneOf(text: string): TextTone | undefined {
  const status = /^\[(\d)\d\d\] /.exec(text)?.[1]
  if (status === '5') return 'error'
  if (status === '4') return 'warn'
  if (/^\s+at /.test(text)) return 'frame'
  return undefined
}

// `h:mm:ss AM [tag] (scope) text`, as Vite prints it. ponytail: one format;
// other tools' prefixes stay plain text.
const TAGGED = /^(\d{1,2}):(\d{2}):(\d{2}) ([AP]M) \[([\w-]+)\](?: \((\w+)\))? (.*)$/

function taggedEntry(text: string): LogEntry | undefined {
  const m = TAGGED.exec(text)
  if (!m) return undefined
  const [, h = '', min = '', s = '', ampm, tag = '', scope, rest = ''] = m
  const hour = (Number(h) % 12) + (ampm === 'PM' ? 12 : 0)
  const time = `${pad(hour)}:${min}:${s}`
  return scope
    ? { kind: 'tagged', time, tag, scope, text: rest }
    : { kind: 'tagged', time, tag, text: rest }
}

function textEntry(line: string): LogEntry {
  const text = stripAnsi(line)
  const tagged = taggedEntry(text)
  if (tagged) return tagged
  const tone = toneOf(text)
  return tone ? { kind: 'text', text, tone } : { kind: 'text', text }
}

function parseLine(line: string): LogEntry {
  const text = textEntry(line)
  if (!line.startsWith('{')) return text
  let o: Fields
  try {
    o = JSON.parse(line)
  } catch {
    return text
  }
  const { time, level, msg, ...rest } = o
  const name = levelName(level)
  if (typeof time !== 'number' || name === undefined) return text
  const d = new Date(time)
  const plain: Fields = {}
  const errors: LogError[] = []
  for (const [k, v] of Object.entries(rest)) {
    if (isErrorLike(v)) errors.push(...errorChain(k, v))
    else if (!IGNORED_FIELDS.has(k)) plain[k] = v
  }
  return {
    kind: 'pino',
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`,
    level: name,
    msg: msg === undefined ? '' : String(msg),
    fields: toFields(plain),
    errors,
  }
}

export function parseLog(text: string): LogEntry[] {
  const lines = text.split('\n')
  // A file ending in a newline would otherwise yield a trailing empty entry.
  if (lines.at(-1) === '') lines.pop()
  return lines.map(parseLine)
}
