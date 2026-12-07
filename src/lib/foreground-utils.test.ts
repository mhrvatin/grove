import { describe, expect, test } from 'bun:test'
import { foregroundExit, prefixLines } from './foreground-utils.ts'

describe('prefixLines (UP-8)', () => {
  test('prefixes every complete line', () => {
    expect(prefixLines('', 'a\nb\n', '[be] ')).toEqual({ out: '[be] a\n[be] b\n', rest: '' })
  })

  test('holds back a partial line until it completes', () => {
    const first = prefixLines('', 'a\npar', '[fe] ')
    expect(first).toEqual({ out: '[fe] a\n', rest: 'par' })
    expect(prefixLines(first.rest, 'tial\n', '[fe] ')).toEqual({ out: '[fe] partial\n', rest: '' })
  })

  test('emits nothing for a chunk without a newline', () => {
    expect(prefixLines('x', 'yz', '[be] ')).toEqual({ out: '', rest: 'xyz' })
  })

  test('keeps empty lines', () => {
    expect(prefixLines('', '\n', '[be] ')).toEqual({ out: '[be] \n', rest: '' })
  })
})

describe('foregroundExit (UP-9, UP-10)', () => {
  test('a stop signal exits 0', () => {
    expect(foregroundExit({ kind: 'signal', signal: 'SIGTERM' })).toEqual({
      code: 0,
      message: '',
    })
  })

  test('a slot that exits exits non-zero and names the slot', () => {
    const r = foregroundExit({ kind: 'slot', slot: 'be', exitCode: 1, recordGone: false })
    expect(r.code).toBe(1)
    expect(r.message).toContain('be')
    expect(r.message).toContain('1')
  })

  test('a slot exiting 0 still exits non-zero', () => {
    const r = foregroundExit({ kind: 'slot', slot: 'fe', exitCode: 0, recordGone: false })
    expect(r.code).toBe(1)
  })

  test('a slot killed by a signal reports the signal', () => {
    const r = foregroundExit({
      kind: 'slot',
      slot: 'server',
      exitCode: null,
      signal: 'SIGKILL',
      recordGone: false,
    })
    expect(r.code).toBe(1)
    expect(r.message).toContain('SIGKILL')
  })

  test('a slot exit after grove down removed the record exits 0', () => {
    const r = foregroundExit({ kind: 'slot', slot: 'be', exitCode: 143, recordGone: true })
    expect(r.code).toBe(0)
  })
})
