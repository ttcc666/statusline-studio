import type { Draft } from './model'
import { shellPresentation, shellRow, agyQuota } from './shell-presentation'
import { shellGit } from './git-script'
import { agyActivity } from './agy-title-script'
import { shellCapture } from './capture-script'
import { psSafeLiteral, shellSeparator } from './powershell'

export function generateAgyScript(state: Draft) {
  const { inPrice, outPrice } = state
  const sepStr = shellSeparator(state)
  const dotStr = state.syncSubSepPad
    ? `${' '.repeat(state.sepPad)}·${' '.repeat(state.sepPad)}`
    : ' · '
  const autoTruncate = state.autoTruncate
  const costSource = state.costSource

  const line1Mods = state.modules.filter(m => m.row === 1)
  const line2Mods = state.modules.filter(m => m.row === 2)

  const valExprMap: Record<string, string> = {
    modelName: '$cleanName',
    effort: '$effortTxt',
    modelSlug: '$slugId',
    context:
      '$(if ($null -ne $ctxPct) { "$(Gauge $ctxPct)$ctxPct%" + $(if ($tokLabel) { " · $tokLabel" }) })',
    ctxRemain: '$(if ($null -ne $remPct) { "$remPct% left" })',
    tokenDetail:
      '$(if ($null -ne $data.context_window.total_input_tokens -or $null -ne $data.context_window.total_output_tokens) { "$totInLabel in / $totOutLabel out" })',
    exceeds200k: '$exceedsTxt',
    cacheHit: '$(if ($null -ne $hitPct) { "$hitPct% hit" })',
    sessCost: '$sessCostTxt',
    subagentCost: '$subCostTxt',
    todayCost: '$todayCostTxt',
    quota: '$quotaTxt',
    accountInfo: '$accountTxt',
    agentState: '$stateTxt',
    agentName: '$agentNameTxt',
    subagents: '$subagentsTxt',
    taskCount: '$taskTxt',
    artifactCount: '$artifactTxt',
    pendingInput: '$pendingTxt',
    duration: '$durText',
    speed: '$tpsText',
    folder: '$dirName',
    projectDir: '$projName',
    vcsBranch: '$vcsText',
    cycleMode: '$cycleMode',
    sandbox: '$sandboxTxt',
    vimMode: '$vimTxt',
    convTitle: '$titleTxt',
    cliVersion: '$verTxt',
    gitDiff: '$gitDiff',
  }
  const l1Code = shellRow(line1Mods, valExprMap, '$ctxPct', {
    quota: '$quotaMin',
  })
  const l2Code = shellRow(line2Mods, valExprMap, '$ctxPct', {
    quota: '$quotaMin',
  })

  const truncHelper = autoTruncate
    ? `
# 按 terminal_width 安全截断超宽行（忽略 ANSI 颜色序列长度）
$termWidth = if ($data -and $null -ne $data.terminal_width -and [int]$data.terminal_width -gt 20) { [int]$data.terminal_width - 2 } else { 0 }
`
    : `
$termWidth = 0`

  return `param([switch]$Diagnostic)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$raw = [Console]::In.ReadToEnd()

$baseDir = $PSScriptRoot
$data = $raw | ConvertFrom-Json
${shellCapture('agy')}

# API 单价回退配置（美元 / 百万 Token）
$inputPricePerM  = ${inPrice.toFixed(2)}
$outputPricePerM = ${outPrice.toFixed(2)}
$costStrategy    = "${costSource}"

function Num($v) {
    if ($null -ne $v) { return [double]$v }
    return 0.0
}

function Fmt-K([double]$n) {
    if ($n -ge 100000) { return "$([math]::Round($n / 1000))k" }
    if ($n -gt 0)      { return "$([math]::Round($n / 1000, 1))k" }
    return "0k"
}

# TrueColor ANSI 渲染
$e = [char]27
function C($r, $g, $b, $txt) { "$e[38;2;\${r};\${g};\${b}m$txt$e[0m" }
$plainSep = ${psSafeLiteral(sepStr)}
$plainDot = ${psSafeLiteral(dotStr)}
${shellPresentation(state)}

# 1. 模型与推理档位 (model.*)
$rawName   = [string]$data.model.display_name
$cleanName = ($rawName -replace '\\s*\\([^)]+\\)\\s*$', '').Trim()
$effortRaw = if ($data -and $data.model -and $data.model.effort) { [string]$data.model.effort } else { "" }
$effortTxt = switch ($effortRaw.ToLower()) {
    "max"    { "Max" }
    "xhigh"  { "XHigh" }
    "high"   { "High" }
    "medium" { "Medium" }
    "low"    { "Low" }
    default  { $effortRaw }
}
$slugId = [string]$data.model.id

# 2. 上下文窗口与 Token 统计 (context_window.* / exceeds_200k_tokens)
$ctxPct = if ($data -and $data.context_window -and $null -ne $data.context_window.used_percentage) {
    [math]::Round([double]$data.context_window.used_percentage)
} else { $null }

$remPct = if ($data -and $data.context_window -and $null -ne $data.context_window.remaining_percentage) {
    [math]::Round([double]$data.context_window.remaining_percentage)
} elseif ($null -ne $ctxPct) { [math]::Max(0, 100 - $ctxPct) } else { $null }

$curUsage   = if ($data -and $data.context_window) { $data.context_window.current_usage } else { $null }
$curIn      = Num ($curUsage.input_tokens)
$curOut     = Num ($curUsage.output_tokens)
$curCRead   = Num ($curUsage.cache_read_input_tokens)
$curCCreate = Num ($curUsage.cache_creation_input_tokens)
$curTokens  = $curIn + $curOut + $curCRead + $curCCreate

$totIn  = if ($data -and $data.context_window) { Num $data.context_window.total_input_tokens } else { 0.0 }
$totOut = if ($data -and $data.context_window) { Num $data.context_window.total_output_tokens } else { 0.0 }
if ($curTokens -le 0) { $curTokens = $totIn + $totOut }

$tokLabel    = if ($null -ne $curUsage -or $null -ne $data.context_window.total_input_tokens) { Fmt-K $curTokens } else { '' }
$totInLabel  = if ($null -ne $data.context_window.total_input_tokens) { Fmt-K $totIn } else { '--' }
$totOutLabel = if ($null -ne $data.context_window.total_output_tokens) { Fmt-K $totOut } else { '--' }
$exceedsTxt  = if ($data -and $data.exceeds_200k_tokens -eq $true) { ">200K" } else { "" }

$ctxRing = if ($ctxPct -lt 15) { [System.Char]::ConvertFromUtf32(0xF0A9E) }
           elseif ($ctxPct -lt 35) { [System.Char]::ConvertFromUtf32(0xF0A9F) }
           elseif ($ctxPct -lt 60) { [System.Char]::ConvertFromUtf32(0xF0AA1) }
           elseif ($ctxPct -lt 85) { [System.Char]::ConvertFromUtf32(0xF0AA3) }
           else { [System.Char]::ConvertFromUtf32(0xF0AA5) }

# 3. 缓存命中率
$promptTotal = $curIn + $curCRead + $curCCreate
$hitPct = if ($promptTotal -gt 0) { [math]::Round(($curCRead / $promptTotal) * 100) } else { $null }

# 4. 花费统计 (优先 cost.total_usd / cost.subagent_usd，缺失时自动按单价回退)
$estCostVal  = ($totIn * $inputPricePerM + $totOut * $outputPricePerM) / 1000000.0
$hasOfficial = ($costStrategy -eq "auto") -and ($data -and $data.cost -and $null -ne $data.cost.total_usd)
$hasUsage = $null -ne $data.context_window.total_input_tokens -and $null -ne $data.context_window.total_output_tokens
$sessCostVal = if ($hasOfficial) { [double]$data.cost.total_usd } elseif ($hasUsage) { $estCostVal } else { $null }
$sessCostTxt = if ($null -ne $sessCostVal) { "\`$$($sessCostVal.ToString('0.00'))" } else { '--' }

$subCostVal = if ($data -and $data.cost -and $null -ne $data.cost.subagent_usd) { [double]$data.cost.subagent_usd } else { 0.0 }
$subCostTxt = if ($subCostVal -gt 0) { "+\`$$($subCostVal.ToString('0.00')) sub" } else { "" }

$todayStr   = Get-Date -Format "yyyy-MM-dd"
$sessId     = if ($data -and $data.session_id) { [string]$data.session_id } else { "default" }
$ledgerPath = "$baseDir\\daily_cost.json"
$sessions   = @{}
if (-not $Diagnostic) {
    if (Test-Path $ledgerPath) {
        $ledger = Get-Content $ledgerPath -Raw | ConvertFrom-Json
        if ($ledger.date -eq $todayStr -and $ledger.sessions) {
            foreach ($p in $ledger.sessions.PSObject.Properties) {
                $sessions[$p.Name] = [double]$p.Value
            }
        }
    }
}
$prevCost = if ($sessions.ContainsKey($sessId)) { [double]$sessions[$sessId] } else { 0.0 }
if ($null -ne $sessCostVal) { $sessions[$sessId] = [math]::Max($prevCost, $sessCostVal) }
$todayCostVal = ($sessions.Values | Measure-Object -Sum).Sum
if (-not $Diagnostic) {
    @{ date = $todayStr; sessions = $sessions } | ConvertTo-Json -Depth 5 | Set-Content $ledgerPath -Encoding UTF8
}
$todayCostTxt = if ($Diagnostic) { '' } else { "\`$$($todayCostVal.ToString('0.00')) today" }

# 5. 配额窗口与账号信息 (quota.* / plan_tier / email)
${agyQuota(state.quotaPool)}

$accountTxt = ""
if ($data -and $data.plan_tier) { $accountTxt = [string]$data.plan_tier }
elseif ($data -and $data.email) { $accountTxt = [string]$data.email }

# 6. 运行状态、子代理、后台任务、产物与排队
${agyActivity}

$agentNameTxt = if ($data -and $data.agent -and $data.agent.name) { "@" + [string]$data.agent.name } else { "" }

$subagentsTxt = ""
if ($data -and $data.subagents -and $data.subagents.Count -gt 0) {
    $runCnt = ($data.subagents | Where-Object { $_.status -eq "running" }).Count
    $subagentsTxt = "$runCnt/$($data.subagents.Count) agents"
}

$taskTxt     = if ($data -and $null -ne $data.task_count -and [int]$data.task_count -gt 0) { "$($data.task_count) task" } else { "" }
$artifactTxt = if ($data -and $null -ne $data.artifact_count -and [int]$data.artifact_count -gt 0) { "$($data.artifact_count) artifacts" } else { "" }
$pendingTxt  = if ($data -and $null -ne $data.pending_input_count -and [int]$data.pending_input_count -gt 0) { "$($data.pending_input_count) queued" } else { "" }

# 7. 响应耗时与生成速率状态机
$statePath = "$baseDir\\turn_state.json"
$nowUnix   = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() / 1000.0
$st = $null
if (-not $Diagnostic) {
    if (Test-Path $statePath) { $st = Get-Content $statePath -Raw | ConvertFrom-Json }
}

$lastDur  = if ($st -and $st.session_id -eq $sessId -and $null -ne $st.last_dur)  { [double]$st.last_dur }  else { $null }
$lastTps  = if ($st -and $st.session_id -eq $sessId -and $null -ne $st.last_tps)  { [double]$st.last_tps }  else { $null }
$startTs  = if ($st -and $st.session_id -eq $sessId -and $null -ne $st.start_ts)  { [double]$st.start_ts }  else { $null }
$startOut = if ($st -and $st.session_id -eq $sessId -and $null -ne $st.start_out) { [double]$st.start_out } else { $totOut }

if (-not $Diagnostic -and $agentState -and $agentState -ne "idle") {
    if ($null -eq $startTs) {
        $startTs  = $nowUnix
        $startOut = $totOut
    }
    $elapsed = [math]::Max(0.1, $nowUnix - $startTs)
    $lastDur = $elapsed
    if ($totOut -gt $startOut) {
        $lastTps = ($totOut - $startOut) / $elapsed
    }
} elseif ($null -ne $startTs) {
    $elapsed = [math]::Max(0.1, $nowUnix - $startTs)
    $lastDur = $elapsed
    if ($totOut -gt $startOut) {
        $lastTps = ($totOut - $startOut) / $elapsed
    }
    $startTs = $null
}

if (-not $Diagnostic) {
    @{
        session_id = $sessId
        start_ts   = $startTs
        start_out  = $startOut
        last_dur   = $lastDur
        last_tps   = $lastTps
    } | ConvertTo-Json | Set-Content $statePath -Encoding UTF8
}

$durText = if ($null -ne $lastDur) { "$([math]::Round($lastDur, 1))s" } else { "--s" }
$tpsText = if ($null -ne $lastTps -and $lastTps -gt 0) { "$([math]::Round($lastTps)) tok/s" } else { "-- tok/s" }

# 8. 工作区、VCS、执行模式、沙盒、Vim、标题与版本
$workDir  = if ($data.workspace.current_dir) { [string]$data.workspace.current_dir } else { [string]$data.cwd }
$dirName  = if ($workDir) { Split-Path -Leaf $workDir } else { '' }
$projName = if ($data -and $data.workspace -and $data.workspace.project_dir) { Split-Path -Leaf ([string]$data.workspace.project_dir) } else { "" }

$vcsText = ""; $gitDiff = ''
$vcsType = if ($data -and $data.vcs -and $data.vcs.type) { [string]$data.vcs.type } else { "" }
if ($vcsType -eq "git" -or [string]::IsNullOrEmpty($vcsType)) {
    ${state.modules.some(m => m.row > 0 && ['vcsBranch', 'gitDiff'].includes(m.id)) || (state.oscTitleSync && state.titleItems.some(t => t.enabled && t.id === 'vcsBranch')) ? shellGit : "$gitBranch = ''"}
    if ($gitBranch) {
        $prefix = if ($vcsType) { "\${vcsType}:" } else { "" }
        $vcsText = "$prefix$gitBranch"
    }
} elseif ($vcsType) {
    $vcsText = $vcsType
}

$cycleMode  = if ($data -and $data.cycle_mode) { [string]$data.cycle_mode } else { "" }
$sandboxTxt = if ($data -and $data.sandbox -and $data.sandbox.enabled -eq $true) { "sandbox" } else { "" }
$vimTxt     = if ($data -and $data.vim -and $data.vim.mode) { [string]$data.vim.mode } else { "" }

$titleTxt = ""
if (${psSafeLiteral(state.agyCustomTitle)}) { $titleTxt = ${psSafeLiteral(state.agyCustomTitle)} }
elseif ($data -and $data.conversation_title) {
    $t = [string]$data.conversation_title
    $titleTxt = if ($t.Length -gt 24) { $t.Substring(0, 22) + "…" } else { $t }
} elseif ($data -and $data.conversation_id) {
    $cid = [string]$data.conversation_id
    if ($cid.Length -ge 8) { $titleTxt = "#" + $cid.Substring(0, 8) }
}

$verTxt = if ($data -and $data.version) {
    $pName = if ($data.product) { "agy" } else { "cli" }
    "$pName v$($data.version)"
} else { "" }
${truncHelper}

# 同步终端窗口/标签页标题 (OSC 0 写入 CONOUT$，不占用状态栏输出宽度)
${(() => {
  if (!state.oscTitleSync) return '# (已关闭 OSC 0 标题同步)'
  const titlePsMap: Record<string, string> = {
    spinner: '$(if ($agentState -ne "idle") { "⠋" } else { "•" })',
    agentState: '$stateTxt',
    appName: '"agy"',
    folder: '$dirName',
    vcsBranch: '$vcsText',
    model:
      '$(if ($effortTxt) { "$cleanName · $effortTxt" } else { $cleanName })',
    convTitle: '$titleTxt',
    taskCount: '$taskTxt',
  }
  const exprLines = state.titleItems
    .filter(t => t.enabled && titlePsMap[t.id])
    .map(t => '    ' + titlePsMap[t.id])
    .join(',\n')
  if (!exprLines) return '# (未启用任何标题栏字段)'
  return `$titleExprs = @(
${exprLines}
) | Where-Object { -not [string]::IsNullOrEmpty($_) }
if (-not $Diagnostic -and $titleExprs.Count -gt 0) {
    try {
        $winTitle = $titleExprs -join " · "
        [System.IO.File]::WriteAllText("\\\\.\\CONOUT$", "$([char]27)]0;$winTitle$([char]7)", [System.Text.Encoding]::UTF8)
    } catch {}
}`
})()}

# 组装输出行
$parts1 = ${l1Code}
$line1 = Render-Row $parts1 $termWidth
if ($line1) { [Console]::WriteLine($line1) }

$parts2 = ${l2Code}
$line2 = Render-Row $parts2 $termWidth
if ($line2) { [Console]::WriteLine($line2) }
`
}
