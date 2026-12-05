import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, waitFor } from '@/test/test-utils'
import i18n from '@/i18n/config'
import type * as TauriBindings from '@/lib/tauri-bindings'
import { commands, type ProviderSummary } from '@/lib/tauri-bindings'
import { ProviderEditor } from './ProviderEditor'
import { ProviderConfirmation } from './ProviderConfirmation'

vi.mock('@/lib/tauri-bindings', async importOriginal => {
  const actual = await importOriginal<typeof TauriBindings>()
  return {
    ...actual,
    commands: {
      ...actual.commands,
      saveProvider: vi.fn(),
      applyProvider: vi.fn(),
    },
  }
})

const provider: ProviderSummary = {
  id: 'studio_1',
  revision: 1,
  hasKey: true,
  config: {
    name: 'Gateway',
    baseUrl: 'https://gateway.example/v1',
    model: 'test-model',
    auth: 'bearer',
    opusModel: '',
    sonnetModel: '',
    haikuModel: '',
    codexConnection: null,
  },
}
const connection = {
  supportsWebsockets: true,
  websocketConnectTimeoutMs: 40000,
  streamIdleTimeoutMs: 60000,
  requestMaxRetries: 0,
  streamMaxRetries: 100,
}
const toggleName = 'Customize connection for this provider'

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.clearAllMocks()
  vi.mocked(commands.saveProvider).mockImplementation(async request => ({
    status: 'ok',
    data: {
      ...provider,
      revision: 2,
      config: request.config,
    },
  }))
})

describe('Codex provider connection', () => {
  it('treats missing legacy connection settings as opted out without dirtying unchanged values', async () => {
    const user = userEvent.setup()
    const legacy = structuredClone(provider)
    delete legacy.config.codexConnection
    const onDirtyChange = vi.fn()
    render(
      <ProviderEditor
        cli="codex"
        provider={legacy}
        onSaved={vi.fn()}
        onDirtyChange={onDirtyChange}
      />
    )
    expect(screen.getByRole('checkbox', { name: toggleName })).not.toBeChecked()
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
    await user.click(screen.getByRole('checkbox', { name: toggleName }))
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    await user.click(screen.getByRole('checkbox', { name: toggleName }))
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
  })

  it('keeps new providers opted out and saving does not apply settings', async () => {
    const user = userEvent.setup()
    render(<ProviderEditor cli="codex" onSaved={vi.fn()} />)
    expect(screen.getByRole('checkbox', { name: toggleName })).not.toBeChecked()
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Name *'), 'New')
    await user.type(
      screen.getByLabelText('Base URL *'),
      'https://example.test/v1'
    )
    await user.type(screen.getByLabelText('Default model ID *'), 'model')
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    await waitFor(() =>
      expect(commands.saveProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({ codexConnection: null }),
        })
      )
    )
    expect(commands.applyProvider).not.toHaveBeenCalled()
  })

  it('saves provider-specific transport and numeric overrides and tracks dirty state', async () => {
    const user = userEvent.setup()
    const onDirtyChange = vi.fn()
    render(
      <ProviderEditor
        cli="codex"
        provider={provider}
        onSaved={vi.fn()}
        onDirtyChange={onDirtyChange}
      />
    )
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
    await user.click(screen.getByRole('checkbox', { name: toggleName }))
    expect(screen.getByRole('radio', { name: 'HTTP' })).toBeChecked()
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    await user.click(screen.getByRole('radio', { name: 'Prefer WebSocket' }))
    for (const [label, value] of [
      ['WebSocket connection timeout (ms)', '40000'],
      ['Stream idle timeout (ms)', '60000'],
      ['HTTP request retries', '0'],
      ['Stream reconnection retries', '100'],
    ] as const) {
      await user.type(screen.getByRole('spinbutton', { name: label }), value)
    }
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    await waitFor(() =>
      expect(commands.saveProvider).toHaveBeenCalledWith({
        cli: 'codex',
        id: provider.id,
        revision: 1,
        config: { ...provider.config, codexConnection: connection },
        key: { type: 'keep' },
      })
    )
    expect(commands.applyProvider).not.toHaveBeenCalled()
  })

  it('loads saved overrides and clearing numbers saves null while zero remains zero', async () => {
    const user = userEvent.setup()
    render(
      <ProviderEditor
        cli="codex"
        provider={{
          ...provider,
          config: { ...provider.config, codexConnection: connection },
        }}
        onSaved={vi.fn()}
      />
    )
    expect(
      screen.getByRole('radio', { name: 'Prefer WebSocket' })
    ).toBeChecked()
    expect(
      screen.getByRole('spinbutton', {
        name: 'WebSocket connection timeout (ms)',
      })
    ).toHaveValue(40000)
    for (const label of [
      'WebSocket connection timeout (ms)',
      'Stream idle timeout (ms)',
      'Stream reconnection retries',
    ]) {
      await user.clear(screen.getByRole('spinbutton', { name: label }))
    }
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    await waitFor(() =>
      expect(commands.saveProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          config: {
            ...provider.config,
            codexConnection: {
              supportsWebsockets: true,
              websocketConnectTimeoutMs: null,
              streamIdleTimeoutMs: null,
              requestMaxRetries: 0,
              streamMaxRetries: null,
            },
          },
        })
      )
    )
  })

  it('disabling overrides saves null and hides numeric controls', async () => {
    const user = userEvent.setup()
    const onDirtyChange = vi.fn()
    render(
      <ProviderEditor
        cli="codex"
        provider={{
          ...provider,
          config: { ...provider.config, codexConnection: connection },
        }}
        onSaved={vi.fn()}
        onDirtyChange={onDirtyChange}
      />
    )
    await user.click(screen.getByRole('checkbox', { name: toggleName }))
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    await waitFor(() =>
      expect(commands.saveProvider).toHaveBeenCalledWith(
        expect.objectContaining({ config: provider.config })
      )
    )
  })

  it.each([
    ['HTTP request retries', '-1'],
    ['HTTP request retries', '1.5'],
    ['HTTP request retries', '101'],
    ['Stream reconnection retries', '101'],
    ['WebSocket connection timeout (ms)', '4294967296'],
    ['Stream idle timeout (ms)', '-1'],
  ])('blocks invalid %s value %s without saving', async (label, value) => {
    const user = userEvent.setup()
    render(<ProviderEditor cli="codex" provider={provider} onSaved={vi.fn()} />)
    await user.click(screen.getByRole('checkbox', { name: toggleName }))
    const input = screen.getByRole('spinbutton', { name: label })
    fireEvent.change(input, { target: { value } })
    expect(input).toBeInvalid()
    await user.click(screen.getByRole('button', { name: 'Save provider' }))
    expect(commands.saveProvider).not.toHaveBeenCalled()
  })

  it.each(['claude', 'agy'] as const)(
    'does not expose Codex settings for %s',
    cli => {
      render(<ProviderEditor cli={cli} provider={provider} onSaved={vi.fn()} />)
      expect(
        screen.queryByRole('checkbox', { name: toggleName })
      ).not.toBeInTheDocument()
      expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    }
  )

  it('shows removed-feature notices before applying', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(
      <ProviderConfirmation
        plan={{
          id: 1,
          restoring: false,
          changes: [],
          warnings: [
            'removed_responses_websockets',
            'removed_responses_websockets_v2',
          ],
        }}
        removing={null}
        busy={false}
        error=""
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />
    )
    const notices = screen.getByRole('list', { name: 'Configuration notices' })
    expect(notices).toHaveTextContent(
      'features.responses_websockets was removed'
    )
    expect(notices).toHaveTextContent(
      'features.responses_websockets_v2 was removed'
    )
    expect(onConfirm).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Apply changes' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
