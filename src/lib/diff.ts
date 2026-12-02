export interface DiffLine {
  kind: 'same' | 'add' | 'remove'
  text: string
}

const MAX_DIFF_LINES = 600

/**
 * Computes a compact line-level diff using LCS for previewing Skill updates.
 * Falls back to a simple old/new block diff if files are very large.
 */
export function diffLines(beforeText: string, afterText: string): DiffLine[] {
  const before = beforeText.replaceAll('\r\n', '\n').split('\n')
  const after = afterText.replaceAll('\r\n', '\n').split('\n')

  if (before.length + after.length > MAX_DIFF_LINES) {
    return [
      ...before.map(text => ({ kind: 'remove' as const, text })),
      ...after.map(text => ({ kind: 'add' as const, text })),
    ]
  }

  const m = before.length
  const n = after.length
  const dp: Uint16Array[] = Array.from(
    { length: m + 1 },
    () => new Uint16Array(n + 1)
  )

  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i]
    const nextRow = dp[i + 1]
    if (!row || !nextRow) continue
    for (let j = n - 1; j >= 0; j--) {
      if (before[i] === after[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0)
      }
    }
  }

  const result: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (before[i] === after[j]) {
      result.push({ kind: 'same', text: before[i] ?? '' })
      i++
      j++
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      result.push({ kind: 'remove', text: before[i] ?? '' })
      i++
    } else {
      result.push({ kind: 'add', text: after[j] ?? '' })
      j++
    }
  }
  while (i < m) {
    result.push({ kind: 'remove', text: before[i] ?? '' })
    i++
  }
  while (j < n) {
    result.push({ kind: 'add', text: after[j] ?? '' })
    j++
  }

  return result
}
