import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultDraft, generateOutput } from './model'
import { withShellRuntime } from './runtime-script'
import { shellTurnState } from './turn-state-script'
import { shellGit, pythonGitProbe } from './git-script'

describe
  .runIf(process.platform === 'win32')
  .each(['powershell.exe', 'pwsh.exe'])('runtime %s', runtime => {
  it('isolates_sessions_and_serializes_same_session_state_without_raw_ids', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'studio-runtime-'))
    const file = join(dir, 'render.ps1')
    const key = (id: string) =>
      createHash('sha256').update(id).digest('hex').toUpperCase()
    writeFileSync(
      file,
      '\ufeff' +
        withShellRuntime(
          `$ErrorActionPreference = 'Stop'
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
$baseDir = $PSScriptRoot
$agentState = $data.agent_state
$totOut = [double]$data.tokens
${shellTurnState}
[Console]::WriteLine("$durText|$tpsText")`,
          'test'
        )
    )
    const run = (id: string | null, state = 'working') =>
      new Promise<string>((resolve, reject) => {
        const child = spawn(runtime, ['-NoProfile', '-File', file], {
          windowsHide: true,
          timeout: 10000,
        })
        let output = ''
        let error = ''
        child.stdout.on('data', data => (output += data))
        child.stderr.on('data', data => (error += data))
        child.on('error', reject)
        child.on('close', code =>
          code === 0 ? resolve(output.trim()) : reject(new Error(error))
        )
        child.stdin.end(
          JSON.stringify({ session_id: id, agent_state: state, tokens: 8 })
        )
      })
    try {
      await run('session/A')
      const pathA = join(dir, `turn-state-${key('session/A')}.json`)
      const startA = JSON.parse(readFileSync(pathA, 'utf8')).start_ts
      const results = await Promise.allSettled([
        run('session/A'),
        run('session/A'),
        run('session/B'),
      ])
      for (const result of results)
        expect(result.status, JSON.stringify(result)).toBe('fulfilled')
      expect(JSON.parse(readFileSync(pathA, 'utf8')).start_ts).toBe(startA)
      const pathB = join(dir, `turn-state-${key('session/B')}.json`)
      const beforeB = readFileSync(pathB, 'utf8')
      await run('session/A', 'idle')
      expect(JSON.parse(readFileSync(pathA, 'utf8')).start_ts).toBeNull()
      expect(readFileSync(pathB, 'utf8')).toBe(beforeB)
      const files = readdirSync(dir)
      expect(await run(null)).toBe('--s|-- tok/s')
      expect(readdirSync(dir)).toEqual(files)
      expect(readFileSync(pathA, 'utf8')).not.toContain('session/A')
      expect(files.some(name => name.endsWith('.tmp'))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30000)

  it('queries_only_the_branch_and_marks_a_slow_full_probe_unavailable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'studio-git-budget-'))
    const shim = join(dir, 'git.cjs')
    const calls = join(dir, 'calls.jsonl')
    writeFileSync(
      shim,
      `const fs=require('node:fs');const a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify(a)+'\\n');if(process.env.SLOW_GIT)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,800);console.log(a[0]==='symbolic-ref'?'fixture':a[0]==='status'?'## fixture\\n M file':'1\\t0\\tfile');`
    )
    const run = (diff: boolean, slow: boolean) => {
      const git = shellGit(diff)
        .replace(
          "$info.FileName = 'git.exe'",
          `$info.FileName = '${process.execPath.replaceAll("'", "''")}'`
        )
        .replace(
          '$info.Arguments = $arguments',
          `$info.Arguments = '"${shim}" ' + $arguments`
        )
      const file = join(dir, 'render.ps1')
      writeFileSync(
        file,
        '\ufeff' +
          withShellRuntime(
            `$ErrorActionPreference = 'Stop'
$baseDir = $PSScriptRoot
$workDir = $PSScriptRoot
$Diagnostic = $true
${git}
[Console]::WriteLine("$gitBranch|$gitDiff")`,
            'git-test'
          )
      )
      return spawnSync(runtime, ['-NoProfile', '-File', file], {
        windowsHide: true,
        encoding: 'utf8',
        env: { ...process.env, SLOW_GIT: slow ? '1' : '' },
        timeout: 10000,
      })
    }
    try {
      const branch = run(false, false)
      expect(branch.status, branch.stderr).toBe(0)
      expect(branch.stdout.trim()).toBe('fixture|')
      expect(
        readFileSync(calls, 'utf8')
          .trim()
          .split('\n')
          .map(line => JSON.parse(line))
      ).toEqual([['symbolic-ref', '--quiet', '--short', 'HEAD']])
      const slow = run(true, true)
      expect(slow.status, slow.stderr).toBe(0)
      expect(slow.stdout.trim()).toBe('Git unavailable|Git unavailable')
      expect(slow.stderr).toContain('timeout or busy')
      expect(readdirSync(dir).some(name => name.startsWith('git-cache-'))).toBe(
        false
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30000)

  it('serializes_git_cache_reads_with_replacement', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'studio-git-cache-'))
    const file = join(dir, 'render.ps1')
    const readerFile = join(dir, 'reader.ps1')
    const key = createHash('sha256')
      .update(`${dir}|${dir}|branch`)
      .digest('hex')
      .toUpperCase()
    const cache = join(dir, `git-cache-${key}.json`)
    const original = JSON.stringify({ time: 0, branch: 'old', diff: '' })
    const script = withShellRuntime(
      `$ErrorActionPreference = 'Stop'
$baseDir = $PSScriptRoot
$workDir = $PSScriptRoot
$Diagnostic = $false
${shellGit(false)}
[Console]::WriteLine("$gitBranch|$gitDiff")`,
      'git-test'
    )
    writeFileSync(file, '\ufeff' + script)
    // Pause a real shared reader to make the Windows replacement race deterministic.
    writeFileSync(
      readerFile,
      '\ufeff' +
        script.replace(
          '$cached = [IO.File]::ReadAllText($path) | ConvertFrom-Json',
          `$stream = [IO.File]::OpenRead($path)
        try {
            [Console]::WriteLine('cache-open')
            [Console]::Out.Flush()
            [void][Console]::In.ReadLine()
            $reader = New-Object IO.StreamReader($stream)
            $cached = $reader.ReadToEnd() | ConvertFrom-Json
        } finally { $stream.Dispose() }`
        )
    )
    const initialized = spawnSync(
      'git',
      ['init', '--quiet', '--initial-branch=fixture', dir],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 }
    )
    expect(initialized.status, initialized.stderr).toBe(0)
    writeFileSync(cache, original)
    const reader = spawn(runtime, ['-NoProfile', '-File', readerFile], {
      windowsHide: true,
      timeout: 15000,
    })
    const closed = new Promise<number | null>(resolve =>
      reader.on('close', resolve)
    )
    let readerError = ''
    reader.stderr.on('data', data => (readerError += data))
    const run = () =>
      spawnSync(runtime, ['-NoProfile', '-File', file], {
        windowsHide: true,
        encoding: 'utf8',
        timeout: 10000,
      })
    try {
      await new Promise<void>((resolve, reject) => {
        reader.stdout.once('data', () => resolve())
        reader.once('error', reject)
        reader.once('exit', code =>
          reject(new Error(`Cache reader exited: ${code}: ${readerError}`))
        )
      })
      const contended = run()
      expect(contended.status, contended.stderr).toBe(0)
      expect(contended.stdout.trim()).toBe('Git unavailable|Git unavailable')
      expect(contended.stderr).toContain('timeout or busy')
      expect(readFileSync(cache, 'utf8')).toBe(original)
      reader.stdin.end('\n')
      expect(await closed, readerError).toBe(0)
      const recovered = run()
      expect(recovered.status, recovered.stderr).toBe(0)
      expect(recovered.stdout.trim()).toBe('fixture|')
      expect(JSON.parse(readFileSync(cache, 'utf8')).branch).toBe('fixture')
    } finally {
      if (!reader.stdin.writableEnded) reader.stdin.end('\n')
      await closed
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30000)

  it('writes_private_free_trace_only_when_enabled_and_reports_the_failed_phase', () => {
    const dir = mkdtempSync(join(tmpdir(), 'studio-trace-'))
    const file = join(dir, 'trace.ps1')
    const script = withShellRuntime(
      `$ErrorActionPreference = 'Stop'
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
Runtime-Stage 'fixture'
if ($data.fail) { throw 'expected failure' }
[Console]::WriteLine('rendered')`,
      'test'
    )
    writeFileSync(file, '\ufeff' + script)
    try {
      const run = (trace: boolean, fail: boolean) =>
        spawnSync(runtime, ['-NoProfile', '-File', file], {
          windowsHide: true,
          encoding: 'utf8',
          input: JSON.stringify({ fail, secret: 'private-fixture-token' }),
          env: { ...process.env, STATUSLINE_STUDIO_TRACE: trace ? '1' : '' },
          timeout: 10000,
        })
      expect(run(false, false).status).toBe(0)
      expect(readdirSync(dir)).toEqual(['trace.ps1'])
      const failure = run(true, true)
      expect(failure.status).toBe(1)
      expect(failure.stderr).toContain('phase=fixture')
      expect(failure.stdout).toBe('')
      const traceFile = readdirSync(dir).find(name =>
        name.startsWith('.statusline-runtime-')
      )
      if (!traceFile) throw new Error('Missing runtime trace')
      const trace = readFileSync(join(dir, traceFile), 'utf8')
      expect(JSON.parse(trace)).toMatchObject({
        outcome: 'failed',
        phase: 'finished',
        error: 'RuntimeException',
      })
      expect(trace).not.toContain('private-fixture-token')
      expect(trace).not.toContain('expected failure')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30000)
})

describe('generated runtime dependencies', () => {
  it.runIf(process.platform === 'win32')(
    'shares_one_python_git_deadline_across_commands',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'studio-python-budget-'))
      const runner = `import json,os,subprocess,time,types
NO_WINDOW=0
${pythonGitProbe(true)}
ticks=iter([0,.1,.9,1.3])
time.monotonic=lambda:next(ticks)
calls=[]
def run(args,**kwargs):
    calls.append(kwargs['timeout'])
    return types.SimpleNamespace(returncode=0,stdout='## main\\n M file' if args[1]=='status' else '1\\t0\\tfile',stderr='')
subprocess.run=run
try:
    _probe_git_sync('fixture')
except TimeoutError as error:
    print(json.dumps({'calls':calls,'error':str(error)}))
`
      try {
        const result = spawnSync('python.exe', ['-c', runner], {
          windowsHide: true,
          encoding: 'utf8',
          timeout: 10000,
        })
        expect(result.status, result.stderr).toBe(0)
        const data = JSON.parse(result.stdout)
        expect(data.calls).toHaveLength(2)
        expect(data.calls[0]).toBeCloseTo(1.1)
        expect(data.calls[1]).toBeCloseTo(0.3)
        expect(data.error).toBe('Git query budget exhausted')
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  )

  it.each(['agy', 'claude', 'codex'] as const)(
    'omits_unused_git_for_%s',
    cli => {
      const draft = defaultDraft(cli)
      draft.mode = 'mcp'
      draft.oscTitleSync = false
      draft.claudeTitleMode = 'unmanaged'
      draft.modules = draft.modules.map(m => ({
        ...m,
        row: m.id === 'todayCost' ? 1 : 0,
      }))
      const output = generateOutput(cli, draft)
      expect(output.request.script).not.toContain('symbolic-ref')
      expect(output.request.script).not.toContain('status --porcelain')
      if (cli === 'agy')
        expect(output.request.script).not.toContain('turn-state-')
    }
  )

  it.runIf(process.platform === 'win32')(
    'keeps_codex_workspace_failures_isolated_and_marks_stale_cache',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'studio-worker-'))
      const draft = defaultDraft('codex')
      draft.mode = 'mcp'
      draft.asyncGit = true
      draft.modules = draft.modules.map(m => ({
        ...m,
        row: m.id === 'gitBranch' ? 1 : 0,
      }))
      const script = generateOutput('codex', draft).request.script
      if (!script) throw new Error('Missing generated Python script')
      writeFileSync(join(dir, 'generated.py'), script)
      const runner = `import runpy,sys,json,time
sys.argv=['generated.py','--diagnostic']
m=runpy.run_path('generated.py')
refresh=m['_refresh_git_cache']; g=refresh.__globals__
g['_git_cache'].update({'bad':{},'good':{}})
def probe(cwd):
    if cwd=='bad': raise OSError('PRIVATE PATH')
    return {'branch':'main','diff':''}
g['_probe_git_sync']=probe
refresh()
sys.argv=['generated.py']
print(json.dumps([m['get_git_info']('bad'),m['get_git_info']('good'),m['get_git_info']('new')]))
g['_git_cache']['good']['ts']=time.monotonic()-7
print(json.dumps(m['get_git_info']('good')))
`
      try {
        const run = spawnSync('python.exe', ['-c', runner], {
          cwd: dir,
          encoding: 'utf8',
          windowsHide: true,
          timeout: 10000,
        })
        expect(run.status, run.stderr).toBe(0)
        const lines = run.stdout
          .trim()
          .split(/\r?\n/)
          .map(line => JSON.parse(line))
        expect(lines[0]).toMatchObject([
          { branch: 'Git unavailable' },
          { branch: 'main' },
          { branch: 'Git pending' },
        ])
        expect(lines[1]).toEqual({ branch: 'Git stale', diff: 'Git stale' })
        expect(run.stderr).toContain('OSError')
        expect(run.stderr).not.toContain('PRIVATE PATH')
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  )
})
