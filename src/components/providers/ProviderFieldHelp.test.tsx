import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test/test-utils'
import i18n from '@/i18n/config'
import { ProviderFieldHelp } from './ProviderFieldHelp'

beforeAll(() => {
  // Tooltip positioning requires ResizeObserver, which jsdom does not implement.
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
})

describe('Provider field help', () => {
  it('supports hover and click without closing the hint or submitting the form', async () => {
    const user = userEvent.setup()
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault())
    render(
      <form onSubmit={submit}>
        <ProviderFieldHelp
          label="Base URL"
          description="Gateway address"
          target="settings.json → env.ANTHROPIC_BASE_URL"
        />
        <input aria-label="Next field" />
      </form>
    )
    const trigger = screen.getByRole('button', { name: 'About Base URL' })
    await user.hover(trigger)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'env.ANTHROPIC_BASE_URL'
    )
    await user.click(trigger)
    expect(screen.getByRole('tooltip')).toHaveTextContent('Gateway address')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(submit).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    )
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('opens on keyboard focus and touch and dismisses without moving focus', async () => {
    const user = userEvent.setup()
    render(
      <>
        <ProviderFieldHelp
          label="API key"
          description="Credential purpose"
          target="~/.agy_env → GEMINI_API_KEY"
        />
        <input aria-label="Next field" />
      </>
    )
    const trigger = screen.getByRole('button', { name: 'About API key' })
    await user.tab()
    expect(trigger).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'GEMINI_API_KEY'
    )
    await user.tab()
    await waitFor(() =>
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    )
    await user.pointer([
      { keys: '[TouchA>]', target: trigger },
      { keys: '[/TouchA]', target: trigger },
    ])
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Credential purpose'
    )
    await user.click(screen.getByRole('textbox', { name: 'Next field' }))
    await waitFor(() =>
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    )
  })
})
