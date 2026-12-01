// Shared by both shell renderers and agy's native title command.
export function withShellRuntime(script: string, component: string) {
  const firstLine = script.indexOf('\n')
  const parameters = script.startsWith('param(')
    ? script.slice(0, firstLine + 1)
    : ''
  const body = parameters ? script.slice(firstLine + 1) : script
  return (
    parameters +
    String.raw`
$runtimeClock = [Diagnostics.Stopwatch]::StartNew()
$runtimePhase = 'input'
$runtimeOutcome = 'running'
$runtimeError = ''
$runtimeTimings = [ordered]@{}
$runtimeTrace = $env:STATUSLINE_STUDIO_TRACE -eq '1' -and -not $Diagnostic
function Write-StatusFile([string]$path, [string]$content) {
    $temporary = "$path.$([Guid]::NewGuid().ToString('N')).tmp"
    try {
        [IO.File]::WriteAllText($temporary, $content, (New-Object Text.UTF8Encoding($false)))
        if ([IO.File]::Exists($path)) { [IO.File]::Replace($temporary, $path, [NullString]::Value) }
        else { [IO.File]::Move($temporary, $path) }
    } finally { if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) } }
}

function Runtime-Stage([string]$phase) {
    $script:runtimeTimings[$script:runtimePhase] = $runtimeClock.ElapsedMilliseconds
    $script:runtimePhase = $phase
    if ($runtimeTrace) {
        $record = @{ component = '${component}'; phase = $phase; outcome = $runtimeOutcome; error = $runtimeError; elapsed_ms = $runtimeClock.ElapsedMilliseconds; checkpoints_ms = $runtimeTimings }
        $tracePath = Join-Path $PSScriptRoot ".statusline-runtime-${component}-$($PID % 32).json"
        $traceHash = [Security.Cryptography.SHA256]::Create()
        try { $traceKey = ([BitConverter]::ToString($traceHash.ComputeHash([Text.Encoding]::UTF8.GetBytes($tracePath)))).Replace('-', '') } finally { $traceHash.Dispose() }
        $traceMutex = New-Object Threading.Mutex($false, "Local\StatuslineTrace$traceKey")
        $traceLocked = $false
        try {
            try { $traceLocked = $traceMutex.WaitOne(0) }
            catch [Threading.AbandonedMutexException] { $traceLocked = $true }
            $json = $record | ConvertTo-Json -Compress
            if ($traceLocked) { Write-StatusFile $tracePath $json }
            else { [Console]::Error.WriteLine($json) }
        } finally {
            if ($traceLocked) { $traceMutex.ReleaseMutex() }
            $traceMutex.Dispose()
        }
    }
}
function Runtime-Remaining([int]$limit) {
    $remaining = [math]::Min($limit, 3000 - $runtimeClock.ElapsedMilliseconds)
    if ($remaining -le 0) { throw [TimeoutException]::new("Statusline budget exhausted during $runtimePhase") }
    return [int]$remaining
}
try {
    Runtime-Stage 'input'
` +
    body +
    String.raw`
    $runtimeOutcome = 'completed'
} catch {
    $runtimeOutcome = 'failed'
    $runtimeError = $_.Exception.GetBaseException().GetType().Name
    [Console]::Error.WriteLine("Statusline phase=$runtimePhase elapsed_ms=$($runtimeClock.ElapsedMilliseconds) error=$runtimeError")
    throw
} finally { Runtime-Stage 'finished' }
`
  )
}

export const pythonRuntime = String.raw`
def _runtime_stage(phase, started, checkpoints):
    if os.environ.get("STATUSLINE_STUDIO_TRACE") == "1" and "--diagnostic" not in sys.argv:
        checkpoints[phase] = round((time.monotonic() - started) * 1000)
        record = {"component": "codex", "phase": phase, "outcome": "completed" if phase == "finished" else "running", "checkpoints_ms": checkpoints}
        path = Path(__file__).with_name(f".statusline-runtime-codex-{os.getpid() % 32}.json")
        _write_cost_file(path, json.dumps(record).encode("utf-8"))
`
