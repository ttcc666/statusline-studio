import type { Draft } from './model'

export function shellSeparator(state: Draft) {
  const padding = ' '.repeat(state.sepPad)
  return state.sepChar
    ? padding + state.sepChar + padding
    : padding + padding || ' '
}

export function hexToRgb(color: string) {
  const number = Number.parseInt(color.slice(1), 16)
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255]
}

export function psIconExpr(hex: string) {
  return Number.parseInt(hex, 16) > 0xffff
    ? `[System.Char]::ConvertFromUtf32(0x${hex})`
    : `[char]0x${hex}`
}

export function psSafeLiteral(text: string) {
  const parts = text.split(
    /([\u2018-\u201f\ue000-\uf8ff]|[\u{10000}-\u{10ffff}])/u
  )
  const expressions = parts.flatMap((part, index) => {
    if (!part) return []
    if (index % 2) {
      const code = part.charCodeAt(0)
      const scalar =
        part.length === 1
          ? code
          : 0x10000 + ((code - 0xd800) << 10) + part.charCodeAt(1) - 0xdc00
      return [psIconExpr(scalar.toString(16))]
    }
    return ["'" + part.replaceAll("'", "''") + "'"]
  })
  return expressions.length > 0 ? `(${expressions.join(' + ')})` : "''"
}
