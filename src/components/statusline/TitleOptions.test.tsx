import { useState } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test/test-utils'
import i18n from '@/i18n/config'
import { defaultDraft, generateOutput } from '@/lib/statusline/model'
import { TitleOptions } from './TitleOptions'
import { ModuleFields, TitleFields } from './ModuleFields'

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn()
})
beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('official title controls', () => {
  it('switches Claude native settings while retaining explicit false values', async () => {
    const user = userEvent.setup()
    function Editor() {
      const [draft, setDraft] = useState(defaultDraft('claude'))
      return (
        <>
          <TitleOptions cli="claude" draft={draft} onChange={setDraft} />
          <output data-testid="request">
            {JSON.stringify(generateOutput('claude', draft).request)}
          </output>
        </>
      )
    }
    render(<Editor />)
    const mode = screen.getByRole('combobox', { name: 'Title management' })
    expect(mode).toHaveAccessibleDescription(/automatic session naming/)
    expect(
      screen.queryByRole('combobox', {
        name: 'Native title follows session renaming',
      })
    ).not.toBeInTheDocument()
    mode.focus()
    await user.keyboard('{Enter}')
    await user.click(
      screen.getByRole('option', { name: 'Claude native title' })
    )
    for (const name of [
      'Native title follows session renaming',
      'Terminal tab / taskbar progress',
    ]) {
      screen.getByRole('combobox', { name }).focus()
      await user.keyboard('{Enter}')
      await user.click(screen.getByRole('option', { name: 'Off' }))
    }
    expect(
      JSON.parse(screen.getByTestId('request').textContent as string)
    ).toMatchObject({
      claudeTitleMode: 'native',
      terminalTitleFromRename: false,
      terminalProgressBarEnabled: false,
      oscTitle: false,
    })
    mode.focus()
    await user.keyboard('{Enter}')
    await user.click(
      screen.getByRole('option', { name: 'Disable title updates' })
    )
    expect(
      JSON.parse(screen.getByTestId('request').textContent as string)
    ).toMatchObject({
      claudeTitleMode: 'disabled',
      terminalTitleFromRename: null,
      terminalProgressBarEnabled: false,
      oscTitle: false,
    })
    mode.focus()
    await user.keyboard('{Enter}')
    await user.click(
      screen.getByRole('option', { name: 'Claude native title' })
    )
    expect(
      screen.getByRole('combobox', {
        name: 'Native title follows session renaming',
      })
    ).toHaveTextContent('Off')
  })

  it('exposes agy pause with its help text and only native title management for Codex', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const draft = defaultDraft('agy')
    const { rerender } = render(
      <TitleOptions cli="agy" draft={draft} onChange={onChange} />
    )
    screen.getByRole('combobox', { name: 'Title management' }).focus()
    await user.keyboard('{Enter}')
    await user.click(
      screen.getByRole('option', { name: 'Pause title updates' })
    )
    expect(onChange).toHaveBeenLastCalledWith({
      ...draft,
      agyTitleMode: 'paused',
      oscTitleSync: false,
    })
    rerender(
      <TitleOptions
        cli="agy"
        draft={{ ...draft, agyTitleMode: 'paused' }}
        onChange={onChange}
      />
    )
    expect(
      screen.getByRole('combobox', { name: 'Title management' })
    ).toHaveAccessibleDescription(/Keep the title command/)
    rerender(
      <TitleOptions
        cli="codex"
        draft={defaultDraft('codex')}
        onChange={onChange}
      />
    )
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getAllByRole('switch')).toHaveLength(1)
  })

  it('searches and reorders advanced title fields without losing hidden selections', async () => {
    const user = userEvent.setup()
    function Editor() {
      const [draft, setDraft] = useState(defaultDraft('agy'))
      return (
        <>
          <TitleFields draft={draft} onChange={setDraft} />
          <output data-testid="request">
            {JSON.stringify(generateOutput('agy', draft).request)}
          </output>
        </>
      )
    }
    render(<Editor />)
    const search = screen.getByRole('searchbox', {
      name: 'Search title fields',
    })
    await user.click(search)
    await user.paste('data:cost.')
    expect(screen.getAllByRole('switch')).toHaveLength(3)
    await user.click(
      screen.getByRole('switch', { name: 'data:cost.estimated' })
    )
    await user.click(
      screen.getByRole('switch', { name: 'data:cost.total_usd' })
    )
    await user.click(
      screen.getByRole('button', { name: 'Move data:cost.estimated up' })
    )
    await user.click(
      screen.getByRole('button', { name: 'Move data:cost.estimated up' })
    )
    const script = JSON.parse(
      screen.getByTestId('request').textContent as string
    ).titleScript as string
    expect(script.slice(script.indexOf('$parts ='))).toMatch(
      /data:cost\.estimated[\s\S]+data:cost\.total_usd/
    )
    await user.clear(search)
    expect(screen.getByRole('switch', { name: 'appName' })).toBeChecked()
    expect(
      screen.getByRole('switch', { name: 'data:cost.estimated' })
    ).toBeChecked()
    screen.getByRole('combobox', { name: 'Category' }).focus()
    await user.keyboard('{Enter}')
    await user.click(screen.getByRole('option', { name: 'cost' }))
    expect(screen.getAllByRole('switch')).toHaveLength(3)
    await user.click(search)
    await user.paste('missing-field')
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  it('reveals advanced modules on demand while keeping selected fields visible', async () => {
    const user = userEvent.setup()
    function Editor() {
      const [draft, setDraft] = useState(defaultDraft('codex'))
      return (
        <ModuleFields
          cli="codex"
          native={false}
          mcp
          draft={draft}
          onChange={setDraft}
        />
      )
    }
    render(<Editor />)
    expect(
      screen.queryByRole('checkbox', { name: 'JSON · config.profile' })
    ).not.toBeInTheDocument()
    const search = screen.getByRole('textbox', { name: 'Find modules' })
    await user.click(search)
    await user.paste('config.profile')
    const profile = screen.getByRole('checkbox', {
      name: 'JSON · config.profile',
    })
    await user.click(profile)
    await user.clear(search)
    expect(
      screen.getByRole('checkbox', { name: 'JSON · config.profile' })
    ).toBeChecked()
    expect(
      screen.queryByRole('checkbox', { name: 'JSON · app.display_mode' })
    ).not.toBeInTheDocument()
    await user.click(
      screen.getByRole('switch', { name: 'Show advanced official fields' })
    )
    expect(
      screen.getByRole('checkbox', { name: 'JSON · app.display_mode' })
    ).not.toBeChecked()
  })
})
