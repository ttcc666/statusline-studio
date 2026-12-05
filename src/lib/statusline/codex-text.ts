import type { Token } from './preview'
import { terminalCellWidth } from './terminal-width'

// Clamp terminal cells before rendering so the ellipsis never inherits a link.
export function clampCodexText(token: Token, columns: number): Token[][] {
  const leaves: Token[] = []
  function collect(node: Token) {
    if (node.children) node.children.forEach(collect)
    else leaves.push(node)
  }
  collect(token)
  const lines: Token[][] = [[]]
  let cells = 0
  let pendingSpace: Token | undefined
  let word: { text: string; source: Token }[] = []
  const widthOf = (text: string) =>
    [...text].reduce((sum, character) => sum + terminalCellWidth(character), 0)
  const append = (text: string, source: Token) => {
    const width = widthOf(text)
    if (cells + width > columns && cells > 0) {
      lines.push([])
      cells = 0
    }
    lines
      .at(-1)
      ?.push({ ...source, text, children: undefined, maxLines: undefined })
    cells += width
  }
  const flushWord = () => {
    if (!word.length) return
    const width = word.reduce((sum, part) => sum + widthOf(part.text), 0)
    if (
      cells > 0 &&
      width <= columns &&
      cells + width + (pendingSpace ? 1 : 0) > columns
    ) {
      lines.push([])
      cells = 0
    }
    if (pendingSpace && cells > 0) append(' ', pendingSpace)
    pendingSpace = undefined
    for (const part of word) append(part.text, part.source)
    word = []
  }
  for (const leaf of leaves) {
    if (leaf.icon) {
      word.push({ text: leaf.text, source: leaf })
      continue
    }
    for (const character of leaf.text) {
      if (character === '\n') {
        flushWord()
        lines.push([])
        cells = 0
        pendingSpace = undefined
      } else if (/[ \t]/u.test(character) && !leaf.preserveWhitespace) {
        flushWord()
        if (cells > 0) pendingSpace = leaf
      } else if (leaf.preserveWhitespace) {
        flushWord()
        if (character === '\t') {
          const count = 8 - (cells % 8)
          for (let i = 0; i < count; i++) append(' ', leaf)
        } else append(character, leaf)
      } else {
        word.push({ text: character, source: leaf })
      }
    }
  }
  flushWord()
  if (token.maxLines && lines.length > token.maxLines) {
    lines.length = token.maxLines
    const last = lines.at(-1) as Token[]
    let width = last.reduce((sum, leaf) => sum + widthOf(leaf.text), 0)
    while (last.length && width >= columns)
      width -= widthOf((last.pop() as Token).text)
    last.push({ text: '…', color: token.color, weight: token.weight })
  }
  return lines
}
