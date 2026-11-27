import { act, render, screen, waitFor } from '@/test/test-utils'
import { fireEvent } from '@testing-library/react'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { commands } from '@/lib/tauri-bindings'
import { initializeLanguage } from '@/i18n/language-init'
import { useUIStore } from '@/store/ui-store'
import App from './App'

const appWindow = vi.hoisted(() => ({
  show: vi.fn().mockResolvedValue(undefined),
  setFocus: vi.fn().mockResolvedValue(undefined),
  isFullscreen: vi.fn().mockResolvedValue(false),
  isMaximized: vi.fn().mockResolvedValue(false),
  onResized: vi.fn().mockResolvedValue(vi.fn()),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => appWindow,
}))
vi.mock('@tauri-apps/plugin-os', () => ({
  platform: () => 'windows',
}))
vi.mock('@/i18n/language-init', () => ({
  initializeLanguage: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/menu', () => ({
  buildAppMenu: vi.fn().mockResolvedValue(undefined),
  setupMenuLanguageListener: vi.fn(),
}))

// Tauri bindings are mocked globally in src/test/setup.ts
vi.mock('@/components/statusline/SourcePanel', () => ({
  SourcePanel: () => null,
}))

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    useUIStore.setState({ statuslineCli: 'agy' })
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: Promise.resolve() },
    })
  })

  it('switches to the Codex workbench and shows its native fields', async () => {
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: 'Antigravity CLI' })
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Codex CLI' }))
    expect(
      screen.getByRole('heading', { name: 'Codex CLI' })
    ).toBeInTheDocument()
    expect(
      screen.getByText('model-with-reasoning', { selector: 'code' })
    ).toBeInTheDocument()
  }, 12000)

  it('renders title bar with Windows controls', async () => {
    render(<App />)
    expect(
      await screen.findByRole('button', { name: 'Close window' })
    ).toBeInTheDocument()
  })

  it.each(['light', 'dark'] as const)(
    'reveals the saved %s theme only after language and fonts are ready',
    async theme => {
      let finishLanguage!: () => void
      let finishFonts!: () => void
      vi.mocked(initializeLanguage).mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finishLanguage = resolve
          })
      )
      Object.defineProperty(document, 'fonts', {
        configurable: true,
        value: {
          ready: new Promise<void>(resolve => {
            finishFonts = resolve
          }),
        },
      })
      localStorage.setItem('ui-theme', theme === 'dark' ? 'light' : 'dark')
      vi.mocked(commands.loadPreferences).mockResolvedValueOnce({
        status: 'ok',
        data: { theme, language: 'zh', quick_pane_shortcut: null },
      })

      render(<App />)
      await waitFor(() => expect(initializeLanguage).toHaveBeenCalledWith('zh'))
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
      expect(appWindow.show).not.toHaveBeenCalled()

      await act(async () => finishLanguage())
      expect(await screen.findByRole('main')).toBeInTheDocument()
      expect(document.documentElement).toHaveClass(theme)
      expect(commands.loadPreferences).toHaveBeenCalledTimes(1)
      expect(appWindow.show).not.toHaveBeenCalled()

      await act(async () => finishFonts())
      await waitFor(() => expect(appWindow.setFocus).toHaveBeenCalledTimes(1))
      expect(appWindow.show).toHaveBeenCalledTimes(1)
      expect(appWindow.show).toHaveBeenCalledBefore(appWindow.setFocus)
    }
  )

  it('still reveals a closable window when preference loading rejects', async () => {
    vi.mocked(commands.loadPreferences).mockRejectedValueOnce(
      new Error('Preferences unavailable')
    )
    render(<App />)
    expect(
      await screen.findByRole('button', { name: 'Close window' })
    ).toBeInTheDocument()
    await waitFor(() => expect(appWindow.show).toHaveBeenCalledTimes(1))
  })
})
