import { describe, expect, it } from 'vitest'
import { defaultDraft } from './model'
import { defaultCodexModuleStyle } from './codex-layout'
import { preview } from './preview'

describe('Codex preview limits', () => {
  it('reports capacity errors without truncating and recovers below the node limit', () => {
    const draft = defaultDraft('codex')
    draft.mode = 'mcp'
    draft.codexLayout.kind = 'rows'
    draft.modules = draft.modules.map((module, index) => ({
      ...module,
      row: index < 43 ? 1 : 0,
      showIcon: true,
      codex: {
        ...defaultCodexModuleStyle,
        appearance: 'code',
        iconName: 'info',
      },
    }))
    expect(preview('codex', draft)).toMatchObject({
      rows: [],
      error: 'Codex UI exceeds node or depth limit',
    })
    draft.modules = draft.modules.map((module, index) =>
      index === 42 ? { ...module, row: 0 } : module
    )
    const restored = preview('codex', draft)
    expect(restored.error).toBeUndefined()
    // All 42 modules and their 41 separators survive the recovery.
    expect(restored.rows[0]?.[0]?.children?.[0]?.children).toHaveLength(83)
  })

  it('propagates invalid Codex elements instead of treating them as capacity errors', () => {
    const draft = defaultDraft('codex')
    draft.mode = 'mcp'
    draft.codexLayout.kind = 'rows'
    draft.gap = -1
    expect(() => preview('codex', draft)).toThrow('Invalid Codex row gap')
  })

  it.each(['text', 'json'] as const)(
    'reports the %s budget as a correctable preview error',
    budget => {
      const draft = defaultDraft('codex')
      draft.mode = 'mcp'
      draft.codexLayout.kind = 'rows'
      draft.modules = draft.modules.map(module => ({
        ...module,
        row: module.id === 'model' ? 1 : 0,
        href: budget === 'json' ? 'https://example.com' : '',
        linkTitle: budget === 'json' ? 'x'.repeat(65536) : '',
      }))
      if (budget === 'text') draft.sim.model = 'x'.repeat(16385)
      expect(preview('codex', draft)).toMatchObject({
        rows: [],
        error:
          budget === 'text'
            ? 'Codex UI exceeds text limit'
            : 'Codex UI exceeds 64 KiB',
      })
    }
  )
})
