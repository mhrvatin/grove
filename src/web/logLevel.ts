// The level label comes from the log line itself, so it is untrusted. Only the
// six pino level names get their own CSS class; anything else shares one class,
// so a log line can never add or spoof classes on its row.
const KNOWN = new Set(['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'])

export function levelClass(level: string): string {
  return KNOWN.has(level) ? `lvl-${level.toLowerCase()}` : 'lvl-unknown'
}
