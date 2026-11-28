import type { Draft } from './model'
import { resolveBorder } from './capabilities'
import { psSafeLiteral } from './powershell'

export function shellLayout(draft: Draft) {
  return String.raw`
$border = ${psSafeLiteral(JSON.stringify(draft.border))} | ConvertFrom-Json
$frameChars = ${psSafeLiteral(JSON.stringify(resolveBorder(draft.border.style, draft.customStyles.border)))} | ConvertFrom-Json
function Write-Layout($rows, [int]$width, [int]$height) {
    $content = @($rows | Where-Object { @($_.items | Where-Object { -not [string]::IsNullOrEmpty($_.text) }).Count -gt 0 })
    $framed = $border.style -ne 'none'
    $x = [int]$border.paddingX; $y = [int]$border.paddingY
    if ($width -ge 0 -and ${draft.autoTruncate ? '$true' : '$false'}) {
        $x = [math]::Min($x, [math]::Max(0, [math]::Floor(($width - 3) / 2)))
        if ($width -lt 3) { $framed = $false }
    }
    $count = $content.Count
    if ($height -ge 0) {
        if ($framed -and $height -lt 3) { $framed = $false }
        if ($framed) {
            $frames = if ($border.scope -eq 'row') { $count } else { [math]::Min(1, $count) }
            $y = [math]::Min($y, [math]::Max(0, [math]::Floor(($height - $count - $frames * 2) / [math]::Max(1, $frames * 2))))
            $count = if ($border.scope -eq 'row') { [math]::Floor($height / (3 + 2 * $y)) } else { [math]::Max(0, $height - 2 - 2 * $y) }
        } else { $count = $height }
    }
    $inner = if (${draft.autoTruncate ? '$true' : '$false'} -and $width -ge 0) { [math]::Max(0, $width - $(if ($framed) { 2 + 2 * $x } else { 0 })) } else { -1 }
    $lines = @($content | Select-Object -First $count | ForEach-Object { Render-Row $_.items $inner } | Where-Object { -not [string]::IsNullOrEmpty($_) })
    if (-not $framed -or $lines.Count -eq 0) { foreach ($line in $lines) { [Console]::WriteLine($line) }; return }
    $groups = if ($border.scope -eq 'row') { @($lines | ForEach-Object { @{ lines = @($_) } }) } else { @(@{ lines = $lines }) }
    foreach ($group in $groups) {
        $size = 0
        foreach ($line in $group.lines) { $size = [math]::Max($size, (Get-CellWidth $line)) }
        if ($border.width -eq 'terminal' -and $width -ge 0) { $size = [math]::Max($size, $width - 2 - 2 * $x) }
        [Console]::WriteLine((Paint $border.color ($frameChars[0] + ($frameChars[4] * ($size + 2 * $x)) + $frameChars[1])))
        $blank = Paint $border.color ($frameChars[5] + (' ' * ($size + 2 * $x)) + $frameChars[5])
        for ($i = 0; $i -lt $y; $i++) { [Console]::WriteLine($blank) }
        foreach ($line in $group.lines) {
            $left = Paint $border.color ($frameChars[5] + (' ' * $x))
            $right = Paint $border.color ((' ' * ($size - (Get-CellWidth $line) + $x)) + $frameChars[5])
            [Console]::WriteLine($left + $line + $right)
        }
        for ($i = 0; $i -lt $y; $i++) { [Console]::WriteLine($blank) }
        [Console]::WriteLine((Paint $border.color ($frameChars[2] + ($frameChars[4] * ($size + 2 * $x)) + $frameChars[3])))
    }
}
`
}
