import { describe, expect, test } from 'bun:test'
import { levelClass } from './logLevel'

describe('levelClass', () => {
  test('maps each known pino level to its own class', () => {
    expect(levelClass('INFO')).toBe('lvl-info')
    expect(levelClass('FATAL')).toBe('lvl-fatal')
  })

  test('maps any other level to one fixed class, so a log line cannot add classes', () => {
    expect(levelClass('35')).toBe('lvl-unknown')
    expect(levelClass('X ERR')).toBe('lvl-unknown')
  })
})
