import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { act, render, screen, waitFor } from '@/test/test-utils'
import i18n from '@/i18n/config'
import { commands } from '@/lib/tauri-bindings'
import { defaultDraft } from '@/lib/statusline/model'
import { defaultCodexModuleStyle } from '@/lib/statusline/codex-layout'
import { useUIStore } from '@/store/ui-store'
import { StatuslineStudio } from './StatuslineStudio'

afterEach(() => vi.restoreAllMocks())

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.clearAllMocks()
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Windows')
  HTMLElement.prototype.scrollIntoView = vi.fn()
  Range.prototype.getClientRects = vi.fn(() => [] as unknown as DOMRectList)
  Range.prototype.getBoundingClientRect = vi.fn(() => new DOMRect())
  localStorage.setItem('studio.sourceExpanded', 'true')
  useUIStore.setState({
    statuslineCli: 'codex',
    studioView: 'statusline',
    rightSidebarVisible: true,
  })
  const draft = defaultDraft('codex')
  draft.mode = 'mcp'
  draft.codexLayout.kind = 'rows'
  draft.modules = draft.modules.map((module, index) => ({
    ...module,
    row: index < 43 ? 1 : 0,
    showIcon: true,
    codex: { ...defaultCodexModuleStyle, appearance: 'code', iconName: 'info' },
  }))
  vi.mocked(commands.readStatusline).mockResolvedValue({
    status: 'ok',
    data: {
      configPath: 'C:\\test\\config.toml',
      mode: 'mcp',
      provider: null,
      configError: null,
      backupPath: null,
      draft: JSON.stringify(draft),
    },
  })
})

it('keeps an oversized Codex draft editable and restores actions after reducing modules', async () => {
  const user = userEvent.setup()
  render(<StatuslineStudio />)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Codex UI exceeds node or depth limit'
  )
  const review = screen.getByRole('button', {
    name: 'Review changes',
  })
  expect(review).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Save as' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Copy' })).toBeDisabled()
  expect(screen.queryByText('No active fields')).not.toBeInTheDocument()

  act(() => screen.getByRole('tab', { name: 'Title' }).focus())
  await user.keyboard('{Enter}')
  expect(
    screen.getByRole('button', { name: 'Review title changes only' })
  ).toBeEnabled()
  act(() => screen.getByRole('tab', { name: 'Statusline' }).focus())
  await user.keyboard('{Enter}')
  await user.click(screen.getByRole('button', { name: 'Minimal' }))
  await waitFor(() =>
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  )
  expect(review).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Save as' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Copy' })).toBeEnabled()
  expect(screen.queryByText('No active fields')).not.toBeInTheDocument()
}, 20000)

it('shows Codex capacity errors when the preview panel is hidden', async () => {
  useUIStore.setState({ rightSidebarVisible: false })
  render(<StatuslineStudio />)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Codex UI exceeds node or depth limit'
  )
  expect(screen.getByRole('button', { name: 'Review changes' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Minimal' })).toBeEnabled()
})
