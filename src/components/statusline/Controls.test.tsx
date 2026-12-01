import { useState } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@/test/test-utils'
import i18n from '@/i18n/config'
import { defaultDraft } from '@/lib/statusline/model'
import { commands } from '@/lib/tauri-bindings'
import { useUIStore } from '@/store/ui-store'
import { PreferencesDialog } from '@/components/preferences/PreferencesDialog'
import { ColorField, SelectField } from './Fields'
import { ModuleFields } from './ModuleFields'
import { StatuslineStudio } from './StatuslineStudio'
import {
  applyStatusline,
  reviewStatusline,
} from '@/lib/commands/statusline-commands'

vi.mock('@/components/statusline/SourcePanel', () => ({
  SourcePanel: () => null,
}))
vi.mock('@/lib/commands/statusline-commands', () => ({
  reviewStatusline: vi.fn(),
  applyStatusline: vi.fn().mockResolvedValue(undefined),
  restoreStatusline: vi.fn(),
}))

beforeAll(() => {
  // jsdom has no scroll layout; Radix scrolls the focused option into view.
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.clearAllMocks()
  useUIStore.getState().setStatuslineCli('agy')
})

describe('Workbench controls', () => {
  it('explains retention priority and changes it with the keyboard without reordering', async () => {
    const user = userEvent.setup()
    const draft = defaultDraft('claude')
    draft.presentation.adaptiveLayout = true
    const onChange = vi.fn()
    render(
      <ModuleFields
        cli="claude"
        draft={draft}
        native={false}
        mcp={false}
        onChange={onChange}
      />
    )
    const picker = screen.getByRole('combobox', {
      name: 'model.display_name · Narrow-screen retention priority',
    })
    expect(picker).toHaveTextContent('Normal')
    expect(picker).toHaveAccessibleDescription(
      /Low \(0\) hides first.*Ties hide from last to first/
    )
    picker.focus()
    await user.keyboard('{Enter}')
    const low = await screen.findByRole('option', { name: 'Low: hide first' })
    expect(low).toBeVisible()
    expect(
      screen.getByRole('option', { name: 'High: keep longer' })
    ).toBeVisible()
    await user.keyboard('{Home}{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      ...draft,
      modules: draft.modules.map(item =>
        item.id === 'modelName' ? { ...item, priority: 0 } : item
      ),
    })
    await waitFor(() => expect(picker).toHaveFocus())
  })

  it('maps the hidden select option back to an empty draft value', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <SelectField
        label="Vim mode"
        value="NORMAL"
        options={[
          ['NORMAL', 'Normal'],
          ['', 'Hidden'],
        ]}
        onChange={onChange}
      />
    )
    screen.getByRole('combobox', { name: 'Vim mode' }).focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('option', { name: 'Hidden' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('')
  })

  it('rejects an invalid color and commits a complete custom HEX value', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <ColorField label="Model color" value="#5B8DEF" onChange={onChange} />
    )
    await user.click(screen.getByRole('button', { name: 'Model color' }))
    const input = screen.getByRole('textbox', { name: 'HEX color' })
    await user.clear(input)
    await user.type(input, '#12xz')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('button', { name: 'Use color' })).toBeDisabled()
    expect(onChange).not.toHaveBeenCalled()
    await user.clear(input)
    await user.type(input, '#a1b2c3')
    await user.click(screen.getByRole('button', { name: 'Use color' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('#A1B2C3')
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Model color' })).toHaveFocus()
    )
  })

  it('applies a palette color without submitting or closing the editor', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <ColorField label="Separator color" value="#5B8DEF" onChange={onChange} />
    )
    await user.click(screen.getByRole('button', { name: 'Separator color' }))
    await user.click(screen.getByRole('button', { name: '#10B981' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('#10B981')
    expect(screen.getByRole('textbox', { name: 'HEX color' })).toHaveValue(
      '#10B981'
    )
    await user.keyboard('{Escape}')
    expect(
      screen.queryByRole('textbox', { name: 'HEX color' })
    ).not.toBeInTheDocument()
  })

  it('stores the selected module position as a number without changing other fields', async () => {
    const user = userEvent.setup()
    const draft = defaultDraft('agy')
    const onChange = vi.fn()
    render(
      <ModuleFields
        cli="agy"
        draft={draft}
        native={false}
        mcp={false}
        onChange={onChange}
      />
    )
    screen
      .getByRole('combobox', { name: 'model.display_name display position' })
      .focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('option', { name: 'Line 2' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      ...draft,
      modules: draft.modules.map((item, index) =>
        index === 0 ? { ...item, row: 2 } : item
      ),
    })
  })

  it('adds a native field once and resets the add-field picker', async () => {
    const user = userEvent.setup()
    function NativeEditor() {
      const [draft, setDraft] = useState(defaultDraft('codex'))
      return (
        <ModuleFields
          cli="codex"
          draft={draft}
          native
          mcp={false}
          onChange={setDraft}
        />
      )
    }
    render(<NativeEditor />)
    screen.getByRole('combobox', { name: 'Add a field' }).focus()
    await user.keyboard('{Enter}')
    const field = 'context-used'
    await user.click(await screen.findByRole('option', { name: field }))
    expect(screen.getByText(field, { selector: 'code' })).toBeInTheDocument()
    const trigger = screen.getByRole('combobox', { name: 'Add a field' })
    expect(trigger).toHaveTextContent('Choose a field to add')
    await waitFor(() => expect(trigger).toHaveFocus())
    trigger.focus()
    await user.keyboard('{Enter}')
    expect(
      screen.queryByRole('option', { name: field })
    ).not.toBeInTheDocument()
  })

  it('saves the selected theme while preserving language and shortcut preferences', async () => {
    const user = userEvent.setup()
    vi.mocked(commands.loadPreferences).mockResolvedValueOnce({
      status: 'ok',
      data: {
        theme: 'light',
        language: 'en',
        quick_pane_shortcut: 'CommandOrControl+Shift+P',
      },
    })
    useUIStore.getState().setPreferencesOpen(true)
    render(<PreferencesDialog />)
    const trigger = await screen.findByRole('combobox', { name: 'Color Theme' })
    await waitFor(() => expect(trigger).toBeEnabled())
    trigger.focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('option', { name: 'Dark' }))
    await waitFor(() =>
      expect(commands.savePreferences).toHaveBeenCalledExactlyOnceWith({
        theme: 'dark',
        language: 'en',
        quick_pane_shortcut: 'CommandOrControl+Shift+P',
      })
    )
    expect(
      screen.queryByRole('tab', { name: 'Advanced' })
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Example Settings/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(useUIStore.getState().preferencesOpen).toBe(false)
  })

  it('keeps newer edits dirty when an earlier save completes', async () => {
    useUIStore.getState().setStatuslineCli('codex')
    const user = userEvent.setup()
    render(<StatuslineStudio />)
    expect(await screen.findByText('New draft')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Minimal' }))
    let finishSave!: () => void
    vi.mocked(commands.saveStatuslineDraft).mockImplementationOnce(
      (_cli, draft) =>
        new Promise(resolve => {
          finishSave = () => {
            vi.mocked(commands.readStatusline).mockResolvedValueOnce({
              status: 'ok',
              data: {
                configPath: 'fixture',
                mode: null,
                provider: null,
                configError: null,
                backupPath: null,
                draft,
              },
            })
            resolve({ status: 'ok', data: null })
          }
        })
    )
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await user.click(screen.getByRole('button', { name: 'Detailed' }))
    finishSave()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled()
    )
    expect(screen.getByText('Unsaved changes')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Minimal' }))
    expect(screen.getByText('Draft saved')).toBeVisible()
    expect(applyStatusline).not.toHaveBeenCalled()
  })

  it('groups review changes by file and only applies after explicit confirmation', async () => {
    const user = userEvent.setup()
    const agent = vi
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue('Windows')
    const path = 'C:\\test workspace\\settings.json'
    const command = '"C:\\\\test workspace\\\\statusline-studio.cmd"'
    useUIStore.getState().setStatuslineCli('codex')
    vi.mocked(reviewStatusline).mockResolvedValue({
      id: 17,
      changes: [
        {
          path,
          key: 'statusLine.command',
          before: 'configured',
          after: command,
        },
        { path, key: 'statusLine.type', before: null, after: '"command"' },
      ],
    })
    render(<StatuslineStudio />)
    expect(await screen.findByText('New draft')).toBeVisible()
    const review = screen.getByRole('button', { name: 'Review changes' })
    await waitFor(() => expect(review).toBeEnabled())
    await user.click(review)
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getAllByText(path)).toHaveLength(1)
    expect(within(dialog).getByText(command)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(applyStatusline).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(review).toHaveFocus())
    expect(applyStatusline).not.toHaveBeenCalled()
    expect(screen.getByText('Last review: 2 differences')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Minimal' }))
    expect(screen.getByText('Unsaved changes')).toBeVisible()
    expect(
      screen.queryByText('Last review: 2 differences')
    ).not.toBeInTheDocument()
    await user.click(review)
    const confirmed = await screen.findByRole('alertdialog')
    await user.click(
      within(confirmed).getByRole('button', { name: 'Apply changes' })
    )
    await waitFor(() => expect(applyStatusline).toHaveBeenCalledOnce())
    expect(vi.mocked(applyStatusline).mock.calls[0]?.[0]).toBe(17)
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    )
    agent.mockRestore()
  }, 15000)
})
