import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within, act } from '@/test/test-utils'
import { controlActions } from '@/lib/commands/control-center-commands'
import type {
  MarketDetail,
  MarketEntry,
  MarketReference,
  ControlStatus,
} from '@/lib/tauri-bindings'
import i18n from '@/i18n/config'
import { MarketplacePanel } from './MarketplacePanel'
import { MarketplaceInstallDialog } from './MarketplaceInstallDialog'
import { MarketplaceSourcesDialog } from './MarketplaceSourcesDialog'
import { ResourcePanel } from './ResourcePanel'
import { parseGithubSource } from './market-source'
import { ControlScopeContext, ControlScopeLockContext } from './scope-context'

vi.mock('@/lib/commands/control-center-commands', () => ({
  controlActions: {
    marketSources: vi.fn(),
    saveMarketSource: vi.fn(),
    searchMarket: vi.fn(),
    marketDetail: vi.fn(),
    installMarket: vi.fn(),
    targets: vi.fn(),
    cancelDownload: vi.fn(),
    openMarketSource: vi.fn(),
  },
}))

const entry: MarketEntry & { reference: MarketReference } = {
  id: 'registry:org.test/docs',
  name: 'docs',
  description: 'Example docs',
  url: 'https://example.com',
  version: '1.2.3',
  installs: null,
  problem: null,
  reference: { type: 'registry', name: 'org.test/docs', version: '1.2.3' },
}
const detail: MarketDetail = {
  entry,
  candidates: [],
  skill: null,
  choices: [
    {
      id: 'remote:0',
      label: 'Streamable HTTP',
      problem: null,
      config: {
        transport: 'http',
        command: '',
        args: [],
        url: 'https://example.com/mcp',
        oauth: false,
      },
      fields: [
        {
          key: 'header.0',
          label: 'API key',
          description: 'Service token',
          required: true,
          secret: true,
          defaultValue: '',
          choices: [],
        },
      ],
    },
  ],
}

beforeEach(async () => {
  vi.resetAllMocks()
  await i18n.changeLanguage('en')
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
  vi.mocked(controlActions.marketSources).mockResolvedValue([
    { repository: 'example/skills', reference: 'main', path: 'skills' },
  ])
  vi.mocked(controlActions.searchMarket).mockResolvedValue({
    entries: [entry],
    nextCursor: null,
  })
  vi.mocked(controlActions.marketDetail).mockResolvedValue(detail)
  vi.mocked(controlActions.installMarket).mockResolvedValue('resource_3')
  vi.mocked(controlActions.targets).mockResolvedValue(null)
  vi.mocked(controlActions.cancelDownload).mockResolvedValue(null)
  vi.mocked(controlActions.saveMarketSource).mockResolvedValue(null)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Public marketplace', () => {
  it('clears_oauth_when_switching_installation_methods', async () => {
    const user = userEvent.setup()
    vi.mocked(controlActions.marketDetail).mockResolvedValue({
      ...detail,
      choices: [
        ...detail.choices,
        {
          id: 'package:0',
          label: 'npm package',
          problem: null,
          fields: [],
          config: {
            transport: 'stdio',
            command: 'npx',
            args: ['-y', '@test/example@1.0.0'],
            url: '',
            oauth: false,
          },
        },
      ],
    })
    render(
      <MarketplaceInstallDialog
        entry={entry}
        resources={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    )
    const oauthLabel = 'This server requires OAuth sign-in in each client'
    await user.click(await screen.findByRole('checkbox', { name: oauthLabel }))
    await user.click(
      screen.getByRole('combobox', { name: 'Installation method' })
    )
    await user.click(screen.getByRole('option', { name: 'npm package' }))
    expect(
      screen.queryByRole('checkbox', { name: oauthLabel })
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Configure and add' }))
    await waitFor(() =>
      expect(controlActions.installMarket).toHaveBeenCalledOnce()
    )
    expect(controlActions.installMarket).toHaveBeenCalledWith(
      expect.objectContaining({ choice: 'package:0', oauth: false }),
      null
    )
    await user.click(
      screen.getByRole('combobox', { name: 'Installation method' })
    )
    await user.click(screen.getByRole('option', { name: 'Streamable HTTP' }))
    expect(screen.getByRole('checkbox', { name: oauthLabel })).not.toBeChecked()
  })

  it('does_not_mark_a_failed_detail_as_installed_for_legacy_resources', async () => {
    vi.mocked(controlActions.marketDetail).mockRejectedValue(
      'Invalid skill document'
    )
    render(
      <MarketplaceInstallDialog
        entry={entry}
        resources={[
          {
            id: 'legacy',
            name: 'local',
            kind: 'skill',
            revision: 1,
            targets: [],
            source: null,
            origin: null,
            files: 1,
            oauth: false,
            statuses: [],
          },
        ]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid skill document'
    )
    expect(screen.queryByText('In library')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Configure and add' })
    ).toBeDisabled()
  })
  it('searches_public_sources_without_touching_library_filters', async () => {
    const user = userEvent.setup()
    const data: ControlStatus = {
      resources: [],
      existing: [],
      targets: [],
      canRestore: false,
      recoveryPending: false,
    }
    render(
      <ResourcePanel
        kind="mcp"
        data={data}
        locked={false}
        onAdd={vi.fn()}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onTargets={vi.fn()}
        onImport={vi.fn()}
        onSync={vi.fn()}
      />
    )
    await user.type(screen.getByRole('textbox'), 'library-filter')
    await user.click(screen.getByRole('tab', { name: 'Public marketplace' }))
    await user.type(screen.getByRole('searchbox'), 'docs')
    await user.click(screen.getByRole('button', { name: 'Search marketplace' }))
    expect(await screen.findByText('Example docs')).toBeVisible()
    expect(controlActions.searchMarket).toHaveBeenCalledWith({
      type: 'registry',
      query: 'docs',
      cursor: null,
    })
    await user.click(screen.getByRole('tab', { name: /Library/ }))
    expect(screen.getByRole('textbox')).toHaveValue('library-filter')
    expect(controlActions.installMarket).not.toHaveBeenCalled()
  })

  it('shows_details_and_installs_selected_targets', async () => {
    const user = userEvent.setup()
    const saved = vi.fn().mockResolvedValue(undefined)
    render(
      <MarketplaceInstallDialog
        entry={entry}
        resources={[]}
        onClose={vi.fn()}
        onSaved={saved}
      />
    )
    await screen.findByLabelText('API key *')
    await user.click(screen.getByRole('button', { name: 'Configure and add' }))
    expect(
      await screen.findByText(
        'Complete required fields and use a valid resource name and parameters.'
      )
    ).toBeVisible()
    expect(controlActions.installMarket).not.toHaveBeenCalled()
    expect(screen.getByLabelText('API key *')).toHaveAttribute(
      'aria-invalid',
      'true'
    )
    await user.type(screen.getByLabelText('API key *'), 'test-token')
    await user.click(
      screen.getByRole('checkbox', {
        name: 'This server requires OAuth sign-in in each client',
      })
    )
    await user.click(screen.getByRole('checkbox', { name: /Codex/ }))
    await user.click(screen.getByRole('button', { name: 'Configure and add' }))
    await waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(controlActions.installMarket).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'docs',
        targets: ['agy', 'claude'],
        choice: 'remote:0',
        values: { 'header.0': 'test-token' },
        reference: entry.reference,
        oauth: true,
      }),
      null
    )
  })

  it('exposes_error_and_cancellation_without_reporting_success', async () => {
    const user = userEvent.setup()
    const saved = vi.fn()
    let rejectDownload!: (reason: unknown) => void
    vi.mocked(controlActions.installMarket).mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectDownload = reject
        })
    )
    render(
      <MarketplaceInstallDialog
        entry={entry}
        resources={[]}
        onClose={vi.fn()}
        onSaved={saved}
      />
    )
    await user.type(await screen.findByLabelText('API key *'), 'test-token')
    await user.click(screen.getByRole('button', { name: 'Configure and add' }))
    await user.click(screen.getByRole('button', { name: 'Cancel download' }))
    expect(controlActions.installMarket).toHaveBeenCalledOnce()
    expect(controlActions.cancelDownload).toHaveBeenCalledWith(
      vi.mocked(controlActions.installMarket).mock.calls.at(0)?.[0].downloadId
    )
    await act(async () => rejectDownload('Download cancelled'))
    expect(await screen.findByText('Download cancelled')).toBeVisible()
    expect(saved).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Configure and add' })
    ).toBeEnabled()
  })

  it('downloads_a_pinned_skill_after_previewing_its_files', async () => {
    const user = userEvent.setup()
    const saved = vi.fn().mockResolvedValue(undefined)
    const skill: MarketDetail = {
      entry: {
        ...entry,
        id: 'github:example/repo/skills/docs',
        reference: {
          type: 'github',
          source: {
            repository: 'example/repo',
            reference: 'a'.repeat(40),
            path: 'skills/docs',
          },
        },
      },
      choices: [],
      candidates: [],
      skill: {
        content: '---\nname: docs\n---\nInstructions',
        files: ['SKILL.md', 'assets/logo.png'],
        bytes: 2048,
      },
    }
    vi.mocked(controlActions.marketDetail).mockResolvedValue(skill)
    render(
      <MarketplaceInstallDialog
        entry={entry}
        resources={[]}
        onClose={vi.fn()}
        onSaved={saved}
      />
    )
    await user.click(await screen.findByRole('tab', { name: 'Files (2)' }))
    expect(screen.getByText('assets/logo.png')).toBeVisible()
    await user.click(
      screen.getByRole('button', { name: 'Download to library' })
    )
    await waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(controlActions.installMarket).toHaveBeenCalledWith(
      expect.objectContaining({ reference: skill.entry.reference, values: {} }),
      null
    )
  })

  it('distinguishes_source_failure_from_empty_search_and_retries', async () => {
    const user = userEvent.setup()
    vi.mocked(controlActions.searchMarket).mockRejectedValueOnce(
      'Public source returned HTTP 429'
    )
    render(
      <MarketplacePanel
        kind="mcp"
        resources={[]}
        locked={false}
        onSync={vi.fn()}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Search marketplace' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 429')
    expect(screen.queryByText('No matching resources')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Search marketplace' }))
    expect(await screen.findByText('Example docs')).toBeVisible()
  })

  it('can_return_to_first_page_after_reaching_the_last_page', async () => {
    const user = userEvent.setup()
    vi.mocked(controlActions.searchMarket)
      .mockResolvedValueOnce({ entries: [entry], nextCursor: 'next:1' })
      .mockResolvedValueOnce({ entries: [], nextCursor: null })
    render(
      <MarketplacePanel
        kind="mcp"
        resources={[]}
        locked={false}
        onSync={vi.fn()}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Search marketplace' }))
    await user.click(await screen.findByRole('button', { name: 'Next page' }))
    expect(await screen.findByText('No matching resources')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'First page' }))
    expect(await screen.findByText('Example docs')).toBeVisible()
    expect(controlActions.searchMarket).toHaveBeenNthCalledWith(2, {
      type: 'registry',
      query: '',
      cursor: 'next:1',
    })
  })

  it('searches_skills_sh_and_a_selected_github_source', async () => {
    const user = userEvent.setup()
    render(
      <MarketplacePanel
        kind="skill"
        resources={[]}
        locked={false}
        onSync={vi.fn()}
      />
    )
    await user.type(screen.getByRole('searchbox'), 'react')
    await user.click(screen.getByRole('button', { name: 'Search marketplace' }))
    await screen.findByText('Example docs')
    expect(controlActions.searchMarket).toHaveBeenCalledWith({
      type: 'skills_sh',
      query: 'react',
    })
    await user.click(screen.getByRole('combobox'))
    await user.click(
      await screen.findByRole('option', { name: 'example/skills · skills' })
    )
    await user.click(screen.getByRole('button', { name: 'Search marketplace' }))
    await waitFor(() =>
      expect(controlActions.searchMarket).toHaveBeenLastCalledWith({
        type: 'github',
        query: 'react',
        source: {
          repository: 'example/skills',
          reference: 'main',
          path: 'skills',
        },
      })
    )
  })

  it('explains_unsupported_methods_and_blocks_installation', async () => {
    const user = userEvent.setup()
    vi.mocked(controlActions.marketDetail).mockResolvedValue({
      ...detail,
      choices: [
        {
          id: 'package:0',
          label: 'OCI',
          problem: 'This package type requires manual installation',
          config: null,
          fields: [],
        },
      ],
    })
    render(
      <MarketplaceInstallDialog
        entry={entry}
        resources={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    )
    await user.click(await screen.findByRole('combobox'))
    await user.click(screen.getByRole('option', { name: 'OCI' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'manual installation'
    )
    expect(
      screen.getByRole('button', { name: 'Configure and add' })
    ).toBeDisabled()
    expect(controlActions.installMarket).not.toHaveBeenCalled()
  })

  it('adds_and_removes_github_sources', async () => {
    const user = userEvent.setup()
    render(<MarketplaceSourcesDialog onClose={vi.fn()} />)
    await screen.findByText('example/skills')
    await user.type(
      screen.getByLabelText('Repository or directory URL'),
      'someone/new-skills'
    )
    await user.type(screen.getByLabelText('Subdirectory (optional)'), 'skills')
    await user.click(screen.getByRole('button', { name: 'Add source' }))
    await waitFor(() =>
      expect(controlActions.saveMarketSource).toHaveBeenCalledWith(
        { repository: 'someone/new-skills', reference: 'HEAD', path: 'skills' },
        false
      )
    )
    await user.click(
      screen.getByRole('button', { name: 'Remove source example/skills' })
    )
    await waitFor(() =>
      expect(controlActions.saveMarketSource).toHaveBeenCalledWith(
        { repository: 'example/skills', reference: 'main', path: 'skills' },
        true
      )
    )
  })

  it('closes_on_escape_without_installing', async () => {
    const user = userEvent.setup()
    const close = vi.fn()
    render(
      <MarketplaceInstallDialog
        entry={entry}
        resources={[]}
        onClose={close}
        onSaved={vi.fn()}
      />
    )
    await screen.findByLabelText('API key *')
    await user.keyboard('{Escape}')
    expect(close).toHaveBeenCalledOnce()
    expect(controlActions.installMarket).not.toHaveBeenCalled()
  })

  it('reuses_local_definitions_in_a_project_without_fetching_upstream', async () => {
    const user = userEvent.setup()
    const lockScope = vi.fn()
    render(
      <ControlScopeLockContext value={lockScope}>
        <ControlScopeContext value="project_2">
          <MarketplacePanel
            kind="mcp"
            locked={false}
            onSync={vi.fn()}
            resources={[
              {
                id: 'r1',
                name: 'renamed',
                kind: 'mcp',
                revision: 1,
                targets: [],
                source: null,
                origin: {
                  id: entry.id,
                  discoveryId: entry.id,
                  url: entry.url,
                  version: '1.2.3',
                },
                files: 0,
                oauth: false,
                statuses: [],
              },
            ]}
          />
        </ControlScopeContext>
      </ControlScopeLockContext>
    )
    await user.click(screen.getByRole('button', { name: 'Search marketplace' }))
    const results = await screen.findByRole('list', {
      name: 'Marketplace results',
    })
    await user.click(
      within(results).getByRole('button', { name: 'Install from library' })
    )
    const dialog = await screen.findByRole('dialog')
    expect(lockScope).toHaveBeenLastCalledWith(true)
    expect(within(dialog).getByText('renamed')).toBeVisible()
    expect(screen.queryByLabelText('API key *')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox', { name: /Codex/ }))
    await user.click(
      within(dialog).getByRole('button', { name: 'Install from library' })
    )
    await waitFor(() =>
      expect(controlActions.targets).toHaveBeenCalledWith(
        'r1',
        1,
        ['agy', 'claude'],
        'project_2'
      )
    )
    await waitFor(() => expect(lockScope).toHaveBeenLastCalledWith(false))
    expect(controlActions.marketDetail).not.toHaveBeenCalled()
    expect(controlActions.installMarket).not.toHaveBeenCalled()
  })
})

describe('GitHub source URLs', () => {
  it('resolves_directory_urls_with_explicit_slash_branch', () => {
    expect(
      parseGithubSource(
        'https://github.com/org/repo/tree/release/v1/skills/example',
        'release/v1',
        ''
      )
    ).toEqual({
      repository: 'org/repo',
      reference: 'release/v1',
      path: 'skills/example',
    })
  })
  it('rejects_ambiguous_directory_urls_and_other_hosts', () => {
    expect(() =>
      parseGithubSource(
        'https://github.com/org/repo/tree/release/v1/skills',
        'HEAD',
        ''
      )
    ).toThrow('market.explicitRef')
    expect(() =>
      parseGithubSource('https://evil.example/org/repo', 'main', '')
    ).toThrow('market.invalidGithubUrl')
  })
})
