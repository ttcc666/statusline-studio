import { useState } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { openUrl } from '@tauri-apps/plugin-opener'
import { render, screen } from '@/test/test-utils'
import i18n from '@/i18n/config'
import {
  defaultDraft,
  readDraft,
  type StatusModule,
} from '@/lib/statusline/model'
import { LayoutFields } from './LayoutFields'
import { TextStyleFields } from './TextStyleFields'
import { StyleFields, SimulationFields } from './Options'
import { ColorField } from './Fields'
import { PreviewToken } from './PreviewToken'
import { codexUiRows } from '@/lib/statusline/diagnostic-ui'

vi.mock('@tauri-apps/plugin-opener', () => ({
  openUrl: vi.fn().mockResolvedValue(undefined),
}))
beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn()
})
beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.clearAllMocks()
})

describe('capability controls', () => {
  it('adds removes and reorders content rows while protecting nonempty rows', async () => {
    const user = userEvent.setup()
    function Editor() {
      const [draft, setDraft] = useState(defaultDraft('claude'))
      return (
        <>
          <LayoutFields cli="claude" draft={draft} onChange={setDraft} />
          <output data-testid="draft">{JSON.stringify(draft)}</output>
        </>
      )
    }
    render(<Editor />)
    expect(screen.getByRole('button', { name: 'Remove row 1' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Add row' }))
    let saved = readDraft('claude', screen.getByTestId('draft').textContent)
    expect(saved.rowCount).toBe(3)
    await user.click(screen.getByRole('button', { name: 'Move Line 1 down' }))
    saved = readDraft('claude', screen.getByTestId('draft').textContent)
    expect(saved.modules.find(module => module.id === 'modelName')?.row).toBe(2)
    await user.click(screen.getByRole('button', { name: 'Remove row 3' }))
    saved = readDraft('claude', screen.getByTestId('draft').textContent)
    expect(saved.rowCount).toBe(2)
    expect(saved.modules.find(module => module.id === 'modelName')?.row).toBe(2)
  })

  it('commits valid links on blur and rejects invalid protocols without premature errors', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <TextStyleFields
        cli="claude"
        item={defaultDraft('claude').modules[0] as StatusModule}
        onChange={onChange}
      />
    )
    await user.click(
      screen.getByRole('button', { name: 'modelName · Text style' })
    )
    await user.click(screen.getByRole('switch', { name: 'Bold' }))
    expect(onChange).toHaveBeenLastCalledWith({ weight: 'bold' })
    const link = screen.getByRole('textbox', { name: 'Link (HTTP/HTTPS)' })
    expect(link).toHaveAttribute('type', 'url')
    await user.type(link, 'javascript:alert(1)')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.tab()
    expect(link).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Not applied')
    expect(onChange).toHaveBeenCalledTimes(1)
    await user.clear(link)
    await user.type(link, 'https://example.com/中文?q=1&x=2')
    await user.tab()
    expect(onChange).toHaveBeenLastCalledWith({
      href: 'https://example.com/中文?q=1&x=2',
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('exposes only supported controls for agy Claude and Codex modes', async () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <StyleFields
        cli="agy"
        native={false}
        draft={defaultDraft('agy')}
        onChange={onChange}
      />
    )
    expect(
      screen.getByRole('combobox', { name: 'Character border' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('combobox', { name: 'Custom statusline' })
    ).toHaveTextContent('Preserve existing setting')
    expect(
      screen.queryByRole('switch', { name: 'Limit output to terminal height' })
    ).not.toBeInTheDocument()
    rerender(
      <StyleFields
        cli="claude"
        native={false}
        draft={defaultDraft('claude')}
        onChange={onChange}
      />
    )
    expect(
      screen.getByRole('switch', { name: 'Limit output to terminal height' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('combobox', { name: 'Custom statusline' })
    ).not.toBeInTheDocument()
    rerender(
      <StyleFields
        cli="codex"
        native={false}
        draft={defaultDraft('codex')}
        onChange={onChange}
      />
    )
    expect(
      screen.queryByRole('combobox', { name: 'Character border' })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('combobox', { name: 'Row wrapping' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('spinbutton', { name: 'Spaces per side' })
    ).toHaveAttribute('max', String(Number.MAX_SAFE_INTEGER))
    rerender(
      <StyleFields
        cli="codex"
        native
        draft={defaultDraft('codex')}
        onChange={onChange}
      />
    )
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getAllByRole('switch')).toHaveLength(1)
    rerender(
      <TextStyleFields
        cli="agy"
        item={defaultDraft('agy').modules[0] as StatusModule}
        onChange={onChange}
      />
    )
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'modelName · Text style' }))
    expect(
      screen.queryByRole('textbox', { name: 'Link (HTTP/HTTPS)' })
    ).not.toBeInTheDocument()
  })

  it('selects Codex semantic and default colors and edits terminal height independently', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const { rerender } = render(
      <ColorField
        codex
        value="#123456"
        label="Module color"
        onChange={onChange}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Module color' }))
    screen.getByRole('combobox', { name: 'Color source' }).focus()
    await user.keyboard('{Enter}')
    await user.click(
      await screen.findByRole('option', { name: 'status-progress' })
    )
    expect(onChange).toHaveBeenLastCalledWith('status-progress')
    screen.getByRole('combobox', { name: 'Color source' }).focus()
    await user.keyboard('{Enter}')
    await user.click(
      await screen.findByRole('option', { name: 'Terminal default' })
    )
    expect(onChange).toHaveBeenLastCalledWith('')
    function Simulator() {
      const [draft, setDraft] = useState(defaultDraft('claude'))
      return (
        <SimulationFields
          cli="claude"
          draft={draft}
          onChange={next => {
            setDraft(next)
            onChange(next)
          }}
        />
      )
    }
    rerender(<Simulator />)
    const height = screen.getByRole('spinbutton', {
      name: 'Terminal height (LINES; 0 = unknown)',
    })
    await user.clear(height)
    await user.type(height, '24')
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sim: expect.objectContaining({
          terminalLines: 24,
          lines: '+142 / -28',
        }),
      })
    )
  })

  it('renders nested styles and opens links only after explicit clicks', async () => {
    render(
      <PreviewToken
        token={{
          text: 'docs',
          children: [
            {
              text: 'docs',
              href: 'https://example.com/docs',
              linkTitle: 'Documentation',
              color: 'status-model',
              weight: 'bold',
              italic: true,
              underline: true,
            },
          ],
          wrap: 'nowrap',
          background: 'surface',
        }}
      />
    )
    expect(openUrl).not.toHaveBeenCalled()
    const link = screen.getByRole('link', { name: 'docs' })
    expect(link).toHaveStyle({
      fontWeight: 'bold',
      fontStyle: 'italic',
      textDecoration: 'underline',
    })
    expect(link).toHaveAttribute('title', 'Documentation')
    await userEvent.setup().click(link)
    expect(openUrl).toHaveBeenCalledExactlyOnceWith('https://example.com/docs')
  })

  it('clears inherited effects on normal nested text and preserves row wrapping', () => {
    const rows = codexUiRows({
      type: 'italic',
      children: [
        {
          type: 'underline',
          children: [
            {
              type: 'row',
              props: { gap: 4, wrap: 'wrap' },
              children: [
                {
                  type: 'text',
                  props: { italic: false, underline: false, weight: 'normal' },
                  children: ['plain'],
                },
                'styled',
              ],
            },
          ],
        },
      ],
    })
    const token = rows[0]?.[0]
    if (!token) throw new Error('Missing parsed UI')
    render(<PreviewToken token={token} />)
    expect(screen.getByText('plain')).toHaveStyle({
      fontWeight: 'normal',
      fontStyle: 'normal',
      textDecoration: 'none',
    })
    expect(screen.getByText('styled')).toHaveStyle({
      fontStyle: 'italic',
      textDecoration: 'underline',
      marginInlineStart: '4ch',
    })
    expect(screen.getByText('styled').parentElement).toHaveStyle({
      flexWrap: 'wrap',
    })
  })
})
