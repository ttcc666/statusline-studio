/// <reference types="node" />
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Cli } from '@/lib/tauri-bindings'
import {
  defaultDraft,
  generateOutput,
  nativeFields,
  readDraft,
  type Draft,
} from './model'
import { borderCharacters, codexColors, validLink } from './capabilities'
import { ansiRows, codexUiRows } from './diagnostic-ui'
import { frameRows, layoutBudget, textWidth } from './layout'
import { preview, type Token } from './preview'

const text = (rows: Token[][]) =>
  rows.map(row => row.map(token => token.text).join(''))
const runtimes = [
  'powershell.exe',
  'C:/Program Files/PowerShell/7/pwsh.exe',
] as const

function draftFor(cli: Cli, ids = [cli === 'codex' ? 'model' : 'modelName']) {
  const draft = defaultDraft(cli)
  draft.mode = 'mcp'
  draft.oscTitleSync = false
  draft.claudeTitleMode = 'unmanaged'
  draft.agyTitleMode = 'unmanaged'
  draft.asyncGit = false
  draft.presentation.adaptiveLayout = false
  draft.presentation.healthColors = false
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
  runtime: string = runtimes[0],
  env: Record<string, string> = {},
  success = true
) {
  const directory = mkdtempSync(join(tmpdir(), 'studio-capabilities-'))
  try {
    const file = join(
      directory,
      cli === 'codex' ? 'generated.py' : 'generated.ps1'
    )
    writeFileSync(
      file,
      (cli === 'codex' ? '' : '\ufeff') +
        generateOutput(cli, draft).request.script
    )
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      COLUMNS: String(draft.sim.columns),
      LINES: String(draft.sim.terminalLines),
      ...env,
    }
    if (!('NO_COLOR' in env)) delete environment.NO_COLOR
    const result = spawnSync(
      cli === 'codex' ? 'python.exe' : runtime,
      cli === 'codex'
        ? ['-u', file, '--diagnostic']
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
        cwd: directory,
        env: environment,
        input: JSON.stringify(payload),
        encoding: 'utf8',
        timeout: 10000,
      }
    )
    expect(result.error).toBeUndefined()
    if (success) {
      expect(result.stderr).toBe('')
      expect(result.status).toBe(0)
    } else expect(result.status).not.toBe(0)
    expect(readdirSync(directory)).toEqual([
      cli === 'codex' ? 'generated.py' : 'generated.ps1',
    ])
    return result
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('complete statusline capabilities', () => {
  for (const cli of ['agy', 'claude'] as const)
    for (const runtime of runtimes)
      it(`renders custom border and progress characters safely in ${cli} with ${runtime.includes('pwsh') ? 'PowerShell 7' : 'PowerShell 5'}`, () => {
        const draft = draftFor(cli, [
          cli === 'agy' ? 'context' : 'contextUsed',
          cli === 'agy' ? 'quota' : 'limitWeekly',
        ])
        draft.border.style = 'custom'
        draft.border.paddingX = 0
        draft.customStyles.border = ['a', 'b', 'c', 'd', '=', '!']
        draft.presentation.barStyle = 'custom'
        draft.customStyles.bar = {
          full: "'",
          empty: '`',
          length: 5,
          prefix: '$(throw)',
          suffix: '"\\',
          showPercentage: false,
        }
        draft.sim.context = 40
        draft.sim.weekly = 100
        draft.sim.tokens = 56
        draft.quotaPool = 'gemini-argon-wtu'
        const payload = {
          terminal_width: draft.sim.columns,
          context_window: {
            used_percentage: 40,
            current_usage: { input_tokens: 56000 },
          },
          rate_limits: { seven_day: { used_percentage: 0 } },
          quota: { 'gemini-argon-wtu-weekly': { remaining_fraction: 1 } },
        }
        const actual = text(
          ansiRows(execute(cli, draft, payload, runtime).stdout)
        )
        expect(actual).toEqual(text(preview(cli, draft).rows))
        expect(actual[1]).toContain('$(throw)' + "''" + '```' + '"\\ · 56k')
        expect(actual[1]).not.toContain('%')
        expect(actual[0]).toMatch(/^a=+b$/)
        expect(actual[2]).toMatch(/^c=+d$/)
        expect(new Set(actual.map(textWidth)).size).toBe(1)
        draft.customStyles.bar.showPercentage = true
        const visible = text(
          ansiRows(execute(cli, draft, payload, runtime).stdout)
        )
        expect(visible).toEqual(text(preview(cli, draft).rows))
        expect(visible[1]).toContain('40% · 56k')
        expect(visible[1]).toContain('100%')
        draft.sim.columns = 12
        payload.terminal_width = 12
        expect(
          text(ansiRows(execute(cli, draft, payload, runtime).stdout))
        ).toEqual(text(preview(cli, draft).rows))
      }, 20000)

  it('renders custom Codex progress decorations and hidden percentages in Python', () => {
    const draft = draftFor('codex', ['context', 'limitWeekly'])
    draft.presentation.barStyle = 'custom'
    draft.customStyles.bar = {
      full: "'",
      empty: '`',
      length: 5,
      prefix: '$(throw)',
      suffix: '"\\',
      showPercentage: false,
    }
    draft.sim.context = 40
    draft.sim.weekly = 100
    draft.sim.tokens = 56.5
    const payload = {
      thread: {
        usage: { context: { used_percentage: 40, used_tokens: 56500 } },
      },
      account: {
        rate_limits: [
          { limit_id: 'codex', secondary_limit: { used_percent: 0 } },
        ],
      },
    }
    for (const showPercentage of [false, true]) {
      draft.customStyles.bar.showPercentage = showPercentage
      const result = JSON.parse(execute('codex', draft, payload).stdout)
      const actual = text(codexUiRows(result.ui))
      expect(actual).toEqual(text(preview('codex', draft).rows))
      expect(actual[0]).toContain('$(throw)' + "''" + '```' + '"\\')
      expect(actual[0]?.includes('40%')).toBe(showPercentage)
      expect(actual[0]?.includes('100%')).toBe(showPercentage)
    }
  })

  it('migrates old drafts and round trips each CLI capability without changing old output', () => {
    for (const cli of ['agy', 'claude', 'codex'] as const) {
      const original = defaultDraft(cli)
      const saved = JSON.parse(JSON.stringify(original))
      for (const key of [
        'rowCount',
        'border',
        'agyStatus',
        'wrap',
        'autoHeight',
        'reserveRows',
      ])
        Reflect.deleteProperty(saved, key)
      delete saved.sim.terminalLines
      const migrated = readDraft(cli, JSON.stringify(saved))
      expect(preview(cli, migrated)).toEqual(preview(cli, original))
      expect(migrated.agyStatus).toEqual({
        enabled: null,
        stack: null,
        padding: null,
      })
      migrated.rowCount = 4
      migrated.border = {
        style: 'rounded',
        scope: 'row',
        paddingX: 2,
        paddingY: 1,
        width: 'terminal',
        color: '#abcdef',
      }
      migrated.wrap = 'nowrap'
      migrated.gap = 100
      migrated.autoHeight = true
      migrated.sim.terminalLines = 60
      migrated.agyStatus = { enabled: false, stack: true, padding: 2 }
      migrated.modules = migrated.modules.map(module => ({
        ...module,
        weight: 'bold',
        italic: true,
        underline: true,
        href: 'https://example.com/中文?x=1&y=2',
        linkTitle: 'details',
      }))
      expect(readDraft(cli, JSON.stringify(migrated))).toEqual(migrated)
      expect(
        readDraft(cli, JSON.stringify({ ...migrated, mode: 'native' })).modules
      ).toEqual(migrated.modules)
    }
  })

  it('rejects invalid colors links row indices and unsafe gaps at the draft and export boundaries', () => {
    for (const cli of ['agy', 'claude', 'codex'] as const) {
      const base = draftFor(cli)
      for (const change of [
        { gap: -1 },
        { gap: 1.5 },
        { gap: Number.MAX_SAFE_INTEGER + 1 },
        { rowCount: 0 },
        { rowCount: 129 },
        { wrap: 'auto' },
        { sepColor: 'invalid' },
        { border: null },
        { agyStatus: null },
        { border: { ...base.border, style: '__proto__' } },
        { sim: { ...base.sim, columns: 1000000 } },
        { border: { ...base.border, paddingX: -1 } },
      ]) {
        expect(() =>
          readDraft(cli, JSON.stringify({ ...base, ...change }))
        ).toThrow()
      }
      for (const value of [
        'javascript:alert(1)',
        'file:///C:/secret',
        'https:example.com',
        'https://a/\u001b',
        'https://a/' + '中'.repeat(2800),
      ]) {
        const draft = {
          ...base,
          modules: base.modules.map((module, index) =>
            index === 0 ? { ...module, href: value } : module
          ),
        }
        expect(() => generateOutput(cli, draft)).toThrow()
      }
      expect(() =>
        readDraft(
          cli,
          JSON.stringify({
            ...base,
            modules: [{ ...base.modules[0], row: 129 }],
          })
        )
      ).toThrow()
    }
    const prefix = 'https://example.com/'
    expect(validLink(prefix + 'a'.repeat(8191 - prefix.length))).toBe(true)
    expect(validLink(prefix + 'a'.repeat(8192 - prefix.length))).toBe(true)
    expect(validLink(prefix + 'a'.repeat(8193 - prefix.length))).toBe(false)
  })

  it('exports agy optional settings and all 33 native Codex fields without MCP styles', () => {
    const agy = draftFor('agy')
    const settings = () =>
      JSON.parse(
        generateOutput('agy', agy).sources.find(
          source => source.language === 'json'
        )?.text ?? ''
      ).statusLine
    expect(settings()).not.toHaveProperty('enabled')
    expect(settings()).not.toHaveProperty('stack_with_default')
    expect(settings()).not.toHaveProperty('padding')
    for (const enabled of [false, true])
      for (const stack of [false, true])
        for (const padding of [0, 5, 255]) {
          agy.agyStatus = { enabled, stack, padding }
          expect(settings()).toMatchObject({
            enabled,
            stack_with_default: stack,
            padding,
          })
          expect(generateOutput('agy', agy).request).toMatchObject({
            agyEnabled: enabled,
            agyStack: stack,
            agyPadding: padding,
          })
        }
    const codex = defaultDraft('codex')
    codex.native = [...nativeFields].reverse()
    codex.border.style = 'double'
    expect(codex.native).toHaveLength(33)
    expect(generateOutput('codex', codex).request.statusFields).toEqual(
      [...nativeFields].reverse()
    )
    expect(generateOutput('codex', codex).sources[0].text).not.toMatch(
      /border|wrap|background|weight/
    )
    codex.native = []
    expect(generateOutput('codex', codex).sources[0].text).toContain(
      'status_line = []'
    )
  })

  it('exports Claude refresh padding and Vim options independently of script height', () => {
    const draft = draftFor('claude')
    for (const refreshInterval of [0, 1, 7])
      for (const hideVimIndicator of [false, true]) {
        Object.assign(draft, {
          refreshInterval,
          hideVimIndicator,
          padding: 3,
          autoHeight: true,
        })
        const status = JSON.parse(
          generateOutput('claude', draft).sources.find(
            source => source.language === 'json'
          )?.text ?? ''
        ).statusLine
        expect(status.padding).toBe(3)
        expect(status.refreshInterval).toBe(refreshInterval || undefined)
        expect(status.hideVimModeIndicator).toBe(hideVimIndicator)
        expect(status).not.toHaveProperty('height')
      }
  })

  it('parses every Codex node with inherited styles nested rows nulls and exact gap values', () => {
    const rows = codexUiRows({
      type: 'row',
      props: { gap: 9007199254740991, background: 'surface', wrap: 'wrap' },
      children: [
        null,
        {
          type: 'bold',
          children: [
            {
              type: 'italic',
              children: [
                {
                  type: 'underline',
                  children: [
                    {
                      type: 'link',
                      props: { href: 'https://example.com', title: 'docs' },
                      children: [
                        {
                          type: 'text',
                          props: { color: 'status-model' },
                          children: ['hello'],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: 'row',
          props: { gap: 0, wrap: 'nowrap' },
          children: [
            'a',
            {
              type: 'text',
              props: { weight: 'normal', italic: false, underline: false },
              children: ['b'],
            },
          ],
        },
      ],
    })
    expect(rows[0]?.[0]).toMatchObject({ wrap: 'wrap', background: 'surface' })
    const first = rows[0]?.[0]?.children?.[0]
    expect(first?.text).toBe('hello')
    let leaf = first
    while (leaf?.children) leaf = leaf.children[0]
    expect(leaf).toMatchObject({
      weight: 'bold',
      italic: true,
      underline: true,
      color: 'status-model',
      background: 'surface',
      href: 'https://example.com',
      linkTitle: 'docs',
    })
    expect(rows[0]?.[0]?.children?.[1]).toMatchObject({
      text: 'ab',
      gap: Number.MAX_SAFE_INTEGER,
      wrap: 'nowrap',
    })
    expect(rows[0]?.[0]?.children?.[1]?.children?.[1]).toMatchObject({
      weight: 'normal',
      italic: false,
      underline: false,
      gap: 0,
    })
    expect(codexUiRows(null)).toEqual([])
    expect(text(codexUiRows('plain'))).toEqual(['plain'])
    for (const color of [...codexColors, '#abcdef']) {
      expect(
        codexUiRows({ type: 'text', props: { color }, children: ['x'] })[0]?.[0]
          ?.color
      ).toBe(color)
    }
  })

  it('enforces Codex JSON node depth text and property limits at exact boundaries', () => {
    const nested = (depth: number): unknown =>
      depth === 0 ? 'x' : { type: 'bold', children: [nested(depth - 1)] }
    expect(text(codexUiRows(nested(16)))).toEqual(['x'])
    expect(() => codexUiRows(nested(17))).toThrow('depth')
    expect(
      codexUiRows({ type: 'text', children: Array(255).fill('') })[0]?.[0]
        ?.children
    ).toHaveLength(255)
    expect(() =>
      codexUiRows({ type: 'text', children: Array(256).fill('') })
    ).toThrow('node')
    expect(text(codexUiRows('x'.repeat(16384)))[0]).toHaveLength(16384)
    expect(() => codexUiRows('中'.repeat(5462))).toThrow('text')
    const link = {
      type: 'link',
      props: { href: 'https://example.com', title: '' },
      children: [],
    }
    const size = new TextEncoder().encode(JSON.stringify(link)).length
    link.props.title = 'x'.repeat(65536 - size)
    expect(codexUiRows(link)[0]?.[0]?.linkTitle).toHaveLength(65536 - size)
    link.props.title += 'x'
    expect(() => codexUiRows(link)).toThrow('64 KiB')
    for (const invalid of [
      false,
      {},
      { type: 'column', children: [] },
      { type: 'row', props: { gap: -1 }, children: [] },
      { type: 'link', props: { href: 'file:///x' }, children: [] },
      { type: 'text', props: { color: 'invalid' }, children: [] },
      { type: 'text', props: { weight: 'heavy' }, children: [] },
    ]) {
      expect(() => codexUiRows(invalid)).toThrow('Invalid')
    }
  })

  it('preserves ANSI combined styles links whitespace and explicit resets across lines', () => {
    const esc = '\x1b'
    const rows = ansiRows(
      `${esc}[38;2;1;2;3;48;2;4;5;6;1;3;4m${esc}]8;;https://example.com${esc}\\中${esc}]8;;${esc}\\${esc}[0m | \n\n`
    )
    expect(rows).toEqual([
      [
        {
          text: '中',
          color: '#010203',
          background: '#040506',
          weight: 'bold',
          italic: true,
          underline: true,
          href: 'https://example.com',
        },
        { text: ' | ' },
      ],
      [],
    ])
    expect(ansiRows('')).toEqual([])
  })

  it('aligns borders to terminal cells and shrinks padding before removing frames', () => {
    const draft = draftFor('claude')
    draft.border = {
      style: 'single',
      scope: 'block',
      color: '',
      paddingX: 1,
      paddingY: 1,
      width: 'content',
    }
    const content = [[{ text: 'ab' }], [{ text: '中' }]]
    expect(
      text(frameRows(content, draft, -1, layoutBudget(draft, -1, -1, 2)))
    ).toEqual(['┌────┐', '│    │', '│ ab │', '│ 中 │', '│    │', '└────┘'])
    expect(layoutBudget(draft, 3, 3, 2)).toEqual({
      framed: true,
      x: 0,
      y: 0,
      rows: 1,
      inner: 1,
    })
    expect(layoutBudget(draft, 2, 2, 2)).toEqual({
      framed: false,
      x: 0,
      y: 1,
      rows: 2,
      inner: 2,
    })
    draft.border.scope = 'row'
    expect(layoutBudget(draft, 10, 6, 2)).toEqual({
      framed: true,
      x: 1,
      y: 0,
      rows: 2,
      inner: 6,
    })
    expect(textWidth('中🙂e\u0301')).toBe(5)
  })

  for (const cli of ['agy', 'claude'] as const)
    for (const runtime of runtimes) {
      it(`renders all borders multirow Unicode and padding in ${cli} with ${runtime.includes('pwsh') ? 'PowerShell 7' : 'PowerShell 5'}`, () => {
        const idModule = cli === 'agy' ? 'modelSlug' : 'modelId'
        const draft = draftFor(cli, ['modelName', 'folder', idModule])
        draft.rowCount = 4
        draft.modules = draft.modules.map(module => ({
          ...module,
          row:
            module.id === 'folder'
              ? 4
              : module.id === idModule
                ? 3
                : module.row,
        }))
        draft.sim.model = 'Model 中🙂e\u0301'
        draft.sim.folder = 'fixture'
        const payload = {
          model: { display_name: draft.sim.model, id: draft.sim.modelId },
          workspace: { current_dir: 'C:/fixture' },
          terminal_width: 80,
        }
        draft.sim.columns = 80
        for (const style of Object.keys(
          borderCharacters
        ) as (keyof typeof borderCharacters)[])
          for (const scope of ['block', 'row'] as const) {
            draft.border = {
              style,
              scope,
              color: '#112233',
              paddingX: 2,
              paddingY: 1,
              width: 'content',
            }
            const actual = ansiRows(
              execute(cli, draft, payload, runtime).stdout
            )
            expect(text(actual)).toEqual(text(preview(cli, draft).rows))
            expect(text(actual).join('\n')).toContain(draft.sim.model)
            expect(text(actual).join('\n')).toContain('fixture')
            expect(text(actual).join('\n')).toContain(draft.sim.modelId)
            if (style === 'none') expect(actual).toHaveLength(3)
            if (style !== 'none' && scope === 'block')
              expect(new Set(text(actual).map(textWidth)).size).toBe(1)
          }
      }, 60000)

      it(`clips styled links and degrades narrow frames in ${cli} with ${runtime.includes('pwsh') ? 'PowerShell 7' : 'PowerShell 5'}`, () => {
        const draft = draftFor(cli)
        draft.border.style = 'rounded'
        draft.border.width = 'terminal'
        draft.useBg = true
        draft.bgColor = '#102030'
        draft.sim.model = 'Long中🙂e\u0301model'
        draft.modules = draft.modules.map(module => ({
          ...module,
          color: '#aabbcc',
          weight: 'bold',
          italic: true,
          underline: true,
          href: "https://example.com/中文?q='$(throw)&x=2",
        }))
        for (const columns of [0, 1, 4, 5, 7, 11, 30]) {
          draft.sim.columns = columns
          const output = execute(
            cli,
            draft,
            {
              model: { display_name: draft.sim.model },
              terminal_width: columns,
            },
            runtime
          )
          const rows = ansiRows(output.stdout)
          expect(text(rows)).toEqual(text(preview(cli, draft).rows))
          if (columns >= 7 && cli === 'claude') {
            expect(output.stdout).toContain('\x1b]8;;https://')
            expect(output.stdout).toContain('\x1b]8;;\x1b\\')
            expect(
              rows
                .flat()
                .filter(token => /[│╭╮╰╯]/.test(token.text))
                .every(
                  token => !token.href && !token.italic && !token.underline
                )
            ).toBe(true)
          }
          if (cli === 'agy') expect(output.stdout).not.toContain('\x1b]8;')
        }
        draft.sim.columns = 30
        const noColor = execute(
          cli,
          draft,
          { model: { display_name: draft.sim.model }, terminal_width: 30 },
          runtime,
          { NO_COLOR: '1' }
        )
        expect(noColor.stdout).not.toMatch(/38;2|48;2/)
        expect(
          ansiRows(noColor.stdout)
            .flat()
            .some(
              token =>
                token.weight === 'bold' && token.italic && token.underline
            )
        ).toBe(true)
        draft.modules = draft.modules.map(module => ({ ...module, row: 0 }))
        expect(execute(cli, draft, {}, runtime).stdout).toBe('')
      }, 60000)
    }

  it('budgets Claude height including frames while preserving unknown height and disabled limits', () => {
    const draft = draftFor('claude', ['modelName', 'folder'])
    draft.modules = draft.modules.map(module => ({
      ...module,
      row: module.id === 'folder' ? 2 : module.row,
    }))
    draft.sim.model = 'Model'
    draft.sim.folder = 'fixture'
    draft.border.style = 'double'
    draft.border.paddingY = 3
    draft.autoHeight = true
    draft.reserveRows = 8
    for (const scope of ['block', 'row'] as const)
      for (const lines of [0, 8, 9, 10, 11, 12, 14, 30]) {
        draft.border.scope = scope
        draft.sim.terminalLines = lines
        const rows = ansiRows(
          execute(
            'claude',
            draft,
            {
              model: { display_name: 'Model' },
              workspace: { current_dir: 'C:/fixture' },
            },
            runtimes[1]
          ).stdout
        )
        expect(text(rows)).toEqual(text(preview('claude', draft).rows))
        if (lines > 0)
          expect(rows.length).toBeLessThanOrEqual(Math.max(0, lines - 8))
      }
    draft.autoHeight = false
    draft.sim.terminalLines = 1
    expect(preview('claude', draft).rows.length).toBeGreaterThan(2)
    const budget = layoutBudget(draft, 10, -1, 0)
    expect(frameRows([], draft, 10, budget)).toEqual([])
  }, 60000)

  it('generates Codex colors style links gap wrap and empty UI through Python without side effects', () => {
    const draft = draftFor('codex', ['model', 'folder'])
    draft.gap = Number.MAX_SAFE_INTEGER
    draft.wrap = 'nowrap'
    draft.useBg = true
    draft.bgColor = 'surface'
    draft.sepColor = 'accent'
    draft.modules = draft.modules.map(module => ({
      ...module,
      color: 'status-model',
      weight: 'bold',
      italic: true,
      underline: true,
      href: "https://example.com/中文?q='$(throw)&x=2",
      linkTitle: '模型 details',
    }))
    const payload = {
      thread: {
        model: { display_name: 'Model' },
        workspace: { cwd: 'C:/fixture' },
      },
    }
    const result = JSON.parse(execute('codex', draft, payload).stdout)
    expect(result.ui.props).toEqual({
      gap: Number.MAX_SAFE_INTEGER,
      wrap: 'nowrap',
      background: 'surface',
    })
    expect(result.ui.children[0]).toMatchObject({
      type: 'link',
      props: {
        href: "https://example.com/中文?q='$(throw)&x=2",
        title: '模型 details',
      },
      children: [
        {
          type: 'text',
          props: {
            color: 'status-model',
            weight: 'bold',
            italic: true,
            underline: true,
          },
        },
      ],
    })
    expect(result.ui.children[1]).toMatchObject({
      type: 'text',
      props: { color: 'accent' },
    })
    expect(text(codexUiRows(result.ui))[0]).toContain('Model')
    for (const color of [...codexColors, '#abcdef', '']) {
      draft.modules = draft.modules.map(module => ({ ...module, color }))
      draft.bgColor = color
      draft.sepColor = color
      draft.sepChar = ''
      const output = JSON.parse(execute('codex', draft, payload).stdout)
      expect(output.ui.children[0].children[0].props.color).toBe(color || null)
      expect(output.ui.props.background).toBe(color || undefined)
      expect(output.ui.children).toHaveLength(2)
    }
    draft.modules = draft.modules.map(module => ({ ...module, row: 0 }))
    expect(JSON.parse(execute('codex', draft, payload).stdout)).toEqual({
      ui: null,
      text: '',
      compatibility: null,
    })
  }, 30000)

  it('fails explicitly when generated Codex content exceeds the official text limit', () => {
    const draft = draftFor('codex')
    const result = execute(
      'codex',
      draft,
      { thread: { model: { display_name: 'x'.repeat(16385) } } },
      runtimes[0],
      {},
      false
    )
    expect(result.stderr).toContain('Statusline UI exceeds text or JSON limit')
    expect(result.stdout).toBe('')
  })

  it('checks every generated Python UI budget at and above its boundary', () => {
    const directory = mkdtempSync(join(tmpdir(), 'studio-ui-budget-'))
    try {
      const script = generateOutput('codex', draftFor('codex')).request.script
      if (!script) throw new Error('Missing generated Python')
      writeFileSync(join(directory, 'generated.py'), script)
      const runner = `import json, runpy, sys
sys.argv = ["generated.py", "--diagnostic"]
validate = runpy.run_path("generated.py")["_validate_ui"]
def nested(depth):
    return "x" if depth == 0 else {"type": "bold", "children": [nested(depth - 1)]}
link = {"type": "link", "props": {"href": "https://example.com", "title": ""}, "children": []}
size = len(json.dumps(link, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
link["props"]["title"] = "x" * (65536 - size)
cases = [None, nested(16), nested(17), {"type": "text", "children": [""] * 255}, {"type": "text", "children": [""] * 256}, "x" * 16384, "x" * 16385, link]
outcomes = []
for case in cases:
    try:
        validate(case)
        outcomes.append("ok")
    except ValueError as error:
        outcomes.append(str(error))
link["props"]["title"] += "x"
try:
    validate(link)
    outcomes.append("ok")
except ValueError as error:
    outcomes.append(str(error))
print(json.dumps(outcomes))
`
      const result = spawnSync('python.exe', ['-c', runner], {
        windowsHide: true,
        cwd: directory,
        encoding: 'utf8',
        timeout: 10000,
      })
      expect(result.error).toBeUndefined()
      expect(result.status).toBe(0)
      expect(result.stderr).toBe('')
      expect(JSON.parse(result.stdout)).toEqual([
        'ok',
        'ok',
        'Statusline UI exceeds node or depth limit',
        'ok',
        'Statusline UI exceeds node or depth limit',
        'ok',
        'Statusline UI exceeds text or JSON limit',
        'ok',
        'Statusline UI exceeds text or JSON limit',
      ])
      expect(readdirSync(directory)).toEqual(['generated.py'])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
