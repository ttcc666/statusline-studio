import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@/test/test-utils'
import i18n from '@/i18n/config'
import type {
  Cli,
  PluginInventory,
  PluginPlan,
  PluginRequest,
} from '@/lib/tauri-bindings'
import { pluginActions } from '@/lib/commands/plugin-commands'
import { PluginPanel } from './PluginPanel'

vi.mock('@/lib/commands/plugin-commands', () => ({
  pluginActions: {
    read: vi.fn(),
    preview: vi.fn(),
    apply: vi.fn(),
    cancel: vi.fn(),
  },
}))

function fixture(cli: Cli): PluginInventory {
  return {
    cli,
    version: `${cli} fixture-1`,
    marketplacesError: null,
    marketplaces: [
      { name: 'fixture-market', source: 'org/plugins', metadata: '{}' },
    ],
    plugins: [
      {
        id: 'tools@fixture-market',
        name: 'Tools',
        version: '1.0',
        marketplace: 'fixture-market',
        source: 'org/plugins',
        scope: 'user',
        installed: true,
        enabled: true,
        components: ['skills: debug'],
        metadata: '{"skills":["debug"],"customPolicy":"requires trust"}',
      },
      {
        id: 'new@fixture-market',
        name: 'New tool',
        version: '2.0',
        marketplace: 'fixture-market',
        source: 'org/plugins',
        scope: null,
        installed: false,
        enabled: false,
        components: [],
        metadata: '{}',
      },
    ],
  }
}

const lock = vi.fn()

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.resetAllMocks()
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Windows')
  Element.prototype.hasPointerCapture = vi.fn(() => false)
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  vi.mocked(pluginActions.read).mockImplementation(async cli => fixture(cli))
  vi.mocked(pluginActions.preview).mockImplementation(async request => ({
    id: 7,
    request,
    args: ['plugin', request.action, request.target],
    approvalCommand: null,
  }))
  vi.mocked(pluginActions.apply).mockResolvedValue({ status: 'completed' })
  vi.mocked(pluginActions.cancel).mockResolvedValue(null)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function choose(cli: 'Claude Code' | 'Codex CLI') {
  const user = userEvent.setup()
  await screen.findByText('Tools')
  await user.click(screen.getByRole('radio', { name: cli }))
  await screen.findByText(
    cli === 'Claude Code' ? 'claude fixture-1' : 'codex fixture-1'
  )
  return user
}

describe('Native plugin center', () => {
  it('keeps_one_client_selected_resets_search_and_refreshes_only_that_inventory', async () => {
    const user = userEvent.setup()
    render(<PluginPanel onBusyChange={lock} />)
    await screen.findByText('Tools')
    await user.click(screen.getByRole('radio', { name: 'Antigravity CLI' }))
    expect(screen.getByRole('radio', { name: 'Antigravity CLI' })).toBeChecked()
    await user.type(screen.getByRole('searchbox'), 'missing')
    expect(screen.queryByText('Tools')).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Claude Code' }))
    expect(await screen.findByText('claude fixture-1')).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.getByText('Tools')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Refresh' })).toHaveLength(1)
    vi.mocked(pluginActions.read).mockClear()
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() =>
      expect(pluginActions.read).toHaveBeenCalledExactlyOnceWith(
        'claude',
        expect.any(String)
      )
    )
    expect(pluginActions.preview).not.toHaveBeenCalled()
    expect(pluginActions.apply).not.toHaveBeenCalled()
  })

  it('paginates_large_native_lists_and_resets_the_page_after_filtering', async () => {
    const inventory = fixture('agy')
    const template = fixture('agy').plugins.find(plugin => plugin.installed)
    if (!template) throw new Error('Installed fixture is required')
    inventory.plugins = Array.from({ length: 102 }, (_, index) => ({
      ...template,
      id: `tool-${index}`,
      name: `Tool ${index}`,
    }))
    vi.mocked(pluginActions.read).mockResolvedValue(inventory)
    const user = userEvent.setup()
    render(<PluginPanel onBusyChange={lock} />)
    expect(await screen.findByText('Tool 0')).toBeInTheDocument()
    expect(screen.queryByText('Tool 50')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('Tool 50')).toBeInTheDocument()
    expect(screen.queryByText('Tool 0')).not.toBeInTheDocument()
    await user.type(screen.getByRole('searchbox'), 'tool-101')
    expect(screen.getByText('Tool 101')).toBeInTheDocument()
    expect(
      screen.queryByRole('navigation', { name: 'Plugin list pages' })
    ).not.toBeInTheDocument()
  })
  it('keeps_client_inventories_filters_and_native_metadata_separate', async () => {
    const user = userEvent.setup()
    render(<PluginPanel onBusyChange={lock} />)
    await screen.findByText('Tools')
    expect(screen.queryByText('New tool')).not.toBeInTheDocument()
    await user.click(screen.getByText('Native metadata and components'))
    expect(screen.getByText(/requires trust/)).toBeInTheDocument()
    await user.type(screen.getByRole('searchbox'), 'missing')
    expect(
      screen.getByText('No matching plugins or sources')
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.getByText('Tools')).toBeInTheDocument()
    await choose('Codex CLI')
    expect(pluginActions.read).toHaveBeenLastCalledWith(
      'codex',
      expect.any(String)
    )
    expect(screen.getByText('/plugins')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Disable' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Update plugin' })
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Available plugins' }))
    expect(screen.getByText('New tool')).toBeInTheDocument()
    expect(screen.queryByText('Tools')).not.toBeInTheDocument()
  })

  it('requires_review_and_cancel_returns_focus_without_applying', async () => {
    const user = userEvent.setup()
    render(<PluginPanel onBusyChange={lock} />)
    const uninstall = await screen.findByRole('button', { name: 'Uninstall' })
    await user.click(uninstall)
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('tools@fixture-market')
    expect(dialog).toHaveTextContent('skills: debug')
    expect(dialog).toHaveTextContent('1.0')
    expect(pluginActions.apply).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    )
    expect(uninstall).toHaveFocus()
    expect(pluginActions.apply).not.toHaveBeenCalled()
  })

  it('warns_about_claude_uninstall_data_loss_before_execution', async () => {
    render(<PluginPanel onBusyChange={lock} />)
    const user = await choose('Claude Code')
    await user.click(screen.getByRole('button', { name: 'Uninstall' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent(
      'saved options, secrets and persistent data directory'
    )
    expect(dialog).toHaveTextContent('--keep-data')
    expect(dialog).toHaveTextContent('does not preserve options or secrets')
    expect(pluginActions.apply).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    )
    expect(pluginActions.apply).not.toHaveBeenCalled()
  })

  it('limits_the_data_loss_warning_to_claude_uninstall_actions', async () => {
    render(<PluginPanel onBusyChange={lock} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Uninstall' }))
    const uninstall = await screen.findByRole('alertdialog')
    expect(uninstall).not.toHaveTextContent('--keep-data')
    await user.click(within(uninstall).getByRole('button', { name: 'Cancel' }))
    await choose('Claude Code')
    await user.click(screen.getByRole('button', { name: 'Disable' }))
    const disable = await screen.findByRole('alertdialog')
    expect(disable).not.toHaveTextContent('--keep-data')
    await user.click(within(disable).getByRole('button', { name: 'Cancel' }))
    await choose('Codex CLI')
    await user.click(screen.getByRole('button', { name: 'Uninstall' }))
    const codex = await screen.findByRole('alertdialog')
    expect(codex).not.toHaveTextContent('--keep-data')
    expect(pluginActions.apply).not.toHaveBeenCalled()
  })

  it('applies_the_reviewed_plan_once_and_reads_native_state_again', async () => {
    const user = userEvent.setup()
    render(<PluginPanel onBusyChange={lock} />)
    await user.click(await screen.findByRole('button', { name: 'Uninstall' }))
    await screen.findByRole('alertdialog')
    const updated = fixture('agy')
    updated.plugins = []
    vi.mocked(pluginActions.read).mockResolvedValue(updated)
    await user.click(screen.getByRole('button', { name: 'Run native action' }))
    await waitFor(() =>
      expect(pluginActions.apply).toHaveBeenCalledWith(7, expect.any(String))
    )
    expect(
      await screen.findByText(/native CLI finished successfully/)
    ).toBeInTheDocument()
    expect(
      await screen.findByText('No entries in this view')
    ).toBeInTheDocument()
    expect(pluginActions.read).toHaveBeenCalledTimes(2)
    expect(pluginActions.apply).toHaveBeenCalledTimes(1)
  })

  it('requires_a_second_explicit_review_for_claude_install_commands', async () => {
    render(<PluginPanel onBusyChange={lock} />)
    const user = await choose('Claude Code')
    const approval: PluginPlan = {
      id: 8,
      request: {
        cli: 'claude',
        action: 'update',
        target: 'tools@fixture-market',
      },
      args: [
        'plugin',
        'update',
        'tools@fixture-market',
        '--accept-command',
        'a'.repeat(64),
      ],
      approvalCommand: 'npm run install-fixture',
    }
    vi.mocked(pluginActions.apply)
      .mockResolvedValueOnce({ status: 'approval_required', plan: approval })
      .mockResolvedValueOnce({ status: 'completed' })
    await user.click(screen.getByRole('button', { name: 'Update plugin' }))
    await user.click(
      await screen.findByRole('button', { name: 'Run native action' })
    )
    expect(
      await screen.findByText('npm run install-fixture')
    ).toBeInTheDocument()
    expect(pluginActions.apply).toHaveBeenCalledTimes(1)
    await user.click(
      screen.getByRole('button', { name: 'Approve and run this command' })
    )
    await waitFor(() =>
      expect(pluginActions.apply).toHaveBeenLastCalledWith(
        8,
        expect.any(String)
      )
    )
    expect(pluginActions.apply).toHaveBeenCalledTimes(2)
  })

  it('expires_failed_actions_and_does_not_announce_success', async () => {
    const user = userEvent.setup()
    vi.mocked(pluginActions.apply).mockRejectedValue('Native CLI failed')
    render(<PluginPanel onBusyChange={lock} />)
    await user.click(await screen.findByRole('button', { name: 'Disable' }))
    await user.click(
      await screen.findByRole('button', { name: 'Run native action' })
    )
    expect(await screen.findByText('Native CLI failed')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(
      screen.queryByText(/native CLI finished successfully/)
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Disable' }))
    await screen.findByRole('alertdialog')
    expect(pluginActions.preview).toHaveBeenCalledTimes(2)
    expect(pluginActions.apply).toHaveBeenCalledTimes(1)
  })

  it('warns_about_marketplace_cascade_and_refresh_is_a_separate_action', async () => {
    render(<PluginPanel onBusyChange={lock} />)
    const user = await choose('Claude Code')
    await user.click(screen.getByRole('tab', { name: 'Marketplace sources' }))
    await user.click(screen.getByRole('button', { name: 'Remove marketplace' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('delete their cache and saved data')
    expect(pluginActions.preview).toHaveBeenCalledWith({
      cli: 'claude',
      action: 'remove_marketplace',
      target: 'fixture-market',
    })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Refresh source' }))
    await waitFor(() =>
      expect(pluginActions.preview).toHaveBeenLastCalledWith({
        cli: 'claude',
        action: 'refresh_marketplace',
        target: 'fixture-market',
      })
    )
  })

  it('keeps_non_user_claude_installations_read_only', async () => {
    vi.mocked(pluginActions.read).mockImplementation(async cli => {
      const inventory = fixture(cli)
      inventory.plugins = inventory.plugins.map(plugin => ({
        ...plugin,
        scope: 'project',
      }))
      return inventory
    })
    render(<PluginPanel onBusyChange={lock} />)
    await choose('Claude Code')
    expect(screen.getByText(/not in Claude's user scope/)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Uninstall' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Disable' })
    ).not.toBeInTheDocument()
  })

  it('validates_required_input_on_submit_and_reviews_the_exact_target', async () => {
    const user = userEvent.setup()
    render(<PluginPanel onBusyChange={lock} />)
    await screen.findByText('Tools')
    await user.click(screen.getByRole('tab', { name: 'Available plugins' }))
    await user.click(
      screen.getByRole('button', { name: 'Review plugin action' })
    )
    expect(
      await screen.findByText(
        'Enter a plugin identifier or marketplace source.'
      )
    ).toBeInTheDocument()
    expect(pluginActions.preview).not.toHaveBeenCalled()
    await user.type(
      screen.getByLabelText('Plugin source or identifier (required)'),
      'C:/fixture plugin'
    )
    await user.click(
      screen.getByRole('button', { name: 'Review plugin action' })
    )
    await waitFor(() =>
      expect(pluginActions.preview).toHaveBeenCalledWith({
        cli: 'agy',
        action: 'install',
        target: 'C:/fixture plugin',
      } satisfies PluginRequest)
    )
    expect(pluginActions.apply).not.toHaveBeenCalled()
  })

  it('shows_inventory_errors_without_pretending_the_inventory_is_empty', async () => {
    vi.mocked(pluginActions.read).mockRejectedValue('CLI returned invalid JSON')
    render(<PluginPanel onBusyChange={lock} />)
    expect(
      await screen.findByText('CLI returned invalid JSON')
    ).toBeInTheDocument()
    expect(
      screen.queryByText('No entries in this view')
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Uninstall' })
    ).not.toBeInTheDocument()
  })

  it('cancels_the_running_operation_by_its_id_and_keeps_the_dialog_open_until_it_ends', async () => {
    let fail: (error: string) => void = () => {
      throw new Error('Apply has not started')
    }
    vi.mocked(pluginActions.apply).mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = reject
        })
    )
    const user = userEvent.setup()
    render(<PluginPanel onBusyChange={lock} />)
    await user.click(await screen.findByRole('button', { name: 'Uninstall' }))
    await user.click(
      await screen.findByRole('button', { name: 'Run native action' })
    )
    await user.click(screen.getByRole('button', { name: 'Stop CLI operation' }))
    const operationId = vi.mocked(pluginActions.apply).mock.lastCall?.[1]
    expect(operationId).toEqual(expect.any(String))
    expect(pluginActions.cancel).toHaveBeenCalledWith(operationId)
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    fail('Operation cancelled; refresh native state')
    expect(
      await screen.findByText('Operation cancelled; refresh native state')
    ).toBeInTheDocument()
  })
})
