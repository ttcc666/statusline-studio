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
import {
  defaultDraft,
  generateOutput,
  nativeFields,
  readDraft,
  type Draft,
} from './model'
import { parsePayload, payloadCapabilities } from './payload'
import { preview } from './preview'
import { officialFields, officialValue } from './official-fields'
import {
  agyFixture,
  claudeFixture,
  codexFixture,
  officialTitleIds,
  officialStatusIds,
} from './official-fixtures'
import { shellCapture, pythonCapture } from './capture-script'
import { shellPayload } from './powershell'

function captureTitle(script: string) {
  return script
    .replace(
      '[Console]::Title = $winTitle',
      '[Console]::WriteLine("TITLE:" + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($winTitle)))'
    )
    .replace(
      'if (-not $Diagnostic -and $titleExprs.Count -gt 0)',
      'if ($titleExprs.Count -gt 0)'
    )
}

function titleOnly(draft: Draft, id: string) {
  draft.titleItems = draft.titleItems.map(item => ({
    ...item,
    enabled: item.id === id,
  }))
  return draft
}

function runShell(
  script: string,
  payload: unknown,
  runtime = 'powershell.exe'
) {
  const directory = mkdtempSync(join(tmpdir(), 'studio-alignment-'))
  try {
    const file = join(directory, 'render.ps1')
    writeFileSync(file, '\ufeff' + script)
    const result = spawnSync(
      runtime,
      ['-NoProfile', '-File', file, '-Diagnostic'],
      {
        windowsHide: true,
        input: JSON.stringify(payload),
        encoding: 'utf8',
        timeout: 10000,
        env: { ...process.env, COLUMNS: '512', LINES: '80' },
      }
    )
    expect(result.status, result.stderr).toBe(0)
    expect(readdirSync(directory)).toEqual(['render.ps1'])
    return result.stdout
      .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
      .trim()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('official alignment regressions', () => {
  it('exports an explicit native provider override', () => {
    expect(
      generateOutput('codex', defaultDraft('codex')).sources[0].text
    ).toContain('status_line_provider = "default"')
  })

  it('preserves the official agy product in imported samples', () => {
    expect(
      parsePayload('agy', '{"product":"antigravity","version":"1.2.3"}')
    ).toEqual({ product: 'antigravity', version: '1.2.3' })
  })

  it.each(['powershell.exe', 'pwsh.exe'])(
    'renders model effort once in native titles with %s',
    runtime => {
      const draft = titleOnly(defaultDraft('agy'), 'model')
      for (const name of ['Gemini', 'Gemini (High)']) {
        const result = runShell(
          generateOutput('agy', draft).request.titleScript as string,
          {
            model: { display_name: name, effort: 'high' },
            agent_state: 'idle',
          },
          runtime
        )
        expect(result).toBe('Gemini · High')
      }
    },
    30000
  )

  it.each(['agy', 'claude'] as const)(
    'filters control characters before writing an OSC title for %s',
    cli => {
      const draft = titleOnly(
        defaultDraft(cli),
        cli === 'agy' ? 'convTitle' : 'sessionName'
      )
      draft.agyTitleMode = 'osc'
      const generated = generateOutput(cli, draft).request.script as string
      const writes = generated.match(/^.*\[Console\]::Title = \$winTitle.*$/gm)
      expect(writes).toHaveLength(1)
      const captured = captureTitle(generated)
      const value = 'X\u0007\u001b[31mY\u0085Z'
      const output = runShell(captured, {
        model: {},
        agent_state: 'idle',
        conversation_title: value,
        session_name: value,
      })
      const encoded = /^TITLE:(.+)$/m.exec(output)?.[1] as string
      expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe('X  [31mY Z')
    }
  )

  it('renders official GitHub and GitLab PR kinds', () => {
    const draft = defaultDraft('claude')
    draft.modules = draft.modules.map(item => ({
      ...item,
      row: item.id === 'pullRequest' ? 1 : 0,
      showIcon: false,
    }))
    const script = generateOutput('claude', draft).request.script as string
    expect(
      runShell(script, {
        model: {},
        pr: { number: 42, review_state: 'approved' },
      })
    ).toBe('PR#42 approved')
    expect(
      runShell(script, { model: {}, pr: { number: 42, kind: 'mr' } })
    ).toBe('MR#42')
    expect(
      preview('claude', draft)
        .rows.flat()
        .map(token => token.text)
        .join('')
        .trim()
    ).toBe('PR#42 approved')
  }, 30000)
})

describe('official field coverage and migration', () => {
  it.each([
    ['agy', agyFixture],
    ['claude', claudeFixture],
    ['codex', codexFixture],
  ] as const)(
    'retains every documented field in the independent %s fixture',
    (cli, fixture) => {
      expect(parsePayload(cli, JSON.stringify(fixture))).toEqual(fixture)
      function paths(value: unknown, prefix = ''): string[] {
        if (value === null || typeof value !== 'object') return [prefix]
        return Object.entries(value).flatMap(([key, child]) =>
          paths(
            child,
            [
              prefix,
              Array.isArray(value)
                ? '[]'
                : prefix === 'quota' || prefix === 'prompt_cache.miss_causes'
                  ? '*'
                  : key,
            ]
              .filter(Boolean)
              .join('.')
          )
        )
      }
      expect(officialFields[cli].map(field => field.path).sort()).toEqual(
        [...new Set(paths(fixture))].sort()
      )
      const draft = defaultDraft(cli)
      expect(new Set(draft.modules.map(item => item.id)).size).toBe(
        draft.modules.length
      )
      for (const field of officialFields[cli]) {
        expect(
          draft.modules.find(item => item.id === field.id)?.row,
          field.path
        ).toBe(0)
        if (cli !== 'codex')
          expect(
            draft.titleItems.find(item => item.id === field.id)?.enabled,
            field.path
          ).toBe(false)
      }
    }
  )

  it('redacts private array members and nested identities without dropping numeric details', () => {
    const agy = parsePayload('agy', JSON.stringify(agyFixture), true)
    expect(agy.subagents).toEqual([
      { name: '[redacted]', role: '[redacted]', status: 'running' },
      { name: '[redacted]', role: '[redacted]', status: 'completed' },
    ])
    expect(agy.quota).toEqual(agyFixture.quota)
    const claude = parsePayload('claude', JSON.stringify(claudeFixture), true)
    expect(claude.workspace).toMatchObject({
      added_dirs: ['[redacted]', '[redacted]'],
      repo: { host: '[redacted]', owner: '[redacted]', name: '[redacted]' },
    })
    expect(claude.prompt_cache).toEqual(claudeFixture.prompt_cache)
    const codex = parsePayload('codex', JSON.stringify(codexFixture), true)
    expect(codex.thread).toMatchObject({ id: '[redacted]', name: '[redacted]' })
    expect(codex.account).toMatchObject({
      workspace: { headline: '[redacted]' },
    })
  })

  it('formats zero false signed values and identified collection entries', () => {
    expect(officialValue(agyFixture, 'cost.subagent_usd')).toBe('0')
    expect(officialValue(agyFixture, 'sandbox.enabled')).toBe('false')
    expect(
      officialValue(
        claudeFixture,
        'prompt_cache.last_miss_cause.system_char_delta'
      )
    ).toBe('-120')
    expect(officialValue(agyFixture, 'quota.*.disabled')).toBe(
      'gemini-weekly=true, new-pool=false'
    )
    expect(officialValue(agyFixture, 'subagents.[].name')).toBe(
      '1=explorer, 2=reviewer'
    )
    expect(officialValue(claudeFixture, 'workspace.added_dirs.[]')).toBe(
      '1=C:/one, 2=C:/two'
    )
    expect(
      officialValue(
        codexFixture,
        'account.rate_limits.[].secondary_limit.resets_at'
      )
    ).toBe('')
    expect(officialValue({}, 'prompt_cache.misses')).toBe('')
    expect(officialValue({ subagents: [] }, 'subagents.[].name')).toBe('')
    expect(officialValue({ quota: {} }, 'quota.*.disabled')).toBe('')
  })

  it('validates signed deltas and bounded dictionaries at the import boundary', () => {
    expect(
      parsePayload(
        'claude',
        '{"prompt_cache":{"last_miss_cause":{"system_char_delta":-120}}}'
      )
    ).toEqual({
      prompt_cache: { last_miss_cause: { system_char_delta: -120 } },
    })
    for (const value of [-1, '2', true])
      expect(() =>
        parsePayload(
          'claude',
          JSON.stringify({ prompt_cache: { misses: value } })
        )
      ).toThrow('expected number')
    const make = (count: number) =>
      JSON.stringify({
        prompt_cache: {
          miss_causes: Object.fromEntries(
            Array.from({ length: count }, (_, i) => [`cause-${i}`, i])
          ),
        },
      })
    expect(
      Object.keys(
        (
          parsePayload('claude', make(256)).prompt_cache as {
            miss_causes: object
          }
        ).miss_causes
      )
    ).toHaveLength(256)
    expect(() => parsePayload('claude', make(257))).toThrow('dictionary keys')
    for (const length of [255, 256])
      expect(
        parsePayload(
          'claude',
          JSON.stringify({
            prompt_cache: { miss_causes: { ['x'.repeat(length)]: 0 } },
          })
        )
      ).toHaveProperty('prompt_cache')
    for (const length of [257, 258])
      expect(() =>
        parsePayload(
          'claude',
          JSON.stringify({
            prompt_cache: { miss_causes: { ['x'.repeat(length)]: 0 } },
          })
        )
      ).toThrow('dictionary keys')
    expect(() =>
      parsePayload(
        'claude',
        JSON.stringify({ prompt_cache: { miss_causes: { ['x\u001b']: 1 } } })
      )
    ).toThrow('dictionary keys')
    expect(
      parsePayload(
        'claude',
        '{"prompt_cache":{"miss_causes":{"__proto__":2,"constructor":1}}}'
      )
    ).toEqual(
      JSON.parse(
        '{"prompt_cache":{"miss_causes":{"__proto__":2,"constructor":1}}}'
      )
    )
  })

  it('migrates legacy titles and retains existing custom styles while appending disabled fields', () => {
    const original = defaultDraft('codex')
    original.customStyles.bar = {
      full: '=',
      empty: '.',
      length: 13,
      prefix: '<',
      suffix: '>',
      showPercentage: false,
    }
    original.customStyles.barPresets = [
      { name: 'My bar', value: { ...original.customStyles.bar } },
    ]
    original.customStyles.borderPresets = [
      { name: 'My border', value: ['+', '+', '+', '+', '=', '!'] },
    ]
    original.titleItems = [
      { id: 'spinner', name: '', desc: '', enabled: true },
      { id: 'project', name: '', desc: '', enabled: true },
      { id: 'thread', name: '', desc: '', enabled: false },
    ]
    const migrated = readDraft('codex', JSON.stringify(original))
    expect(
      migrated.titleItems.slice(0, 3).map(item => [item.id, item.enabled])
    ).toEqual([
      ['activity', true],
      ['project-name', true],
      ['thread-title', false],
    ])
    expect(migrated.titleItems.map(item => item.id).sort()).toEqual(
      [...officialTitleIds].sort()
    )
    expect(migrated.titleItems.slice(3).every(item => !item.enabled)).toBe(true)
    expect(migrated.customStyles).toEqual(original.customStyles)
    expect(readDraft('codex', JSON.stringify(migrated))).toEqual(migrated)
    for (const enabled of [false, true]) {
      const {
        claudeTitleMode: _mode,
        terminalTitleFromRename: _rename,
        terminalProgressBarEnabled: _progress,
        ...legacy
      } = defaultDraft('claude')
      const result = readDraft(
        'claude',
        JSON.stringify({
          ...legacy,
          oscTitleSync: enabled,
          modules: legacy.modules.filter(item => !item.id.startsWith('data:')),
        })
      )
      expect(result.claudeTitleMode).toBe(enabled ? 'osc' : 'unmanaged')
      expect(result.terminalTitleFromRename).toBeNull()
      expect(result.terminalProgressBarEnabled).toBeNull()
      expect(
        result.modules
          .filter(item => item.id.startsWith('data:'))
          .every(item => item.row === 0)
      ).toBe(true)
    }
  })

  it('exports paused agy and explicit Claude native settings without OSC output', () => {
    const agy = defaultDraft('agy')
    agy.agyTitleMode = 'paused'
    const output = generateOutput('agy', agy)
    expect(output.request.titleScript).toBeNull()
    expect(output.request.oscTitle).toBe(false)
    expect(
      JSON.parse(
        output.sources.find(source => source.language === 'json')
          ?.text as string
      ).title
    ).toEqual({ enabled: false })
    const claude = defaultDraft('claude')
    claude.claudeTitleMode = 'native'
    claude.terminalTitleFromRename = false
    claude.terminalProgressBarEnabled = false
    claude.hideVimIndicator = false
    const native = generateOutput('claude', claude)
    expect(native.request.oscTitle).toBe(false)
    expect(
      JSON.parse(
        native.sources.find(source => source.language === 'json')
          ?.text as string
      )
    ).toMatchObject({
      env: { CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '0' },
      terminalTitleFromRename: false,
      terminalProgressBarEnabled: false,
      statusLine: { hideVimModeIndicator: false },
    })
    claude.claudeTitleMode = 'disabled'
    expect(generateOutput('claude', claude).request.oscTitle).toBe(false)
    expect(
      generateOutput('claude', claude).request.terminalTitleFromRename
    ).toBeNull()
  })

  it('previews all Codex title items with official activity separators', () => {
    const draft = defaultDraft('codex')
    expect(draft.titleItems.map(item => item.id).sort()).toEqual(
      [...officialTitleIds].sort()
    )
    expect([...nativeFields].sort()).toEqual([...officialStatusIds].sort())
    draft.titleItems = [
      'app-name',
      'activity',
      'project-name',
      'reasoning',
    ].map(id => ({ id, name: id, desc: id, enabled: true }))
    draft.sim.state = 'WORKING'
    expect(preview('codex', draft).title).toBe('codex ⠋ my-workspace | High')
    draft.sim.state = 'READY'
    expect(preview('codex', draft).title).toBe('codex | my-workspace | High')
    draft.sim.scenario = 'missing'
    draft.titleItems = ['thread-name', 'thread-title', 'context-used'].map(
      id => ({ id, name: '', desc: '', enabled: true })
    )
    expect(preview('codex', draft).title).toBe('0198a26c…')
    draft.titleItems = []
    expect(generateOutput('codex', draft).request.titleFields).toEqual([])
    expect(preview('codex', draft).title).toBe('')
  })

  it('reports optional collection fields and preserves zero and false in diagnostics', () => {
    expect(payloadCapabilities('agy', agyFixture)).toContainEqual({
      field: 'cost.subagent_usd',
      provided: true,
    })
    expect(payloadCapabilities('agy', agyFixture)).toContainEqual({
      field: 'quota.*.disabled',
      provided: true,
    })
    expect(payloadCapabilities('codex', codexFixture)).toContainEqual({
      field: 'account.rate_limits.[].secondary_limit.resets_at',
      provided: false,
    })
    expect(payloadCapabilities('claude', claudeFixture)).toContainEqual({
      field: 'fast_mode',
      provided: true,
    })
    expect(
      payloadCapabilities('claude', { workspace: { added_dirs: [] } })
    ).toContainEqual({ field: 'workspace.added_dirs.[]', provided: false })
  })

  it('keeps optional settings absent and rejects invalid title options at the draft boundary', () => {
    const draft = defaultDraft('claude')
    draft.claudeTitleMode = 'unmanaged'
    const output = generateOutput('claude', draft)
    const settings = JSON.parse(
      output.sources.find(source => source.language === 'json')?.text as string
    )
    expect(settings).not.toHaveProperty('env')
    expect(settings).not.toHaveProperty('terminalTitleFromRename')
    expect(settings).not.toHaveProperty('terminalProgressBarEnabled')
    expect(output.request.oscTitle).toBe(false)
    for (const invalid of [
      { claudeTitleMode: 'unknown' },
      { agyTitleMode: 'disabled' },
      { terminalTitleFromRename: 'false' },
      { terminalProgressBarEnabled: 0 },
    ])
      expect(() =>
        readDraft('claude', JSON.stringify({ ...draft, ...invalid }))
      ).toThrow('Invalid statusline draft')
  })
})

describe('official fields in generated runtimes', () => {
  it.each(['powershell.exe', 'pwsh.exe'])(
    'renders collections and missing values in both shell surfaces with %s',
    runtime => {
      for (const [cli, payload, paths, expected] of [
        [
          'agy',
          agyFixture,
          [
            'cost.estimated',
            'quota.*.disabled',
            'subagents.[].role',
            'cost.subagent_usd',
          ],
          [
            'true',
            'gemini-weekly=true, new-pool=false',
            '1=research, 2=review',
            '0',
          ],
        ],
        [
          'claude',
          claudeFixture,
          [
            'workspace.added_dirs.[]',
            'prompt_cache.last_miss_cause.system_char_delta',
            'prompt_cache.miss_causes.*',
            'fast_mode',
          ],
          [
            '1=C:/one, 2=C:/two',
            '-120',
            'likely_server_side=0, tools_changed=2',
            'false',
          ],
        ],
      ] as const) {
        const draft = defaultDraft(cli)
        draft.claudeTitleMode = 'unmanaged'
        draft.useColors = false
        draft.presentation.adaptiveLayout = false
        draft.modules = draft.modules.map(item => ({
          ...item,
          row: paths.findIndex(path => item.id === `data:${path}`) + 1,
          showIcon: false,
        }))
        draft.rowCount = paths.length
        const script = generateOutput(cli, draft).request.script as string
        expect(runShell(script, payload, runtime).split(/\r?\n/)).toEqual(
          expected
        )
        expect(runShell(script, { model: null }, runtime)).toBe('')
        draft.titleItems = paths.map(path => ({
          id: `data:${path}`,
          name: '',
          desc: '',
          enabled: true,
        }))
        if (cli === 'agy')
          expect(
            runShell(
              generateOutput(cli, draft).request.titleScript as string,
              payload,
              runtime
            )
          ).toBe(expected.join(' · '))
        else {
          draft.claudeTitleMode = 'osc'
          const rendered = runShell(
            captureTitle(generateOutput(cli, draft).request.script as string),
            payload,
            runtime
          )
          const encoded = /^TITLE:(.+)$/m.exec(rendered)?.[1] as string
          expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe(
            expected.join(' · ')
          )
        }
      }
    },
    30000
  )

  it('renders Codex snapshot metadata and integer token formatting', () => {
    const draft = defaultDraft('codex')
    draft.mode = 'mcp'
    draft.asyncGit = false
    const ids = [
      'data:config.profile',
      'data:thread.approval.reviewer',
      'data:thread.usage.cost.total_credits',
      'data:account.rate_limits.[].primary_limit.window_minutes',
      'context',
    ]
    draft.modules = ids.map(id => ({
      ...(draft.modules.find(
        item => item.id === id
      ) as Draft['modules'][number]),
      row: 1,
      showIcon: false,
    }))
    const directory = mkdtempSync(join(tmpdir(), 'studio-official-python-'))
    try {
      const file = join(directory, 'render.py')
      writeFileSync(
        file,
        generateOutput('codex', draft).request.script as string
      )
      const run = spawnSync('python.exe', [file, '--diagnostic'], {
        windowsHide: true,
        input: JSON.stringify(codexFixture),
        encoding: 'utf8',
        timeout: 10000,
      })
      expect(run.status, run.stderr).toBe(0)
      expect(JSON.parse(run.stdout).text).toBe(
        'dev | auto-review | 0 | 1=300 | 42% · 56k'
      )
      expect(readdirSync(directory)).toEqual(['render.py'])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('official field capture privacy', () => {
  it.each([
    ['agy', 'powershell.exe', agyFixture],
    ['agy', 'pwsh.exe', agyFixture],
    ['claude', 'powershell.exe', claudeFixture],
    ['claude', 'pwsh.exe', claudeFixture],
    ['codex', 'python.exe', codexFixture],
  ] as const)(
    'captures new fields without leaking identities in %s with %s',
    (cli, runtime, payload) => {
      const directory = mkdtempSync(join(tmpdir(), 'studio-official-capture-'))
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
          JSON.stringify({ expires: Math.floor(Date.now() / 1000) + 60 })
        )
        const file = join(
          directory,
          cli === 'codex' ? 'capture.py' : 'capture.ps1'
        )
        const script =
          cli === 'codex'
            ? `import json, time, sys\nfrom pathlib import Path\n${pythonCapture}\n_capture(json.load(sys.stdin))`
            : `\ufeff$ErrorActionPreference = 'Stop'\n${shellPayload}\n${shellCapture(cli)}`
        writeFileSync(file, script)
        const run = spawnSync(
          runtime,
          cli === 'codex' ? [file] : ['-NoProfile', '-File', file],
          {
            windowsHide: true,
            input: JSON.stringify(payload),
            encoding: 'utf8',
            timeout: 10000,
          }
        )
        expect(run.status, run.stderr).toBe(0)
        expect(readdirSync(root)).toEqual(['captured'])
        const text = readFileSync(join(root, 'captured/sample.json'), 'utf8')
        const sample = parsePayload(cli, text)
        expect(text).not.toMatch(
          /C:\/|user@example|Refactor|group\/subgroup|session-1|thread-1|prompt-1/
        )
        if (cli === 'agy') {
          expect(sample.subagents).toEqual([
            { name: '[redacted]', role: '[redacted]', status: 'running' },
            { name: '[redacted]', role: '[redacted]', status: 'completed' },
          ])
          expect(sample.quota).toEqual(agyFixture.quota)
          expect(sample.cost).toEqual({
            total_usd: 0.42,
            subagent_usd: 0,
            estimated: true,
          })
        } else if (cli === 'claude') {
          expect(sample.workspace).toMatchObject({
            added_dirs: ['[redacted]', '[redacted]'],
            repo: {
              host: '[redacted]',
              owner: '[redacted]',
              name: '[redacted]',
            },
          })
          expect(sample.prompt_cache).toMatchObject({
            last_miss_cause: {
              causes: ['tools_changed', 'system_prompt_changed'],
              system_char_delta: -120,
            },
            miss_causes: { tools_changed: 2, likely_server_side: 0 },
          })
          expect(sample.fast_mode).toBe(false)
        } else {
          expect(sample.thread).toMatchObject({
            id: '[redacted]',
            name: '[redacted]',
            usage: { cost: { total_cost_usd: 0, total_credits: 0 } },
          })
          expect(sample.account).toMatchObject({
            workspace: { headline: '[redacted]' },
            rate_limits: [
              {
                primary_limit: { used_percent: 125 },
                secondary_limit: { resets_at: null },
              },
            ],
          })
          expect(sample.config).toEqual({
            profile: 'dev',
            statusline_items: ['model', 'context-remaining'],
          })
        }
        const invalidRoot = join(base, 'request-invalid')
        mkdirSync(join(invalidRoot, 'pending'), { recursive: true })
        writeFileSync(
          join(base, 'current.json'),
          JSON.stringify('request-invalid')
        )
        writeFileSync(
          join(invalidRoot, 'pending/request.json'),
          JSON.stringify({ expires: Math.floor(Date.now() / 1000) + 60 })
        )
        const invalid = spawnSync(
          runtime,
          cli === 'codex' ? [file] : ['-NoProfile', '-File', file],
          {
            windowsHide: true,
            input: JSON.stringify(
              cli === 'codex'
                ? { thread: { usage: 'secret-invalid-object' } }
                : { context_window: 'secret-invalid-object' }
            ),
            encoding: 'utf8',
            timeout: 10000,
          }
        )
        expect(invalid.status).toBe(1)
        expect(readdirSync(invalidRoot)).toEqual(['failed'])
        expect(readdirSync(join(invalidRoot, 'failed'))).toEqual([
          'error.txt',
          'request.json',
        ])
        expect(
          readFileSync(join(invalidRoot, 'failed/error.txt'), 'utf8')
        ).toBe('Capture failed; validate the provider payload and retry.')
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    },
    30000
  )
})
