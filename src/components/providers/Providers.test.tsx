import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within, act } from '@/test/test-utils'
import i18n from '@/i18n/config'
import type * as TauriBindings from '@/lib/tauri-bindings'
import {
  commands,
  type ProviderStatus,
  type ProviderSummary,
} from '@/lib/tauri-bindings'
import { ProviderEditor } from './ProviderEditor'
import { ProviderStudio } from './ProviderStudio'

vi.mock('@/lib/tauri-bindings', async importOriginal => {
  const actual = await importOriginal<typeof TauriBindings>()
  return {
    ...actual,
    commands: {
      ...actual.commands,
      readProviders: vi.fn(),
      saveProvider: vi.fn(),
      duplicateProvider: vi.fn(),
      deleteProvider: vi.fn(),
      planProvider: vi.fn(),
      planProviderRestore: vi.fn(),
      applyProvider: vi.fn(),
    },
  }
})

const provider: ProviderSummary = {
  id: 'studio_1',
  revision: 1,
  hasKey: true,
  config: {
    name: 'Gateway A',
    baseUrl: 'https://gateway.example/v1',
    model: 'test-model',
    auth: 'bearer',
    opusModel: '',
    sonnetModel: '',
    haikuModel: '',
    codexConnection: null,
  },
}
const status: ProviderStatus = {
  providers: [
    provider,
    {
      ...provider,
      id: 'studio_2',
      config: { ...provider.config, name: 'Gateway B' },
    },
  ],
  activeId: 'studio_1',
  pendingChanges: true,
  drifted: false,
  canRestore: true,
  configPath: 'C:\\fixture\\settings.json',
}

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
})
beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.clearAllMocks()
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Windows')
  vi.mocked(commands.readProviders).mockResolvedValue({
    status: 'ok',
    data: structuredClone(status),
  })
  vi.mocked(commands.saveProvider).mockResolvedValue({
    status: 'ok',
    data: { ...provider, revision: 2 },
  })
  vi.mocked(commands.applyProvider).mockResolvedValue({
    status: 'ok',
    data: null,
  })
  vi.mocked(commands.deleteProvider).mockResolvedValue({
    status: 'ok',
    data: null,
  })
  vi.mocked(commands.planProvider).mockResolvedValue({
    status: 'ok',
    data: {
      id: 17,
      restoring: false,
      warnings: [],
      changes: [
        { path: status.configPath, fields: ['env.ANTHROPIC_AUTH_TOKEN'] },
      ],
    },
  })
})
afterEach(() => vi.restoreAllMocks())

describe('Provider editor', () => {
  it.each([
    {
      cli: 'agy' as const,
      fields: [
        ['Name', 'Application provider library only'],
        ['Base URL', 'GOOGLE_GEMINI_BASE_URL'],
        [
          'Model ID reference (optional)',
          'does not write settings.json.model or inject --model',
        ],
        ['API key', '~/.agy_env → GEMINI_API_KEY'],
        ['Remove the saved key', 'the deployed CLI key is unchanged'],
      ],
    },
    {
      cli: 'claude' as const,
      fields: [
        ['Name', 'Application provider library only'],
        ['Base URL', 'env.ANTHROPIC_BASE_URL'],
        ['Default model ID', 'leaving it blank removes settings.json model'],
        ['Opus model mapping (optional)', 'env.ANTHROPIC_DEFAULT_OPUS_MODEL'],
        [
          'Sonnet model mapping (optional)',
          'env.ANTHROPIC_DEFAULT_SONNET_MODEL',
        ],
        ['Haiku model mapping (optional)', 'env.ANTHROPIC_DEFAULT_HAIKU_MODEL'],
        ['Authentication header', 'x-api-key → env.ANTHROPIC_API_KEY'],
        ['API key', 'env.ANTHROPIC_AUTH_TOKEN'],
        ['Remove the saved key', 'the deployed CLI key is unchanged'],
      ],
    },
    {
      cli: 'codex' as const,
      fields: [
        ['Name', 'model_providers.custom.name'],
        ['Base URL', 'model_providers.custom.base_url'],
        ['Default model ID', 'model_provider = "custom"'],
        ['API key', 'key-studio_1.bin'],
        ['Remove the saved key', 'the deployed CLI key is unchanged'],
      ],
    },
  ] as const)(
    'explains every $cli field using the actual configuration mapping',
    async ({ cli, fields }) => {
      const user = userEvent.setup()
      render(<ProviderEditor cli={cli} provider={provider} onSaved={vi.fn()} />)
      for (const [label, mapping] of fields) {
        await user.click(screen.getByRole('button', { name: `About ${label}` }))
        expect(await screen.findByRole('tooltip')).toHaveTextContent(mapping)
        await user.keyboard('{Escape}')
        await waitFor(() =>
          expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
        )
      }
      expect(commands.saveProvider).not.toHaveBeenCalled()
      expect(commands.applyProvider).not.toHaveBeenCalled()
    }
  )

  it('updates Claude key help for the chosen auth without exposing the entered key', async () => {
    const user = userEvent.setup()
    render(
      <ProviderEditor cli="claude" provider={provider} onSaved={vi.fn()} />
    )
    await user.type(
      screen.getByLabelText('API key', { exact: true }),
      'fixture-private-key'
    )
    await user.click(screen.getByRole('radio', { name: 'API key (x-api-key)' }))
    await user.click(screen.getByRole('button', { name: 'About API key' }))
    const hint = await screen.findByRole('tooltip')
    expect(hint).toHaveTextContent('settings.json → env.ANTHROPIC_API_KEY')
    expect(hint).not.toHaveTextContent('env.ANTHROPIC_AUTH_TOKEN')
    expect(hint).not.toHaveTextContent('fixture-private-key')
    expect(commands.saveProvider).not.toHaveBeenCalled()
  })

  it('shows Chinese help with custom routing before a provider is saved', async () => {
    await i18n.changeLanguage('zh')
    const user = userEvent.setup()
    render(<ProviderEditor cli="codex" onSaved={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: '查看名称的说明' }))
    const hint = await screen.findByRole('tooltip')
    expect(hint).toHaveTextContent('供应商显示名称')
    expect(hint).toHaveTextContent('config.toml → model_providers.custom.name')
    expect(hint).not.toHaveTextContent('providers.help.')
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: '查看API Key的说明' }))
    const keyHint = await screen.findByRole('tooltip')
    expect(keyHint).toHaveTextContent('key-studio_<id>.bin')
    expect(keyHint).toHaveTextContent('model_providers.custom.auth.command')
    expect(commands.saveProvider).not.toHaveBeenCalled()
  })

  it('keeps saved keys opaque, saves replacements without applying, and clears sensitive input', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn().mockResolvedValue(undefined)
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <ProviderEditor cli="claude" provider={provider} onSaved={onSaved} />
      </QueryClientProvider>
    )
    const key = screen.getByLabelText('API key', { exact: true })
    expect(key).toHaveValue('')
    expect(key).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    await waitFor(() =>
      expect(commands.saveProvider).toHaveBeenCalledWith({
        cli: 'claude',
        id: 'studio_1',
        revision: 1,
        config: provider.config,
        key: { type: 'keep' },
      })
    )
    await user.type(key, 'fixture-new-key')
    await user.click(screen.getByRole('button', { name: 'Show entered key' }))
    expect(key).toHaveAttribute('type', 'text')
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    await waitFor(() =>
      expect(commands.saveProvider).toHaveBeenLastCalledWith({
        cli: 'claude',
        id: 'studio_1',
        revision: 2,
        config: provider.config,
        key: { type: 'replace', value: 'fixture-new-key' },
      })
    )
    expect(key).toHaveValue('')
    expect(key).toHaveAttribute('type', 'password')
    expect(client.getMutationCache().getAll()).toEqual([])
    expect(commands.applyProvider).not.toHaveBeenCalled()
    expect(onSaved).toHaveBeenCalledTimes(2)
    await user.click(
      screen.getByRole('checkbox', { name: 'Remove the saved key' })
    )
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    await waitFor(() =>
      expect(commands.saveProvider).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: { type: 'clear' } })
      )
    )
  })

  it('requires Codex fields and reports save failures without claiming success', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    render(<ProviderEditor cli="codex" onSaved={onSaved} />)
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    expect(commands.saveProvider).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('Name *'), 'Gateway')
    await user.type(
      screen.getByLabelText('Base URL *'),
      'https://gateway.example/v1'
    )
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    expect(commands.saveProvider).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('Default model ID *'), 'model')
    vi.mocked(commands.saveProvider).mockResolvedValueOnce({
      status: 'error',
      error: 'Provider changed; reload before saving',
    })
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Provider changed'
    )
    expect(onSaved).not.toHaveBeenCalled()
    expect(
      screen.queryByText('Saved. CLI configuration has not changed.')
    ).not.toBeInTheDocument()
  })
})

describe('Provider workspace', () => {
  it('filters the catalog without switching the viewed or active provider', async () => {
    const user = userEvent.setup()
    render(<ProviderStudio cli="codex" />)
    expect(
      await screen.findByRole('heading', { name: 'Gateway A' })
    ).toBeVisible()
    const search = screen.getByRole('textbox', {
      name: 'Search name, URL or model',
    })
    await user.type(search, 'Gateway B')
    expect(
      screen.queryByRole('button', { name: /^Gateway A/ })
    ).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Gateway A' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: /^Gateway B/ }))
    expect(screen.getByRole('heading', { name: 'Gateway B' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Switch' })).toBeEnabled()
    await user.type(search, ' missing')
    expect(screen.getByText('No matching providers')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Gateway B' })).toBeVisible()
    expect(commands.planProvider).not.toHaveBeenCalled()
    expect(commands.applyProvider).not.toHaveBeenCalled()
  })

  it('keeps drift visible after rechecking until the backend reports a match', async () => {
    const user = userEvent.setup()
    vi.mocked(commands.readProviders).mockResolvedValue({
      status: 'ok',
      data: { ...status, drifted: true },
    })
    render(<ProviderStudio cli="codex" />)
    const notice = await screen.findByText(
      'Configuration differs from the last applied snapshot'
    )
    expect(notice.closest('details')).not.toHaveAttribute('open')
    await user.click(notice)
    expect(screen.getByText(/Entire files are compared/)).toBeVisible()
    const recheck = screen.getByRole('button', {
      name: 'Recheck configuration',
    })
    await user.click(recheck)
    await waitFor(() => expect(commands.readProviders).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(recheck).toBeEnabled())
    expect(notice).toBeVisible()
    vi.mocked(commands.readProviders).mockResolvedValue({
      status: 'ok',
      data: { ...status, drifted: false },
    })
    await user.click(recheck)
    await waitFor(() =>
      expect(
        screen.queryByText(
          'Configuration differs from the last applied snapshot'
        )
      ).not.toBeInTheDocument()
    )
    expect(commands.planProvider).not.toHaveBeenCalled()
    expect(commands.applyProvider).not.toHaveBeenCalled()
  })

  it('cancels provider review with Escape and restores focus without applying', async () => {
    const user = userEvent.setup()
    render(<ProviderStudio cli="codex" />)
    await user.click(await screen.findByRole('button', { name: /^Gateway B/ }))
    const trigger = screen.getByRole('button', { name: 'Switch' })
    await user.click(trigger)
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    )
    expect(trigger).toHaveFocus()
    expect(commands.applyProvider).not.toHaveBeenCalled()
  })

  it('keeps provider confirmation locked until apply finishes', async () => {
    const user = userEvent.setup()
    let finish!: () => void
    vi.mocked(commands.applyProvider).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = () => resolve({ status: 'ok', data: null })
        })
    )
    render(<ProviderStudio cli="codex" />)
    await user.click(await screen.findByRole('button', { name: /^Gateway B/ }))
    await user.click(screen.getByRole('button', { name: 'Switch' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(
      within(dialog).getByRole('button', { name: 'Apply changes' })
    )
    expect(
      within(dialog).getByRole('button', { name: 'Cancel' })
    ).toHaveAttribute('aria-disabled', 'true')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(dialog).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: 'Apply changes' })
    ).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(dialog).toBeInTheDocument()
    expect(commands.applyProvider).toHaveBeenCalledExactlyOnceWith('codex', 17)
    await act(async () => finish())
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    )
  })

  it('opens the active provider and browses without switching', async () => {
    const user = userEvent.setup()
    vi.mocked(commands.readProviders).mockResolvedValue({
      status: 'ok',
      data: { ...status, activeId: 'studio_2', drifted: true },
    })
    render(<ProviderStudio cli="codex" />)
    expect(
      await screen.findByRole('heading', { name: 'Gateway B' })
    ).toBeVisible()
    expect(
      screen.getByText('Configuration differs from the last applied snapshot')
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: /^Gateway A/ }))
    expect(screen.getByRole('heading', { name: 'Gateway A' })).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Gateway B/ })
    ).toHaveTextContent('Last applied')
    expect(screen.queryByLabelText('Name *')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit provider' }))
    expect(screen.getByLabelText('Name *')).toHaveValue('Gateway A')
    expect(commands.planProvider).not.toHaveBeenCalled()
    expect(commands.applyProvider).not.toHaveBeenCalled()
  })
  it.each([
    { cli: 'agy' as const, detail: 'model ID is a reference only' },
    { cli: 'claude' as const, detail: 'blank values remove those settings' },
    {
      cli: 'codex' as const,
      detail: 'The provider ID stays custom',
    },
  ])(
    'shows an expandable guide matching current $cli switching behavior',
    async ({ cli, detail }) => {
      const user = userEvent.setup()
      render(<ProviderStudio cli={cli} />)
      const summary = await screen.findByText(/· Configuration guide/)
      const guide = summary.closest('details')
      expect(guide).not.toHaveAttribute('open')
      expect(guide).toHaveTextContent(detail)
      await user.click(summary)
      expect(guide).toHaveAttribute('open')
      expect(commands.planProvider).not.toHaveBeenCalled()
    }
  )

  it('prompts to restart Codex after applying a saved provider', async () => {
    const user = userEvent.setup()
    render(<ProviderStudio cli="codex" />)
    await user.click(await screen.findByRole('button', { name: /^Gateway B/ }))
    await user.click(screen.getByRole('button', { name: 'Switch' }))
    expect(commands.planProvider).toHaveBeenCalledExactlyOnceWith({
      cli: 'codex',
      id: 'studio_2',
    })
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Apply changes',
      })
    )
    expect(
      await screen.findByText(
        'Configuration applied. Exit and restart Codex CLI for changes to take effect.'
      )
    ).toHaveAttribute('role', 'status')
    expect(commands.applyProvider).toHaveBeenCalledExactlyOnceWith('codex', 17)
  })

  it('reviews a switch before applying, blocks active deletion, and requires a new preview after failure', async () => {
    const user = userEvent.setup()
    render(<ProviderStudio cli="claude" />)
    expect(
      (await screen.findAllByText('Changes not applied')).length
    ).toBeGreaterThan(0)
    expect(
      screen.getByRole('button', { name: 'Delete Gateway A' })
    ).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /^Gateway B/ }))
    await user.click(screen.getByRole('button', { name: 'Switch' }))
    expect(commands.planProvider).toHaveBeenCalledExactlyOnceWith({
      cli: 'claude',
      id: 'studio_2',
    })
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent(status.configPath)
    expect(dialog).toHaveTextContent('env.ANTHROPIC_AUTH_TOKEN')
    expect(commands.applyProvider).not.toHaveBeenCalled()
    vi.mocked(commands.applyProvider).mockResolvedValueOnce({
      status: 'error',
      error: 'File changed since the snapshot',
    })
    await user.click(
      within(dialog).getByRole('button', { name: 'Apply changes' })
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('File changed')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.queryByText(/Configuration applied/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Switch' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Apply changes',
      })
    )
    await waitFor(() =>
      expect(screen.getByText(/Configuration applied/)).toBeInTheDocument()
    )
    expect(commands.planProvider).toHaveBeenCalledTimes(2)
    expect(commands.applyProvider).toHaveBeenNthCalledWith(2, 'claude', 17)
  })

  it('duplicates and deletes saved providers only after confirmation and supports defaults and restore', async () => {
    const user = userEvent.setup()
    vi.mocked(commands.duplicateProvider).mockResolvedValue({
      status: 'ok',
      data: { ...provider, id: 'studio_3' },
    })
    vi.mocked(commands.planProviderRestore).mockResolvedValue({
      status: 'ok',
      data: { id: 21, restoring: true, changes: [], warnings: [] },
    })
    render(<ProviderStudio cli="codex" />)
    await user.click(await screen.findByRole('button', { name: /^Gateway B/ }))
    await user.click(
      screen.getByRole('button', { name: 'Duplicate Gateway B' })
    )
    expect(commands.duplicateProvider).toHaveBeenCalledExactlyOnceWith(
      'codex',
      'studio_2',
      'Gateway B copy'
    )
    await user.click(screen.getByRole('button', { name: /^Gateway B/ }))
    await user.click(screen.getByRole('button', { name: 'Delete Gateway B' }))
    expect(commands.deleteProvider).not.toHaveBeenCalled()
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete provider',
      })
    )
    await waitFor(() =>
      expect(commands.deleteProvider).toHaveBeenCalledExactlyOnceWith(
        'codex',
        'studio_2',
        1
      )
    )
    await user.click(
      screen.getByRole('button', { name: 'Use official configuration' })
    )
    expect(commands.planProvider).toHaveBeenCalledWith({
      cli: 'codex',
      id: null,
    })
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      })
    )
    await user.click(
      screen.getByRole('button', { name: 'Restore last switch' })
    )
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Restore last switch')
    await user.click(
      within(dialog).getByRole('button', { name: 'Apply changes' })
    )
    expect(commands.applyProvider).toHaveBeenCalledExactlyOnceWith('codex', 21)
  })

  it('switches agy without shell management and preserves platform isolation', async () => {
    const user = userEvent.setup()
    const view = render(<ProviderStudio key="agy" cli="agy" />)
    await user.click(await screen.findByRole('button', { name: /^Gateway B/ }))
    await user.click(screen.getByRole('button', { name: 'Switch' }))
    expect(commands.planProvider).toHaveBeenCalledWith({
      cli: 'agy',
      id: 'studio_2',
    })
    expect(
      screen.queryByRole('checkbox', { name: /PowerShell/ })
    ).not.toBeInTheDocument()
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      })
    )
    await user.click(screen.getByRole('button', { name: 'Add provider' }))
    expect(
      screen.getByLabelText('Model ID reference (optional)')
    ).toHaveAccessibleDescription(
      /Switching providers keeps the current agy model/
    )
    expect(
      screen.getByRole('button', { name: 'Fetch models' })
    ).toBeInTheDocument()
    view.rerender(<ProviderStudio key="codex" cli="codex" />)
    await waitFor(() =>
      expect(commands.readProviders).toHaveBeenCalledWith('codex')
    )
    await user.click(
      await screen.findByRole('button', { name: 'Add provider' })
    )
    expect(await screen.findByLabelText('Default model ID *')).toHaveValue('')
    expect(
      screen.queryByLabelText('Model ID reference (optional)')
    ).not.toBeInTheDocument()
  })

  it('cancels provider editing and guards unsaved edits before switching providers', async () => {
    const user = userEvent.setup()
    render(<ProviderStudio cli="codex" />)
    await user.click(
      await screen.findByRole('button', { name: 'Edit provider' })
    )
    const nameInput = screen.getByLabelText('Name *')
    expect(nameInput).toHaveValue('Gateway A')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(
      screen.getByRole('heading', { name: 'Gateway A' })
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit provider' }))
    await user.type(screen.getByLabelText('Name *'), ' modified')
    await user.click(screen.getByRole('button', { name: /^Gateway B/ }))
    const discardDialog = await screen.findByRole('alertdialog')
    expect(discardDialog).toHaveTextContent('Discard unsaved changes?')
    await user.click(
      within(discardDialog).getByRole('button', { name: 'Cancel' })
    )
    expect(screen.getByLabelText('Name *')).toHaveValue('Gateway A modified')

    await user.click(screen.getByRole('button', { name: /^Gateway B/ }))
    const confirmDiscard = await screen.findByRole('alertdialog')
    await user.click(
      within(confirmDiscard).getByRole('button', { name: 'Discard changes' })
    )
    expect(
      screen.getByRole('heading', { name: 'Gateway B' })
    ).toBeInTheDocument()
    expect(commands.saveProvider).not.toHaveBeenCalled()
  })
})
