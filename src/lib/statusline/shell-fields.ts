import type { Draft } from './model'
import { officialFields } from './official-fields'
import { psSafeLiteral } from './powershell'

export function shellFieldExpressions(cli: 'agy' | 'claude') {
  return Object.fromEntries(
    officialFields[cli].map(field => [
      field.id,
      `$official[${psSafeLiteral(field.id)}]`,
    ])
  )
}

export function shellFields(
  cli: 'agy' | 'claude',
  draft: Draft,
  titleOnly = false
) {
  const enabled = new Set([
    ...(!titleOnly
      ? draft.modules.filter(item => item.row > 0).map(item => item.id)
      : []),
    ...(titleOnly || draft.oscTitleSync
      ? draft.titleItems.filter(item => item.enabled).map(item => item.id)
      : []),
  ])
  const fields = officialFields[cli].filter(field => enabled.has(field.id))
  if (!fields.length) return ''
  return (
    String.raw`
function Read-Official($value, [string[]]$parts, [int]$index) {
    if ($null -eq $value) { return }
    if ($index -eq $parts.Length) {
        if ($value -is [bool]) { $value.ToString().ToLowerInvariant() }
        elseif ($value -is [IFormattable]) { $value.ToString($null, [Globalization.CultureInfo]::InvariantCulture) }
        else { ([string]$value) -replace '[\x00-\x1f\x7f-\x9f]', ' ' }
        return
    }
    $part = $parts[$index]
    if ($part -eq '[]') {
        $position = 0
        foreach ($item in $value) {
            $position++
            foreach ($text in @(Read-Official $item $parts ($index + 1))) { "$position=$text" }
        }
    } elseif ($part -eq '*') {
        $keys = [string[]]@($value.PSObject.Properties.Name)
        [Array]::Sort($keys, [StringComparer]::Ordinal)
        foreach ($key in $keys) {
            $label = $key -replace '[\x00-\x1f\x7f-\x9f]', ' '
            foreach ($text in @(Read-Official $value.$key $parts ($index + 1))) { "$label=$text" }
        }
    } else {
        $property = $value.PSObject.Properties[$part]
        if ($null -ne $property) { Read-Official $property.Value $parts ($index + 1) }
    }
}
$official = @{}
` +
    fields
      .map(
        field =>
          `$official[${psSafeLiteral(field.id)}] = @(Read-Official $data (${psSafeLiteral(field.path)}.Split('.')) 0) -join ', '`
      )
      .join('\n')
  )
}

export const pythonOfficialFields = String.raw`
def _official_value(value, parts):
    if value is None:
        return []
    if not parts:
        text = str(value).lower() if isinstance(value, bool) else (format(value, '.15g') if isinstance(value, float) else str(value))
        return [''.join(' ' if ord(char) < 32 or 127 <= ord(char) <= 159 else char for char in text)]
    part, rest = parts[0], parts[1:]
    if part == '[]':
        return [f'{index + 1}={text}' for index, item in enumerate(value) for text in _official_value(item, rest)]
    if part == '*':
        return [f'{key}={text}' for key in sorted(value) for text in _official_value(value[key], rest)]
    return _official_value(value.get(part), rest)
`
