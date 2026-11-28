/// <reference types="node" />
import { spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultDraft, generateOutput } from './model'
import { parsePayload } from './payload'
import { preview } from './preview'
import { terminalCellWidth } from './terminal-width'

// Fields shared by the official example at https://antigravity.google/docs/cli/statusline/.
const agyPayload = {
  session_id: 'fixture-session',
  conversation_id: 'fixture-session',
  model: { id: 'gemini-test', display_name: 'Gemini', effort: 'high' },
  workspace: { current_dir: 'C:/fixture' },
  agent_state: 'idle',
  task_count: 3,
  terminal_width: 80,
  cost: { total_usd: 0.42 },
}
const plain = (text: string) =>
  text
    .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
    .trimEnd()

describe('official statusline contracts', () => {
  it('accepts and redacts the shared agy session identifier', () => {
    expect(parsePayload('agy', JSON.stringify(agyPayload))).toEqual(agyPayload)
    expect(parsePayload('agy', JSON.stringify(agyPayload), true)).toMatchObject(
      {
        session_id: '[redacted]',
        conversation_id: '[redacted]',
        workspace: { current_dir: '[redacted]' },
      }
    )
    expect(() =>
      parsePayload(
        'agy',
        JSON.stringify({ session_id: 'claude', prompt_cache: { warm: true } })
      )
    ).toThrow('Claude payload')
    expect(() => parsePayload('claude', JSON.stringify(agyPayload))).toThrow(
      'agy payload'
    )
  })

  it('accepts Codex overage without relaxing context validation', () => {
    const payload = {
      thread: { id: 'fixture' },
      account: {
        rate_limits: [
          {
            limit_id: 'codex',
            primary_limit: { used_percent: 125 },
            secondary_limit: { used_percent: 150 },
          },
        ],
      },
    }
    expect(parsePayload('codex', JSON.stringify(payload))).toEqual(payload)
    for (const value of [-1, '125']) {
      for (const key of ['primary_limit', 'secondary_limit']) {
        expect(() =>
          parsePayload(
            'codex',
            JSON.stringify({
              thread: {},
              account: { rate_limits: [{ [key]: { used_percent: value } }] },
            })
          )
        ).toThrow('expected number')
      }
    }
    expect(() =>
      parsePayload(
        'codex',
        '{"thread":{},"account":{"rate_limits":[{"primary_limit":{"used_percent":1e999}}]}}'
      )
    ).toThrow('expected number')
    expect(() =>
      parsePayload(
        'codex',
        '{"thread":{"usage":{"context":{"used_percentage":125}}}}'
      )
    ).toThrow('expected percent')
  })

  it('marks generated agy title ownership explicitly', () => {
    const draft = defaultDraft('agy')
    expect(generateOutput('agy', draft).request.script).toContain(
      '# Statusline Studio OSC title: off'
    )
    draft.agyTitleMode = 'osc'
    expect(generateOutput('agy', draft).request.script).toContain(
      '# Statusline Studio OSC title: on'
    )
  })
})

describe.runIf(process.platform === 'win32')(
  'official generated runtimes',
  () => {
    it('deploys generated native agy titles independently and rejects real OSC conflicts', () => {
      const directory = mkdtempSync(join(tmpdir(), 'studio-title-deploy-'))
      try {
        const draft = defaultDraft('agy')
        const native = generateOutput('agy', draft).request
        draft.agyCustomTitle = 'updated title'
        draft.titleItems = draft.titleItems.map(item => ({
          ...item,
          enabled: item.id === 'convTitle',
        }))
        const updated = generateOutput('agy', draft).request
        draft.agyTitleMode = 'osc'
        const osc = generateOutput('agy', draft).request
        const fixture = join(directory, 'requests.json')
        writeFileSync(fixture, JSON.stringify([native, updated, osc]))
        const run = spawnSync(
          'cargo',
          [
            'test',
            '--manifest-path',
            'src-tauri/Cargo.toml',
            '--locked',
            '--lib',
            'generated_agy_title_only_contract',
            '--',
            '--ignored',
          ],
          {
            windowsHide: true,
            env: { ...process.env, STATUSLINE_STUDIO_TITLE_FIXTURE: fixture },
            encoding: 'utf8',
            timeout: 120000,
          }
        )
        expect(run.status, run.stdout + run.stderr).toBe(0)
        expect(run.stdout).toContain('1 passed; 0 failed')
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }, 120000)

    it.each(['powershell.exe', 'pwsh.exe'])(
      'renders native agy task counts with %s',
      runtime => {
        const directory = mkdtempSync(join(tmpdir(), 'studio-task-title-'))
        try {
          const draft = defaultDraft('agy')
          for (const combined of [false, true]) {
            draft.titleItems = draft.titleItems.map(item => ({
              ...item,
              enabled:
                item.id === 'taskCount' ||
                (combined && item.id === 'agentState'),
            }))
            const file = join(directory, 'title.ps1')
            writeFileSync(
              file,
              '\ufeff' + generateOutput('agy', draft).request.titleScript
            )
            for (const count of [3, 0, undefined]) {
              const run = spawnSync(runtime, ['-NoProfile', '-File', file], {
                windowsHide: true,
                input: JSON.stringify({
                  agent_state: 'idle',
                  task_count: count,
                }),
                encoding: 'utf8',
                timeout: 10000,
              })
              expect(run.status, run.stderr).toBe(0)
              expect(run.stdout.trim()).toBe(
                [combined ? 'READY' : '', count ? '3 task' : '']
                  .filter(Boolean)
                  .join(' · ')
              )
            }
          }
          expect(readdirSync(directory)).toEqual(['title.ps1'])
        } finally {
          rmSync(directory, { recursive: true, force: true })
        }
      },
      30000
    )

    it.each(['powershell.exe', 'pwsh.exe'])(
      'matches Claude padding budgets in preview and runtime with %s',
      runtime => {
        const directory = mkdtempSync(join(tmpdir(), 'studio-padding-'))
        try {
          const draft = defaultDraft('claude')
          draft.oscTitleSync = false
          draft.claudeTitleMode = 'unmanaged'
          draft.useColors = false
          draft.modules = draft.modules.map(item => ({
            ...item,
            row: item.id === 'modelName' ? 1 : 0,
            showIcon: false,
          }))
          draft.sim.model = '中😀'.repeat(30)
          const file = join(directory, 'render.ps1')
          for (const [columns, padding, truncate, expectedWidth] of [
            [80, 10, true, 56],
            [64, 30, true, 0],
            [40, 30, true, 0],
            [80, 0, true, 76],
            [80, 10, false, 120],
            [20, 0, true, 16],
          ] as const) {
            draft.sim.columns = columns
            draft.padding = padding
            draft.autoTruncate = truncate
            writeFileSync(
              file,
              '\ufeff' + generateOutput('claude', draft).request.script
            )
            const run = spawnSync(
              runtime,
              ['-NoProfile', '-File', file, '-Diagnostic'],
              {
                windowsHide: true,
                input: JSON.stringify({
                  model: { display_name: draft.sim.model },
                }),
                env: { ...process.env, COLUMNS: String(columns) },
                encoding: 'utf8',
                timeout: 10000,
              }
            )
            expect(run.status, run.stderr).toBe(0)
            const actual = plain(run.stdout)
            const simulated = preview('claude', draft)
              .rows.flat()
              .map(token => token.text)
              .join('')
            expect(actual).toBe(simulated)
            const width = [...actual].reduce(
              (sum, char) => sum + terminalCellWidth(char),
              0
            )
            expect(width).toBeLessThanOrEqual(expectedWidth)
            expect(width).toBeGreaterThanOrEqual(Math.max(0, expectedWidth - 1))
          }
          expect(readdirSync(directory)).toEqual(['render.ps1'])
        } finally {
          rmSync(directory, { recursive: true, force: true })
        }
      },
      30000
    )

    it('renders imported Codex overage as zero remaining', () => {
      const directory = mkdtempSync(join(tmpdir(), 'studio-overage-'))
      try {
        const draft = defaultDraft('codex')
        draft.mode = 'mcp'
        draft.modules = draft.modules.map(item => ({
          ...item,
          row: ['limit5h', 'limitWeekly'].includes(item.id) ? 1 : 0,
          showIcon: false,
        }))
        const file = join(directory, 'render.py')
        const script = generateOutput('codex', draft).request.script
        if (script === null)
          throw new Error('MCP mode did not generate a script')
        writeFileSync(file, script)
        const input = parsePayload(
          'codex',
          JSON.stringify({
            thread: {},
            account: {
              rate_limits: [
                {
                  limit_id: 'codex',
                  primary_limit: { used_percent: 125 },
                  secondary_limit: { used_percent: 150 },
                },
              ],
            },
          })
        )
        const run = spawnSync('python.exe', [file, '--diagnostic'], {
          windowsHide: true,
          input: JSON.stringify(input),
          encoding: 'utf8',
          timeout: 10000,
        })
        expect(run.status, run.stderr).toBe(0)
        expect(JSON.parse(run.stdout).text).toBe('5h 0% | 7d 0%')
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    })

    it('captures agy session identifiers without exposing them', () => {
      const directory = mkdtempSync(join(tmpdir(), 'studio-agy-capture-'))
      try {
        const draft = defaultDraft('agy')
        draft.modules = draft.modules.map(item => ({
          ...item,
          row: item.id === 'modelName' ? 1 : 0,
        }))
        const capture = join(directory, '.statusline-studio-capture')
        const root = join(capture, 'request-fixture')
        mkdirSync(join(root, 'pending'), { recursive: true })
        writeFileSync(
          join(capture, 'current.json'),
          JSON.stringify('request-fixture')
        )
        writeFileSync(
          join(root, 'pending', 'request.json'),
          JSON.stringify({ expires: Math.floor(Date.now() / 1000) + 60 })
        )
        const file = join(directory, 'render.ps1')
        writeFileSync(
          file,
          '\ufeff' + generateOutput('agy', draft).request.script
        )
        const run = spawnSync('powershell.exe', ['-NoProfile', '-File', file], {
          windowsHide: true,
          input: JSON.stringify(agyPayload),
          encoding: 'utf8',
          timeout: 10000,
        })
        expect(run.status, run.stderr).toBe(0)
        const sample = readFileSync(
          join(root, 'captured', 'sample.json'),
          'utf8'
        )
        expect(sample).not.toContain('fixture-session')
        expect(parsePayload('agy', sample)).toMatchObject({
          session_id: '[redacted]',
          conversation_id: '[redacted]',
        })
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    })
  }
)
