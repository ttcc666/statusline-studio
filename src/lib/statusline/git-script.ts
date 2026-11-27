export const shellGit = String.raw`
function Git-Read([string]$arguments) {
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
        if (-not $process.WaitForExit(1500)) { $process.Kill(); throw 'Git query timed out' }
        $text = $output.GetAwaiter().GetResult()
        $errorText = $errorOutput.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0) {
            if ($arguments -eq 'status --porcelain=v1 --branch --untracked-files=all' -and $errorText -match 'not a git repository') { return $null }
            throw "Git query failed: $errorText"
        }
        return $text
    } finally { $process.Dispose() }
}
function Git-Snapshot {
    if (-not $workDir -or $workDir -eq '[redacted]') { return @{ branch = ''; diff = '' } }
    $hash = [Security.Cryptography.SHA256]::Create()
    try { $key = ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($workDir)))).Replace('-', '') } finally { $hash.Dispose() }
    $mutex = New-Object Threading.Mutex($false, "Local\StatuslineStudioGit$key")
    $locked = $false
    try {
        $locked = $mutex.WaitOne(2000)
        if (-not $locked) { throw 'Git cache is busy' }
        $path = Join-Path $baseDir "git-cache-$key.json"
        if (-not $Diagnostic -and (Test-Path -LiteralPath $path)) {
            $cached = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - $cached.time -lt 3) { return $cached }
        }
        $status = Git-Read 'status --porcelain=v1 --branch --untracked-files=all'
        $branch = ''; $diff = ''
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
        $result = @{ time = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); branch = $branch; diff = $diff }
        if (-not $Diagnostic) { $result | ConvertTo-Json | Set-Content -LiteralPath $path -Encoding UTF8 }
        return $result
    } finally {
        if ($locked) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
}
$gitSnapshot = Git-Snapshot
$gitBranch = $gitSnapshot.branch
$gitDiff = $gitSnapshot.diff
`

export const pythonGitProbe = String.raw`
def _probe_git_sync(cwd: str) -> dict:
    if not cwd or cwd == "[redacted]":
        return {"branch": "", "diff": ""}
    def run(args, allow_outside=False):
        result = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True,
                                encoding="utf-8", errors="replace", timeout=1.5, creationflags=NO_WINDOW, env={**os.environ, "GIT_OPTIONAL_LOCKS": "0"})
        if result.returncode:
            if allow_outside and "not a git repository" in result.stderr:
                return None
            raise RuntimeError(f"Git query failed: {result.stderr.strip()}")
        return result.stdout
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
    return {"branch": branch, "diff": diff}
`
