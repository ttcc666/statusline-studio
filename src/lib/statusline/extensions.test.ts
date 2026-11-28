/// <reference types="node" />
import { spawn, spawnSync } from 'node:child_process'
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
import type { Cli } from '@/lib/tauri-bindings'
import {
  bottomPreset,
  defaultDraft,
  generateOutput,
  readDraft,
  type Draft,
} from './model'
import { gauge, metricColor, validThresholds } from './presentation'
import { parsePayload, diagnosticRows } from './payload'
import { preview } from './preview'
import { terminalCellWidth } from './terminal-width'

function selected(cli: Cli, ids: string[]) {
  const draft = defaultDraft(cli)
  draft.mode = 'mcp'
  draft.oscTitleSync = false
  draft.claudeTitleMode = 'unmanaged'
  draft.agyTitleMode = 'unmanaged'
  draft.autoTruncate = false
  draft.modules = draft.modules.map(module => ({
    ...module,
    row: ids.includes(module.id) ? 1 : 0,
    showIcon: false,
  }))
  return draft
}

function execute(
  cli: Cli,
  draft: Draft,
  payload: unknown,
  runtime = 'powershell.exe',
  columns = '120'
) {
  const directory = mkdtempSync(join(tmpdir(), 'studio-extension-'))
  try {
    const script = generateOutput(cli, draft).request.script
    if (!script) throw new Error('Expected a generated diagnostic script')
    const file = join(
      directory,
      cli === 'codex' ? 'generated.py' : 'generated.ps1'
    )
    writeFileSync(file, (cli === 'codex' ? '' : '\ufeff') + script)
    const env: NodeJS.ProcessEnv = { ...process.env, COLUMNS: columns }
    delete env.NO_COLOR
    const output = spawnSync(
      cli === 'codex' ? 'python.exe' : runtime,
      cli === 'codex'
        ? [file, '--diagnostic']
        : [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            file,
            '-Diagnostic',
          ],
      {
        windowsHide: true,
        input: JSON.stringify(payload),
        encoding: 'utf8',
        timeout: 10000,
        env,
      }
    )
    expect(output.error).toBeUndefined()
    expect(output.stderr).toBe('')
    expect(output.status).toBe(0)
    // Diagnostic rendering must not create ledgers, timing files, Git caches or captures.
    expect(readdirSync(directory)).toEqual([
      cli === 'codex' ? 'generated.py' : 'generated.ps1',
    ])
    const rows = diagnosticRows(cli, output.stdout)
    return {
      rows,
      text: rows.map(row => row.map(token => token.text).join('')).join('\n'),
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('extension contracts', () => {
  it('previews missing cold expired and native scenarios without leaking custom gauges', () => {
    const draft = selected('claude', ['cacheHit', 'cacheState', 'limit5h'])
    const text = () =>
      preview('claude', draft)
        .rows.flat()
        .map(token => token.text)
        .join('')
    draft.sim.scenario = 'missing'
    expect(text()).toBe('')
    draft.sim.scenario = 'cold'
    expect(text()).toContain('cold 5m')
    expect(text()).toContain('0% hit')
    draft.sim.scenario = 'expired'
    expect(text()).toContain('refresh pending')
    expect(text()).toContain('warm 5m expired')
    const native = defaultDraft('codex')
    native.presentation.barStyle = 'ascii'
    expect(
      preview('codex', native)
        .rows.flat()
        .map(token => token.text)
        .join('')
    ).not.toContain('#')
    const agy = selected('agy', ['quota'])
    agy.quotaPool = '3p'
    expect(
      preview('agy', agy)
        .rows.flat()
        .map(token => token.text)
        .join('')
    ).toBe('3p-5h 74% / 3p-weekly 91%')
  })
  it('migrates old drafts without enabling new presentation behavior', () => {
    const {
      presentation: _presentation,
      agyTitleMode: _mode,
      agyCustomTitle: _title,
      ...legacy
    } = defaultDraft('agy')
    const restored = readDraft('agy', JSON.stringify(legacy))
    expect(restored.presentation.healthColors).toBe(false)
    expect(restored.presentation.adaptiveLayout).toBe(false)
    expect(restored.agyTitleMode).toBe('unmanaged')
    expect(readDraft('agy', JSON.stringify(restored))).toEqual(restored)
    expect(
      bottomPreset('claude', 'full', defaultDraft('claude'))
        .modules.filter(module => module.row > 0)
        .map(module => module.id)
    ).toEqual(
      expect.arrayContaining([
        'limit5h',
        'limitWeekly',
        'cacheState',
        'gitDiff',
      ])
    )
  })

  it('validates ordered thresholds and applies exact model overrides at boundaries', () => {
    const settings = defaultDraft('claude').presentation
    expect(validThresholds(settings)).toBe(true)
    expect(validThresholds({ ...settings, contextWarn: 88 })).toBe(false)
    expect(validThresholds({ ...settings, quotaWarn: 10 })).toBe(false)
    expect(validThresholds({ ...settings, quotaDanger: -1 })).toBe(false)
    expect(metricColor(settings, '', 'context', 69, '#000000')).toBe('#22c55e')
    expect(metricColor(settings, '', 'context', 70, '#000000')).toBe('#f59e0b')
    expect(metricColor(settings, '', 'context', 88, '#000000')).toBe('#ef4444')
    expect(metricColor(settings, '', 'quota', 25, '#000000')).toBe('#f59e0b')
    expect(metricColor(settings, '', 'quota', 10, '#000000')).toBe('#ef4444')
    settings.modelThresholds = [
      {
        model: 'exact-id',
        thresholds: { ...settings, contextWarn: 20, contextDanger: 30 },
      },
    ]
    expect(metricColor(settings, 'exact-id', 'context', 30, '#000000')).toBe(
      '#ef4444'
    )
    expect(metricColor(settings, 'EXACT-ID', 'context', 30, '#000000')).toBe(
      '#22c55e'
    )
    expect(metricColor(settings, '', 'context', undefined, '#123456')).toBe(
      '#123456'
    )
    expect(gauge(0, 'ascii')).toBe('-------- ')
    expect(gauge(100, 'ascii')).toBe('######## ')
    expect(gauge(50, 'dots')).toBe('●●●●○○○○ ')
    expect(() =>
      readDraft(
        'claude',
        JSON.stringify({
          ...defaultDraft('claude'),
          presentation: { ...settings, quotaDanger: 100 },
        })
      )
    ).toThrow('Invalid statusline draft')
  })

  it('validates and redacts allowlisted fields without copying nested secrets', () => {
    const raw = JSON.stringify({
      session_name: 'private title',
      session_id: 'secret-id',
      cwd: 'C:\\private',
      prompt: 'secret prompt',
      token: 'secret token',
      model: { id: 'claude-test', api_key: 'nested-key' },
      prompt_cache: { warm: false, hit_ratio: 0, ttl: '5m' },
      fast_mode: false,
    })
    expect(parsePayload('claude', raw, true)).toEqual({
      session_name: '[redacted]',
      session_id: '[redacted]',
      cwd: '[redacted]',
      model: { id: 'claude-test' },
      prompt_cache: { warm: false, hit_ratio: 0, ttl: '5m' },
      fast_mode: false,
    })
    expect(parsePayload('claude', raw).session_name).toBe('private title')
    expect(() => parsePayload('agy', raw)).toThrow('Claude payload')
    expect(() => parsePayload('codex', raw)).toThrow('does not match')
    expect(() => parsePayload('claude', '{')).toThrow()
    expect(() => parsePayload('claude', '[]')).toThrow('JSON object')
    expect(() => parsePayload('claude', '{"fast_mode":"false"}')).toThrow(
      'expected boolean'
    )
    expect(() =>
      parsePayload('claude', '{"prompt_cache":{"hit_ratio":2}}')
    ).toThrow('expected fraction')
    expect(() =>
      parsePayload(
        'claude',
        JSON.stringify({ session_name: 'a'.repeat(262144) })
      )
    ).toThrow('256 KiB')
  })
})

describe.runIf(process.platform === 'win32')(
  'generated extension runtimes',
  () => {
    it('keeps Claude warm expiry distinct from legacy response cache ratio', () => {
      const draft = selected('claude', [
        'cacheHit',
        'cacheState',
        'contextUsed',
      ])
      draft.presentation.modelThresholds = [
        {
          model: 'exact-id',
          thresholds: {
            contextWarn: 10,
            contextDanger: 20,
            quotaWarn: 25,
            quotaDanger: 10,
          },
        },
      ]
      const official = execute('claude', draft, {
        model: { id: 'exact-id' },
        context_window: {
          used_percentage: 20,
          current_usage: { input_tokens: 10, cache_read_input_tokens: 90 },
        },
        prompt_cache: { hit_ratio: 0.25, warm: true, ttl: '5m', expires_at: 1 },
      })
      expect(official.text).toContain('25% hit')
      expect(official.text).toContain('warm 5m expired')
      expect(
        official.rows.flat().find(token => token.text.includes('20%'))?.color
      ).toBe('#ef4444')
      const legacy = execute('claude', draft, {
        context_window: {
          current_usage: { input_tokens: 10, cache_read_input_tokens: 90 },
        },
      })
      expect(legacy.text).toBe('90% hit')
    })

    it('does not substitute other pools for an explicitly selected missing pool', () => {
      const draft = selected('agy', ['quota'])
      draft.quotaPool = '3p'
      expect(
        execute('agy', draft, {
          quota: { 'gemini-5h': { remaining_fraction: 1 } },
        }).text
      ).toBe('')
      expect(
        execute('agy', draft, {
          quota: {
            '3p-5h': { remaining_fraction: 0 },
            '3p-weekly': { remaining_amount: 0 },
          },
        }).text
      ).toBe('3p-5h 0% / 3p-weekly 0 left')
    })

    it('captures Codex arrays once and ignores an expired request', () => {
      const directory = mkdtempSync(join(tmpdir(), 'studio-python-capture-'))
      try {
        const base = join(directory, '.statusline-studio-capture')
        const root = join(base, 'request-fixture')
        mkdirSync(join(root, 'pending'), { recursive: true })
        writeFileSync(
          join(base, 'current.json'),
          JSON.stringify('request-fixture')
        )
        writeFileSync(
          join(root, 'pending/request.json'),
          JSON.stringify({
            id: 'fixture',
            expires: Math.floor(Date.now() / 1000) + 120,
          })
        )
        const file = join(directory, 'generated.py')
        writeFileSync(
          file,
          generateOutput('codex', selected('codex', ['cacheHit'])).request
            .script as string
        )
        const state = {
          thread: {
            id: 'secret',
            name: 'private',
            workspace: { cwd: 'C:/secret' },
            usage: {
              total: { total_input_tokens: 100, cache_read_input_tokens: 75 },
              api_key: 'secret',
            },
          },
          account: {
            rate_limits: [
              { limit_id: 'codex', primary_limit: { used_percent: 0 } },
            ],
            api_key: 'secret',
          },
          messages: ['secret'],
        }
        const message = {
          id: 1,
          method: 'resources/read',
          params: {
            uri: 'ui://codex/statusline',
            _meta: { 'com.openai/codex-statusline-state': state },
          },
        }
        const run = spawnSync('python.exe', [file], {
          windowsHide: true,
          input:
            JSON.stringify(message) + '\n' + JSON.stringify(message) + '\n',
          encoding: 'utf8',
          timeout: 10000,
        })
        expect(run.status, run.stderr).toBe(0)
        expect(run.stdout.trim().split('\n')).toHaveLength(2)
        expect(readdirSync(root)).toEqual(['captured'])
        const sample = readFileSync(join(root, 'captured/sample.json'), 'utf8')
        expect(sample).not.toContain('secret')
        expect(JSON.parse(sample)).toEqual({
          thread: {
            id: '[redacted]',
            name: '[redacted]',
            workspace: { cwd: '[redacted]' },
            usage: {
              total: { total_input_tokens: 100, cache_read_input_tokens: 75 },
            },
          },
          account: {
            rate_limits: [
              { limit_id: 'codex', primary_limit: { used_percent: 0 } },
            ],
          },
        })
        const expired = join(base, 'request-expired')
        mkdirSync(join(expired, 'pending'), { recursive: true })
        writeFileSync(
          join(base, 'current.json'),
          JSON.stringify('request-expired')
        )
        writeFileSync(
          join(expired, 'pending/request.json'),
          '{"id":"expired","expires":0}'
        )
        const result = spawnSync('python.exe', [file], {
          windowsHide: true,
          input: JSON.stringify(message) + '\n',
          encoding: 'utf8',
          timeout: 10000,
        })
        expect(result.status, result.stderr).toBe(0)
        expect(readdirSync(join(expired, 'expired'))).toEqual(['request.json'])
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    })

    it.each(['powershell.exe', 'pwsh.exe'])(
      'renders official Claude quota and cache fields in %s',
      runtime => {
        const draft = selected('claude', [
          'contextUsed',
          'limit5h',
          'limitWeekly',
          'cacheHit',
          'cacheState',
          'cacheMiss',
          'effort',
          'fastMode',
          'thinking',
          'sessionName',
          'pullRequest',
        ])
        draft.presentation.barStyle = 'ascii'
        const result = execute(
          'claude',
          draft,
          {
            model: { id: 'claude-test' },
            context_window: { used_percentage: 90 },
            rate_limits: {
              five_hour: { used_percentage: 100, resets_at: 1 },
              seven_day: { used_percentage: 0 },
            },
            prompt_cache: {
              hit_ratio: 0,
              warm: false,
              ttl: '1h',
              expires_at: null,
              last_miss_cause: { causes: ['expired', 'tools_changed'] },
            },
            effort: { level: 'high' },
            fast_mode: false,
            thinking: { enabled: true },
            session_name: '实际会话',
            pr: { number: 42, kind: 'PR', review_state: 'approved' },
          },
          runtime
        )
        expect(result.text).toContain('#######- 90%')
        expect(result.text).toContain('5h -------- 0% (refresh pending)')
        expect(result.text).toContain('7d ######## 100%')
        expect(result.text).toContain('0% hit')
        expect(result.text).toContain('cold 1h')
        expect(result.text).toContain('expired, tools_changed')
        expect(result.text).toContain('Fast off')
        expect(result.text).toContain('Thinking on')
        expect(result.text).toContain('实际会话')
        expect(result.text).toContain('PR#42 approved')
        expect(
          result.rows.flat().find(token => token.text.includes('90%'))?.color
        ).toBe('#ef4444')
        expect(
          execute('claude', draft, { model: { id: 'claude-test' } }, runtime)
            .text
        ).toBe('')
      },
      30000
    )

    it.each(['powershell.exe', 'pwsh.exe'])(
      'selects named agy pools and preserves quantity windows in %s',
      runtime => {
        const draft = selected('agy', ['quota', 'agentState', 'sessCost'])
        const quota = {
          'gemini-5h': { remaining_fraction: 0.9 },
          '3p-5h': { remaining_fraction: 0, reset_in_seconds: 0 },
          '3p-weekly': { remaining_amount: 123 },
          'gemini-weekly': { remaining_fraction: 1, disabled: true },
        }
        const result = execute(
          'agy',
          draft,
          {
            model: { id: 'claude-sonnet' },
            quota,
            agent_state: 'idle',
            subagents: [{ status: 'completed' }, { status: 'running' }],
            task_count: 10,
            cost: { total_usd: 2, subagent_usd: 1 },
          },
          runtime
        )
        expect(result.text).toContain('3p-5h 0% (refresh pending)')
        expect(result.text).toContain('3p-weekly 123 left')
        expect(result.text).not.toContain('gemini')
        expect(result.text).toContain('SUB 1')
        expect(result.text).toContain('$2.00')
        const unknown = execute(
          'agy',
          draft,
          {
            model: { id: 'unknown' },
            quota,
            agent_state: 'idle',
            task_count: 10,
          },
          runtime
        ).text
        expect(unknown).toContain('gemini-5h 90%')
        expect(unknown).toContain('3p-weekly 123 left')
        expect(unknown).not.toContain('gemini-weekly')
        expect(unknown).toContain('READY')
      },
      30000
    )

    it('renders Codex cache counts and ratio without adding cached input twice', () => {
      const draft = selected('codex', [
        'cacheHit',
        'cacheTokens',
        'context',
        'limit5h',
      ])
      draft.presentation.modelThresholds = [
        {
          model: 'exact-id',
          thresholds: {
            contextWarn: 10,
            contextDanger: 20,
            quotaWarn: 25,
            quotaDanger: 10,
          },
        },
      ]
      const result = execute('codex', draft, {
        thread: {
          model: { id: 'exact-id' },
          usage: {
            context: { used_percentage: 20 },
            total: {
              total_input_tokens: 1000,
              cache_read_input_tokens: 750,
              cache_write_input_tokens: 0,
              other_input_tokens: 250,
            },
          },
        },
        account: {
          rate_limits: [
            {
              limit_id: 'codex',
              primary_limit: { used_percent: 100, resets_at: 1 },
            },
          ],
        },
      })
      expect(result.text).toContain('75% cached')
      expect(result.text).toContain('read 0.8k / write 0k / other 0.2k')
      expect(result.text).toContain('refresh pending')
      expect(
        result.rows[0]?.[0]?.children?.find(token => token.text.includes('20%'))
          ?.color
      ).toBe('#ef4444')
      expect(
        execute('codex', draft, {
          thread: {
            usage: {
              total: { total_input_tokens: 0, cache_read_input_tokens: 0 },
            },
          },
        }).text
      ).toBe('read 0k')
      expect(execute('codex', draft, { thread: {} }).text).toBe('')
      expect(
        execute('codex', draft, {
          app: null,
          account: { rate_limits: null },
          thread: {
            model: null,
            agent: null,
            workspace: null,
            usage: {
              context: null,
              total: {
                total_input_tokens: null,
                cache_read_input_tokens: null,
              },
            },
          },
        }).text
      ).toBe('')
    })

    it('preserves warnings in narrow shell layouts and leaves Codex wrapping native', () => {
      const draft = selected('claude', [
        'modelName',
        'contextUsed',
        'folder',
        'limit5h',
      ])
      draft.autoTruncate = true
      draft.sim = {
        ...draft.sim,
        model: 'Long model name with more details than the terminal allows',
        folder: 'C:/very/long/项目目录',
        context: 90,
        fiveHour: 5,
        columns: 38,
      }
      const real = execute(
        'claude',
        draft,
        {
          model: { display_name: draft.sim.model },
          context_window: { used_percentage: 90 },
          rate_limits: { five_hour: { used_percentage: 95 } },
          cwd: draft.sim.folder,
        },
        'powershell.exe',
        '38'
      )
      expect(real.text).toContain('90%')
      expect(real.text).toContain('5h 5%')
      expect(real.text).not.toContain('Long model')
      expect(
        [...real.text].reduce((sum, char) => sum + terminalCellWidth(char), 0)
      ).toBeLessThanOrEqual(34)
      const simulated = preview('claude', draft)
        .rows.flat()
        .map(token => token.text)
        .join('')
      expect(simulated).toContain('90%')
      expect(simulated).toContain('5h 5%')
      const codex = selected('codex', ['model', 'context'])
      codex.sim.columns = 24
      expect(
        preview('codex', codex)
          .rows.flat()
          .map(token => token.text)
          .join('').length
      ).toBeGreaterThan(24)
    })

    it('generates pure agy titles with manual names and accurate activity', () => {
      const directory = mkdtempSync(join(tmpdir(), 'studio-title-'))
      try {
        const draft = defaultDraft('agy')
        draft.agyCustomTitle = '手动会话 & (title)'
        draft.titleItems = draft.titleItems.map(item => ({
          ...item,
          enabled: ['agentState', 'convTitle'].includes(item.id),
        }))
        const { request } = generateOutput('agy', draft)
        expect(request.oscTitle).toBe(false)
        const file = join(directory, 'title.ps1')
        writeFileSync(file, '\ufeff' + request.titleScript)
        for (const [payload, expected] of [
          [
            {
              agent_state: 'idle',
              subagents: [{ status: 'completed' }],
              task_count: 2,
            },
            'READY',
          ],
          [
            { agent_state: 'idle', subagents: [{ status: 'running' }] },
            'SUB 1',
          ],
          [{ agent_state: 'reviewing' }, 'REVIEW'],
          [{ agent_state: 'error' }, 'ERROR'],
          [
            { agent_state: 'working', tool_confirmation_pending: true },
            'CONFIRM!',
          ],
        ] as const) {
          const result = spawnSync(
            'powershell.exe',
            ['-NoProfile', '-File', file],
            {
              windowsHide: true,
              input: JSON.stringify({
                ...payload,
                conversation_title: 'automatic',
                workspace: { current_dir: directory },
              }),
              encoding: 'utf8',
              timeout: 10000,
            }
          )
          expect(result.status, result.stderr).toBe(0)
          expect(result.stdout.trim()).toBe(`${expected} · 手动会话 & (title)`)
          expect(result.stdout).not.toContain('\x1b')
        }
        expect(readdirSync(directory)).toEqual(['title.ps1'])
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }, 30000)

    it('counts staged and unstaged Git changes with unique binary and untracked files', () => {
      const directory = mkdtempSync(join(tmpdir(), 'studio-git-'))
      const git = (...args: string[]) => {
        const result = spawnSync('git', args, {
          windowsHide: true,
          cwd: directory,
          encoding: 'utf8',
        })
        expect(result.status, result.stderr).toBe(0)
      }
      try {
        for (const cli of ['agy', 'claude', 'codex'] as const) {
          const draft = selected(cli, [
            'gitDiff',
            cli === 'agy' ? 'vcsBranch' : 'gitBranch',
          ])
          expect(
            execute(
              cli,
              draft,
              cli === 'codex'
                ? { thread: { workspace: { cwd: directory } } }
                : { workspace: { current_dir: directory } }
            ).text
          ).toBe('')
        }
        git('init', '-b', 'fixture')
        for (const cli of ['agy', 'claude', 'codex'] as const) {
          const draft = selected(cli, [
            'gitDiff',
            cli === 'agy' ? 'vcsBranch' : 'gitBranch',
          ])
          expect(
            execute(
              cli,
              draft,
              cli === 'codex'
                ? { thread: { workspace: { cwd: directory } } }
                : { workspace: { current_dir: directory } }
            ).text
          ).toBe('fixture')
        }
        writeFileSync(join(directory, 'file.txt'), 'one\n')
        writeFileSync(join(directory, 'image.bin'), Buffer.from([0, 1, 2]))
        git('add', '.')
        git(
          '-c',
          'user.name=Fixture',
          '-c',
          'user.email=fixture@example.test',
          'commit',
          '-m',
          'fixture'
        )
        writeFileSync(join(directory, 'file.txt'), 'one\ntwo\n')
        writeFileSync(join(directory, 'image.bin'), Buffer.from([0, 2, 3]))
        git('add', '.')
        writeFileSync(join(directory, 'file.txt'), 'one\ntwo\nthree\n')
        writeFileSync(join(directory, 'image.bin'), Buffer.from([0, 3, 4]))
        mkdirSync(join(directory, 'untracked'))
        writeFileSync(join(directory, 'untracked', 'a'), 'a')
        writeFileSync(join(directory, 'untracked', 'b'), 'b')
        for (const cli of ['agy', 'claude', 'codex'] as const) {
          const draft = selected(cli, ['gitDiff'])
          const result = execute(
            cli,
            draft,
            cli === 'codex'
              ? { thread: { workspace: { cwd: directory } } }
              : { workspace: { current_dir: directory } }
          )
          expect(result.text).toBe('+2/-0 * ?2 bin:1')
        }
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }, 30000)

    it('captures one redacted sample when two shell processes compete', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'studio-capture-'))
      try {
        const base = join(directory, '.statusline-studio-capture')
        const root = join(base, 'request-fixture')
        mkdirSync(join(root, 'pending'), { recursive: true })
        writeFileSync(
          join(base, 'current.json'),
          JSON.stringify('request-fixture')
        )
        writeFileSync(
          join(root, 'pending', 'request.json'),
          JSON.stringify({
            id: 'fixture',
            expires: Math.floor(Date.now() / 1000) + 120,
          })
        )
        const draft = selected('claude', ['cacheState'])
        const file = join(directory, 'generated.ps1')
        writeFileSync(
          file,
          '\ufeff' + generateOutput('claude', draft).request.script
        )
        const invoke = () =>
          new Promise<{ code: number | null; error: string }>(resolve => {
            const process = spawn(
              'powershell.exe',
              ['-NoProfile', '-File', file],
              { windowsHide: true }
            )
            let error = ''
            process.stderr.on('data', data => {
              error += data
            })
            process.on('close', code => resolve({ code, error }))
            process.stdin.end(
              JSON.stringify({
                session_name: 'secret title',
                cwd: 'C:/private',
                prompt: 'SECRET',
                prompt_cache: { warm: false, hit_ratio: 0 },
                model: { id: 'test', api_key: 'SECRET' },
              })
            )
          })
        const results = await Promise.all([invoke(), invoke()])
        expect(results).toEqual([
          { code: 0, error: '' },
          { code: 0, error: '' },
        ])
        expect(readdirSync(root)).toEqual(['captured'])
        const sample = readFileSync(
          join(root, 'captured', 'sample.json'),
          'utf8'
        )
        expect(JSON.parse(sample)).toEqual({
          session_name: '[redacted]',
          cwd: '[redacted]',
          model: { id: 'test' },
          prompt_cache: { warm: false, hit_ratio: 0 },
        })
        expect(sample).not.toContain('SECRET')
        expect(sample).not.toContain('private')
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }, 30000)
  }
)
