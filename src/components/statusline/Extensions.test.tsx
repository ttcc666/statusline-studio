import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test/test-utils'
import i18n from '@/i18n/config'
import { commands } from '@/lib/tauri-bindings'
import { defaultDraft } from '@/lib/statusline/model'
import { PresentationFields } from './PresentationFields'
import { DiagnosticsPanel } from './DiagnosticsPanel'
import { StyleFields } from './Options'

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.clearAllMocks()
})

describe('extension controls', () => {
  it('keeps incomplete thresholds editable and commits valid values on blur', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <PresentationFields
        cli="claude"
        draft={defaultDraft('claude')}
        onChange={onChange}
      />
    )
    const input = screen.getByRole('spinbutton', {
      name: 'Context warning (%)',
    })
    await user.clear(input)
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.tab()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Not applied')
    await user.type(input, '60')
    await user.tab()
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        presentation: expect.objectContaining({
          contextWarn: 60,
          contextDanger: 88,
        }),
      })
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('hides custom presentation settings in native Codex mode', () => {
    render(
      <StyleFields
        cli="codex"
        native
        draft={defaultDraft('codex')}
        onChange={vi.fn()}
      />
    )
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('combobox', { name: 'Progress bar' })
    ).not.toBeInTheDocument()
    expect(screen.getAllByRole('switch')).toHaveLength(1)
  })

  it('previews actual zero values and exports only redacted fields', async () => {
    const user = userEvent.setup()
    const onPreview = vi.fn()
    vi.mocked(commands.runStatuslineDiagnostic).mockResolvedValue({
      status: 'ok',
      data: { success: true, stdout: '0% hit\n', stderr: '' },
    })
    vi.mocked(commands.exportStatuslineSource).mockResolvedValue({
      status: 'ok',
      data: true,
    })
    render(
      <DiagnosticsPanel
        cli="claude"
        draft={defaultDraft('claude')}
        onPreview={onPreview}
      />
    )
    await user.click(
      screen.getByRole('textbox', { name: 'Paste statusline JSON' })
    )
    await user.paste(
      JSON.stringify({
        session_name: 'secret title',
        prompt: 'secret message',
        prompt_cache: { hit_ratio: 0, warm: false },
      })
    )
    await user.click(
      screen.getByRole('button', { name: 'Run and preview real data' })
    )
    await waitFor(() =>
      expect(onPreview).toHaveBeenLastCalledWith(
        [[{ text: '0% hit', color: undefined }]],
        expect.objectContaining({ modules: expect.any(Array) })
      )
    )
    const args = vi.mocked(commands.runStatuslineDiagnostic).mock.calls[0]
    expect(args?.slice(3)).toEqual([120, 40])
    expect(args?.[1]).toContain('param([switch]$Diagnostic)')
    expect(JSON.parse(args?.[2] ?? '')).toEqual({
      session_name: 'secret title',
      prompt_cache: { hit_ratio: 0, warm: false },
    })
    await user.click(
      screen.getByRole('button', { name: 'Export redacted sample' })
    )
    await waitFor(() =>
      expect(commands.exportStatuslineSource).toHaveBeenCalled()
    )
    expect(
      JSON.parse(
        vi.mocked(commands.exportStatuslineSource).mock.calls[0]?.[1] ?? ''
      )
    ).toEqual({
      session_name: '[redacted]',
      prompt_cache: { hit_ratio: 0, warm: false },
    })
  })

  it('rejects invalid JSON before execution and makes capture an explicit action', async () => {
    const user = userEvent.setup()
    vi.mocked(commands.captureStatusline).mockResolvedValue({
      status: 'ok',
      data: {
        state: 'pending',
        source: 'claude / fixture',
        sample: null,
        detail: null,
      },
    })
    render(
      <DiagnosticsPanel
        cli="claude"
        draft={defaultDraft('claude')}
        onPreview={vi.fn()}
      />
    )
    expect(commands.captureStatusline).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole('textbox', { name: 'Paste statusline JSON' })
    )
    await user.paste('{')
    await user.click(
      screen.getByRole('button', { name: 'Run and preview real data' })
    )
    await waitFor(() =>
      expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
    )
    expect(commands.runStatuslineDiagnostic).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole('button', { name: 'Capture next refresh' })
    )
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Waiting for CLI refresh'
      )
    )
    expect(commands.captureStatusline).toHaveBeenCalledExactlyOnceWith(
      'claude',
      'start'
    )
  })

  it('explains Codex plain text compatibility while retaining the actual preview', async () => {
    const user = userEvent.setup()
    const onPreview = vi.fn()
    const draft = defaultDraft('codex')
    draft.mode = 'mcp'
    draft.codexLayout.kind = 'col'
    vi.mocked(commands.runStatuslineDiagnostic).mockResolvedValue({
      status: 'ok',
      data: {
        success: true,
        stdout: JSON.stringify({
          ui: 'READY\nModel',
          text: 'READY\nModel',
          compatibility: 'plain-text',
        }),
        stderr: '',
      },
    })
    render(<DiagnosticsPanel cli="codex" draft={draft} onPreview={onPreview} />)
    await user.click(
      screen.getByRole('textbox', { name: 'Paste statusline JSON' })
    )
    await user.paste(
      JSON.stringify({
        app: { cli_version: '0.173.0' },
        thread: { model: { display_name: 'Model' } },
      })
    )
    await user.click(
      screen.getByRole('button', { name: 'Run and preview real data' })
    )
    expect(await screen.findByRole('status')).toHaveTextContent(
      'All selected values are retained'
    )
    expect(onPreview).toHaveBeenCalledWith([[{ text: 'READY\nModel' }]], draft)
  })
})
