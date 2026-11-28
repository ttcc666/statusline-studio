import { useState } from 'react'
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test/test-utils'
import i18n from '@/i18n/config'
import { defaultCustomStyles } from '@/lib/statusline/custom-styles'
import { defaultDraft, readDraft } from '@/lib/statusline/model'
import { CustomStyleFields } from './CustomStyleFields'
import { StyleFields } from './Options'

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
})
afterAll(() => {
  vi.unstubAllGlobals()
})
beforeEach(async () => {
  await i18n.changeLanguage('en')
})

function Editor({ kind }: { kind: 'bar' | 'border' }) {
  const [styles, setStyles] = useState(defaultCustomStyles())
  return (
    <>
      <CustomStyleFields kind={kind} styles={styles} onChange={setStyles} />
      <output data-testid="styles">{JSON.stringify(styles)}</output>
    </>
  )
}

function savedStyles() {
  const text = screen.getByTestId('styles').textContent
  if (!text) throw new Error('Missing saved style state')
  return JSON.parse(text) as ReturnType<typeof defaultCustomStyles>
}

describe('custom style controls', () => {
  it('validates on apply preserves valid state and focuses the invalid field', async () => {
    const user = userEvent.setup()
    render(<Editor kind="border" />)
    const corner = screen.getByRole('textbox', { name: 'Top left' })
    await user.clear(corner)
    await user.type(corner, '中')
    expect(corner).toHaveAttribute('aria-invalid', 'false')
    await user.click(screen.getByRole('button', { name: 'Apply custom style' }))
    expect(corner).toHaveFocus()
    expect(corner).toHaveAttribute('aria-invalid', 'true')
    expect(savedStyles().border[0]).toBe('╭')
    await user.clear(corner)
    await user.type(corner, '*')
    expect(corner).toHaveAttribute('aria-invalid', 'false')
    await user.click(screen.getByRole('button', { name: 'Apply custom style' }))
    expect(savedStyles().border).toEqual(['*', '╮', '╰', '╯', '─', '│'])
  })

  it.each(['bar', 'border'] as const)(
    'saves loads deletes and persists %s presets while rejecting duplicate names',
    async kind => {
      const user = userEvent.setup()
      render(<Editor kind={kind} />)
      const glyph = screen.getByRole('textbox', {
        name: kind === 'bar' ? 'Filled character' : 'Horizontal',
      })
      await user.clear(glyph)
      await user.type(glyph, '=')
      if (kind === 'bar') {
        const length = screen.getByRole('spinbutton', { name: 'Bar length' })
        await user.clear(length)
        await user.type(length, '12')
        await user.click(
          screen.getByRole('switch', { name: 'Show percentage beside bar' })
        )
      }
      const name = screen.getByRole('textbox', { name: 'Personal preset name' })
      await user.type(name, '我的样式')
      await user.click(
        screen.getByRole('button', { name: 'Apply and save preset' })
      )
      let styles = savedStyles()
      expect(styles[`${kind}Presets`]).toHaveLength(1)
      if (kind === 'bar')
        expect(styles.bar).toMatchObject({
          full: '=',
          length: 12,
          showPercentage: false,
        })
      else expect(styles.border[4]).toBe('=')
      await user.type(name, '我的样式')
      await user.click(
        screen.getByRole('button', { name: 'Apply and save preset' })
      )
      expect(name).toHaveAttribute('aria-invalid', 'true')
      expect(savedStyles()[`${kind}Presets`]).toHaveLength(1)
      await user.clear(glyph)
      await user.type(glyph, '#')
      await user.click(
        screen.getByRole('button', { name: 'Apply custom style' })
      )
      await user.click(screen.getByRole('button', { name: 'Load 我的样式' }))
      expect(glyph).toHaveValue('=')
      styles = savedStyles()
      const draft = { ...defaultDraft('agy'), customStyles: styles }
      expect(readDraft('agy', JSON.stringify(draft)).customStyles).toEqual(
        styles
      )
      await user.click(screen.getByRole('button', { name: 'Delete 我的样式' }))
      expect(
        screen.queryByRole('button', { name: 'Load 我的样式' })
      ).not.toBeInTheDocument()
      expect(savedStyles()[`${kind}Presets`]).toEqual([])
    }
  )

  it('rejects empty lengths and applies decorations without losing intentional spaces', async () => {
    const user = userEvent.setup()
    render(<Editor kind="bar" />)
    const length = screen.getByRole('spinbutton', { name: 'Bar length' })
    await user.clear(length)
    await user.click(screen.getByRole('button', { name: 'Apply custom style' }))
    expect(length).toHaveFocus()
    expect(savedStyles().bar.length).toBe(8)
    await user.type(length, '1')
    const prefix = screen.getByRole('textbox', { name: 'Left decoration' })
    const suffix = screen.getByRole('textbox', { name: 'Right decoration' })
    const empty = screen.getByRole('textbox', { name: 'Empty character' })
    await user.clear(prefix)
    await user.type(prefix, '< ')
    await user.clear(suffix)
    await user.type(suffix, ' >')
    await user.clear(empty)
    await user.type(empty, ' ')
    await user.click(screen.getByRole('button', { name: 'Apply custom style' }))
    expect(savedStyles().bar).toMatchObject({
      length: 1,
      prefix: '< ',
      suffix: ' >',
      empty: ' ',
    })
  })

  it('opens custom editors from style selectors and preserves edits across built in styles', async () => {
    const user = userEvent.setup()
    function Studio() {
      const [draft, setDraft] = useState(defaultDraft('claude'))
      return (
        <StyleFields
          cli="claude"
          native={false}
          draft={draft}
          onChange={setDraft}
        />
      )
    }
    render(<Studio />)
    const selector = screen.getByRole('combobox', { name: 'Character border' })
    selector.focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('option', { name: 'Custom' }))
    const corner = screen.getByRole('textbox', { name: 'Top left' })
    await user.clear(corner)
    await user.type(corner, '*')
    await user.click(screen.getByRole('button', { name: 'Apply custom style' }))
    selector.focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('option', { name: 'ASCII' }))
    expect(
      screen.queryByRole('form', { name: 'Custom border editor' })
    ).not.toBeInTheDocument()
    selector.focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('option', { name: 'Custom' }))
    expect(screen.getByRole('textbox', { name: 'Top left' })).toHaveValue('*')
  })
})
