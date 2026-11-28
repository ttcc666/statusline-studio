import type { Draft, StatusModule } from './model'
import { resolveBar, modulePriority } from './presentation'
import { psIconExpr, psSafeLiteral } from './powershell'
import { powerShellFitAnsiLine } from './terminal-width'

export function shellPresentation(draft: Draft) {
  const settings = draft.presentation
  const bar = resolveBar(settings.barStyle, draft.customStyles.bar)
  return `${powerShellFitAnsiLine}
$presentation = ${psSafeLiteral(JSON.stringify(settings))} | ConvertFrom-Json
$bar = ${psSafeLiteral(JSON.stringify(bar))} | ConvertFrom-Json
$thresholds = $presentation
foreach ($entry in $presentation.modelThresholds) {
    if ($entry.model -ceq [string]$data.model.id) { $thresholds = $entry.thresholds; break }
}
function Gauge($value) {
    if ($null -eq $value) { return '' }
    $percentage = "$([math]::Round($value))%"
    if ($presentation.barStyle -eq 'none') { return $percentage }
    $filled = [int][math]::Floor([math]::Max(0, [math]::Min(100, [double]$value)) * $bar.length / 100 + 0.5)
    $text = $bar.prefix + ($bar.full * $filled) + ($bar.empty * ($bar.length - $filled)) + $bar.suffix
    if ($bar.showPercentage) { $text += ' ' + $percentage }
    return $text
}
function Eta([double]$seconds) {
    if ($seconds -le 0) { return 'refresh pending' }
    $minutes = [math]::Ceiling($seconds / 60)
    if ($minutes -lt 60) { return "$($minutes)m" }
    if ($minutes -lt 1440) { return "$([math]::Floor($minutes / 60))h$($minutes % 60)m" }
    return "$([math]::Floor($minutes / 1440))d$([math]::Floor(($minutes % 1440) / 60))h"
}
function Metric-Color([string]$base, [string]$kind, $value) {
    if (-not $presentation.healthColors -or $null -eq $value -or -not $kind) { return $base }
    $danger = if ($kind -eq 'context') { $value -ge $thresholds.contextDanger } else { $value -le $thresholds.quotaDanger }
    $warn = if ($kind -eq 'context') { $value -ge $thresholds.contextWarn } else { $value -le $thresholds.quotaWarn }
    if ($danger) { return '#ef4444' }
    if ($warn) { return '#f59e0b' }
    return '#22c55e'
}
function Paint([string]$color, [string]$text, $style) {
    $codes = @()
    if (${draft.useColors ? '$true' : '$false'} -and $null -eq [Environment]::GetEnvironmentVariable('NO_COLOR')) {
        if ($color) { $codes += '38;2;' + [Convert]::ToInt32($color.Substring(1, 2), 16) + ';' + [Convert]::ToInt32($color.Substring(3, 2), 16) + ';' + [Convert]::ToInt32($color.Substring(5, 2), 16) }
        $background = ${psSafeLiteral(draft.useBg ? draft.bgColor : '')}
        if ($background) { $codes += '48;2;' + [Convert]::ToInt32($background.Substring(1, 2), 16) + ';' + [Convert]::ToInt32($background.Substring(3, 2), 16) + ';' + [Convert]::ToInt32($background.Substring(5, 2), 16) }
    }
    if ($style.weight -eq 'bold') { $codes += '1' }
    if ($style.italic) { $codes += '3' }
    if ($style.underline) { $codes += '4' }
    if ($codes.Count -gt 0) { return "$([char]27)[$($codes -join ';')m$text$([char]27)[0m" }
    return $text
}
function Render-Row($items, [int]$width) {
    $active = @($items | Where-Object { -not [string]::IsNullOrEmpty($_.text) })
    if ($active.Count -eq 0) { return '' }
    foreach ($item in $active) { $item.text = [string]$item.text -replace '[\\x00-\\x1f\\x7f-\\x9f]', ' ' }
    if ($presentation.adaptiveLayout -and $width -gt 0) {
        $plain = ($active | ForEach-Object { $_.icon + $_.text }) -join $plainSep
        if ((Fit-AnsiLine $plain $width) -ne $plain) {
            foreach ($item in $active) {
                if ($item.id -in @('folder', 'projectDir')) {
                    $leaf = ([string]$item.text -split '[\\\\/]')[-1]
                    $item.text = Fit-AnsiLine $leaf 18
                }
            }
        }
        while ($active.Count -gt 1) {
            $plain = ($active | ForEach-Object { $_.icon + $_.text }) -join $plainSep
            if ((Fit-AnsiLine $plain $width) -eq $plain) { break }
            $drop = @($active | Where-Object { $_.priority -lt 3 } | Sort-Object priority, @{Expression='index';Descending=$true})
            if ($drop.Count -eq 0) { break }
            $active = @($active | Where-Object { $_.index -ne $drop[0].index })
        }
    }
    $output = @()
    foreach ($item in $active) {
        if ($output.Count -gt 0) { $output += Paint ${psSafeLiteral(draft.sepColor)} $item.sep }
        $label = Paint $item.color ($item.icon + $item.text) $item
        if ($item.href) { $label = "$([char]27)]8;;$($item.href)$([char]27)\\$label$([char]27)]8;;$([char]27)\\" }
        $output += $label
    }
    return Fit-AnsiLine ($output -join '') $width
}
`
}

export function shellRow(
  modules: StatusModule[],
  values: Record<string, string>,
  context: string,
  quotas: Record<string, string> = {},
  links = false
) {
  return (
    '@(\n' +
    modules
      .map((module, index) => {
        const kind = [
          'context',
          'contextUsed',
          'ctxRemain',
          'contextRem',
        ].includes(module.id)
          ? 'context'
          : quotas[module.id]
            ? 'quota'
            : ''
        const value =
          kind === 'context' ? context : (quotas[module.id] ?? '$null')
        const icon = !module.showIcon
          ? "''"
          : module.hex === 'DYNAMIC_RING'
            ? '$(if ($null -ne ' + context + ") { $ctxRing + ' ' } else { '' })"
            : `(${psIconExpr(module.hex)} + ' ')`
        const previous = modules[index - 1]
        const isModelSub =
          previous &&
          ['modelName', 'effort', 'modelSlug'].includes(module.id) &&
          ['modelName', 'effort', 'modelSlug'].includes(previous.id)
        return `    @{ index = ${index}; id = '${module.id}'; text = ${values[module.id]}; icon = ${icon}; sep = ${isModelSub ? '$plainDot' : '$plainSep'}; color = (Metric-Color '${module.color}' '${kind}' ${value}); weight = '${module.weight ?? 'normal'}'; italic = ${module.italic ? '$true' : '$false'}; underline = ${module.underline ? '$true' : '$false'}; href = ${psSafeLiteral(links ? (module.href ?? '') : '')}; priority = $(if (${kind ? `${value} -ne $null -and ` : ''}${kind === 'context' ? `${value} -ge $thresholds.contextWarn` : kind === 'quota' ? `${value} -le $thresholds.quotaWarn` : module.id === 'agentState' ? "$stateTxt -in @('CONFIRM!', 'REVIEW', 'ERROR')" : '$false'}) { 3 } else { ${modulePriority(module)} }) }`
      })
      .join(',\n') +
    '\n)'
  )
}

export const claudeQuota = String.raw`
function Claude-Quota($window, [string]$label) {
    if ($null -eq $window -or $null -eq $window.used_percentage) { return '' }
    $remaining = [math]::Max(0, 100 - [double]$window.used_percentage)
    $text = "$label $(Gauge $remaining)"
    if ($null -ne $window.resets_at) { $text += ' (' + (Eta ([double]$window.resets_at - [DateTimeOffset]::UtcNow.ToUnixTimeSeconds())) + ')' }
    return $text
}
$fiveHour = if ($null -ne $data.rate_limits.five_hour.used_percentage) { [math]::Max(0, 100 - [double]$data.rate_limits.five_hour.used_percentage) } else { $null }
$weekly = if ($null -ne $data.rate_limits.seven_day.used_percentage) { [math]::Max(0, 100 - [double]$data.rate_limits.seven_day.used_percentage) } else { $null }
$fiveHourTxt = Claude-Quota $data.rate_limits.five_hour '5h'
$weeklyTxt = Claude-Quota $data.rate_limits.seven_day '7d'
`

export function agyQuota(pool: Draft['quotaPool']) {
  return String.raw`
$quotaTxt = ''
$quotaMin = $null
$pool = '${pool}'
$modelKey = ([string]$data.model.id + ' ' + [string]$data.model.display_name).ToLowerInvariant()
if ($pool -eq 'auto') {
    $pool = if ($modelKey -match 'claude|sonnet|opus|haiku') { '3p' } elseif ($modelKey -match 'argon') { 'gemini-argon-wtu' } elseif ($modelKey -match 'gemini') { 'gemini' } else { 'all' }
}
$windows = @($data.quota.PSObject.Properties | Where-Object { $_.Value.disabled -ne $true })
if ($pool -ne 'all') {
    $selected = @($windows | Where-Object { $_.Name -in @("$pool-5h", "$pool-weekly") })
    if ($selected.Count -gt 0 -or '${pool}' -ne 'auto') { $windows = $selected }
}
$quotaParts = @()
foreach ($window in $windows) {
    $q = $window.Value
    $label = $window.Name
    if ($null -ne $q.remaining_fraction) {
        $remaining = [math]::Max(0, [math]::Min(100, [double]$q.remaining_fraction * 100))
        $part = "$label $(Gauge $remaining)"
        if ($null -eq $quotaMin -or $remaining -lt $quotaMin) { $quotaMin = $remaining }
    } elseif ($null -ne $q.remaining_amount) {
        $part = "$label $($q.remaining_amount) left"
    } else { continue }
    if ($q.reset_time) {
        $remainingSeconds = ([DateTimeOffset]::Parse([string]$q.reset_time) - [DateTimeOffset]::UtcNow).TotalSeconds
        $part += ' (' + (Eta $remainingSeconds) + ')'
    } elseif ($null -ne $q.reset_in_seconds) {
        $part += ' (' + (Eta ([double]$q.reset_in_seconds)) + ')'
    }
    $quotaParts += $part
}
$quotaTxt = $quotaParts -join ' / '
`
}
