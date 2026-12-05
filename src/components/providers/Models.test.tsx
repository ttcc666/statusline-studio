import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { act, fireEvent, render, screen, waitFor } from '@/test/test-utils'
import i18n from '@/i18n/config'
import type * as TauriBindings from '@/lib/tauri-bindings'
import { commands, type ProviderSummary } from '@/lib/tauri-bindings'
import { ProviderEditor } from './ProviderEditor'

vi.mock('@/lib/tauri-bindings', async importOriginal => {
  const actual = await importOriginal<typeof TauriBindings>()
  return {
    ...actual,
    commands: {
      ...actual.commands,
      listProviderModels: vi.fn(),
      saveProvider: vi.fn(),
      applyProvider: vi.fn(),
    },
  }
})

const provider: ProviderSummary = {
  id: 'studio_1',
  revision: 3,
  hasKey: true,
  config: {
    name: 'Gateway',
    baseUrl: 'https://gateway.example/v1',
    model: 'manual-model',
    auth: 'bearer',
    opusModel: '',
    sonnetModel: '',
    haikuModel: '',
    codexConnection: null,
  },
}
const models = [
  { id: 'gateway/zeta', name: 'Zeta reasoning' },
  { id: 'gateway/alpha', name: 'Alpha fast' },
]

beforeAll(() => {
  // cmdk depends on layout APIs that jsdom does not implement.
  Element.prototype.scrollIntoView = vi.fn()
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
  vi.resetAllMocks()
  await i18n.changeLanguage('en')
  vi.mocked(commands.listProviderModels).mockResolvedValue({
    status: 'ok',
    data: models,
  })
})

describe('Provider model discovery', () => {
  it('fetches unsaved connection without requiring name or model or saving settings', async () => {
    const user = userEvent.setup()
    render(<ProviderEditor cli="codex" onSaved={vi.fn()} />)
    await user.type(
      screen.getByRole('textbox', { name: /Base URL/ }),
      'https://new.example/v1'
    )
    await user.type(
      screen.getByLabelText('API key', { exact: true }),
      'new-key'
    )
    expect(commands.listProviderModels).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Fetch models' }))
    expect(commands.listProviderModels).toHaveBeenCalledWith({
      cli: 'codex',
      id: null,
      revision: null,
      baseUrl: 'https://new.example/v1',
      auth: 'bearer',
      key: { type: 'replace', value: 'new-key' },
    })
    await screen.findByText('2 models available. Choose beside a model field.')
    expect(
      screen.getByRole('textbox', { name: /Default model ID/ })
    ).toHaveValue('')
    expect(commands.saveProvider).not.toHaveBeenCalled()
    expect(commands.applyProvider).not.toHaveBeenCalled()
  })

  it('searches names and IDs and selects exact IDs for default and Claude mappings', async () => {
    const user = userEvent.setup()
    render(
      <ProviderEditor cli="claude" provider={provider} onSaved={vi.fn()} />
    )
    await user.click(screen.getByRole('button', { name: 'Fetch models' }))
    await screen.findByText('2 models available. Choose beside a model field.')
    expect(screen.getByLabelText('Default model ID')).toHaveValue(
      'manual-model'
    )
    expect(commands.listProviderModels).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'studio_1',
        revision: 3,
        key: { type: 'keep' },
      })
    )
    for (const [field, search, expected] of [
      ['Default model ID', 'reasoning', 'gateway/zeta'],
      ['Opus model mapping (optional)', 'gateway/alpha', 'gateway/alpha'],
      ['Sonnet model mapping (optional)', 'Zeta', 'gateway/zeta'],
      ['Haiku model mapping (optional)', 'fast', 'gateway/alpha'],
    ] as const) {
      await user.click(
        screen.getByRole('button', { name: `Choose model for ${field}` })
      )
      fireEvent.change(screen.getByRole('combobox'), {
        target: { value: 'no-such-model' },
      })
      expect(await screen.findByText('No matching models')).toBeInTheDocument()
      fireEvent.change(screen.getByRole('combobox'), {
        target: { value: search },
      })
      const option = await screen.findByRole('option')
      expect(option).toHaveTextContent(expected)
      expect(screen.getAllByRole('option')).toHaveLength(1)
      await user.keyboard('{ArrowDown}{Enter}')
      await waitFor(() =>
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
      )
      expect(screen.getByLabelText(field)).toHaveValue(expected)
    }
    await user.clear(screen.getByLabelText('Default model ID'))
    await user.type(screen.getByLabelText('Default model ID'), 'manual-again')
    expect(screen.getByLabelText('Default model ID')).toHaveValue(
      'manual-again'
    )
    expect(commands.saveProvider).not.toHaveBeenCalled()
    expect(commands.applyProvider).not.toHaveBeenCalled()
  })

  it('invalidates candidates when address auth or credentials change and honors clear key', async () => {
    const user = userEvent.setup()
    render(
      <ProviderEditor cli="claude" provider={provider} onSaved={vi.fn()} />
    )
    for (const change of [
      () =>
        fireEvent.change(screen.getByRole('textbox', { name: /Base URL/ }), {
          target: { value: 'https://other.example' },
        }),
      () => user.click(screen.getByLabelText('API key (x-api-key)')),
      () =>
        user.type(
          screen.getByLabelText('API key', { exact: true }),
          'replacement'
        ),
      () => user.click(screen.getByLabelText('Remove the saved key')),
    ]) {
      await user.click(screen.getByRole('button', { name: 'Fetch models' }))
      await screen.findByRole('button', {
        name: 'Choose model for Default model ID',
      })
      await change()
      expect(
        screen.queryByRole('button', {
          name: 'Choose model for Default model ID',
        })
      ).not.toBeInTheDocument()
      expect(screen.getByLabelText('Default model ID')).toHaveValue(
        'manual-model'
      )
    }
    await user.click(screen.getByRole('button', { name: 'Fetch models' }))
    expect(commands.listProviderModels).toHaveBeenLastCalledWith(
      expect.objectContaining({
        baseUrl: 'https://other.example',
        auth: 'api_key',
        key: { type: 'clear' },
      })
    )
  })

  it('ignores stale completion after connection changes and after platform remount', async () => {
    const user = userEvent.setup()
    let resolveOld!: (
      value: Awaited<ReturnType<typeof commands.listProviderModels>>
    ) => void
    vi.mocked(commands.listProviderModels).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveOld = resolve
        })
    )
    const view = render(
      <ProviderEditor
        key="codex"
        cli="codex"
        provider={provider}
        onSaved={vi.fn()}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Fetch models' }))
    expect(
      screen.getByRole('button', { name: 'Fetching models…' })
    ).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: /Base URL/ }), {
      target: { value: 'https://new.example/v1' },
    })
    vi.mocked(commands.listProviderModels).mockResolvedValueOnce({
      status: 'ok',
      data: [{ id: 'current', name: 'Current model' }],
    })
    await user.click(screen.getByRole('button', { name: 'Fetch models' }))
    await screen.findByText('1 models available. Choose beside a model field.')
    await act(async () => resolveOld({ status: 'ok', data: models }))
    expect(
      screen.queryByText('2 models available. Choose beside a model field.')
    ).not.toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: 'Choose model for Default model ID' })
    )
    expect(screen.getByRole('option')).toHaveTextContent('Current model')
    await user.keyboard('{Escape}')
    vi.mocked(commands.listProviderModels).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveOld = resolve
        })
    )
    await user.click(screen.getByRole('button', { name: 'Refresh models' }))
    view.rerender(<ProviderEditor key="agy" cli="agy" onSaved={vi.fn()} />)
    await act(async () =>
      resolveOld({ status: 'error', error: { type: 'http', status: 401 } })
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fetch models' })).toBeEnabled()
    expect(screen.getByLabelText('Model ID reference (optional)')).toHaveValue(
      ''
    )
  })

  it('shows failure empty and retry states while preserving manual input', async () => {
    const user = userEvent.setup()
    vi.mocked(commands.listProviderModels)
      .mockResolvedValueOnce({
        status: 'error',
        error: { type: 'http', status: 404 },
      })
      .mockResolvedValueOnce({ status: 'ok', data: [] })
      .mockResolvedValueOnce({ status: 'ok', data: models })
    render(<ProviderEditor cli="agy" provider={provider} onSaved={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Fetch models' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'does not support this model-list endpoint (HTTP 404)'
    )
    await user.click(screen.getByRole('button', { name: 'Fetch models' }))
    await screen.findByText(
      'The provider returned no models. You can still enter an ID manually.'
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', {
        name: 'Choose model for Model ID reference (optional)',
      })
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Refresh models' }))
    await screen.findByText('2 models available. Choose beside a model field.')
    expect(screen.getByLabelText('Model ID reference (optional)')).toHaveValue(
      'manual-model'
    )
  })

  it('hides transport rejection details and clears results on refresh', async () => {
    const user = userEvent.setup()
    render(<ProviderEditor cli="codex" provider={provider} onSaved={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Fetch models' }))
    await screen.findByText('2 models available. Choose beside a model field.')
    vi.mocked(commands.listProviderModels).mockRejectedValueOnce(
      new Error('secret-token untrusted details')
    )
    await user.click(screen.getByRole('button', { name: 'Refresh models' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cannot connect to the provider'
    )
    expect(screen.queryByText(/secret-token/)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', {
        name: 'Choose model for Default model ID',
      })
    ).not.toBeInTheDocument()
  })

  it.each([
    {
      label: 'authentication',
      error: { type: 'http', status: 401 },
      message: 'Authentication failed (HTTP 401)',
    },
    {
      label: 'rate limit',
      error: { type: 'http', status: 429 },
      message: 'provider rate limit was reached (HTTP 429)',
    },
    {
      label: 'redirect',
      error: { type: 'http', status: 302 },
      message: 'provider returned a redirect (HTTP 302)',
    },
    {
      label: 'server',
      error: { type: 'http', status: 500 },
      message: 'provider returned HTTP 500',
    },
    {
      label: 'timeout',
      error: { type: 'timeout' },
      message: 'Fetching models timed out',
    },
    {
      label: 'missing key',
      error: { type: 'missing_key' },
      message: 'Enter an API key or keep an existing saved key',
    },
  ] as const)(
    'renders $label errors with actionable messages',
    async ({ error, message }) => {
      vi.mocked(commands.listProviderModels).mockResolvedValueOnce({
        status: 'error',
        error,
      })
      render(
        <ProviderEditor cli="codex" provider={provider} onSaved={vi.fn()} />
      )
      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Fetch models' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(message)
      expect(screen.getByRole('button', { name: 'Fetch models' })).toBeEnabled()
      expect(
        screen.getByRole('textbox', { name: /Default model ID/ })
      ).toHaveValue('manual-model')
    }
  )
})
