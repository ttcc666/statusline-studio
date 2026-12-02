import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, waitFor, within } from '@/test/test-utils'
import {
  commands,
  type ControlStatus,
  type ResourceSummary,
} from '@/lib/tauri-bindings'
import type * as TauriBindings from '@/lib/tauri-bindings'
import i18n from '@/i18n/config'
import { ControlCenter } from './ControlCenter'
import { McpEditor } from './McpEditor'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { useUIStore } from '@/store/ui-store'

vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: vi.fn() }))

vi.mock('./plugins/PluginPanel', () => ({
  PluginPanel: () => <div>Native plugin panel</div>,
}))

vi.mock('@/lib/tauri-bindings', async importOriginal => {
  const actual = await importOriginal<typeof TauriBindings>()
  return {
    ...actual,
    commands: {
      ...actual.commands,
      readControlCenter: vi.fn(),
      readControlScopes: vi.fn(),
      addControlProject: vi.fn(),
      removeControlProject: vi.fn(),
      saveControlMcp: vi.fn(),
      editControlMcp: vi.fn(),
      setControlTargets: vi.fn(),
      deleteControlResource: vi.fn(),
      importControlExisting: vi.fn(),
      importControlSkill: vi.fn(),
      planControlSync: vi.fn(),
      planControlRestore: vi.fn(),
      applyControlPlan: vi.fn(),
      inspectControlClients: vi.fn(),
    },
  }
})

const resourceFixture: ResourceSummary = {
  id: 'resource_1',
  name: 'docs',
  kind: 'mcp',
  revision: 1,
  targets: ['agy', 'claude', 'codex'],
  source: null,
  origin: null,
  files: 0,
  oauth: true,
  statuses: ['agy', 'claude', 'codex'].map(cli => ({
    cli: cli as 'agy' | 'claude' | 'codex',
    state: 'pending',
  })),
}
const existingFixture: ControlStatus['existing'][number] = {
  cli: 'claude',
  kind: 'mcp',
  name: 'existing',
  path: 'C:/fixture/.claude.json',
  managed: false,
  problem: null,
}
const status: ControlStatus = {
  resources: [resourceFixture],
  targets: ['agy', 'claude', 'codex'].map(cli => ({
    cli: cli as 'agy' | 'claude' | 'codex',
    mcpPath: `C:/fixture/${cli}/mcp`,
    skillsPath: `C:/fixture/${cli}/skills`,
    error: null,
  })),
  existing: [existingFixture],
  canRestore: true,
  recoveryPending: false,
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.resetAllMocks()
  vi.mocked(writeText).mockResolvedValue(undefined)
  // Select relies on pointer capture and scrolling, which jsdom does not implement.
  Element.prototype.hasPointerCapture = vi.fn(() => false)
  Element.prototype.scrollIntoView = vi.fn()
  // Radix form controls measure their native inputs; jsdom has no layout observer.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Windows')
  vi.mocked(commands.readControlScopes).mockResolvedValue({
    status: 'ok',
    data: { projects: [], recoveryScopes: [] },
  })
  vi.mocked(commands.readControlCenter).mockResolvedValue({
    status: 'ok',
    data: structuredClone(status),
  })
  vi.mocked(commands.saveControlMcp).mockResolvedValue({
    status: 'ok',
    data: 'resource_2',
  })
  vi.mocked(commands.applyControlPlan).mockResolvedValue({
    status: 'ok',
    data: null,
  })
  vi.mocked(commands.planControlSync).mockResolvedValue({
    status: 'ok',
    data: {
      id: 17,
      project: null,
      restoring: false,
      plaintextCredentials: true,
      changes: status.targets.map(target => ({
        cli: target.cli,
        name: 'docs',
        kind: 'mcp',
        path: target.mcpPath,
        action: 'install',
        files: 1,
      })),
    },
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Control center', () => {
  it('clears_scope_selection_name_and_client_filters_without_changing_targets', async () => {
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: {
        ...status,
        resources: [{ ...resourceFixture, targets: [], statuses: [] }],
      },
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    const selectedOnly = await screen.findByRole('checkbox', {
      name: 'Only resources selected in this scope',
    })
    await user.click(selectedOnly)
    expect(screen.getByText('No matching resources')).toBeInTheDocument()
    expect(screen.queryByText('No resources yet')).not.toBeInTheDocument()
    expect(screen.getByText('Showing 0 of 1')).toBeInTheDocument()
    await user.type(
      screen.getByRole('textbox', { name: 'Search by name…' }),
      'missing'
    )
    await user.click(screen.getByRole('combobox', { name: 'Filter by client' }))
    await user.click(screen.getByRole('option', { name: 'Codex CLI' }))
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(selectedOnly).not.toBeChecked()
    expect(
      screen.getByRole('textbox', { name: 'Search by name…' })
    ).toHaveValue('')
    expect(
      screen.getByRole('combobox', { name: 'Filter by client' })
    ).toHaveTextContent('All clients')
    expect(screen.getByText('docs')).toBeInTheDocument()
    expect(screen.getByText('Showing 1 of 1')).toBeInTheDocument()
    expect(commands.setControlTargets).not.toHaveBeenCalled()
  })

  it('shows_an_empty_library_without_a_sync_bar_or_filter_reset', async () => {
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: { ...status, resources: [] },
    })
    render(<ControlCenter />)
    expect(await screen.findByText('No resources yet')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Clear filters' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Review synchronization' })
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add MCP' })).toBeEnabled()
  })

  it('reviews_both_libraries_from_a_filtered_resource_page_and_restores_focus_on_cancel', async () => {
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: {
        ...status,
        resources: [
          resourceFixture,
          { ...resourceFixture, id: 'skill_2', kind: 'skill', name: 'writing' },
        ],
      },
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.type(
      await screen.findByRole('textbox', { name: 'Search by name…' }),
      'hidden'
    )
    expect(screen.getByText('No matching resources')).toBeInTheDocument()
    expect(screen.getByText('Resources to review · 2')).toBeInTheDocument()
    expect(
      screen.getByText(
        /All MCP and Skills changes, including filtered-out resources/
      )
    ).toBeInTheDocument()
    const review = screen.getByRole('button', {
      name: 'Review synchronization',
    })
    await user.click(review)
    const dialog = await screen.findByRole('alertdialog')
    expect(commands.planControlSync).toHaveBeenCalledExactlyOnceWith(null)
    expect(within(dialog).getAllByText(/docs · Install/)).toHaveLength(3)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(review).toHaveFocus())
    expect(
      screen.getByRole('textbox', { name: 'Search by name…' })
    ).toHaveValue('hidden')
    expect(commands.applyControlPlan).not.toHaveBeenCalled()
  })

  it('locks_scope_during_inline_review_and_exposes_preflight_errors', async () => {
    let finish!: (
      result: Awaited<ReturnType<typeof commands.planControlSync>>
    ) => void
    vi.mocked(commands.planControlSync).mockReturnValue(
      new Promise(resolve => {
        finish = resolve
      })
    )
    const user = userEvent.setup()
    render(<ControlCenter />)
    const review = await screen.findByRole('button', {
      name: 'Review synchronization',
    })
    await user.click(review)
    expect(review).toBeDisabled()
    expect(
      screen.getByRole('combobox', { name: 'Installation scope' })
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Manage projects' })
    ).toBeDisabled()
    finish({
      status: 'error',
      error: 'External files changed during preflight',
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'External files changed during preflight'
    )
    expect(review).toBeEnabled()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(commands.applyControlPlan).not.toHaveBeenCalled()
  })

  it('discloses_and_copies_complete_resource_details_without_implying_runtime_activation', async () => {
    const source = 'C:/fixture/downloads/long-resource-folder'
    const version = '1234567890abcdef1234567890abcdef12345678'
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: {
        ...status,
        resources: [
          {
            ...resourceFixture,
            kind: 'skill',
            source,
            files: 76,
            origin: {
              id: 'github:fixture',
              discoveryId: 'fixture',
              url: 'https://example.com/fixture',
              version,
            },
            statuses: [{ cli: 'agy', state: 'deployed' }],
          },
        ],
      },
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.click(await screen.findByRole('tab', { name: /Skills/ }))
    expect(screen.getByText(source)).not.toBeVisible()
    expect(screen.getByText(version)).not.toBeVisible()
    expect(screen.getByText('Files deployed')).toBeVisible()
    expect(
      screen.getByText(
        'Client loading and runtime connections have not been verified.'
      )
    ).toBeVisible()
    await user.click(screen.getByText('Resource details'))
    expect(screen.getByText(source)).toBeVisible()
    expect(screen.getByText(version)).toBeVisible()
    await user.click(
      screen.getByRole('button', { name: 'Copy source version' })
    )
    expect(writeText).toHaveBeenLastCalledWith(version)
    await user.click(screen.getByRole('button', { name: 'Copy path' }))
    expect(writeText).toHaveBeenLastCalledWith(source)
    expect(commands.applyControlPlan).not.toHaveBeenCalled()
  })

  it('opens_plugins_independently_of_mcp_catalog_errors', async () => {
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'error',
      error: 'Catalog is unavailable',
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.click(await screen.findByRole('tab', { name: 'Plugins' }))
    expect(screen.getByText('Native plugin panel')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Refresh' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('combobox', { name: 'Installation scope' })
    ).not.toBeInTheDocument()
    expect(commands.applyControlPlan).not.toHaveBeenCalled()
  })
  it('separates MCP and skill management while reviewing both together', async () => {
    const fixture = structuredClone(status)
    fixture.resources.push({
      ...resourceFixture,
      id: 'skill_1',
      name: 'design-guide',
      kind: 'skill',
      files: 3,
      oauth: false,
    })
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: fixture,
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    expect(await screen.findByText('docs')).toBeInTheDocument()
    expect(screen.queryByText('design-guide')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Import skill folder' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Detect CLI versions' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Review synchronization' })
    ).toBeEnabled()
    const mcpTab = screen.getByRole('tab', { name: /MCP servers/ })
    mcpTab.focus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('tab', { name: /Skills/ })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.getByText('design-guide')).toBeInTheDocument()
    expect(screen.queryByText('docs')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Add MCP' })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Import skill folder' })
    ).toBeEnabled()
    await user.click(screen.getByRole('tab', { name: /Sync & recovery/ }))
    expect(screen.getByText('docs')).toBeInTheDocument()
    expect(screen.getByText('design-guide')).toBeInTheDocument()
    expect(screen.getByText('Resources to review · 2')).toBeInTheDocument()
    expect(
      screen.getByText(/Synchronization covers both libraries/)
    ).toBeInTheDocument()
    expect(commands.applyControlPlan).not.toHaveBeenCalled()
  })

  it('filters the library by name and selected client with an empty result state', async () => {
    const fixture = structuredClone(status)
    fixture.resources.push({
      ...resourceFixture,
      id: 'mcp_2',
      name: 'local-tools',
      targets: ['agy'],
    })
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: fixture,
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    const search = await screen.findByRole('textbox', {
      name: 'Search by name…',
    })
    await user.type(search, ' DOCS ')
    expect(screen.getByText('docs')).toBeInTheDocument()
    expect(screen.queryByText('local-tools')).not.toBeInTheDocument()
    await user.clear(search)
    await user.click(screen.getByRole('combobox', { name: 'Filter by client' }))
    await user.click(await screen.findByRole('option', { name: 'Codex CLI' }))
    expect(screen.getByText('docs')).toBeInTheDocument()
    expect(screen.queryByText('local-tools')).not.toBeInTheDocument()
    await user.type(search, 'local')
    expect(screen.getByText('No matching resources')).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Filter by client' }))
    await user.click(await screen.findByRole('option', { name: 'All clients' }))
    expect(screen.getByText('local-tools')).toBeInTheDocument()
    expect(commands.setControlTargets).not.toHaveBeenCalled()
  })

  it('discovers only the current resource kind and filters by source client', async () => {
    const fixture = structuredClone(status)
    fixture.existing.push({
      ...existingFixture,
      kind: 'skill',
      name: 'writing',
      cli: 'codex',
    })
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: fixture,
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.click(
      await screen.findByRole('tab', { name: /Import from clients/ })
    )
    expect(screen.getByText('existing')).toBeInTheDocument()
    expect(screen.queryByText('writing')).not.toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Filter by client' }))
    await user.click(await screen.findByRole('option', { name: 'Codex CLI' }))
    expect(screen.queryByText('existing')).not.toBeInTheDocument()
    expect(screen.getByText('No matching resources')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /Skills/ }))
    await user.click(screen.getByRole('tab', { name: /Import from clients/ }))
    expect(screen.getByText('writing')).toBeInTheDocument()
    expect(screen.queryByText('existing')).not.toBeInTheDocument()
    await user.type(
      screen.getByRole('textbox', { name: 'Search by name…' }),
      'missing'
    )
    expect(screen.getByText('No matching resources')).toBeInTheDocument()
  })

  it('cancels the client picker with Escape without changing the filter', async () => {
    const user = userEvent.setup()
    render(<ControlCenter />)
    const picker = await screen.findByRole('combobox', {
      name: 'Filter by client',
    })
    picker.focus()
    await user.keyboard('{ArrowDown}')
    expect(await screen.findByRole('listbox')).toBeInTheDocument()
    await user.keyboard('{End}{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    )
    expect(picker).toHaveFocus()
    expect(picker).toHaveTextContent('All clients')
    expect(screen.getByText('docs')).toBeInTheDocument()
  })

  it('explains blocked deletion on focus without opening confirmation', async () => {
    const fixture = structuredClone(status)
    fixture.resources = [
      { ...resourceFixture, statuses: [{ cli: 'agy', state: 'deployed' }] },
    ]
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: fixture,
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    const remove = await screen.findByRole('button', { name: 'Delete docs' })
    remove.focus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Unselect all clients and synchronize before deleting'
    )
    expect(remove).toHaveAttribute('aria-disabled', 'true')
    expect(remove).not.toHaveAttribute('title')
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(commands.deleteControlResource).not.toHaveBeenCalled()
  })

  it('keeps client paths and version detection in the client section', async () => {
    vi.mocked(commands.inspectControlClients).mockResolvedValue({
      status: 'ok',
      data: [
        { cli: 'agy', version: '1.2.3', error: null },
        { cli: 'claude', version: null, error: 'CLI not installed' },
      ],
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await screen.findByText('docs')
    expect(screen.queryByText('C:/fixture/codex/mcp')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Clients' }))
    for (const target of status.targets) {
      expect(screen.getByText(target.mcpPath)).toBeInTheDocument()
      expect(screen.getByText(target.skillsPath)).toBeInTheDocument()
    }
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: 'Detect CLI versions' })
    )
    expect(await screen.findByText('1.2.3')).toBeInTheDocument()
    expect(screen.getByText('CLI not installed')).toBeInTheDocument()
    expect(commands.inspectControlClients).toHaveBeenCalledTimes(1)
  })

  it('cancels the MCP dialog without saving and returns focus to its opener', async () => {
    const user = userEvent.setup()
    render(<ControlCenter />)
    const add = await screen.findByRole('button', { name: 'Add MCP' })
    await user.click(add)
    const dialog = screen.getByRole('dialog', { name: 'Add MCP' })
    await user.type(
      within(dialog).getByLabelText('Server identifier (required)'),
      'draft'
    )
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    expect(add).toHaveFocus()
    expect(commands.saveControlMcp).not.toHaveBeenCalled()
    await user.click(add)
    expect(screen.getByLabelText('Server identifier (required)')).toHaveValue(
      ''
    )
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
  })

  it('saves one MCP for three clients without deploying it', async () => {
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.click(await screen.findByRole('button', { name: 'Add MCP' }))
    await user.type(
      screen.getByLabelText('Server identifier (required)'),
      'team-docs'
    )
    await user.type(
      screen.getByLabelText('MCP endpoint (required)'),
      'https://example.com/mcp'
    )
    fireEvent.change(
      screen.getByLabelText('HTTP headers (JSON object, optional)'),
      { target: { value: '{"Authorization":"Bearer private-fixture"}' } }
    )
    await user.click(screen.getByRole('button', { name: 'Save to library' }))
    await waitFor(() =>
      expect(commands.saveControlMcp).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'team-docs',
          targets: ['agy', 'claude', 'codex'],
          headers: { Authorization: 'Bearer private-fixture' },
        }),
        null
      )
    )
    expect(commands.applyControlPlan).not.toHaveBeenCalled()
    expect(commands.planControlSync).not.toHaveBeenCalled()
    expect(await screen.findByText(/Saved to the library/)).toBeInTheDocument()
    expect(
      screen.queryByDisplayValue(/private-fixture/)
    ).not.toBeInTheDocument()
  })

  it('requires a reviewed three-client plan before applying and reports file status', async () => {
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.click(
      await screen.findByRole('tab', { name: /Sync & recovery/ })
    )
    await user.click(
      await screen.findByRole('button', { name: 'Review synchronization' })
    )
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getAllByText(/docs · Install/)).toHaveLength(3)
    expect(dialog).toHaveTextContent('plain text')
    expect(commands.applyControlPlan).not.toHaveBeenCalled()
    await user.click(
      within(dialog).getByRole('button', { name: 'Apply to clients' })
    )
    await waitFor(() =>
      expect(commands.applyControlPlan).toHaveBeenCalledWith(17, null)
    )
    expect(
      await screen.findByText(/Runtime connections have not been tested/)
    ).toBeInTheDocument()
  })

  it('expires a failed apply plan and exposes the error', async () => {
    vi.mocked(commands.applyControlPlan).mockResolvedValue({
      status: 'error',
      error: 'External configuration changed',
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.click(
      await screen.findByRole('tab', { name: /Sync & recovery/ })
    )
    await user.click(
      await screen.findByRole('button', { name: 'Review synchronization' })
    )
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Apply to clients',
      })
    )
    expect(
      await screen.findByText('External configuration changed')
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    )
    expect(
      screen.queryByText(/Runtime connections have not been tested/)
    ).not.toBeInTheDocument()
    expect(commands.applyControlPlan).toHaveBeenCalledTimes(1)
  })

  it('changes target selection without immediately removing configuration', async () => {
    vi.mocked(commands.setControlTargets).mockResolvedValue({
      status: 'ok',
      data: null,
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.click(
      await screen.findByRole('checkbox', { name: 'Claude Code' })
    )
    await waitFor(() =>
      expect(commands.setControlTargets).toHaveBeenCalledWith(
        'resource_1',
        1,
        ['agy', 'codex'],
        null
      )
    )
    expect(commands.applyControlPlan).not.toHaveBeenCalled()
  })

  it('imports existing MCP definitions and local skill folders through native commands', async () => {
    vi.mocked(commands.importControlExisting).mockResolvedValue({
      status: 'ok',
      data: 'resource_2',
    })
    vi.mocked(commands.importControlSkill).mockResolvedValue({
      status: 'ok',
      data: 'resource_3',
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.click(
      await screen.findByRole('tab', { name: /Import from clients/ })
    )
    await user.click(screen.getByRole('button', { name: 'Import to library' }))
    await waitFor(() =>
      expect(commands.importControlExisting).toHaveBeenCalledWith(
        'claude',
        'mcp',
        'existing',
        null
      )
    )
    await user.click(screen.getByRole('tab', { name: /Skills/ }))
    await user.click(
      screen.getByRole('button', { name: 'Import skill folder' })
    )
    await waitFor(() =>
      expect(commands.importControlSkill).toHaveBeenCalledWith(
        null,
        null,
        ['agy', 'claude', 'codex'],
        null
      )
    )
    expect(commands.applyControlPlan).not.toHaveBeenCalled()
  })

  it('blocks edits while recovery is pending and previews restore', async () => {
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: { ...status, recoveryPending: true },
    })
    vi.mocked(commands.planControlRestore).mockResolvedValue({
      status: 'ok',
      data: {
        id: 19,
        restoring: true,
        project: null,
        changes: [],
        plaintextCredentials: false,
      },
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    expect(
      await screen.findByRole('button', { name: 'Add MCP' })
    ).toBeDisabled()
    await user.click(screen.getByRole('tab', { name: /Sync & recovery/ }))
    expect(
      screen.getByRole('button', { name: 'Review synchronization' })
    ).toBeDisabled()
    await user.click(
      screen.getByRole('button', { name: 'Recover interrupted deployment' })
    )
    const dialog = await screen.findByRole('alertdialog')
    await user.click(
      within(dialog).getByRole('button', { name: 'Apply to clients' })
    )
    await waitFor(() =>
      expect(commands.applyControlPlan).toHaveBeenCalledWith(19, null)
    )
  })

  it('filters_library_by_deployment_status_and_respects_global_sidebar_toggle', async () => {
    const fixture = structuredClone(status)
    fixture.resources.push({
      ...resourceFixture,
      id: 'mcp_conflict',
      name: 'conflicted-server',
      statuses: [{ cli: 'agy', state: 'conflict' }],
    })
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: fixture,
    })
    useUIStore.getState().setLeftSidebarVisible(true)
    const user = userEvent.setup()
    render(<ControlCenter />)
    await screen.findByText('conflicted-server')
    await user.click(screen.getByRole('combobox', { name: 'Filter by status' }))
    await user.click(
      await screen.findByRole('option', { name: 'External change' })
    )
    expect(screen.getByText('conflicted-server')).toBeInTheDocument()
    expect(screen.queryByText('docs')).not.toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Filter by status' }))
    await user.click(
      await screen.findByRole('option', { name: 'Files deployed' })
    )
    expect(screen.getByText('No matching resources')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByText('docs')).toBeInTheDocument()
    expect(screen.getByText('conflicted-server')).toBeInTheDocument()

    useUIStore.getState().setLeftSidebarVisible(false)
    await waitFor(() =>
      expect(
        screen.queryByRole('tablist', { name: 'Control center sections' })
      ).not.toBeInTheDocument()
    )
    useUIStore.getState().setLeftSidebarVisible(true)
  })
})

describe('Project installations', () => {
  const project = { id: 'project_1', name: 'Project A', path: 'C:/projects/A' }

  beforeEach(() => {
    vi.mocked(commands.readControlScopes).mockResolvedValue({
      status: 'ok',
      data: { projects: [project], recoveryScopes: [] },
    })
    vi.mocked(commands.setControlTargets).mockResolvedValue({
      status: 'ok',
      data: null,
    })
  })

  it('isolates_scope_queries_and_binds_preview_and_apply_to_the_project', async () => {
    vi.mocked(commands.readControlCenter).mockImplementation(async scope => ({
      status: 'ok',
      data: {
        ...status,
        resources: [
          { ...resourceFixture, name: scope ? 'project-docs' : 'global-docs' },
        ],
      },
    }))
    vi.mocked(commands.planControlSync).mockResolvedValue({
      status: 'ok',
      data: {
        id: 71,
        project,
        changes: [],
        restoring: false,
        plaintextCredentials: false,
      },
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await screen.findByText('global-docs')
    await user.click(
      screen.getByRole('combobox', { name: 'Installation scope' })
    )
    await user.click(screen.getByRole('option', { name: /Project A/ }))
    await screen.findByText('project-docs')
    expect(screen.queryByText('global-docs')).not.toBeInTheDocument()
    expect(commands.readControlCenter).toHaveBeenLastCalledWith('project_1')
    await user.click(screen.getByRole('tab', { name: /Sync & recovery/ }))
    const selector = screen.getByRole('combobox', {
      name: 'Installation scope',
    })
    await user.click(
      screen.getByRole('button', { name: 'Review synchronization' })
    )
    const dialog = await screen.findByRole('alertdialog')
    expect(selector).toBeDisabled()
    expect(dialog).toHaveTextContent('C:/projects/A')
    expect(commands.planControlSync).toHaveBeenCalledWith('project_1')
    await user.click(
      within(dialog).getByRole('button', { name: 'Apply to clients' })
    )
    await waitFor(() =>
      expect(commands.applyControlPlan).toHaveBeenCalledWith(71, 'project_1')
    )
  })

  it('changes_project_skill_targets_as_a_shared_pair', async () => {
    vi.mocked(commands.readControlCenter).mockResolvedValue({
      status: 'ok',
      data: {
        ...status,
        resources: [{ ...resourceFixture, kind: 'skill', files: 1 }],
      },
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await screen.findByRole('button', { name: 'Add MCP' })
    await user.click(
      screen.getByRole('combobox', { name: 'Installation scope' })
    )
    await user.click(screen.getByRole('option', { name: /Project A/ }))
    await user.click(screen.getByRole('tab', { name: /Skills/ }))
    await user.click(
      await screen.findByRole('checkbox', {
        name: 'agy + Codex (shared folder)',
      })
    )
    await waitFor(() =>
      expect(commands.setControlTargets).toHaveBeenCalledWith(
        'resource_1',
        1,
        ['claude'],
        'project_1'
      )
    )
    expect(
      screen.queryByRole('checkbox', { name: 'Codex CLI' })
    ).not.toBeInTheDocument()
  })

  it('handles_cancelled_registration_and_failed_removal_without_switching_scope', async () => {
    vi.mocked(commands.addControlProject).mockResolvedValue({
      status: 'ok',
      data: null,
    })
    vi.mocked(commands.removeControlProject).mockResolvedValue({
      status: 'error',
      error: 'Unselect project resources and synchronize first',
    })
    const user = userEvent.setup()
    render(<ControlCenter />)
    await user.click(
      await screen.findByRole('button', { name: 'Manage projects' })
    )
    await user.click(
      await screen.findByRole('menuitem', { name: 'Add project folder' })
    )
    await waitFor(() =>
      expect(commands.addControlProject).toHaveBeenCalledOnce()
    )
    expect(
      screen.getByRole('combobox', { name: 'Installation scope' })
    ).toHaveTextContent('Global')
    await user.click(
      screen.getByRole('combobox', { name: 'Installation scope' })
    )
    await user.click(screen.getByRole('option', { name: /Project A/ }))
    await user.click(
      await screen.findByRole('button', { name: 'Manage projects' })
    )
    await user.click(
      await screen.findByRole('menuitem', { name: 'Remove project from list' })
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unselect project resources'
    )
    expect(
      screen.getByRole('combobox', { name: 'Installation scope' })
    ).toHaveTextContent('Project A')
  })

  it('routes_pending_recovery_to_its_project_and_blocks_shared_edits', async () => {
    vi.mocked(commands.readControlScopes).mockResolvedValue({
      status: 'ok',
      data: { projects: [project], recoveryScopes: [project.id] },
    })
    vi.mocked(commands.readControlCenter).mockImplementation(async scope => ({
      status: 'ok',
      data: { ...status, recoveryPending: scope === project.id },
    }))
    const user = userEvent.setup()
    render(<ControlCenter />)
    expect(
      await screen.findByRole('button', { name: 'Add MCP' })
    ).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Project A' }))
    await waitFor(() =>
      expect(commands.readControlCenter).toHaveBeenLastCalledWith(project.id)
    )
    await user.click(screen.getByRole('tab', { name: /Sync & recovery/ }))
    expect(
      await screen.findByRole('button', {
        name: 'Recover interrupted deployment',
      })
    ).toBeEnabled()
  })
})

describe('MCP input boundary', () => {
  it.each([
    {
      field: 'name',
      label: 'Server identifier (required)',
      name: '',
      url: '',
      transport: 'http',
      message: 'Please fill in Server identifier',
    },
    {
      field: 'url',
      label: 'MCP endpoint (required)',
      name: 'docs',
      url: '',
      transport: 'http',
      message: 'Please fill in MCP endpoint',
    },
    {
      field: 'url',
      label: 'MCP endpoint (required)',
      name: 'docs',
      url: 'not-a-url',
      transport: 'http',
      message: 'Please enter a valid value for MCP endpoint',
    },
    {
      field: 'command',
      label: 'Executable (required)',
      name: 'docs',
      url: '',
      transport: 'stdio',
      message: 'Please fill in Executable',
    },
  ])(
    'shows an in-app error for $field with $transport and $message',
    async ({ label, name, url, transport, message }) => {
      const user = userEvent.setup()
      render(<McpEditor onSaved={vi.fn()} onClose={vi.fn()} />)
      if (transport === 'stdio')
        await user.click(screen.getByRole('radio', { name: 'stdio' }))
      if (name)
        await user.type(
          screen.getByLabelText('Server identifier (required)'),
          name
        )
      if (url)
        await user.type(screen.getByLabelText('MCP endpoint (required)'), url)
      const control = screen.getByLabelText(label)
      expect(control).toHaveAttribute('aria-invalid', 'false')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Save to library' }))
      const error = await screen.findByRole('alert')
      expect(error).toHaveTextContent(message)
      expect(control).toHaveAttribute('aria-invalid', 'true')
      expect(control).toHaveAttribute('aria-describedby', error.id)
      await waitFor(() => expect(error).toHaveFocus())
      expect(commands.saveControlMcp).not.toHaveBeenCalled()
      await user.type(control, 'x')
      expect(control).toHaveAttribute('aria-invalid', 'false')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    }
  )

  it('announces malformed arguments only after submission and never saves', async () => {
    const user = userEvent.setup()
    render(<McpEditor onSaved={vi.fn()} onClose={vi.fn()} />)
    await user.click(screen.getByRole('radio', { name: 'stdio' }))
    const args = screen.getByLabelText('Arguments (JSON string array)')
    expect(args).toHaveAttribute('aria-invalid', 'false')
    await user.type(
      screen.getByLabelText('Server identifier (required)'),
      'local-tool'
    )
    await user.type(screen.getByLabelText('Executable (required)'), 'node')
    fireEvent.change(args, { target: { value: '[42]' } })
    await user.click(screen.getByRole('button', { name: 'Save to library' }))
    expect(args).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('JSON array of strings')
    expect(commands.saveControlMcp).not.toHaveBeenCalled()
    fireEvent.input(args, { target: { value: '["server.js"]' } })
    expect(args).toHaveAttribute('aria-invalid', 'false')
  })

  it('keeps existing secrets unless explicitly replaced or cleared', async () => {
    const user = userEvent.setup()
    render(
      <McpEditor
        resource={status.resources[0]}
        detail={{
          config: {
            transport: 'http',
            command: '',
            args: [],
            url: 'https://example.com',
            oauth: false,
          },
          envNames: [],
          headerNames: ['Authorization'],
        }}
        onSaved={vi.fn()}
        onClose={vi.fn()}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Save to library' }))
    await waitFor(() =>
      expect(commands.saveControlMcp).toHaveBeenCalledWith(
        expect.objectContaining({ headers: null, revision: 1 }),
        null
      )
    )
    fireEvent.change(
      screen.getByLabelText('HTTP headers (JSON object, optional)'),
      { target: { value: '{}' } }
    )
    await user.click(screen.getByRole('button', { name: 'Save to library' }))
    await waitFor(() =>
      expect(commands.saveControlMcp).toHaveBeenLastCalledWith(
        expect.objectContaining({ headers: {} }),
        null
      )
    )
  })

  it('appends stdio arguments and header key-value pairs via helper controls', async () => {
    const user = userEvent.setup()
    render(<McpEditor onSaved={vi.fn()} onClose={vi.fn()} />)
    await user.type(screen.getByLabelText('Key'), 'X-Api-Key')
    await user.type(screen.getByLabelText('Value'), 'secret-val')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(
      screen.getByLabelText('HTTP headers (JSON object, optional)')
    ).toHaveValue(JSON.stringify({ 'X-Api-Key': 'secret-val' }, null, 2))

    await user.click(screen.getByRole('radio', { name: 'stdio' }))
    await user.type(screen.getByRole('textbox', { name: 'Add arg' }), '--stdio')
    await user.click(screen.getByRole('button', { name: 'Add arg' }))
    expect(screen.getByLabelText('Arguments (JSON string array)')).toHaveValue(
      '["--stdio"]'
    )
  })
})
