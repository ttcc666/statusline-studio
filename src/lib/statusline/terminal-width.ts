const wideRanges: [number, number][] = [
  [0x1100, 0x115f],
  [0x2329, 0x232a],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f300, 0x1faff],
  [0x20000, 0x3fffd],
]

export function terminalCellWidth(character: string) {
  const code = character.codePointAt(0)
  if (code === undefined || code < 32 || /[\p{M}\p{Cf}]/u.test(character))
    return 0
  return wideRanges.some(([start, end]) => code >= start && code <= end) ? 2 : 1
}

// Walk ANSI tags and Unicode scalars separately, then keep the last whole
// scalar that fits before the ellipsis. Colors occupy no terminal cells.
export const powerShellFitAnsiLine = String.raw`
function Get-CellWidth([string]$text) {
    $text = $text -replace '\x1b\[[0-9;]*m|\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\)', ''
    $width = 0
    foreach ($token in [regex]::Matches($text, '[\uD800-\uDBFF][\uDC00-\uDFFF]|.')) {
        $code = [char]::ConvertToUtf32($token.Value, 0)
        $category = [Globalization.CharUnicodeInfo]::GetUnicodeCategory($token.Value, 0)
        if ($code -lt 32 -or $category -in @('NonSpacingMark','SpacingCombiningMark','EnclosingMark','Format')) { continue }
        if (${wideRanges.map(([start, end]) => `($code -ge ${start} -and $code -le ${end})`).join(' -or ')}) { $width += 2 } else { $width++ }
    }
    return $width
}
function Fit-AnsiLine([string]$line, [int]$maxW) {
    if ($maxW -eq 0) { return '' }
    if ($maxW -lt 0 -or [string]::IsNullOrEmpty($line)) { return $line }
    $visible = 0
    $cut = 0
    $tokens = [regex]::Matches($line, '\x1b\[[0-9;]*m|\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\)|[\uD800-\uDBFF][\uDC00-\uDFFF]|.')
    foreach ($token in $tokens) {
        $text = $token.Value
        if ($text[0] -ne [char]27) {
            $code = [char]::ConvertToUtf32($text, 0)
            $category = [Globalization.CharUnicodeInfo]::GetUnicodeCategory($text, 0)
            if ($code -ge 32 -and $category -notin @('NonSpacingMark','SpacingCombiningMark','EnclosingMark','Format')) {
                if (${wideRanges.map(([start, end]) => `($code -ge ${start} -and $code -le ${end})`).join(' -or ')}) {
                    $visible += 2
                } else {
                    $visible++
                }
            }
        }
        if ($visible -ge $maxW) {
            if ($visible -gt $maxW) {
                $closeLink = if ($line.Contains("$([char]27)]8;")) { "$([char]27)]8;;$([char]27)\" } else { '' }
                return $line.Substring(0, $cut) + "…$closeLink$([char]27)[0m"
            }
        } else {
            $cut = $token.Index + $token.Length
        }
    }
    return $line
}
`
