// The cumulative totals remain compatible with existing ledgers. Only baseline
// is new: today's observed cost is max(0, cumulative total - baseline).
export const shellDailyCost = String.raw`
$todayCostTxt = ''
if (-not $Diagnostic) {
    Runtime-Stage 'daily-cost'
    $ledgerPath = Join-Path $baseDir 'daily_cost.json'
    $lock = [IO.File]::Open("$ledgerPath.lock", [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::ReadWrite)
    $ledgerLocked = $false
    try {
        $lockWait = [Diagnostics.Stopwatch]::StartNew()
        while ($true) {
            try { $lock.Lock(0, 1); $ledgerLocked = $true; break }
            catch [IO.IOException] {
                # Retry only ERROR_LOCK_VIOLATION, preserving other I/O failures.
                if (($_.Exception.GetBaseException().HResult -band 0xFFFF) -ne 33) { throw }
                if ($lockWait.ElapsedMilliseconds -ge 2000 -or $runtimeClock.ElapsedMilliseconds -ge 3000) { throw [TimeoutException]::new('Daily cost ledger is busy') }
                [Threading.Thread]::Sleep(10)
            }
        }
        function Write-CostFile([string]$path, [byte[]]$content) {
            $temporary = "$path.$([Guid]::NewGuid().ToString('N')).tmp"
            try {
                [IO.File]::WriteAllBytes($temporary, $content)
                if ([IO.File]::Exists($path)) { [IO.File]::Replace($temporary, $path, [NullString]::Value) }
                else { [IO.File]::Move($temporary, $path) }
            } finally { if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) } }
        }
        $today = Get-Date -Format 'yyyy-MM-dd'
        $sessions = @{}; $baseline = @{}
        $changed = -not (Test-Path -LiteralPath $ledgerPath)
        if (Test-Path -LiteralPath $ledgerPath) {
            $original = [IO.File]::ReadAllBytes($ledgerPath)
            $ledger = [Text.Encoding]::UTF8.GetString($original).TrimStart([char]0xFEFF) | ConvertFrom-Json
            if ($ledger -isnot [pscustomobject] -or $ledger.sessions -isnot [pscustomobject]) { throw 'Invalid daily cost ledger' }
            [void][DateTime]::ParseExact($ledger.date, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
            $legacy = $null -eq $ledger.PSObject.Properties['baseline']
            $changed = $legacy -or $ledger.date -ne $today
            $savedBaseline = if ($legacy) { [pscustomobject]@{} } else { $ledger.baseline }
            foreach ($map in @($ledger.sessions, $savedBaseline)) {
                if ($map -isnot [pscustomobject]) { throw 'Invalid daily cost ledger amounts' }
                foreach ($entry in $map.PSObject.Properties) {
                    $value = $entry.Value
                    if ($value -isnot [ValueType] -or $value -is [bool] -or [double]::IsNaN($value) -or [double]::IsInfinity($value) -or $value -lt 0) { throw 'Invalid daily cost ledger amount' }
                }
            }
            foreach ($entry in $ledger.sessions.PSObject.Properties) { $sessions[$entry.Name] = [double]$entry.Value }
            foreach ($entry in $savedBaseline.PSObject.Properties) { $baseline[$entry.Name] = [double]$entry.Value }
            if ($ledger.date -ne $today) { $baseline = $sessions.Clone() }
            if ($legacy -and -not (Test-Path -LiteralPath "$ledgerPath.before-baseline.bak")) {
                Write-CostFile "$ledgerPath.before-baseline.bak" $original
            }
        }
        if ($null -ne $sessCostVal) {
            $changed = $changed -or -not $sessions.ContainsKey($sessId) -or $sessions[$sessId] -ne $sessCostVal
            $sessions[$sessId] = $sessCostVal
        }
        $total = 0.0
        foreach ($id in $sessions.Keys) { $total += [math]::Max([double]0, $sessions[$id] - [double]$baseline[$id]) }
        if ($changed) {
            $json = @{ date = $today; sessions = $sessions; baseline = $baseline } | ConvertTo-Json -Depth 5
            Write-CostFile $ledgerPath ([Text.Encoding]::UTF8.GetBytes($json))
        }
        $todayCostTxt = if ($sessions.Count -gt 0) { '$' + $total.ToString('0.00', [Globalization.CultureInfo]::InvariantCulture) + ' today' } else { '-- today' }
    } finally {
        try { if ($ledgerLocked) { $lock.Unlock(0, 1) } }
        finally { $lock.Dispose() }
    }
}
`

export const pythonDailyCost = String.raw`
import math
import errno
import tempfile
if os.name == "nt":
    import msvcrt
else:
    import fcntl


def _write_cost_file(path, content):
    output = tempfile.NamedTemporaryFile(dir=path.parent, suffix=".tmp", delete=False)
    temporary = Path(output.name)
    try:
        with output:
            output.write(content)
        os.replace(temporary, path)
    finally:
        if temporary.exists():
            temporary.unlink()


def _update_daily_cost(thread_id, sess_cost):
    thread_id = thread_id or "default"
    with Path(str(DAILY_COST_PATH) + ".lock").open("a+b") as lock:
        lock.seek(0)
        deadline = time.monotonic() + 0.5
        while True:
            try:
                if os.name == "nt":
                    msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError as error:
                if error.errno not in (errno.EACCES, errno.EAGAIN, errno.EDEADLK):
                    raise
                if time.monotonic() >= deadline:
                    raise TimeoutError("Daily cost ledger is busy") from error
                time.sleep(0.01)
        today = datetime.now().strftime("%Y-%m-%d")
        threads, baseline = {}, {}
        changed = not DAILY_COST_PATH.exists()
        if DAILY_COST_PATH.exists():
            original = DAILY_COST_PATH.read_bytes()
            ledger = json.loads(original.decode("utf-8-sig"))
            datetime.strptime(ledger["date"], "%Y-%m-%d")
            threads = ledger["threads"]
            baseline = ledger.get("baseline", {})
            changed = "baseline" not in ledger or ledger["date"] != today
            for amounts in (threads, baseline):
                if not isinstance(amounts, dict) or any(type(value) not in (int, float) or not math.isfinite(value) or value < 0 for value in amounts.values()):
                    raise ValueError("Invalid daily cost ledger amount")
            if ledger["date"] != today:
                baseline = threads.copy()
            backup = Path(str(DAILY_COST_PATH) + ".before-baseline.bak")
            if "baseline" not in ledger and not backup.exists():
                _write_cost_file(backup, original)
        if sess_cost is not None:
            changed = changed or thread_id not in threads or threads[thread_id] != sess_cost
            threads[thread_id or "default"] = sess_cost
        total = sum(max(0, value - baseline.get(key, 0)) for key, value in threads.items())
        if changed:
            _write_cost_file(DAILY_COST_PATH, json.dumps({"date": today, "threads": threads, "baseline": baseline}).encode("utf-8"))
        return total if threads else None
`
