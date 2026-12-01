/// <reference types="node" />
import { spawn, spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  statSync,
  utimesSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Cli } from '@/lib/tauri-bindings'
import { defaultDraft, generateOutput } from './model'

const runtimes: { name: string; cli: Cli; executable: string }[] = [
  { name: 'agy PS5', cli: 'agy', executable: 'powershell.exe' },
  { name: 'agy PS7', cli: 'agy', executable: 'pwsh.exe' },
  { name: 'Claude PS5', cli: 'claude', executable: 'powershell.exe' },
  { name: 'Claude PS7', cli: 'claude', executable: 'pwsh.exe' },
  { name: 'Codex Python', cli: 'codex', executable: 'python.exe' },
]
const date = (value: Date) =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
const previousDate = () => {
  const day = new Date()
  day.setDate(day.getDate() - 1)
  return date(day)
}

function fixture({ cli, executable }: (typeof runtimes)[number]) {
  const directory = mkdtempSync(join(tmpdir(), 'studio-daily-'))
  const draft = defaultDraft(cli)
  draft.mode = 'mcp'
  draft.agyTitleMode = 'unmanaged'
  draft.oscTitleSync = false
  draft.claudeTitleMode = 'unmanaged'
  draft.useColors = false
  draft.modules = draft.modules.map(item => ({
    ...item,
    row: item.id === 'todayCost' ? 1 : 0,
    showIcon: false,
  }))
  const file = join(directory, cli === 'codex' ? 'render.py' : 'render.ps1')
  writeFileSync(
    file,
    (cli === 'codex' ? '' : '\ufeff') +
      generateOutput(cli, draft).request.script
  )
  const key = cli === 'codex' ? 'threads' : 'sessions'
  const ledger = join(
    directory,
    cli === 'codex' ? 'daily_cost_cache.json' : 'daily_cost.json'
  )
  const args =
    cli === 'codex'
      ? [
          '-B',
          '-X',
          'utf8',
          '-c',
          'import runpy,json,sys; m=runpy.run_path(sys.argv[1],run_name="ledger_fixture"); print(m["render_statusline"](json.load(sys.stdin))["text"])',
          file,
        ]
      : [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          file,
        ]
  const input = (cost: number | null | undefined, id = 'fixture') =>
    JSON.stringify(
      cli === 'codex'
        ? { thread: { id, usage: { cost: { total_cost_usd: cost } } } }
        : {
            session_id: id,
            agent_state: 'idle',
            cost: { [cli === 'agy' ? 'total_usd' : 'total_cost_usd']: cost },
          }
    )
  const read = () =>
    JSON.parse(readFileSync(ledger, 'utf8').replace(/^\uFEFF/, ''))
  const run = (cost: number | null | undefined, id = 'fixture') => {
    const result = spawnSync(executable, args, {
      windowsHide: true,
      input: input(cost, id),
      encoding: 'utf8',
      timeout: 10000,
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toBe('')
    return result.stdout.trim()
  }
  return { directory, file, ledger, key, args, input, run, read, executable }
}

function holdLedger(
  f: ReturnType<typeof fixture>,
  mode: 'busy lock' | 'blocked replacement'
) {
  const holderFile = join(f.directory, 'hold.ps1')
  writeFileSync(
    holderFile,
    `param($path, $mode)
$ErrorActionPreference = 'Stop'
$access = if ($mode -eq 'busy lock') { [IO.FileAccess]::ReadWrite } else { [IO.FileAccess]::Read }
$file = [IO.File]::Open($path, [IO.FileMode]::OpenOrCreate, $access, [IO.FileShare]::ReadWrite)
try {
    if ($mode -eq 'busy lock') { $file.Lock(0, 1) }
    [Console]::Out.WriteLine('ready')
    [Console]::Out.Flush()
    [void][Console]::In.ReadLine()
} finally { $file.Dispose() }
`
  )
  const holder = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-File',
      holderFile,
      mode === 'busy lock' ? f.ledger + '.lock' : f.ledger,
      mode,
    ],
    { windowsHide: true, stdio: 'pipe', timeout: 15000 }
  )
  let error = ''
  holder.stderr.setEncoding('utf8').on('data', text => {
    error += text
  })
  const closed = new Promise<number | null>(resolve =>
    holder.on('close', resolve)
  )
  const ready = new Promise<void>((resolve, reject) => {
    holder.stdout.once('data', () => resolve())
    holder.once('error', reject)
    holder.once('exit', code =>
      reject(new Error(`Lock holder exited: ${code}: ${error}`))
    )
  })
  return { holder, ready, closed }
}

describe.runIf(process.platform === 'win32').each(runtimes)(
  'daily cost $name',
  runtime => {
    it('does_not_rewrite_unchanged_costs_but_persists_corrections', () => {
      const f = fixture(runtime)
      try {
        f.run(2)
        const original = readFileSync(f.ledger)
        const fixed = new Date('2020-01-01T00:00:00Z')
        utimesSync(f.ledger, fixed, fixed)
        expect(f.run(2)).toBe('$2.00 today')
        expect(statSync(f.ledger).mtimeMs).toBe(fixed.getTime())
        expect(readFileSync(f.ledger)).toEqual(original)
        expect(f.run(null)).toBe('$2.00 today')
        expect(statSync(f.ledger).mtimeMs).toBe(fixed.getTime())
        expect(f.run(0)).toBe('$0.00 today')
        expect(f.read()[f.key].fixture).toBe(0)
        expect(statSync(f.ledger).mtimeMs).toBeGreaterThan(fixed.getTime())
      } finally {
        rmSync(f.directory, { recursive: true, force: true })
      }
    }, 30000)

    it('migrates legacy totals and counts only daily increments', () => {
      const f = fixture(runtime)
      try {
        const original =
          '\ufeff' +
          JSON.stringify({
            date: previousDate(),
            [f.key]: { fixture: 9, other: 4 },
          })
        writeFileSync(f.ledger, original)
        expect(f.run(10)).toBe('$1.00 today')
        expect(f.run(10)).toBe('$1.00 today')
        expect(f.run(undefined)).toBe('$1.00 today')
        expect(f.run(null)).toBe('$1.00 today')
        expect(f.run(6, 'other')).toBe('$3.00 today')
        expect(f.read()).toEqual({
          date: date(new Date()),
          [f.key]: { fixture: 10, other: 6 },
          baseline: { fixture: 9, other: 4 },
        })
        expect(readFileSync(f.ledger + '.before-baseline.bak', 'utf8')).toBe(
          original
        )
        // Advance the stored date without changing the machine clock.
        writeFileSync(
          f.ledger,
          JSON.stringify({ ...f.read(), date: previousDate() })
        )
        expect(f.run(11)).toBe('$1.00 today')
        expect(f.read().baseline).toEqual({ fixture: 10, other: 6 })
        expect(readFileSync(f.ledger + '.before-baseline.bak', 'utf8')).toBe(
          original
        )
        expect(
          readdirSync(f.directory).filter(name => name.endsWith('.tmp'))
        ).toEqual([])
      } finally {
        rmSync(f.directory, { recursive: true, force: true })
      }
    }, 90000)

    it('preserves same-day totals and applies official corrections including zero', () => {
      const f = fixture(runtime)
      try {
        writeFileSync(
          f.ledger,
          JSON.stringify({
            date: date(new Date()),
            [f.key]: { fixture: 9, other: 2 },
          })
        )
        expect(f.run(1.23)).toBe('$3.23 today')
        expect(f.run(0)).toBe('$2.00 today')
        expect(f.run(undefined)).toBe('$2.00 today')
        expect(f.run(0.25, 'new')).toBe('$2.25 today')
        expect(f.read()[f.key]).toEqual({ fixture: 0, other: 2, new: 0.25 })
        expect(f.read().baseline).toEqual({})
        writeFileSync(
          f.ledger,
          JSON.stringify({
            date: previousDate(),
            [f.key]: { fixture: 9 },
            baseline: {},
          })
        )
        expect(f.run(8)).toBe('$0.00 today')
        expect(f.read()).toMatchObject({
          [f.key]: { fixture: 8 },
          baseline: { fixture: 9 },
        })
      } finally {
        rmSync(f.directory, { recursive: true, force: true })
      }
    }, 90000)

    it('preserves concurrent session updates in one ledger', async () => {
      const f = fixture(runtime)
      try {
        writeFileSync(
          f.ledger,
          JSON.stringify({ date: previousDate(), [f.key]: { previous: 7 } })
        )
        const runs = await Promise.allSettled(
          [1, 2, 3, 4].map(
            value =>
              new Promise<{ code: number | null; error: string }>(
                (resolve, reject) => {
                  const child = spawn(f.executable, f.args, {
                    windowsHide: true,
                    stdio: ['pipe', 'ignore', 'pipe'],
                    timeout: 10000,
                  })
                  let error = ''
                  child.stderr.setEncoding('utf8').on('data', text => {
                    error += text
                  })
                  child.on('error', reject)
                  child.on('close', code => resolve({ code, error }))
                  child.stdin.end(f.input(value, `session-${value}`))
                }
              )
          )
        )
        for (const result of runs) {
          expect(result.status).toBe('fulfilled')
          if (result.status === 'fulfilled')
            expect(result.value, result.value.error).toEqual({
              code: 0,
              error: '',
            })
        }
        expect(f.read()[f.key]).toEqual({
          previous: 7,
          'session-1': 1,
          'session-2': 2,
          'session-3': 3,
          'session-4': 4,
        })
        expect(f.run(null)).toBe('$10.00 today')
      } finally {
        rmSync(f.directory, { recursive: true, force: true })
      }
    }, 60000)

    it.runIf(runtime.cli !== 'codex')(
      'waits for a contended ledger and preserves the intervening update',
      async () => {
        const f = fixture(runtime)
        writeFileSync(
          f.ledger,
          JSON.stringify({
            date: date(new Date()),
            [f.key]: { previous: 7 },
            baseline: {},
          })
        )
        // Signal the first real lock attempt so cold process startup cannot
        // consume the contention interval before the renderer reaches the lock.
        writeFileSync(
          f.file,
          readFileSync(f.file, 'utf8').replace(
            '$lock.Lock(0, 1)',
            "[Console]::Out.WriteLine('waiting'); [Console]::Out.Flush(); $lock.Lock(0, 1)"
          )
        )
        const { holder, ready, closed } = holdLedger(f, 'busy lock')
        let release: ReturnType<typeof setTimeout> | undefined
        try {
          await ready
          const child = spawn(f.executable, f.args, {
            windowsHide: true,
            stdio: 'pipe',
            timeout: 10000,
          })
          let output = ''
          let error = ''
          child.stdout.setEncoding('utf8').on('data', text => {
            output += text
          })
          child.stderr.setEncoding('utf8').on('data', text => {
            error += text
          })
          child.stdout.once('data', () => {
            release = setTimeout(() => {
              writeFileSync(
                f.ledger,
                JSON.stringify({
                  date: date(new Date()),
                  [f.key]: { previous: 7, other: 5 },
                  baseline: {},
                })
              )
              holder.stdin.end('\n')
            }, 1000)
          })
          const finished = new Promise<number | null>((resolve, reject) => {
            child.once('error', reject)
            child.once('close', resolve)
          })
          child.stdin.end(f.input(3, 'new-session'))
          expect(await finished, error).toBe(0)
          expect(error).toBe('')
          expect(output.trim().split(/\r?\n/).at(-1)).toBe('$15.00 today')
          expect(f.read()).toEqual({
            date: date(new Date()),
            [f.key]: { previous: 7, other: 5, 'new-session': 3 },
            baseline: {},
          })
        } finally {
          clearTimeout(release)
          if (!holder.stdin.writableEnded) holder.stdin.end('\n')
          await closed
          rmSync(f.directory, { recursive: true, force: true })
        }
      },
      30000
    )

    it.runIf(runtime.cli !== 'codex')(
      'surfaces non-contention lock failures without reporting a busy ledger',
      () => {
        const f = fixture(runtime)
        const original = JSON.stringify({
          date: date(new Date()),
          [f.key]: { fixture: 9 },
          baseline: {},
        })
        try {
          writeFileSync(f.ledger, original)
          writeFileSync(
            f.file,
            readFileSync(f.file, 'utf8').replace(
              '$lock.Lock(0, 1)',
              "throw [IO.IOException]::new('Ledger lock I/O failure', -2147024846)"
            )
          )
          const run = spawnSync(f.executable, f.args, {
            windowsHide: true,
            input: f.input(10),
            encoding: 'utf8',
            timeout: 10000,
          })
          expect(run.status, run.stderr).toBe(1)
          expect(run.stderr).toContain('Ledger lock I/O failure')
          expect(run.stderr).not.toContain('Daily cost ledger is busy')
          expect(readFileSync(f.ledger, 'utf8')).toBe(original)
        } finally {
          rmSync(f.directory, { recursive: true, force: true })
        }
      },
      30000
    )

    it('leaves invalid ledgers intact and surfaces the failure', () => {
      const f = fixture(runtime)
      try {
        for (const invalid of [
          '{broken',
          JSON.stringify({ date: date(new Date()), [f.key]: { fixture: -9 } }),
          JSON.stringify({
            date: date(new Date()),
            [f.key]: {},
            baseline: null,
          }),
        ]) {
          writeFileSync(f.ledger, invalid)
          const run = spawnSync(f.executable, f.args, {
            windowsHide: true,
            input: f.input(10),
            encoding: 'utf8',
            timeout: 10000,
          })
          expect(run.status, run.stderr).toBe(1)
          expect(run.stderr.length).toBeGreaterThan(0)
          expect(readFileSync(f.ledger, 'utf8')).toBe(invalid)
        }
      } finally {
        rmSync(f.directory, { recursive: true, force: true })
      }
    }, 30000)

    it('keeps missing costs unknown and diagnostics leave the ledger untouched', () => {
      const f = fixture(runtime)
      try {
        expect(f.run(undefined)).toBe(runtime.cli === 'codex' ? '' : '-- today')
        expect(f.read()).toEqual({
          date: date(new Date()),
          [f.key]: {},
          baseline: {},
        })
        expect(f.run(0)).toBe('$0.00 today')
        const original = JSON.stringify({
          date: previousDate(),
          [f.key]: { fixture: 9 },
        })
        writeFileSync(f.ledger, original)
        const files = readdirSync(f.directory)
        const run = spawnSync(
          f.executable,
          [...f.args, runtime.cli === 'codex' ? '--diagnostic' : '-Diagnostic'],
          {
            windowsHide: true,
            input: f.input(10),
            encoding: 'utf8',
            timeout: 10000,
          }
        )
        expect(run.status, run.stderr).toBe(0)
        expect(run.stderr).toBe('')
        expect(run.stdout).not.toContain('$')
        expect(readFileSync(f.ledger, 'utf8')).toBe(original)
        expect(readdirSync(f.directory)).toEqual(files)
      } finally {
        rmSync(f.directory, { recursive: true, force: true })
      }
    }, 30000)

    it.each(['busy lock', 'blocked replacement'] as const)(
      'preserves the ledger and reports %s',
      async mode => {
        const f = fixture(runtime)
        const original = JSON.stringify({
          date: previousDate(),
          [f.key]: { fixture: 9 },
        })
        writeFileSync(f.ledger, original)
        const { holder, ready, closed } = holdLedger(f, mode)
        try {
          await ready
          const run = spawnSync(f.executable, f.args, {
            windowsHide: true,
            input: f.input(10),
            encoding: 'utf8',
            timeout: 10000,
          })
          expect(run.status, run.stderr).toBe(1)
          expect(run.stderr.length).toBeGreaterThan(0)
          expect(run.stdout).not.toContain('today')
          if (mode === 'busy lock')
            expect(run.stderr).toContain('Daily cost ledger is busy')
          else
            expect(
              readFileSync(f.ledger + '.before-baseline.bak', 'utf8')
            ).toBe(original)
          expect(readFileSync(f.ledger, 'utf8')).toBe(original)
          expect(
            readdirSync(f.directory).filter(name => name.endsWith('.tmp'))
          ).toEqual([])
        } finally {
          holder.stdin.end('\n')
          await closed
          rmSync(f.directory, { recursive: true, force: true })
        }
      },
      30000
    )
  }
)
