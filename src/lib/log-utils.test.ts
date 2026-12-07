import { describe, expect, test } from 'bun:test'
import { parseLog, stripAnsi } from './log-utils.ts'

const at = (ms = 0) => new Date(2026, 0, 2, 3, 4, 5, ms).getTime()

// covers: LOG-3b
describe('parseLog', () => {
  test('turns a pino JSON line into a structured entry with local time, level, msg and fields', () => {
    const line = JSON.stringify({ level: 30, time: at(678), msg: 'server_starting', port: 8159 })
    expect(parseLog(line)).toEqual([
      {
        kind: 'pino',
        time: '03:04:05.678',
        level: 'INFO',
        msg: 'server_starting',
        fields: [{ key: 'port', value: '8159' }],
        errors: [],
      },
    ])
  })

  test('accepts a string level label and keeps an unknown numeric level as a number', () => {
    const [a, b] = parseLog(
      [
        JSON.stringify({ level: 'fatal', time: at(), msg: 'x' }),
        JSON.stringify({ level: 35, time: at(), msg: 'y' }),
      ].join('\n'),
    )
    expect(a).toMatchObject({ kind: 'pino', level: 'FATAL' })
    expect(b).toMatchObject({ kind: 'pino', level: '35' })
  })

  test('drops pid and hostname and JSON-encodes object fields', () => {
    const line = JSON.stringify({
      level: 30,
      time: at(),
      msg: 'm',
      pid: 1,
      hostname: 'Mac',
      req: { id: 7 },
    })
    expect(parseLog(line)[0]).toMatchObject({ fields: [{ key: 'req', value: '{"id":7}' }] })
  })

  test('flattens a serialized error and its cause chain into error blocks', () => {
    const line = JSON.stringify({
      level: 60,
      time: at(),
      msg: 'replay failed',
      err: {
        type: 'DrizzleQueryError',
        message: 'Failed query',
        stack: 'Error: Failed query\n    at q (a.js:1:1)',
        query: '[Redacted]',
        cause: {
          type: 'PostgresError',
          message: 'no relation',
          stack: 'PostgresError: no relation\n    at e (b.js:2:2)',
          name: 'PostgresError',
          code: '42P01',
        },
      },
    })
    expect(parseLog(line)[0]).toMatchObject({
      msg: 'replay failed',
      fields: [],
      errors: [
        {
          label: 'err',
          head: 'Error: Failed query',
          stack: ['at q (a.js:1:1)'],
          fields: [{ key: 'query', value: '[Redacted]' }],
        },
        {
          label: 'caused by',
          head: 'PostgresError: no relation',
          stack: ['at e (b.js:2:2)'],
          fields: [{ key: 'code', value: '42P01' }],
        },
      ],
    })
  })

  test('falls back to type and message when an error stack is empty', () => {
    const line = JSON.stringify({
      level: 50,
      time: at(),
      msg: 'x',
      err: { type: 'Error', message: 'm', stack: '' },
    })
    expect(parseLog(line)[0]).toMatchObject({
      errors: [{ label: 'err', head: 'Error: m', stack: [], fields: [] }],
    })
  })

  test('keeps non-pino lines as text with terminal escape codes removed', () => {
    expect(parseLog('\x1b[1m\x1b[32mVITE\x1b[39m ready\x1b[0m\n{not json\n{"foo":1}')).toEqual([
      { kind: 'text', text: 'VITE ready' },
      { kind: 'text', text: '{not json' },
      { kind: 'text', text: '{"foo":1}' },
    ])
  })

  test('marks failed request lines and stack frames in text with a tone', () => {
    expect(
      parseLog(
        '\x1b[1;31m[500] GET /\x1b[0m\n[404] GET /favicon.ico\n    at Root (root.svelte:15:22)',
      ),
    ).toEqual([
      { kind: 'text', text: '[500] GET /', tone: 'error' },
      { kind: 'text', text: '[404] GET /favicon.ico', tone: 'warn' },
      { kind: 'text', text: '    at Root (root.svelte:15:22)', tone: 'frame' },
    ])
  })

  test('splits a timestamped tool line into a 24-hour time, tag, scope and text', () => {
    expect(
      parseLog(
        [
          '10:26:51 AM [vite] (ssr) page reload src/lib/list.ts',
          '9:30:53 PM [vite] server restarted.',
          '12:05:00 AM [vite-plugin-svelte] warning',
        ].join('\n'),
      ),
    ).toEqual([
      {
        kind: 'tagged',
        time: '10:26:51',
        tag: 'vite',
        scope: 'ssr',
        text: 'page reload src/lib/list.ts',
      },
      { kind: 'tagged', time: '21:30:53', tag: 'vite', text: 'server restarted.' },
      { kind: 'tagged', time: '00:05:00', tag: 'vite-plugin-svelte', text: 'warning' },
    ])
  })

  test('ignores the empty line after a trailing newline but keeps blank lines inside', () => {
    expect(parseLog('a\n\nb\n')).toEqual([
      { kind: 'text', text: 'a' },
      { kind: 'text', text: '' },
      { kind: 'text', text: 'b' },
    ])
  })
})

describe('stripAnsi', () => {
  test('removes colors, cursor and line-clear codes and OSC hyperlinks', () => {
    expect(stripAnsi('\x1b[2K\x1b[1G\x1b[32m➜\x1b[39m  \x1b]8;;http://x\x07link\x1b]8;;\x07')).toBe(
      '➜  link',
    )
  })
})
