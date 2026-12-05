import type { Draft } from './model'
import { shellOscTitle } from './shell-title'
import { shellFieldExpressions, shellFields } from './shell-fields'
import { shellPresentation, shellRow, claudeQuota } from './shell-presentation'
import { shellGit } from './git-script'
import { withShellRuntime } from './runtime-script'
import { shellCapture } from './capture-script'
import { shellDailyCost } from './daily-cost'
import { shellLayout } from './shell-layout'
import { psSafeLiteral, shellSeparator, shellPayload } from './powershell'

export function generateClaudeScript(state: Draft) {
  const sepStr = shellSeparator(state)
  const valMap: Record<string, string> = {
    ...shellFieldExpressions('claude'),
    modelName: '$modelName',
    modelId: '$modelId',
    contextUsed:
      '$(if ($null -ne $ctxUsedPct) { "$(Gauge $ctxUsedPct)" + $(if ($tokLabel) { " · $tokLabel" }) } else { "" })',
    contextRem:
      '$(if ($null -ne $ctxRemPct) { "$ctxRemPct% left" } else { "" })',
    contextFull: '$ctxFullLabel',
    tokenDetail:
      '$(if ($null -ne $data.context_window.total_input_tokens -or $null -ne $data.context_window.total_output_tokens) { "$totInLabel in / $totOutLabel out" })',
    cacheHit: '$cacheLabel',
    sessCost: '$sessCostTxt',
    todayCost: '$todayCostTxt',
    spendLimit: '$spendLimitTxt',
    linesDiff: '$linesDiffTxt',
    duration: '$durTxt',
    folder: '$dirName',
    gitBranch: '$gitBranch',
    vimMode: '$vimMode',
    agentName: '$agentName',
    sessionId: '$shortSessId',
    cliVersion: '$verTxt',
    limit5h: '$fiveHourTxt',
    limitWeekly: '$weeklyTxt',
    cacheState: '$cacheStateTxt',
    cacheMiss: '$missCause',
    effort: '$data.effort.level',
    fastMode:
      '$(if ($null -ne $data.fast_mode) { if ($data.fast_mode) { "Fast on" } else { "Fast off" } })',
    thinking:
      '$(if ($null -ne $data.thinking.enabled) { if ($data.thinking.enabled) { "Thinking on" } else { "Thinking off" } })',
    sessionName: '$data.session_name',
    pullRequest:
      '$(if ($null -ne $data.pr.number) { "$(if ($data.pr.kind -eq "mr") { "MR" } else { "PR" })#$($data.pr.number) $($data.pr.review_state)".Trim() })',
    gitDiff: '$gitDiff',
  }
  const quotaValues = { limit5h: '$fiveHour', limitWeekly: '$weekly' }
  const rows = Array.from(
    { length: state.rowCount },
    (_, index) =>
      `@{ items = ${shellRow(
        state.modules.filter(m => m.row === index + 1),
        valMap,
        '$ctxUsedPct',
        quotaValues,
        true
      )} }`
  ).join(',\n')

  const titlePsMap: Record<string, string> = {
    contextFull: '$ctxFullLabel',
    ...shellFieldExpressions('claude'),
    appName: '"claude"',
    folder: '$dirName',
    gitBranch: '$gitBranch',
    model: '$modelName',
    agentName: '$agentName',
    vimMode: '$vimMode',
    sessCost: '$sessCostTxt',
    sessionName: '$data.session_name',
  }

  const oscBlock = state.oscTitleSync
    ? (() => {
        const exprs = state.titleItems
          .filter(t => t.enabled && titlePsMap[t.id])
          .map(t => titlePsMap[t.id] as string)
        return shellOscTitle(exprs)
      })()
    : '# (已关闭 OSC 0 终端标题同步)'

  const truncHelper = `
# 内容宽度 = COLUMNS - 界面留白 4 列 - 两侧 padding；-1 表示宽度未知。
$colsEnv = [Environment]::GetEnvironmentVariable("COLUMNS")
$maxCols = if (($colsEnv -as [int]) -gt 0) { [math]::Max(0, ([int]$colsEnv) - 4 - 2 * ${state.padding}) } else { -1 }
`

  return withShellRuntime(
    `param([switch]$Diagnostic)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
${shellPayload}

$baseDir = $PSScriptRoot
${shellFields('claude', state)}
${shellCapture('claude')}

function Num($v) {
    if ($null -ne $v) { return [double]$v }
    return 0.0
}

function Fmt-K([double]$n) {
    if ($n -ge 100000) { return "$([math]::Round($n / 1000))k" }
    if ($n -gt 0)      { return "$([math]::Round($n / 1000, 1))k" }
    return "0k"
}

$plainSep = ${psSafeLiteral(sepStr)}
$plainDot = $plainSep
${shellPresentation(state)}

# 1. 模型信息
$modelName = [string]$data.model.display_name
$modelId   = if ($data -and $data.model -and $data.model.id) { [string]$data.model.id } else { "" }

# 2. 上下文窗口与 Token
$ctxUsedPct = if ($data -and $data.context_window -and $null -ne $data.context_window.used_percentage) {
    [math]::Round([double]$data.context_window.used_percentage)
} else { $null }

$ctxRemPct = if ($data -and $data.context_window -and $null -ne $data.context_window.remaining_percentage) {
    [math]::Round([double]$data.context_window.remaining_percentage)
} elseif ($null -ne $ctxUsedPct) { [math]::Max(0, 100 - $ctxUsedPct) } else { $null }

$cur        = if ($data -and $data.context_window) { $data.context_window.current_usage } else { $null }
$curIn      = Num ($cur.input_tokens)
$curCRead   = Num ($cur.cache_read_input_tokens)
$curCCreate = Num ($cur.cache_creation_input_tokens)
$curTokens  = $curIn + $curCRead + $curCCreate

$totIn  = if ($data -and $data.context_window) { Num $data.context_window.total_input_tokens } else { 0.0 }
$totOut = if ($data -and $data.context_window) { Num $data.context_window.total_output_tokens } else { 0.0 }
if ($null -ne $data.context_window.total_input_tokens) { $curTokens = $totIn }

$ctxFullLabel = ''
if ($null -ne $data.context_window.total_input_tokens -and $null -ne $data.context_window.context_window_size -and [double]$data.context_window.context_window_size -gt 0) {
    $ctxFullPct = 100 * $totIn / [double]$data.context_window.context_window_size
    $ctxFullLabel = $ctxFullPct.ToString('0.##', [Globalization.CultureInfo]::InvariantCulture) + '% full'
}

$tokLabel    = if ($null -ne $cur -or $null -ne $data.context_window.total_input_tokens) { Fmt-K $curTokens } else { '' }
$totInLabel  = if ($null -ne $data.context_window.total_input_tokens) { Fmt-K $totIn } else { '--' }
$totOutLabel = if ($null -ne $data.context_window.total_output_tokens) { Fmt-K $totOut } else { '--' }

$ctxRing = if ($ctxUsedPct -lt 15) { [System.Char]::ConvertFromUtf32(0xF0A9E) }
     elseif ($ctxUsedPct -lt 35) { [System.Char]::ConvertFromUtf32(0xF0A9F) }
     elseif ($ctxUsedPct -lt 60) { [System.Char]::ConvertFromUtf32(0xF0AA1) }
     elseif ($ctxUsedPct -lt 85) { [System.Char]::ConvertFromUtf32(0xF0AA3) }
     else { [System.Char]::ConvertFromUtf32(0xF0AA5) }

# 3. 缓存命中率（含 v2.1.260+ last_miss_cause 诊断）
$promptTotal = $curIn + $curCRead + $curCCreate
$hitPct = if ($null -ne $data.prompt_cache.hit_ratio) { [math]::Round([double]$data.prompt_cache.hit_ratio * 100) } elseif (-not $data.prompt_cache -and $promptTotal -gt 0) { [math]::Round(($curCRead / $promptTotal) * 100) } else { $null }
$missCause = @($data.prompt_cache.last_miss_cause.causes) -join ', '
$cacheLabel = if ($null -ne $hitPct) { "$hitPct% hit" } else { '' }
$cacheStateTxt = ''
if ($null -ne $data.prompt_cache.warm) {
    $cacheStateTxt = if ($data.prompt_cache.warm) { 'warm' } else { 'cold' }
    if ($data.prompt_cache.ttl) { $cacheStateTxt += " $($data.prompt_cache.ttl)" }
    if ($data.prompt_cache.warm -and $null -ne $data.prompt_cache.expires_at) {
        $seconds = [double]$data.prompt_cache.expires_at - [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        $cacheStateTxt += if ($seconds -le 0) { ' expired' } else { ' (' + (Eta $seconds) + ')' }
    }
}
${claudeQuota}

# 4. CLI 上报的会话估算费用与今日跨会话累计
# https://code.claude.com/docs/en/statusline#available-data
$sessCostVal = if ($data -and $data.cost -and $null -ne $data.cost.total_cost_usd) {
    [double]$data.cost.total_cost_usd
} else { $null }
$sessCostTxt = if ($null -ne $sessCostVal) {
    "\`$$($sessCostVal.ToString('0.00'))"
} else { "--" }

$sessId     = if ($data -and $data.session_id) { [string]$data.session_id } else { "default" }
${shellDailyCost}

# 消费限额 (v2.1.284+ rate_limits.spend_limit)
$spendLimitTxt = ""
if ($data -and $data.rate_limits -and $data.rate_limits.spend_limit -and $null -ne $data.rate_limits.spend_limit.used_percentage) {
    $spPct = [math]::Round([double]$data.rate_limits.spend_limit.used_percentage)
    $spendLimitTxt = "$spPct% limit"
}

# 5. 代码行数与耗时
$linesDiffTxt = ""
if ($data -and $data.cost -and ($null -ne $data.cost.total_lines_added -or $null -ne $data.cost.total_lines_removed)) {
    $addL = if ($null -ne $data.cost.total_lines_added) { [int]$data.cost.total_lines_added } else { 0 }
    $remL = if ($null -ne $data.cost.total_lines_removed) { [int]$data.cost.total_lines_removed } else { 0 }
    if ($addL -gt 0 -or $remL -gt 0) { $linesDiffTxt = "+$addL / -$remL" }
}

$durMs  = if ($data -and $data.cost -and $null -ne $data.cost.total_duration_ms) { [double]$data.cost.total_duration_ms } else { 0.0 }
$durTxt = if ($durMs -gt 0) { "$([math]::Round($durMs / 1000.0, 1))s" } else { "--s" }

# 6. 工作区、Git / Worktree、Vim、代理与版本
$workDir = if ($data.workspace.current_dir) { [string]$data.workspace.current_dir } else { [string]$data.cwd }
$dirName = if ($workDir) { Split-Path -Leaf $workDir } else { '' }

$gitBranch = ''; $gitDiff = ''
${state.modules.some(m => m.row > 0 && ['gitBranch', 'gitDiff'].includes(m.id)) || (state.oscTitleSync && state.titleItems.some(t => t.enabled && t.id === 'gitBranch')) ? shellGit(state.modules.some(m => m.row > 0 && m.id === 'gitDiff')) : ''}
if ($data.worktree.branch) { $gitBranch = [string]$data.worktree.branch }

$vimMode     = if ($data -and $data.vim -and $data.vim.mode) { [string]$data.vim.mode } else { "" }
$agentName   = if ($data -and $data.agent -and $data.agent.name) { "@" + [string]$data.agent.name } else { "" }
$shortSessId = if ($sessId.Length -ge 8 -and $sessId -ne "default") { "#" + $sessId.Substring(0, 8) } else { "" }
$verTxt      = if ($data -and $data.version) { "v$($data.version)" } else { "" }
${truncHelper}

# 同步终端窗口/标签页标题（使用控制台标题 API）
${oscBlock}

# 组装状态栏输出行
Runtime-Stage 'render'
${shellLayout(state)}
$linesEnv = [Environment]::GetEnvironmentVariable('LINES') -as [int]
$maxRows = if (${state.autoHeight ? '$true' : '$false'} -and $linesEnv -gt 0) { [math]::Max(0, $linesEnv - ${state.reserveRows}) } else { -1 }
Write-Layout @(${rows}) $maxCols $maxRows
`,
    'claude'
  )
}
