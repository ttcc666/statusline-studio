import { describe, expect, it } from 'vitest'
import { diffLines } from './diff'

describe('diffLines', () => {
  it('detects unchanged, removed, and added lines while normalizing CRLF', () => {
    const result = diffLines(
      'line 1\r\nold line\r\nline 3',
      'line 1\nnew line\nextra line\nline 3'
    )
    expect(result).toEqual([
      { kind: 'same', text: 'line 1' },
      { kind: 'remove', text: 'old line' },
      { kind: 'add', text: 'new line' },
      { kind: 'add', text: 'extra line' },
      { kind: 'same', text: 'line 3' },
    ])
  })

  it('falls back cleanly on very large inputs without throwing', () => {
    const bigBefore = Array.from({ length: 400 }, (_, i) => `a-${i}`).join('\n')
    const bigAfter = Array.from({ length: 400 }, (_, i) => `b-${i}`).join('\n')
    const result = diffLines(bigBefore, bigAfter)
    expect(result).toHaveLength(800)
    expect(result[0]).toEqual({ kind: 'remove', text: 'a-0' })
    expect(result[400]).toEqual({ kind: 'add', text: 'b-0' })
  })
})
