import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, describe, expect, it } from 'vitest'
import { defaultDraft, generateOutput, readDraft, type Draft } from './model'
import { codexTree, defaultCodexModuleStyle } from './codex-layout'
import { codexUiRows } from './diagnostic-ui'
import { clampCodexText } from './codex-text'
import { preview } from './preview'

function draftFor(cli: 'codex' | 'claude', ids: string[]) {
  const draft = defaultDraft(cli)
  draft.mode = 'mcp'
  draft.asyncGit = false
  draft.presentation = {
    ...draft.presentation,
    barStyle: 'none',
    healthColors: false,
    adaptiveLayout: false,
  }
  draft.modules = draft.modules.map(module => ({
    ...module,
    row: ids.includes(module.id) ? 1 : 0,
    showIcon: false,
  }))
  draft.claudeTitleMode = 'unmanaged'
  draft.useColors = false
  return draft
}

function execute(
  cli: 'codex' | 'claude',
  draft: Draft,
  input: unknown,
  options: { stdio?: boolean; runtime?: string; title?: boolean } = {}
) {
  const directory = mkdtempSync(join(tmpdir(), 'studio-stable-'))
  const path = join(directory, cli === 'codex' ? 'render.py' : 'render.ps1')
  let script = generateOutput(cli, draft).request.script as string
  if (options.title)
    script = script
      .replace(
        'if (-not $Diagnostic -and $titleExprs.Count -gt 0)',
        'if ($titleExprs.Count -gt 0)'
      )
      .replace(
        '[Console]::Title = $winTitle',
        '[Console]::WriteLine("TITLE:" + $winTitle)'
      )
  writeFileSync(path, (cli === 'claude' ? '\ufeff' : '') + script)
  try {
    const result = spawnSync(
      cli === 'codex' ? 'python.exe' : (options.runtime ?? 'powershell.exe'),
      cli === 'codex'
        ? [path, ...(options.stdio ? [] : ['--diagnostic'])]
        : [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            path,
            '-Diagnostic',
          ],
      {
        input: options.stdio ? String(input) : JSON.stringify(input),
        encoding: 'utf8',
        windowsHide: true,
        timeout: 10000,
        env: { ...process.env, COLUMNS: '512', LINES: '80' },
      }
    )
    expect(result.error).toBeUndefined()
    expect(result.status, result.stderr).toBe(0)
    return result.stdout
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

const snapshot = {
  app: { cli_version: '0.174.0' },
  thread: { model: { display_name: 'Model' }, agent: { state: 'ready' } },
}

describe('stable Codex layouts', () => {
  it('preserves legacy draft defaults and rejects invalid imported layout options', () => {
    const draft = draftFor('codex', ['model'])
    const legacy = { ...draft, codexLayout: undefined }
    const restored = readDraft('codex', JSON.stringify(legacy))
    expect(restored.codexLayout).toEqual({
      kind: 'row',
      justify: 'default',
      columnGap: 0,
      marker: 'bullet',
    })
    expect(restored.modules.find(module => module.id === 'model')?.row).toBe(1)
    for (const invalid of [
      null,
      { ...draft.codexLayout, columnGap: -1 },
      { ...draft.codexLayout, kind: 'grid' },
      { ...draft.codexLayout, justify: 'space-around' },
    ]) {
      expect(() =>
        readDraft('codex', JSON.stringify({ ...draft, codexLayout: invalid }))
      ).toThrow('Invalid')
    }
    for (const invalid of [
      null,
      { ...defaultCodexModuleStyle, maxLines: -1 },
      { ...defaultCodexModuleStyle, iconName: 'unknown' },
      { ...defaultCodexModuleStyle, iconName: ['check'] },
    ]) {
      expect(() =>
        readDraft(
          'codex',
          JSON.stringify({
            ...draft,
            modules: draft.modules.map(module => ({
              ...module,
              codex: invalid,
            })),
          })
        )
      ).toThrow('Invalid')
    }
  })

  it.each(['row', 'rows', 'col', 'box-row', 'box-col', 'list'] as const)(
    'generates and previews the selected layout %s',
    kind => {
      const draft = draftFor('codex', ['runState', 'model'])
      draft.codexLayout = {
        kind,
        justify: 'between',
        columnGap: 1,
        marker: 'number',
      }
      if (kind === 'rows')
        draft.modules = draft.modules.map(module => ({
          ...module,
          row: module.id === 'model' ? 2 : module.row,
        }))
      const actual = JSON.parse(execute('codex', draft, snapshot))
      const root =
        kind === 'rows' ? 'col' : kind.startsWith('box') ? 'box' : kind
      expect(actual.ui.type).toBe(root)
      expect(actual.compatibility).toBeNull()
      if (kind === 'rows') {
        expect(
          actual.ui.children.map(
            (node: { children: { children: string[] }[] }) =>
              node.children[0]?.children[0]
          )
        ).toEqual(['READY', 'Model'])
        expect(actual.text).toBe('READY\nModel')
      } else if (kind === 'list') {
        expect(actual.ui.props.marker).toBe('number')
        expect(actual.ui.children).toHaveLength(2)
        expect(
          actual.ui.children.every(
            (node: { type: string }) => node.type === 'list-item'
          )
        ).toBe(true)
        expect(actual.text).toBe('1. READY\n2. Model')
      } else
        expect(actual.text).toBe(
          ['col', 'box-col'].includes(kind) ? 'READY\nModel' : 'READY | Model'
        )
      expect(codexUiRows(actual.ui)[0]?.[0]?.layout).toBe(
        ['rows', 'col', 'box-col'].includes(kind)
          ? 'col'
          : kind === 'list'
            ? 'list'
            : 'row'
      )
      const simulated = preview('codex', draft).rows[0]?.[0]
      expect(simulated?.layout).toBe(
        ['rows', 'col', 'box-col'].includes(kind)
          ? 'col'
          : kind === 'list'
            ? 'list'
            : 'row'
      )
    }
  )

  it('emits badge icon code spacer and text properties through the real generator', () => {
    const draft = draftFor('codex', ['runState', 'model'])
    draft.modules = draft.modules.map(module => ({
      ...module,
      showIcon: module.id === 'runState',
      codex: {
        ...defaultCodexModuleStyle,
        appearance: module.id === 'runState' ? 'badge' : 'code',
        badgeColor: 'success',
        iconName: module.id === 'runState' ? 'check' : '',
        spacerBefore: module.id === 'model',
        preserveWhitespace: true,
        maxLines: 2,
      },
    }))
    const actual = JSON.parse(execute('codex', draft, snapshot))
    expect(actual.ui.children[0]).toEqual({
      type: 'badge',
      props: { color: 'success' },
      children: [{ type: 'icon', props: { name: 'check' } }, 'READY'],
    })
    expect(actual.ui.children[2]).toEqual({ type: 'spacer' })
    expect(actual.ui.children[3]).toMatchObject({
      type: 'text',
      props: { preserveWhitespace: true, maxLines: 2 },
      children: [{ type: 'code', children: ['Model'] }],
    })
    expect(actual.text).toBe('✓ READY | Model')
    expect(codexUiRows(actual.ui)[0]?.[0]?.children?.[0]).toMatchObject({
      badge: 'success',
    })
  })

  it.each([
    { name: 'previous stable', version: '0.173.0', fallback: true },
    { name: 'old stable', version: '0.172.0', fallback: true },
    { name: 'support boundary', version: '0.174.0', fallback: false },
    { name: 'future stable', version: '0.200.0', fallback: false },
    { name: 'numeric major', version: '1.0.0', fallback: false },
    { name: 'unknown prerelease', version: '0.174.0-alpha.99', fallback: true },
    { name: 'missing version', version: undefined, fallback: true },
    { name: 'unknown version', version: 'development', fallback: true },
  ])('uses the entire plain text tree for $name', ({ version, fallback }) => {
    const draft = draftFor('codex', ['runState', 'model'])
    draft.codexLayout.kind = 'col'
    const actual = JSON.parse(
      execute('codex', draft, { ...snapshot, app: { cli_version: version } })
    )
    if (fallback) {
      expect(actual.ui).toBe('READY\nModel')
      expect(actual.compatibility).toBe('plain-text')
    } else expect(actual.ui).toMatchObject({ type: 'col', props: { gap: 0 } })
  })

  it('serves a JSON encoded UI resource through the stdio MCP entrypoint', () => {
    const draft = draftFor('codex', ['model'])
    draft.codexLayout.kind = 'box-col'
    const input =
      [
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'resources/read',
          params: {
            uri: 'ui://codex/statusline',
            _meta: { 'com.openai/codex-statusline-state': snapshot },
          },
        },
      ]
        .map(value => JSON.stringify(value))
        .join('\n') + '\n'
    const output = execute('codex', draft, input, { stdio: true })
      .trim()
      .split('\n')
      .map(line => JSON.parse(line))
    expect(output).toHaveLength(2)
    expect(output[0].result.tools[0]._meta['openai/ui'].entrypoints).toEqual([
      { type: 'statusline', resourceUri: 'ui://codex/statusline' },
    ])
    expect(output[1].result.contents).toHaveLength(1)
    expect(output[1].result.contents[0]).toMatchObject({
      uri: 'ui://codex/statusline',
      mimeType: 'application/json',
    })
    expect(JSON.parse(output[1].result.contents[0].text)).toMatchObject({
      type: 'box',
      props: { direction: 'col', gap: 0 },
    })
  })

  it('keeps legacy row output when modern styles belong only to an inactive row', () => {
    const draft = draftFor('codex', ['model'])
    draft.modules = draft.modules.map(module =>
      module.id === 'runState'
        ? {
            ...module,
            row: 2,
            codex: { ...defaultCodexModuleStyle, appearance: 'badge' },
          }
        : module
    )
    const actual = JSON.parse(execute('codex', draft, { ...snapshot, app: {} }))
    expect(actual.compatibility).toBeNull()
    expect(actual.ui.type).toBe('row')
    expect(actual.text).toBe('Model')
    expect(preview('codex', draft).rows[0]?.[0]?.layout).toBeUndefined()
  })

  it('keeps a null footer for empty data and all list marker choices', () => {
    const draft = draftFor('codex', ['model'])
    expect(JSON.parse(execute('codex', draft, {})).ui).toBeNull()
    for (const marker of ['bullet', 'number', 'none'] as const) {
      draft.codexLayout = { ...draft.codexLayout, kind: 'list', marker }
      const actual = JSON.parse(execute('codex', draft, snapshot))
      expect(actual.text).toBe(
        `${marker === 'bullet' ? '• ' : marker === 'number' ? '1. ' : ''}Model`
      )
    }
  })

  it('rejects invalid external nodes and props without hiding errors', () => {
    const invalid = [
      { type: ['text'], children: ['wrong type'] },
      { type: 'row', props: { gap: 0, justify: ['start'] }, children: [] },
      { type: 'box', props: { gap: 0, direction: ['col'] }, children: [] },
      { type: 'list', props: { marker: ['bullet'] }, children: [] },
      { type: 'icon', props: { name: 'unlisted' } },
      { type: 'icon', props: { name: 'check' }, children: ['x'] },
      { type: 'spacer', children: ['x'] },
      { type: 'badge', children: ['one', 'two'] },
      { type: 'badge', children: [{ type: 'text', children: ['nested'] }] },
      { type: 'badge', props: { color: 'green' }, children: ['x'] },
      { type: 'list', children: [null] },
      ...['spacer', 'list-item', 'code', 'bold', 'italic', 'underline'].map(
        type => ({
          type,
          props: {},
          children: [],
        })
      ),
      {
        type: 'box',
        props: { gap: 0, direction: 'col', wrap: 'wrap' },
        children: [],
      },
      {
        type: 'col',
        props: { gap: Number.MAX_SAFE_INTEGER + 1 },
        children: [],
      },
      { type: 'text', props: { maxLines: 0 }, children: [] },
      { type: 'text', props: { preserveWhitespace: 1 }, children: [] },
      { type: 'row', props: { gap: 0, mystery: true }, children: [] },
    ]
    for (const node of invalid)
      expect(() => codexUiRows(node)).toThrow('Invalid')
    expect(codexUiRows({ type: 'spacer' })[0]?.[0]?.spacer).toBe(true)
    expect(
      codexUiRows({ type: 'icon', props: { name: 'code' } })[0]?.[0]?.text
    ).toBe('</>')
    expect(
      codexUiRows({
        type: 'box',
        props: { gap: 0 },
        children: ['a', 'b', { type: 'text', children: ['c'] }],
      })[0]?.[0]?.children?.map(child => child.text)
    ).toEqual(['ab', 'c'])
    expect(
      codexUiRows({
        type: 'text',
        props: { maxLines: Number.MAX_SAFE_INTEGER },
        children: ['ok'],
      })[0]?.[0]?.maxLines
    ).toBe(Number.MAX_SAFE_INTEGER)
    expect(() =>
      codexUiRows({
        type: 'col',
        props: { gap: 0 },
        children: Array(256).fill({ type: 'spacer' }),
      })
    ).toThrow('node')
  })

  it('clamps wide text without a linked ellipsis and preserves code tabs', () => {
    const root = codexUiRows({
      type: 'text',
      props: { maxLines: 1, preserveWhitespace: true },
      children: [
        {
          type: 'link',
          props: { href: 'https://example.com' },
          children: ['中文abcdef'],
        },
      ],
    })[0]?.[0]
    assert(root)
    const rows = clampCodexText(root, 6)
    expect(rows.map(row => row.map(leaf => leaf.text).join(''))).toEqual([
      '中文a…',
    ])
    expect(rows[0]?.at(-1)).not.toHaveProperty('href')
    expect(rows[0]?.[0]?.href).toBe('https://example.com')
    const code = codexUiRows({ type: 'code', children: ['a\tb\n  c'] })[0]?.[0]
    assert(code)
    expect(
      clampCodexText({ ...code, maxLines: 2 }, 12).map(row =>
        row.map(leaf => leaf.text).join('')
      )
    ).toEqual(['a       b', '  c'])
  })

  it('builds the same nonempty field order for typed preview inputs', () => {
    const draft = draftFor('codex', ['model'])
    draft.codexLayout.kind = 'box-row'
    const module = draft.modules.find(item => item.id === 'model')
    assert(module)
    const tree = codexTree(draft, [
      { module, value: 'M', icon: '', color: '#ffffff' },
    ])
    expect(tree).toEqual({
      type: 'box',
      props: { gap: 1, wrap: 'wrap', direction: 'row' },
      children: [
        {
          type: 'text',
          props: {
            color: '#ffffff',
            weight: 'normal',
            italic: false,
            underline: false,
          },
          children: ['M'],
        },
      ],
    })
  })

  it('wraps words across styled children and keeps named icons whole when clamping', () => {
    const root = codexUiRows({
      type: 'text',
      props: { maxLines: 2 },
      children: ['hi ', { type: 'bold', children: ['world'] }, ' again'],
    })[0]?.[0]
    assert(root)
    expect(
      clampCodexText(root, 7).map(line => line.map(leaf => leaf.text).join(''))
    ).toEqual(['hi', 'world…'])
    const icon = codexUiRows({
      type: 'text',
      props: { maxLines: 1 },
      children: ['a', { type: 'icon', props: { name: 'code' } }, 'next'],
    })[0]?.[0]
    assert(icon)
    expect(
      clampCodexText(icon, 4).map(line => line.map(leaf => leaf.text).join(''))
    ).toEqual(['a…'])
    const whitespace = codexUiRows({
      type: 'text',
      props: { preserveWhitespace: true },
      children: [
        {
          type: 'text',
          props: { preserveWhitespace: false },
          children: ['x  y'],
        },
      ],
    })[0]?.[0]
    expect(whitespace?.children?.[0]?.preserveWhitespace).toBe(true)
  })

  it('accepts standalone and nested list items and numbers the nearest list', () => {
    expect(
      codexUiRows({ type: 'list-item', children: ['standalone'] })[0]?.[0]
    ).toMatchObject({
      listItem: true,
      text: 'standalone',
    })
    const root = codexUiRows({
      type: 'list',
      props: { marker: 'number' },
      children: [
        {
          type: 'list-item',
          children: ['outer', { type: 'list-item', children: ['inner'] }],
        },
        { type: 'list', props: { marker: 'number' }, children: ['separate'] },
        'last',
      ],
    })[0]?.[0]
    expect(root?.children?.map(item => item.listPrefix)).toEqual([
      '1.',
      '3.',
      '4.',
    ])
    expect(root?.children?.[0]?.children?.[1]?.listPrefix).toBe('2.')
    expect(root?.children?.[1]?.children?.[0]?.children?.[0]?.listPrefix).toBe(
      '1.'
    )
    expect(root?.children?.map(item => item.listIndent)).toEqual([3, 3, 3])
  })

  it('matches inherited whitespace and local clamp precedence from the native renderer', () => {
    const inherited = codexUiRows({
      type: 'text',
      props: { preserveWhitespace: true },
      children: [
        {
          type: 'text',
          props: { preserveWhitespace: false, maxLines: 2 },
          children: ['  a  b\nc\td'],
        },
      ],
    })[0]?.[0]?.children?.[0]
    assert(inherited)
    expect(
      clampCodexText(inherited, 16).map(line =>
        line.map(leaf => leaf.text).join('')
      )
    ).toEqual(['  a  b', 'c       d'])
    const local = codexUiRows({
      type: 'text',
      props: { preserveWhitespace: true, maxLines: 2 },
      children: ['  a  b\nc\td'],
    })[0]?.[0]
    assert(local)
    expect(
      clampCodexText(local, 16).map(line =>
        line.map(leaf => leaf.text).join('')
      )
    ).toEqual(['a b', 'c d'])
  })

  it('resets outer code emphasis and allows explicit inner styles', () => {
    const code = codexUiRows({
      type: 'text',
      props: { color: 'red', weight: 'bold' },
      children: [
        {
          type: 'code',
          children: [
            'plain',
            {
              type: 'text',
              props: { color: 'green', weight: 'bold' },
              children: ['argument'],
            },
          ],
        },
      ],
    })[0]?.[0]?.children?.[0]
    expect(code?.children?.[0]).toMatchObject({
      text: 'plain',
      weight: 'normal',
      code: true,
    })
    expect(code?.children?.[0]).not.toHaveProperty('color')
    expect(code?.children?.[1]?.children?.[0]).toMatchObject({
      text: 'argument',
      color: 'green',
      weight: 'bold',
    })
  })
})

describe(
  'Claude stable and latest context semantics',
  { timeout: 30000 },
  () => {
    it.each(['2.1.332', '2.1.334', '2.1.336'])(
      'retains CLI percentages and calculates full input window independently in %s',
      version => {
        const draft = draftFor('claude', ['contextUsed', 'contextFull'])
        const output = execute('claude', draft, {
          version,
          context_window: {
            used_percentage: 50,
            total_input_tokens: 200000,
            total_output_tokens: 70000,
            context_window_size: 1000000,
            current_usage: {
              input_tokens: 50000,
              cache_read_input_tokens: 100000,
              cache_creation_input_tokens: 50000,
              output_tokens: 70000,
            },
          },
        })
        expect(output).toContain('50% · 200k')
        expect(output).toContain('20% full')
        expect(output).not.toContain('270k')
      }
    )

    it('omits unavailable full window usage and preserves a measured zero', () => {
      const draft = draftFor('claude', ['contextFull'])
      for (const context of [
        {},
        { total_input_tokens: 0 },
        { total_input_tokens: 10, context_window_size: 0 },
        { context_window_size: 1000000 },
      ]) {
        expect(
          execute('claude', draft, { context_window: context }).trim()
        ).toBe('')
      }
      expect(
        execute('claude', draft, {
          context_window: {
            total_input_tokens: 0,
            context_window_size: 1000000,
            current_usage: null,
          },
        })
      ).toContain('0% full')
    }, 30000)

    it('uses input components without output when totals are absent after a response', () => {
      const draft = draftFor('claude', ['contextUsed'])
      const output = execute('claude', draft, {
        context_window: {
          used_percentage: 10,
          current_usage: {
            input_tokens: 1000,
            cache_read_input_tokens: 8000,
            cache_creation_input_tokens: 1000,
            output_tokens: 5000,
          },
        },
      })
      expect(output).toContain('10% · 10k')
      expect(output).not.toContain('15k')
    })

    it('exports the full window value in the custom title on both PowerShell runtimes', () => {
      const draft = draftFor('claude', [])
      draft.claudeTitleMode = 'osc'
      draft.titleItems = draft.titleItems.map(item => ({
        ...item,
        enabled: item.id === 'contextFull',
      }))
      for (const runtime of ['powershell.exe', 'pwsh.exe']) {
        const output = execute(
          'claude',
          draft,
          {
            context_window: {
              total_input_tokens: 200000,
              context_window_size: 1000000,
            },
          },
          { runtime, title: true }
        )
        expect(output).toContain('TITLE:20% full')
      }
    })
  }
)
