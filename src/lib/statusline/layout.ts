import type { Draft } from './model'
import type { Token } from './preview'
import { resolveBorder } from './capabilities'
import { terminalCellWidth } from './terminal-width'

export function textWidth(text: string) {
  return [...text].reduce((sum, char) => sum + terminalCellWidth(char), 0)
}

export function layoutBudget(
  draft: Draft,
  width: number,
  height: number,
  count: number
) {
  let framed = draft.border.style !== 'none'
  let x = draft.border.paddingX
  let y = draft.border.paddingY
  if (width >= 0 && draft.autoTruncate) {
    x = Math.min(x, Math.max(0, Math.floor((width - 3) / 2)))
    if (width < 3) framed = false
  }
  let rows = count
  if (height >= 0) {
    if (framed && height < 3) framed = false
    if (framed) {
      const frames = draft.border.scope === 'row' ? count : Math.min(1, count)
      y = Math.min(
        y,
        Math.max(
          0,
          Math.floor((height - count - frames * 2) / Math.max(1, frames * 2))
        )
      )
      rows =
        draft.border.scope === 'row'
          ? Math.floor(height / (3 + 2 * y))
          : Math.max(0, height - 2 - 2 * y)
    } else rows = height
  }
  return {
    framed,
    x,
    y,
    rows: Math.min(count, rows),
    inner:
      draft.autoTruncate && width >= 0
        ? Math.max(0, width - (framed ? 2 + 2 * x : 0))
        : -1,
  }
}

export function frameRows(
  rows: Token[][],
  draft: Draft,
  width: number,
  budget: ReturnType<typeof layoutBudget>
): Token[][] {
  const content = rows.filter(row => row.length).slice(0, budget.rows)
  if (!budget.framed || !content.length) return content
  const [tl, tr, bl, br, h, v] = resolveBorder(
    draft.border.style,
    draft.customStyles.border
  )
  const color = draft.useColors ? draft.border.color : undefined
  const background = draft.useColors && draft.useBg ? draft.bgColor : undefined
  const token = (text: string): Token => ({ text, color, background })
  const groups =
    draft.border.scope === 'row' ? content.map(row => [row]) : [content]
  return groups.flatMap(group => {
    const inner = Math.max(
      ...group.map(row =>
        row.reduce((sum, part) => sum + textWidth(part.text), 0)
      ),
      draft.border.width === 'terminal' && width >= 0
        ? Math.max(0, width - 2 - 2 * budget.x)
        : 0
    )
    const blank = () => [token(v + ' '.repeat(inner + 2 * budget.x) + v)]
    return [
      [token(tl + h.repeat(inner + 2 * budget.x) + tr)],
      ...Array.from({ length: budget.y }, blank),
      ...group.map(row => [
        token(v + ' '.repeat(budget.x)),
        ...row,
        token(
          ' '.repeat(
            inner -
              row.reduce((sum, part) => sum + textWidth(part.text), 0) +
              budget.x
          ) + v
        ),
      ]),
      ...Array.from({ length: budget.y }, blank),
      [token(bl + h.repeat(inner + 2 * budget.x) + br)],
    ]
  })
}
