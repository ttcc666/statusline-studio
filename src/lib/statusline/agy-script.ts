import type { Draft, StatusModule } from './model'
import { powerShellFitAnsiLine } from './terminal-width'
import {
  hexToRgb,
  psIconExpr,
  psSafeLiteral,
  shellSeparator,
} from './powershell'

export function generateAgyScript(state: Draft) {
  const { inPrice, outPrice } = state
  const sepStr = shellSeparator(state)
  const dotStr = state.syncSubSepPad
    ? `${' '.repeat(state.sepPad)}·${' '.repeat(state.sepPad)}`
    : ' · '
  const [sr, sg, sb] = hexToRgb(state.sepColor)
  const autoTruncate = state.autoTruncate
  const costSource = state.costSource

  const line1Mods = state.modules.filter(m => m.row === 1)
  const line2Mods = state.modules.filter(m => m.row === 2)

  const valExprMap: Record<string, string> = {
    modelName: '$cleanName',
    effort: '$effortTxt',
    modelSlug: '$slugId',
    context: '"$ctxPct% · $tokLabel"',
    ctxRemain: '"$remPct% left"',
    tokenDetail: '"$totInLabel in / $totOutLabel out"',
    exceeds200k: '$exceedsTxt',
    cacheHit: '"$hitPct% hit"',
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
  }

  const optionalCheckIds = new Set([
    'effort',
    'modelSlug',
    'exceeds200k',
    'subagentCost',
    'quota',
    'accountInfo',
    'agentName',
    'subagents',
    'taskCount',
    'artifactCount',
    'pendingInput',
    'projectDir',
    'vcsBranch',
    'cycleMode',
    'sandbox',
    'vimMode',
    'convTitle',
    'cliVersion',
  ])

  function renderModPs(m: StatusModule, idx: number, list: StatusModule[]) {
    const [r, g, b] = hexToRgb(m.color)
    let iconVar = '""'
    if (m.showIcon) {
      iconVar =
        m.hex === 'DYNAMIC_RING'
          ? '($ctxRing + " ")'
          : `(${psIconExpr(m.hex)} + " ")`
    }
    const prior = list[idx - 1]
    const isModelSub =
      prior &&
      ['modelName', 'effort', 'modelSlug'].includes(prior.id) &&
      ['modelName', 'effort', 'modelSlug'].includes(m.id)

    const joinerExpr = isModelSub ? '$dot' : '$sep'
    const arrName = m.row === 1 ? '$parts1' : '$parts2'
    const valExpr = valExprMap[m.id]

    if (optionalCheckIds.has(m.id)) {
      return `$v_${m.id} = ${valExpr}
if (-not [string]::IsNullOrEmpty($v_${m.id})) {
    if (${arrName}.Count -gt 0) { ${arrName} += ${joinerExpr} }
    ${arrName} += (C ${r} ${g} ${b} (${iconVar} + $v_${m.id}))
}`
    } else {
      return `if (${arrName}.Count -gt 0) { ${arrName} += ${joinerExpr} }
${arrName} += (C ${r} ${g} ${b} (${iconVar} + ${valExpr}))`
    }
  }

  const l1Code = line1Mods
    .map((m, i) => renderModPs(m, i, line1Mods))
    .join('\n')
  const l2Code = line2Mods
    .map((m, i) => renderModPs(m, i, line2Mods))
    .join('\n')

  const truncHelper = autoTruncate
    ? `
# 按 terminal_width 安全截断超宽行（忽略 ANSI 颜色序列长度）
$termWidth = if ($data -and $null -ne $data.terminal_width -and [int]$data.terminal_width -gt 20) { [int]$data.terminal_width - 2 } else { 0 }
${powerShellFitAnsiLine}`
    : `
function Fit-AnsiLine([string]$line, [int]$maxW) { return $line }
$termWidth = 0`

  return `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$raw = [Console]::In.ReadToEnd()

$baseDir = $PSScriptRoot
$data = $null
try {
    if (-not [string]::IsNullOrWhiteSpace($raw)) {
        $data = $raw | ConvertFrom-Json
    }
} catch {}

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
$sep = C ${sr} ${sg} ${sb} ${psSafeLiteral(sepStr)}
$dot = C ${sr} ${sg} ${sb} ${psSafeLiteral(dotStr)}

# 1. 模型与推理档位 (model.*)
$rawName   = if ($data -and $data.model -and $data.model.display_name) { [string]$data.model.display_name } else { "Gemini" }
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
$slugId = ($cleanName.ToLower() -replace '[^a-z0-9]+', '-').Trim('-')

# 2. 上下文窗口与 Token 统计 (context_window.* / exceeds_200k_tokens)
$ctxPct = if ($data -and $data.context_window -and $null -ne $data.context_window.used_percentage) {
    [math]::Round([double]$data.context_window.used_percentage)
} else { 0 }

$remPct = if ($data -and $data.context_window -and $null -ne $data.context_window.remaining_percentage) {
    [math]::Round([double]$data.context_window.remaining_percentage)
} else { [math]::Max(0, 100 - $ctxPct) }

$curUsage   = if ($data -and $data.context_window) { $data.context_window.current_usage } else { $null }
$curIn      = Num ($curUsage.input_tokens)
$curOut     = Num ($curUsage.output_tokens)
$curCRead   = Num ($curUsage.cache_read_input_tokens)
$curCCreate = Num ($curUsage.cache_creation_input_tokens)
$curTokens  = $curIn + $curOut + $curCRead + $curCCreate

$totIn  = if ($data -and $data.context_window) { Num $data.context_window.total_input_tokens } else { 0.0 }
$totOut = if ($data -and $data.context_window) { Num $data.context_window.total_output_tokens } else { 0.0 }
if ($curTokens -le 0) { $curTokens = $totIn + $totOut }

$tokLabel    = Fmt-K $curTokens
$totInLabel  = Fmt-K $totIn
$totOutLabel = Fmt-K $totOut
$exceedsTxt  = if ($data -and $data.exceeds_200k_tokens -eq $true) { ">200K" } else { "" }

$ctxRing = if ($ctxPct -lt 15) { [System.Char]::ConvertFromUtf32(0xF0A9E) }
           elseif ($ctxPct -lt 35) { [System.Char]::ConvertFromUtf32(0xF0A9F) }
           elseif ($ctxPct -lt 60) { [System.Char]::ConvertFromUtf32(0xF0AA1) }
           elseif ($ctxPct -lt 85) { [System.Char]::ConvertFromUtf32(0xF0AA3) }
           else { [System.Char]::ConvertFromUtf32(0xF0AA5) }

# 3. 缓存命中率
$promptTotal = $curIn + $curCRead + $curCCreate
$hitPct = if ($promptTotal -gt 0) { [math]::Round(($curCRead / $promptTotal) * 100) } else { 0 }

# 4. 花费统计 (优先 cost.total_usd / cost.subagent_usd，缺失时自动按单价回退)
$estCostVal  = ($totIn * $inputPricePerM + $totOut * $outputPricePerM) / 1000000.0
$hasOfficial = ($costStrategy -eq "auto") -and ($data -and $data.cost -and $null -ne $data.cost.total_usd)
$sessCostVal = if ($hasOfficial) { [double]$data.cost.total_usd } else { $estCostVal }
$sessCostTxt = "\`$$($sessCostVal.ToString('0.00'))"

$subCostVal = if ($data -and $data.cost -and $null -ne $data.cost.subagent_usd) { [double]$data.cost.subagent_usd } else { 0.0 }
$subCostTxt = if ($subCostVal -gt 0) { "+\`$$($subCostVal.ToString('0.00')) sub" } else { "" }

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
$prevCost = if ($sessions.ContainsKey($sessId)) { [double]$sessions[$sessId] } else { 0.0 }
$sessions[$sessId] = [math]::Max($prevCost, $sessCostVal)
$todayCostVal = ($sessions.Values | Measure-Object -Sum).Sum
try {
    @{ date = $todayStr; sessions = $sessions } | ConvertTo-Json -Depth 5 | Set-Content $ledgerPath -Encoding UTF8
} catch {}
$todayCostTxt = "\`$$($todayCostVal.ToString('0.00')) today"

# 5. 配额窗口与账号信息 (quota.* / plan_tier / email)
$quotaTxt = ""
if ($data -and $data.quota) {
    $qParts = @()
    foreach ($qp in $data.quota.PSObject.Properties) {
        $qv = $qp.Value
        if ($qv.disabled -eq $true) { continue }
        if ($null -ne $qv.remaining_fraction) {
            $pct = [math]::Round([double]$qv.remaining_fraction * 100)
            $filled = [math]::Max(0, [math]::Min(6, [math]::Round($pct / 16.6)))
            $bar = ("━" * $filled) + ("─" * (6 - $filled))
            $rStr = ""
            if ($qv.reset_time) {
                try {
                    $dt = [DateTime]::Parse([string]$qv.reset_time).ToLocalTime()
                    $rStr = " · " + $dt.ToString("MM-dd HH:mm")
                } catch {}
            }
            $qParts += "$bar $pct%$rStr"
        }
    }
    if ($qParts.Count -gt 0) { $quotaTxt = $qParts[0] }
}

$accountTxt = ""
if ($data -and $data.plan_tier) { $accountTxt = [string]$data.plan_tier }
elseif ($data -and $data.email) { $accountTxt = [string]$data.email }

# 6. 运行状态、子代理、后台任务、产物与排队
$agentState = if ($data -and $data.agent_state) { [string]$data.agent_state } else { "idle" }
$stateTxt = if ($data -and $data.tool_confirmation_pending -eq $true) {
    "CONFIRM!"
} else {
    switch ($agentState.ToLower()) {
        "idle"           { "READY" }
        "working"        { "WORKING" }
        "tool_use"       { "TOOL" }
        "reviewing"      { "REVIEW" }
        "authenticating" { "AUTH" }
        "initializing"   { "INIT" }
        "error"          { "ERROR" }
        default          { $agentState.ToUpper() }
    }
}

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
try {
    if (Test-Path $statePath) { $st = Get-Content $statePath -Raw | ConvertFrom-Json }
} catch {}

$lastDur  = if ($st -and $st.session_id -eq $sessId -and $null -ne $st.last_dur)  { [double]$st.last_dur }  else { $null }
$lastTps  = if ($st -and $st.session_id -eq $sessId -and $null -ne $st.last_tps)  { [double]$st.last_tps }  else { $null }
$startTs  = if ($st -and $st.session_id -eq $sessId -and $null -ne $st.start_ts)  { [double]$st.start_ts }  else { $null }
$startOut = if ($st -and $st.session_id -eq $sessId -and $null -ne $st.start_out) { [double]$st.start_out } else { $totOut }

if ($agentState -ne "idle") {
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

try {
    @{
        session_id = $sessId
        start_ts   = $startTs
        start_out  = $startOut
        last_dur   = $lastDur
        last_tps   = $lastTps
    } | ConvertTo-Json | Set-Content $statePath -Encoding UTF8
} catch {}

$durText = if ($null -ne $lastDur) { "$([math]::Round($lastDur, 1))s" } else { "--s" }
$tpsText = if ($null -ne $lastTps -and $lastTps -gt 0) { "$([math]::Round($lastTps)) tok/s" } else { "-- tok/s" }

# 8. 工作区、VCS、执行模式、沙盒、Vim、标题与版本
$workDir  = if ($data -and $data.workspace -and $data.workspace.current_dir) { [string]$data.workspace.current_dir } elseif ($data -and $data.cwd) { [string]$data.cwd } else { (Get-Location).Path }
$dirName  = Split-Path -Leaf $workDir
$projName = if ($data -and $data.workspace -and $data.workspace.project_dir) { Split-Path -Leaf ([string]$data.workspace.project_dir) } else { "" }

$vcsText = ""
$vcsType = if ($data -and $data.vcs -and $data.vcs.type) { [string]$data.vcs.type } else { "" }
if ($vcsType -eq "git" -or [string]::IsNullOrEmpty($vcsType)) {
    $branchRaw = git -C $workDir rev-parse --abbrev-ref HEAD 2>$null
    if ($LASTEXITCODE -eq 0 -and $branchRaw) {
        $prefix = if ($vcsType) { "\${vcsType}:" } else { "" }
        $vcsText = "$prefix$branchRaw"
    }
} elseif ($vcsType) {
    $vcsText = $vcsType
}

$cycleMode  = if ($data -and $data.cycle_mode) { [string]$data.cycle_mode } else { "" }
$sandboxTxt = if ($data -and $data.sandbox -and $data.sandbox.enabled -eq $true) { "sandbox" } else { "" }
$vimTxt     = if ($data -and $data.vim -and $data.vim.mode) { [string]$data.vim.mode } else { "" }

$titleTxt = ""
if ($data -and $data.conversation_title) {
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
if ($titleExprs.Count -gt 0) {
    try {
        $winTitle = $titleExprs -join " · "
        [System.IO.File]::WriteAllText("\\\\.\\CONOUT$", "$([char]27)]0;$winTitle$([char]7)", [System.Text.Encoding]::UTF8)
    } catch {}
}`
})()}

# 组装输出行
$parts1 = @()
${l1Code}
if ($parts1.Count -gt 0) { Write-Output (Fit-AnsiLine ($parts1 -join "") $termWidth) }

$parts2 = @()
${l2Code}
if ($parts2.Count -gt 0) { Write-Output (Fit-AnsiLine ($parts2 -join "") $termWidth) }
`
}
