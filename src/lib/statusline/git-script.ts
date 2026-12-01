export function shellGit(includeDiff: boolean) {
  return String.raw`
Runtime-Stage 'git'
$gitWatch = [Diagnostics.Stopwatch]::StartNew()
function Git-Read([string]$arguments, [bool]$allowOutside = $false) {
    $remaining = Runtime-Remaining ([math]::Max(0, 1200 - $gitWatch.ElapsedMilliseconds))
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = 'git.exe'
    $info.Arguments = $arguments
    $info.WorkingDirectory = $workDir
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.EnvironmentVariables['GIT_OPTIONAL_LOCKS'] = '0'
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $info
    try {
        [void]$process.Start()
        $output = $process.StandardOutput.ReadToEndAsync()
        $errorOutput = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit($remaining)) { $process.Kill(); throw [TimeoutException]::new('Git query timed out') }
        $remaining = Runtime-Remaining ([math]::Max(0, 1200 - $gitWatch.ElapsedMilliseconds))
        if (-not [Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]@($output, $errorOutput), $remaining)) { throw [TimeoutException]::new('Git output timed out') }
        $text = $output.GetAwaiter().GetResult()
        $errorText = $errorOutput.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0) {
            if ($allowOutside -and $errorText -match 'not a git repository') { return $null }
            if ($arguments -eq 'symbolic-ref --quiet --short HEAD' -and $process.ExitCode -eq 1) { return '' }
            throw "Git query failed (exit $($process.ExitCode))"
        }
        return $text
    } finally { $process.Dispose() }
}
function Read-GitCache([string]$path) {
    if (-not $Diagnostic -and (Test-Path -LiteralPath $path)) {
        $cached = [IO.File]::ReadAllText($path) | ConvertFrom-Json
        if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - $cached.time -lt 3) { return $cached }
    }
}
function Git-Snapshot {
    if (-not $workDir -or $workDir -eq '[redacted]') { return @{ branch = ''; diff = '' } }
    $hash = [Security.Cryptography.SHA256]::Create()
    try { $key = ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes("$baseDir|$workDir|${includeDiff ? 'diff' : 'branch'}")))).Replace('-', '') } finally { $hash.Dispose() }
    $path = Join-Path $baseDir "git-cache-$key.json"
    $mutex = New-Object Threading.Mutex($false, "Local\StatuslineStudioGit$key")
    $locked = $false
    try {
        try { $locked = $mutex.WaitOne((Runtime-Remaining 150)) }
        catch [Threading.AbandonedMutexException] { $locked = $true }
        if (-not $locked) { throw [TimeoutException]::new('Git cache is busy') }
        # Windows cache readers must hold the writer's mutex so they cannot block atomic replacement.
        $cached = Read-GitCache $path
        if ($cached) { return $cached }
        $branch = ''; $diff = ''
        ${
          includeDiff
            ? String.raw`
        $status = Git-Read 'status --porcelain=v1 --branch --untracked-files=all' $true
        if ($null -ne $status) {
            $lines = @($status -split '\r?\n' | Where-Object { $_ })
            $branch = ($lines[0] -replace '^## (No commits yet on |Initial commit on )?', '') -replace '\.\.\..*$', ''
            $changes = @($lines | Select-Object -Skip 1)
            $untracked = @($changes | Where-Object { $_.StartsWith('?? ') }).Count
            $binary = New-Object 'Collections.Generic.HashSet[string]'; $added = 0; $removed = 0
            $stats = @((Git-Read 'diff --numstat --no-ext-diff --no-renames'), (Git-Read 'diff --cached --numstat --no-ext-diff --no-renames'))
            foreach ($line in (($stats -join [Environment]::NewLine) -split '\r?\n')) {
                if (-not $line) { continue }
                $columns = $line -split [char]9
                if ($columns[0] -eq '-') { [void]$binary.Add($columns[2]) } else { $added += [int]$columns[0]; $removed += [int]$columns[1] }
            }
            if ($changes.Count -gt 0) {
                $diff = "+$added/-$removed *"
                if ($untracked -gt 0) { $diff += " ?$untracked" }
                if ($binary.Count -gt 0) { $diff += " bin:$($binary.Count)" }
            }
        }
        `
            : String.raw`
        $name = Git-Read 'symbolic-ref --quiet --short HEAD' $true
        if ($null -ne $name) {
            $branch = $name.Trim()
            if (-not $branch) { $branch = (Git-Read 'rev-parse --short HEAD').Trim() }
        }
        `
        }
        $result = @{ time = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); branch = $branch; diff = $diff }
        if (-not $Diagnostic) { Write-StatusFile $path ($result | ConvertTo-Json -Compress) }
        return $result
    } finally {
        if ($locked) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
}
try { $gitSnapshot = Git-Snapshot }
catch [TimeoutException] {
    [Console]::Error.WriteLine('Statusline Git unavailable: timeout or busy')
    $gitSnapshot = @{ branch = 'Git unavailable'; diff = 'Git unavailable' }
}
$gitBranch = $gitSnapshot.branch
$gitDiff = $gitSnapshot.diff
`
}

export function pythonGitProbe(includeDiff: boolean) {
  return String.raw`
def _probe_git_sync(cwd: str) -> dict:
    if not cwd or cwd == "[redacted]":
        return {"branch": "", "diff": ""}
    deadline = time.monotonic() + 1.2
    def run(args, allow_outside=False):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Git query budget exhausted")
        result = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True,
                                encoding="utf-8", errors="replace", timeout=remaining, creationflags=NO_WINDOW, env={**os.environ, "GIT_OPTIONAL_LOCKS": "0"})
        if result.returncode:
            if allow_outside and "not a git repository" in result.stderr:
                return None
            if args == ["symbolic-ref", "--quiet", "--short", "HEAD"] and result.returncode == 1:
                return ""
            raise subprocess.CalledProcessError(result.returncode, "git")
        return result.stdout
    ${
      includeDiff
        ? String.raw`
    status = run(["status", "--porcelain=v1", "--branch", "--untracked-files=all"], True)
    if status is None:
        return {"branch": "", "diff": ""}
    lines = status.splitlines()
    branch = lines[0].removeprefix("## ").removeprefix("No commits yet on ").removeprefix("Initial commit on ").split("...")[0]
    added = removed = 0
    binary = set()
    for cached in [[], ["--cached"]]:
        for line in run(["diff", *cached, "--numstat", "--no-ext-diff", "--no-renames"]).splitlines():
            ins, dels, filename = line.split("\t", 2)
            if ins == "-":
                binary.add(filename)
            else:
                added += int(ins)
                removed += int(dels)
    untracked = sum(line.startswith("?? ") for line in lines[1:])
    diff = f"+{added}/-{removed} *" if len(lines) > 1 else ""
    if untracked:
        diff += f" ?{untracked}"
    if binary:
        diff += f" bin:{len(binary)}"
    return {"branch": branch, "diff": diff}`
        : String.raw`
    branch = run(["symbolic-ref", "--quiet", "--short", "HEAD"], True)
    if branch is None:
        return {"branch": "", "diff": ""}
    return {"branch": branch.strip() or run(["rev-parse", "--short", "HEAD"]).strip(), "diff": ""}`
    }
`
}
