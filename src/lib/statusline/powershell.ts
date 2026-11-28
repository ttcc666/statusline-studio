import type { Draft } from './model'

// PowerShell 7.5+ otherwise converts ISO timestamp strings into DateTime values.
export const shellPayload = `$jsonOptions = @{}
if ($PSVersionTable.PSVersion -ge [version]'7.5') { $jsonOptions.DateKind = 'String' }
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json @jsonOptions`

export function shellSeparator(state: Draft) {
  const padding = ' '.repeat(state.sepPad)
  return state.sepChar
    ? padding + state.sepChar + padding
    : padding + padding || ' '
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
