export function modelTitle(name: string, effort: string) {
  const label =
    (
      {
        max: 'Max',
        xhigh: 'XHigh',
        high: 'High',
        medium: 'Medium',
        low: 'Low',
      } as Record<string, string>
    )[effort.toLowerCase()] ?? effort
  const suffix = /\s*\(([^)]+)\)\s*$/.exec(name)
  const clean =
    suffix && suffix[1]?.toLowerCase() === effort.toLowerCase()
      ? name.slice(0, suffix.index).trim()
      : name.trim()
  return [clean, label].filter(Boolean).join(' · ')
}

export const shellModelTitle = String.raw`
function Title-Model([string]$name, [string]$effort) {
    $label = switch ($effort.ToLowerInvariant()) {
        'max' { 'Max' }; 'xhigh' { 'XHigh' }; 'high' { 'High' }
        'medium' { 'Medium' }; 'low' { 'Low' }; default { $effort }
    }
    if ($effort) { $name = $name -replace ('(?i)\s*\(' + [regex]::Escape($effort) + '\)\s*$'), '' }
    (@($name.Trim(), $label) | Where-Object { $_ }) -join ' · '
}
`

export function shellOscTitle(expressions: string[]) {
  if (!expressions.length) return '# No custom title fields selected'
  return `$titleExprs = @(
${expressions.map(expression => '    ' + expression).join(',\n')}
) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
if (-not $Diagnostic -and $titleExprs.Count -gt 0) {
    $winTitle = ($titleExprs -join ' · ') -replace '[\\x00-\\x1f\\x7f-\\x9f]', ' '
    [Console]::Title = $winTitle
}`
}
