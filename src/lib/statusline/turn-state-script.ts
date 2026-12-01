export const shellTurnState = String.raw`
$durText = '--s'; $tpsText = '-- tok/s'
$turnSession = if ($data.session_id) { [string]$data.session_id } else { [string]$data.conversation_id }
if (-not $Diagnostic -and $turnSession) {
    Runtime-Stage 'turn-state'
    $hash = [Security.Cryptography.SHA256]::Create()
    try { $key = ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($turnSession)))).Replace('-', '') } finally { $hash.Dispose() }
    $statePath = Join-Path $baseDir "turn-state-$key.json"
    $turnLock = [IO.File]::Open("$statePath.lock", [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::ReadWrite)
    $turnLocked = $false
    try {
        $turnWait = [Diagnostics.Stopwatch]::StartNew()
        $turnBudget = Runtime-Remaining 250
        while (-not $turnLocked) {
            try { $turnLock.Lock(0, 1); $turnLocked = $true }
            catch [IO.IOException] {
                if (($_.Exception.GetBaseException().HResult -band 0xFFFF) -ne 33) { throw }
                if ($turnWait.ElapsedMilliseconds -ge $turnBudget) { throw [TimeoutException]::new('Turn state is busy') }
                [Threading.Thread]::Sleep(10)
            }
        }
        $st = $null
        if (Test-Path -LiteralPath $statePath) { $st = [IO.File]::ReadAllText($statePath) | ConvertFrom-Json }
        else {
            $legacyPath = Join-Path $baseDir 'turn_state.json'
            if (Test-Path -LiteralPath $legacyPath) {
                $legacy = [IO.File]::ReadAllText($legacyPath) | ConvertFrom-Json
                if ($legacy.session_id -ceq $turnSession) { $st = $legacy }
            }
        }
        $nowUnix = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() / 1000.0
        $lastDur = if ($null -ne $st.last_dur) { [double]$st.last_dur } else { $null }
        $lastTps = if ($null -ne $st.last_tps) { [double]$st.last_tps } else { $null }
        $startTs = if ($null -ne $st.start_ts) { [double]$st.start_ts } else { $null }
        $startOut = if ($null -ne $st.start_out) { [double]$st.start_out } else { $totOut }
        if ($agentState -and $agentState -ne 'idle') {
            if ($null -eq $startTs) { $startTs = $nowUnix; $startOut = $totOut }
            $lastDur = [math]::Max(0.1, $nowUnix - $startTs)
            if ($totOut -gt $startOut) { $lastTps = ($totOut - $startOut) / $lastDur }
        } elseif ($null -ne $startTs) {
            $lastDur = [math]::Max(0.1, $nowUnix - $startTs)
            if ($totOut -gt $startOut) { $lastTps = ($totOut - $startOut) / $lastDur }
            $startTs = $null
        }
        $next = @{ start_ts = $startTs; start_out = $startOut; last_dur = $lastDur; last_tps = $lastTps }
        Write-StatusFile $statePath ($next | ConvertTo-Json -Compress)
        $durText = if ($null -ne $lastDur) { "$([math]::Round($lastDur, 1))s" } else { '--s' }
        $tpsText = if ($null -ne $lastTps -and $lastTps -gt 0) { "$([math]::Round($lastTps)) tok/s" } else { '-- tok/s' }
    } catch [TimeoutException] {
        $durText = 'time busy'; $tpsText = 'speed busy'
        [Console]::Error.WriteLine('Statusline turn-state unavailable: busy or budget exhausted')
    } finally {
        try { if ($turnLocked) { $turnLock.Unlock(0, 1) } } finally { $turnLock.Dispose() }
    }
}
`
