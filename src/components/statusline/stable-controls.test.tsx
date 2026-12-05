import { useState } from 'react'
import { assert, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test/test-utils'
import i18n from '@/i18n/config'
import { defaultDraft, readDraft } from '@/lib/statusline/model'
import { defaultCodexModuleStyle } from '@/lib/statusline/codex-layout'
import { codexUiRows } from '@/lib/statusline/diagnostic-ui'
import { preview } from '@/lib/statusline/preview'
import { LayoutFields } from './LayoutFields'
import { ModuleFields, TitleFields } from './ModuleFields'
import { PreviewToken } from './PreviewToken'
import { TitleOptions } from './TitleOptions'

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn()
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false)
  HTMLElement.prototype.setPointerCapture = vi.fn()
  HTMLElement.prototype.releasePointerCapture = vi.fn()
})
beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('stable CLI controls', () => {
  it('assigns rows with the keyboard and retains visible modules when switching layouts', async () => {
    const user = userEvent.setup()
    function Editor() {
      const [draft, setDraft] = useState(() => {
        const value = defaultDraft('codex')
        value.mode = 'mcp'
        value.modules = value.modules.filter(module => module.id === 'model')
        return value
      })
      return (
        <>
          <LayoutFields cli="codex" draft={draft} onChange={setDraft} />
          <ModuleFields
            cli="codex"
            draft={draft}
            native={false}
            mcp
            onChange={setDraft}
          />
          <div data-testid="preview">
            {preview('codex', draft)
              .rows.flat()
              .map((token, index) => (
                <PreviewToken key={index} token={token} />
              ))}
          </div>
        </>
      )
    }
    render(<Editor />)
    await user.click(screen.getByRole('combobox', { name: 'Layout' }))
    await user.keyboard('{Home}{ArrowDown}{Enter}')
    const row = screen.getByRole('combobox', { name: 'model display position' })
    await user.click(row)
    await user.keyboard('{End}{Enter}')
    expect(row).toHaveTextContent('Line 2')
    await user.click(screen.getByRole('combobox', { name: 'Layout' }))
    await user.click(screen.getByRole('option', { name: 'Vertical column' }))
    expect(screen.getByRole('checkbox', { name: 'model' })).toBeChecked()
    await user.click(screen.getByRole('combobox', { name: 'Layout' }))
    await user.click(
      screen.getByRole('option', { name: 'Single row (legacy)' })
    )
    expect(screen.getByRole('checkbox', { name: 'model' })).toBeChecked()
    expect(screen.getByTestId('preview')).toHaveTextContent('GPT')
  })

  it('configures a badge with a named icon and renders a numbered list', async () => {
    const user = userEvent.setup()
    function Editor() {
      const [draft, setDraft] = useState(() => {
        const value = defaultDraft('codex')
        value.mode = 'mcp'
        value.codexLayout = {
          ...value.codexLayout,
          kind: 'list',
          marker: 'number',
        }
        value.modules = value.modules.filter(module => module.id === 'runState')
        return value
      })
      return (
        <>
          <ModuleFields
            cli="codex"
            draft={draft}
            native={false}
            mcp
            onChange={setDraft}
          />
          <div data-testid="preview">
            {preview('codex', draft)
              .rows.flat()
              .map((token, index) => (
                <PreviewToken key={index} token={token} />
              ))}
          </div>
        </>
      )
    }
    render(<Editor />)
    await user.click(screen.getByRole('checkbox', { name: 'runState' }))
    await user.click(screen.getByText('runState · Advanced display'))
    await user.click(
      await screen.findByRole('combobox', { name: 'runState · Appearance' })
    )
    await user.click(screen.getByRole('option', { name: 'Badge' }))
    await user.click(screen.getByRole('button', { name: /Choose icon$/ }))
    await user.click(screen.getByRole('button', { name: 'check' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Choose icon$/ })
    ).toHaveTextContent('✓')
    expect(
      screen.queryByRole('combobox', { name: /Named icon/ })
    ).not.toBeInTheDocument()
    expect(screen.getByTestId('preview')).toHaveTextContent('1. ✓READY')
    expect(screen.getByText('READY').parentElement).toHaveStyle({
      whiteSpace: 'nowrap',
      paddingInline: '1ch',
    })
    expect(
      screen.queryByRole('spinbutton', { name: /Maximum text lines/ })
    ).not.toBeInTheDocument()
  })

  it('switches named font custom and dynamic icons through one picker without stale overrides', async () => {
    const user = userEvent.setup()
    function Editor() {
      const [draft, setDraft] = useState(() => {
        const value = defaultDraft('codex')
        value.mode = 'mcp'
        value.modules = value.modules
          .filter(module => module.id === 'model')
          .map(module => ({
            ...module,
            row: 1,
            showIcon: false,
            codex: {
              ...defaultCodexModuleStyle,
              iconName: 'arrow-right',
              appearance: 'code',
              maxLines: 2,
            },
          }))
        return value
      })
      return (
        <>
          <ModuleFields
            cli="codex"
            draft={draft}
            native={false}
            mcp
            onChange={setDraft}
          />
          <output data-testid="draft">{JSON.stringify(draft)}</output>
        </>
      )
    }
    render(<Editor />)
    const trigger = screen.getByRole('button', { name: /Choose icon$/ })
    const current = () =>
      readDraft('codex', screen.getByTestId('draft').textContent).modules.find(
        module => module.id === 'model'
      )
    expect(trigger).toHaveTextContent('→')
    await user.click(trigger)
    expect(screen.getByRole('button', { name: 'arrow-right' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await user.keyboard('{Escape}')
    expect(current()?.showIcon).toBe(false)
    expect(current()?.codex?.iconName).toBe('arrow-right')

    await user.click(trigger)
    await user.type(
      screen.getByRole('textbox', { name: 'Search icons' }),
      'F07B'
    )
    await user.click(screen.getByRole('button', { name: '文件夹' }))
    expect(current()).toMatchObject({
      hex: 'F07B',
      showIcon: true,
      codex: { iconName: '', appearance: 'code', maxLines: 2 },
    })
    expect(trigger.textContent).toBe('\uf07b')

    await user.click(trigger)
    await user.click(
      screen.getByRole('button', { name: 'Codex built-in icons' })
    )
    expect(
      screen.queryByRole('button', { name: '文件夹' })
    ).not.toBeInTheDocument()
    await user.type(
      screen.getByRole('textbox', { name: 'Search icons' }),
      'arrow-right'
    )
    screen.getByRole('button', { name: 'arrow-right' }).focus()
    await user.keyboard('{Enter}')
    expect(current()).toMatchObject({
      hex: 'F07B',
      codex: { iconName: 'arrow-right' },
    })
    expect(trigger).toHaveTextContent('→')

    await user.click(trigger)
    await user.type(
      screen.getByRole('textbox', { name: 'Unicode hex code' }),
      '2605'
    )
    await user.click(screen.getByRole('button', { name: 'Select' }))
    expect(current()).toMatchObject({ hex: '2605', codex: { iconName: '' } })
    expect(trigger).toHaveTextContent('★')

    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: 'check' }))
    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: 'Dynamic ring' }))
    expect(current()).toMatchObject({
      hex: 'DYNAMIC_RING',
      codex: { iconName: '', appearance: 'code', maxLines: 2 },
    })
    await user.click(screen.getByRole('checkbox', { name: /Show icon/ }))
    expect(current()?.showIcon).toBe(false)
    expect(current()?.hex).toBe('DYNAMIC_RING')
  })

  it.each(['agy', 'claude'] as const)(
    'keeps the %s picker limited to font icons',
    async cli => {
      const user = userEvent.setup()
      const draft = defaultDraft(cli)
      draft.modules = draft.modules.filter(module => module.id === 'modelName')
      render(
        <ModuleFields
          cli={cli}
          draft={draft}
          native={false}
          mcp={false}
          onChange={vi.fn()}
        />
      )
      await user.click(screen.getByRole('button', { name: /Choose icon$/ }))
      expect(
        screen.queryByRole('button', { name: 'Codex built-in icons' })
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'arrow-right' })
      ).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: '文件夹' })).toBeInTheDocument()
    }
  )

  it('previews column slots nested row widths and an unlinked clamping ellipsis', () => {
    const token = codexUiRows({
      type: 'col',
      props: { gap: 1 },
      children: [
        { type: 'spacer' },
        {
          type: 'row',
          props: { gap: 2, justify: 'between' },
          children: [
            { type: 'row', props: { gap: 0 }, children: ['nested'] },
            { type: 'spacer' },
            { type: 'code', children: ['a  b'] },
          ],
        },
        {
          type: 'text',
          props: { maxLines: 1 },
          children: [
            {
              type: 'link',
              props: { href: 'https://example.com' },
              children: ['abcdefghi'],
            },
          ],
        },
      ],
    })[0]?.[0]
    assert(token)
    const { container } = render(<PreviewToken token={token} columns={6} />)
    expect(container.firstChild).toHaveStyle({
      flexDirection: 'column',
      rowGap: '1lh',
    })
    expect(container.firstElementChild?.firstElementChild).toHaveStyle({
      minBlockSize: '1lh',
    })
    expect(screen.getByText('nested').parentElement?.style.inlineSize).toBe('')
    expect(screen.getByText('a b')).toHaveStyle({
      whiteSpace: 'pre-wrap',
      tabSize: 8,
    })
    expect(screen.getByText('…').closest('a')).toBeNull()
    expect(
      screen
        .getAllByRole('link')
        .map(link => link.textContent)
        .join('')
    ).toBe('abcde')
  })

  it('offers an optional full model window title and version qualified plugin guidance', async () => {
    const user = userEvent.setup()
    function Editor() {
      const [draft, setDraft] = useState(() => {
        const value = defaultDraft('claude')
        value.claudeTitleMode = 'osc'
        value.titleItems = value.titleItems.filter(
          item => item.id === 'contextFull'
        )
        return value
      })
      return (
        <>
          <TitleOptions cli="claude" draft={draft} onChange={setDraft} />
          <TitleFields draft={draft} onChange={setDraft} />
          <output>{preview('claude', draft).title}</output>
        </>
      )
    }
    render(<Editor />)
    expect(
      screen.getByText(/Stable channel: 2.1.332; latest: 2.1.336/)
    ).toHaveTextContent('2.1.333+')
    const field = screen.getByRole('switch', { name: 'contextFull' })
    expect(field).not.toBeChecked()
    await user.click(field)
    expect(screen.getByRole('status')).toHaveTextContent(/\d.*% full/)
  })

  it('renders nested list counters and preserved clamped whitespace', () => {
    const root = codexUiRows({
      type: 'list',
      props: { marker: 'number' },
      children: [
        {
          type: 'list-item',
          children: ['outer', { type: 'list-item', children: ['inner'] }],
        },
        {
          type: 'text',
          props: { preserveWhitespace: true },
          children: [
            {
              type: 'text',
              props: { maxLines: 1 },
              children: ['  keep  spaces'],
            },
          ],
        },
      ],
    })[0]?.[0]
    assert(root)
    const { container } = render(<PreviewToken token={root} columns={30} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(container.textContent).toBe('1. outer2. inner3.   keep  spaces')
    expect(screen.getByText('2.')).toHaveStyle({ flex: '0 0 3ch' })
  })
})
