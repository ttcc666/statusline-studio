import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { act, render, screen, waitFor } from '@/test/test-utils'
import {
  commands,
  type ControlStatus,
  type SkillUpdate,
} from '@/lib/tauri-bindings'
import type * as TauriBindings from '@/lib/tauri-bindings'
import i18n from '@/i18n/config'
import { ControlCenter } from './ControlCenter'
import { SkillUpdateDialog } from './SkillUpdateDialog'

vi.mock('@/lib/tauri-bindings', async importOriginal => {
  const actual = await importOriginal<typeof TauriBindings>()
  return {
    ...actual,
    commands: {
      ...actual.commands,
      readControlCenter: vi.fn(),
      readControlScopes: vi.fn(),
      checkControlSkillUpdate: vi.fn(),
      updateControlSkill: vi.fn(),
      importControlSkill: vi.fn(),
      cancelMarketDownload: vi.fn(),
      applyControlPlan: vi.fn(),
    },
  }
})

const resource: ControlStatus['resources'][number] = {
  id: 'resource_1',
  name: 'public-guide',
  kind: 'skill',
  revision: 4,
  targets: ['agy', 'claude', 'codex'],
  source: 'C:/cache/skill',
  files: 2,
  oauth: false,
  statuses: [{ cli: 'codex', state: 'deployed' }],
  origin: {
    id: 'github:example/repo/skills/guide',
    discoveryId: 'skills.sh:example/repo/guide',
    url: 'https://github.com/example/repo',
    version: 'a'.repeat(40),
  },
}
const update: SkillUpdate = {
  currentContent: 'Old instructions',
  added: ['new.png'],
  removed: ['old.txt'],
  detail: {
    entry: {
      id: 'github:example/repo/skills/guide',
      name: 'guide',
      description: 'Guide',
      version: 'b'.repeat(40),
      url: 'https://github.com/example/repo',
      reference: null,
      problem: null,
      installs: null,
    },
    candidates: [],
    choices: [],
    skill: {
      content: 'New instructions',
      files: ['SKILL.md', 'new.png'],
      bytes: 20,
    },
  },
}

beforeEach(async () => {
  vi.resetAllMocks()
  vi.mocked(commands.readControlScopes).mockResolvedValue({
    status: 'ok',
    data: { projects: [], recoveryScopes: [] },
  })
  await i18n.changeLanguage('en')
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
  vi.mocked(commands.checkControlSkillUpdate).mockResolvedValue({
    status: 'ok',
    data: update,
  })
  vi.mocked(commands.updateControlSkill).mockResolvedValue({
    status: 'ok',
    data: null,
  })
  vi.mocked(commands.cancelMarketDownload).mockResolvedValue({
    status: 'ok',
    data: null,
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('routes public skills upstream and confirms the previewed commit before opening sync', async () => {
  vi.mocked(commands.readControlCenter).mockResolvedValue({
    status: 'ok',
    data: {
      resources: [
        resource,
        { ...resource, id: 'resource_2', name: 'local-guide', origin: null },
      ],
      existing: [],
      targets: [],
      recoveryPending: false,
      canRestore: false,
    },
  })
  vi.mocked(commands.importControlSkill).mockResolvedValue({
    status: 'ok',
    data: null,
  })
  const user = userEvent.setup()
  render(<ControlCenter />)
  await screen.findByRole('button', { name: 'Add MCP' })
  await user.click(screen.getByRole('tab', { name: /Skills/ }))
  await user.click(
    screen.getByRole('button', { name: 'Update local-guide from folder' })
  )
  expect(commands.importControlSkill).toHaveBeenCalledWith(
    'resource_2',
    4,
    ['agy', 'claude', 'codex'],
    null
  )
  expect(commands.checkControlSkillUpdate).not.toHaveBeenCalled()
  await user.click(
    screen.getByRole('button', {
      name: 'Check upstream updates for public-guide',
    })
  )
  expect(await screen.findByText('New instructions')).toBeVisible()
  expect(commands.checkControlSkillUpdate).toHaveBeenCalledWith('resource_1', 4)
  expect(commands.updateControlSkill).not.toHaveBeenCalled()
  expect(commands.applyControlPlan).not.toHaveBeenCalled()
  await user.click(screen.getByRole('tab', { name: 'Diff' }))
  expect(screen.getByText('Old instructions')).toBeVisible()
  expect(screen.getByText('New instructions')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'Current SKILL.md' }))
  expect(screen.getByText('Old instructions')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'File changes and list' }))
  expect(screen.getByText('Added files/directories: 1')).toBeVisible()
  expect(screen.getByText('old.txt')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Download and update' }))
  await waitFor(() =>
    expect(commands.updateControlSkill).toHaveBeenCalledWith(
      'resource_1',
      4,
      'b'.repeat(40),
      expect.any(String)
    )
  )
  expect(
    await screen.findByText(
      'Skill updated from upstream in the shared library. Review and synchronize each scope that needs the update.'
    )
  ).toBeVisible()
  expect(screen.getByRole('tab', { name: /Sync & recovery/ })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  expect(commands.applyControlPlan).not.toHaveBeenCalled()
  expect(commands.importControlSkill).toHaveBeenCalledTimes(1)
})

it('reports the current version and retries a failed upstream check', async () => {
  vi.mocked(commands.checkControlSkillUpdate)
    .mockResolvedValueOnce({
      status: 'error',
      error: 'Public source returned HTTP 429',
    })
    .mockResolvedValueOnce({ status: 'ok', data: null })
  const onUpdated = vi.fn()
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(
    <SkillUpdateDialog
      resource={resource}
      onClose={onClose}
      onUpdated={onUpdated}
    />
  )
  expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 429')
  expect(
    screen.queryByRole('button', { name: 'Download and update' })
  ).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText(/No update is needed/)).toBeVisible()
  expect(commands.checkControlSkillUpdate).toHaveBeenCalledTimes(2)
  expect(commands.updateControlSkill).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onClose).toHaveBeenCalledOnce()
  expect(onUpdated).not.toHaveBeenCalled()
})

it('keeps the dialog open until cancellation finishes and allows a new attempt', async () => {
  let finish!: (
    value: Awaited<ReturnType<typeof commands.updateControlSkill>>
  ) => void
  vi.mocked(commands.updateControlSkill).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve
      })
  )
  const onUpdated = vi.fn()
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(
    <SkillUpdateDialog
      resource={resource}
      onClose={onClose}
      onUpdated={onUpdated}
    />
  )
  await screen.findByText('New instructions')
  await user.click(screen.getByRole('button', { name: 'Download and update' }))
  const id = vi.mocked(commands.updateControlSkill).mock.calls[0]?.[3]
  expect(id).toEqual(expect.any(String))
  expect(
    screen.getByRole('button', { name: 'Download and update' })
  ).toBeDisabled()
  await user.keyboard('{Escape}')
  expect(onClose).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Cancel download' }))
  expect(commands.cancelMarketDownload).toHaveBeenCalledWith(id)
  expect(screen.getByRole('status')).toHaveTextContent('Cancelling')
  expect(onUpdated).not.toHaveBeenCalled()
  await act(async () => {
    finish({ status: 'error', error: 'Download cancelled' })
  })
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Download cancelled'
  )
  expect(
    screen.getByRole('button', { name: 'Download and update' })
  ).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Download and update' }))
  await waitFor(() => expect(onUpdated).toHaveBeenCalledOnce())
  expect(vi.mocked(commands.updateControlSkill).mock.calls[1]?.[3]).not.toBe(id)
})
