import type { Draft, StatusModule } from './model'
import { powerShellFitAnsiLine } from './terminal-width'
import {
  hexToRgb,
  psIconExpr,
  psSafeLiteral,
  shellSeparator,
} from './powershell'

export function generateClaudeScript(state: Draft) {
  const sepStr = shellSeparator(state)
  const [sr, sg, sb] = hexToRgb(state.sepColor)
  const l1 = state.modules.filter(m => m.row === 1)
  const l2 = state.modules.filter(m => m.row === 2)

  const valMap: Record<string, string> = {
    modelName: '$modelName',
    modelId: '$modelId',
    contextUsed: '"$ctxUsedPct% · $tokLabel"',
    contextRem: '"$ctxRemPct% left"',
    tokenDetail: '"$totInLabel in / $totOutLabel out"',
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
  }

  const optionalIds = new Set([
    'modelId',
    'spendLimit',
    'linesDiff',
    'gitBranch',
    'vimMode',
    'agentName',
    'sessionId',
    'cliVersion',
  ])

  function renderPsMod(m: StatusModule) {
    const [r, g, b] = hexToRgb(m.color)
    const iconExpr = !m.showIcon
      ? '""'
      : m.hex === 'DYNAMIC_RING'
        ? '($ctxRing + " ")'
        : `(${psIconExpr(m.hex)} + " ")`
    const arr = m.row === 1 ? '$parts1' : '$parts2'
    const vExpr = valMap[m.id]
    if (optionalIds.has(m.id)) {
      return `$v_${m.id} = ${vExpr}
if (-not [string]::IsNullOrEmpty($v_${m.id})) {
    if (${arr}.Count -gt 0) { ${arr} += $sep }
    ${arr} += (C ${r} ${g} ${b} (${iconExpr} + $v_${m.id}))
}`
    }
    return `if (${arr}.Count -gt 0) { ${arr} += $sep }
${arr} += (C ${r} ${g} ${b} (${iconExpr} + ${vExpr}))`
  }

  const l1Code = l1.map(renderPsMod).join('\n')
  const l2Code = l2.map(renderPsMod).join('\n')

  const titlePsMap: Record<string, string> = {
    appName: '"claude"',
    folder: '$dirName',
    gitBranch: '$gitBranch',
    model: '$modelName',
    agentName: '$agentName',
    vimMode: '$vimMode',
    sessCost: '$sessCostTxt',
  }

  const oscBlock = state.oscTitleSync
    ? (() => {
        const exprs = state.titleItems
          .filter(t => t.enabled && titlePsMap[t.id])
          .map(t => '    ' + titlePsMap[t.id])
          .join(',\n')
        if (!exprs) return '# (未启用任何标题项)'
        return `$titleExprs = @(
${exprs}
) | Where-Object { -not [string]::IsNullOrEmpty($_) }
if ($titleExprs.Count -gt 0) {
    try {
  $winTitle = $titleExprs -join " · "
  [System.IO.File]::WriteAllText("\\\\.\\CONOUT$", "$([char]27)]0;$winTitle$([char]7)", [System.Text.Encoding]::UTF8)
    } catch {}
}`
      })()
    : '# (已关闭 OSC 0 终端标题同步)'

  const truncHelper = state.autoTruncate
    ? `
# 按官方规范读取 COLUMNS 环境变量，预留 4 列防止截断省略号
$colsEnv = [Environment]::GetEnvironmentVariable("COLUMNS")
$maxCols = if ($colsEnv -and ($colsEnv -as [int]) -gt 20) { ([int]$colsEnv) - 4 } else { 0 }
${powerShellFitAnsiLine}`
    : `
$maxCols = 0
function Fit-AnsiLine([string]$line, [int]$maxW) { return $line }`

  return `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$raw = [Console]::In.ReadToEnd()

$baseDir = $PSScriptRoot
$data = $null
try {
    if (-not [string]::IsNullOrWhiteSpace($raw)) {
  $data = $raw | ConvertFrom-Json
    }
} catch {}

function Num($v) {
    if ($null -ne $v) { return [double]$v }
    return 0.0
}

function Fmt-K([double]$n) {
    if ($n -ge 100000) { return "$([math]::Round($n / 1000))k" }
    if ($n -gt 0)      { return "$([math]::Round($n / 1000, 1))k" }
    return "0k"
}

$e = [char]27
function C($r, $g, $b, $txt) { "$e[38;2;\${r};\${g};\${b}m$txt$e[0m" }
$sep = C ${sr} ${sg} ${sb} ${psSafeLiteral(sepStr)}

# 1. 模型信息
$modelName = if ($data -and $data.model -and $data.model.display_name) { [string]$data.model.display_name } else { "Claude" }
$modelId   = if ($data -and $data.model -and $data.model.id) { [string]$data.model.id } else { "" }

# 2. 上下文窗口与 Token
$ctxUsedPct = if ($data -and $data.context_window -and $null -ne $data.context_window.used_percentage) {
    [math]::Round([double]$data.context_window.used_percentage)
} else { 0 }

$ctxRemPct = if ($data -and $data.context_window -and $null -ne $data.context_window.remaining_percentage) {
    [math]::Round([double]$data.context_window.remaining_percentage)
} else { [math]::Max(0, 100 - $ctxUsedPct) }

$cur        = if ($data -and $data.context_window) { $data.context_window.current_usage } else { $null }
$curIn      = Num ($cur.input_tokens)
$curOut     = Num ($cur.output_tokens)
$curCRead   = Num ($cur.cache_read_input_tokens)
$curCCreate = Num ($cur.cache_creation_input_tokens)
$curTokens  = $curIn + $curOut + $curCRead + $curCCreate

$totIn  = if ($data -and $data.context_window) { Num $data.context_window.total_input_tokens } else { 0.0 }
$totOut = if ($data -and $data.context_window) { Num $data.context_window.total_output_tokens } else { 0.0 }
if ($curTokens -le 0) { $curTokens = $totIn + $totOut }

$tokLabel    = Fmt-K $curTokens
$totInLabel  = Fmt-K $totIn
$totOutLabel = Fmt-K $totOut

$ctxRing = if ($ctxUsedPct -lt 15) { [System.Char]::ConvertFromUtf32(0xF0A9E) }
     elseif ($ctxUsedPct -lt 35) { [System.Char]::ConvertFromUtf32(0xF0A9F) }
     elseif ($ctxUsedPct -lt 60) { [System.Char]::ConvertFromUtf32(0xF0AA1) }
     elseif ($ctxUsedPct -lt 85) { [System.Char]::ConvertFromUtf32(0xF0AA3) }
     else { [System.Char]::ConvertFromUtf32(0xF0AA5) }

# 3. 缓存命中率（含 v2.1.260+ last_miss_cause 诊断）
$promptTotal = $curIn + $curCRead + $curCCreate
$hitPct      = if ($promptTotal -gt 0) { [math]::Round(($curCRead / $promptTotal) * 100) } else { 0 }
$missCause   = if ($cur -and $cur.last_miss_cause) { " ($($cur.last_miss_cause))" } else { "" }
$cacheLabel  = "$hitPct% hit$missCause"

# 4. CLI 上报的会话估算费用与今日跨会话累计
# https://code.claude.com/docs/en/statusline#available-data
$sessCostVal = if ($data -and $data.cost -and $null -ne $data.cost.total_cost_usd) {
    [double]$data.cost.total_cost_usd
} else { $null }
$sessCostTxt = if ($null -ne $sessCostVal) {
    "\`$$($sessCostVal.ToString('0.00'))"
} else { "--" }

$todayStr   = Get-Date -Format "yyyy-MM-dd"
$sessId     = if ($data -and $data.session_id) { [string]$data.session_id } else { "default" }
$ledgerPath = "$baseDir\\daily_cost.json"
$sessions   = @{}
try {
    if (Test-Path $ledgerPath) {
  $ledger = Get-Content $ledgerPath -Raw | ConvertFrom-Json
  if ($ledger.date -eq $todayStr -and $ledger.sessions) {
      foreach ($p in $ledger.sessions.PSObject.Properties) {
          $sessions[$p.Name] = [double]$p.Value
      }
  }
    }
} catch {}
if ($null -ne $sessCostVal) {
    $sessions[$sessId] = $sessCostVal
}
$todayCostVal = ($sessions.Values | Measure-Object -Sum).Sum
try {
    @{ date = $todayStr; sessions = $sessions } | ConvertTo-Json -Depth 5 | Set-Content $ledgerPath -Encoding UTF8
} catch {}
$todayCostTxt = if ($sessions.Count -gt 0) {
    "\`$$($todayCostVal.ToString('0.00')) today"
} else { "-- today" }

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
$workDir = if ($data -and $data.workspace -and $data.workspace.current_dir) { [string]$data.workspace.current_dir } elseif ($data -and $data.cwd) { [string]$data.cwd } else { (Get-Location).Path }
$dirName = Split-Path -Leaf $workDir

$gitBranch = ""
if ($data -and $data.worktree -and $data.worktree.branch) {
    $gitBranch = [string]$data.worktree.branch
} else {
    $bRaw = git -C $workDir rev-parse --abbrev-ref HEAD 2>$null
    if ($LASTEXITCODE -eq 0 -and $bRaw) { $gitBranch = [string]$bRaw }
}

$vimMode     = if ($data -and $data.vim -and $data.vim.mode) { [string]$data.vim.mode } else { "" }
$agentName   = if ($data -and $data.agent -and $data.agent.name) { "@" + [string]$data.agent.name } else { "" }
$shortSessId = if ($sessId.Length -ge 8 -and $sessId -ne "default") { "#" + $sessId.Substring(0, 8) } else { "" }
$verTxt      = if ($data -and $data.version) { "v$($data.version)" } else { "" }
${truncHelper}

# 同步终端窗口/标签页标题 (OSC 0 写入 CONOUT$)
${oscBlock}

# 组装状态栏输出行
$parts1 = @()
${l1Code}
if ($parts1.Count -gt 0) { Write-Output (Fit-AnsiLine ($parts1 -join "") $maxCols) }

$parts2 = @()
${l2Code}
if ($parts2.Count -gt 0) { Write-Output (Fit-AnsiLine ($parts2 -join "") $maxCols) }
`
}
