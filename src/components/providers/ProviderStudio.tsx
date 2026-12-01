import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  Plus,
  Copy,
  Trash2,
  ArrowRightLeft,
  RotateCcw,
  Pencil,
  TriangleAlert,
  ChevronDown,
  RefreshCw,
  Search,
  KeyRound,
  Check,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { providersQuery } from '@/services/providers'
import {
  applyProvider,
  deleteProvider,
  duplicateProvider,
  reviewProvider,
  reviewProviderRestore,
} from '@/lib/commands/provider-commands'
import type { Cli, ProviderPlan, ProviderSummary } from '@/lib/tauri-bindings'
import { cliNames } from '@/lib/statusline/model'
import { ProviderEditor } from './ProviderEditor'
import { ProviderConfirmation } from './ProviderConfirmation'

export function ProviderStudio({ cli }: { cli: Cli }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const status = useQuery(providersQuery(cli))
  const [selection, setSelection] = useState<
    { id: string; mode: 'view' | 'edit' } | 'new' | null
  >(null)
  const [plan, setPlan] = useState<ProviderPlan | null>(null)
  const [removing, setRemoving] = useState<ProviderSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [search, setSearch] = useState('')
  const windows = navigator.userAgent.includes('Windows')
  const data = status.data
  const selectedProvider =
    selection === 'new'
      ? undefined
      : (data?.providers.find(p => p.id === selection?.id) ??
        data?.providers.find(p => p.id === data.activeId) ??
        data?.providers[0])
  const selected = selectedProvider?.id
  const selectedActive = selected === data?.activeId
  const visibleProviders =
    data?.providers.filter(provider =>
      [
        provider.config.name,
        provider.config.baseUrl,
        provider.config.model,
      ].some(value => value.toLowerCase().includes(search.trim().toLowerCase()))
    ) ?? []
  const editing =
    selection &&
    selection !== 'new' &&
    selection.mode === 'edit' &&
    selection.id === selected
  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['providers', cli] }),
      queryClient.invalidateQueries({ queryKey: ['statusline', cli] }),
    ])
  }
  async function act(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await action()
    } catch (cause) {
      setError(String(cause))
    } finally {
      setBusy(false)
    }
  }
  function review(id: string | null) {
    void act(async () => {
      setPlan(
        await reviewProvider({
          cli,
          id,
        })
      )
    })
  }
  function confirm() {
    void act(async () => {
      if (removing) {
        await deleteProvider(cli, removing.id, removing.revision)
        if (selected === removing.id) setSelection(null)
        setRemoving(null)
        await refresh()
      } else if (plan) {
        const id = plan.id
        // Plans are consumed by the backend even on failure; require a fresh review.
        try {
          await applyProvider(cli, id)
        } finally {
          setPlan(null)
          await refresh()
        }
        setMessage(t('providers.applied', { platform: cliNames[cli] }))
      }
    })
  }
  return (
    <main className="provider-workspace flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="shrink-0 border-b bg-card px-5 py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold">
              {cliNames[cli]} · {t('providers.title')}
            </h1>
            <p
              className="mt-1 break-all font-mono text-xs text-muted-foreground select-text"
              dir="ltr"
            >
              {data?.configPath}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={busy || status.isFetching}
                  aria-label={t('providers.recheck')}
                  onClick={() => void status.refetch()}
                >
                  <RefreshCw
                    className={status.isFetching ? 'animate-spin' : ''}
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('providers.recheck')}</TooltipContent>
            </Tooltip>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || !windows || !data?.canRestore}
              onClick={() =>
                void act(async () => setPlan(await reviewProviderRestore(cli)))
              }
            >
              <RotateCcw />
              {t('providers.restore')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !windows || !data}
              onClick={() => review(null)}
            >
              {t('providers.default')}
            </Button>
          </div>
        </div>
      </header>
      <div className="provider-body mx-auto flex w-full max-w-7xl min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
        {!windows && (
          <p role="alert" className="text-sm text-destructive">
            {t('studio.windowsOnly')}
          </p>
        )}
        {status.isPending && <p role="status">{t('providers.loading')}</p>}
        {(status.error || (error && !removing)) && (
          <div
            role="alert"
            className="shrink-0 rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            {String(status.error ?? error)}
            {status.error && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void status.refetch()}
              >
                {t('studio.retry')}
              </Button>
            )}
          </div>
        )}
        {message && (
          <p role="status" className="shrink-0 text-sm">
            {message}
          </p>
        )}
        {data?.drifted && (
          <div
            role="status"
            className="shrink-0 border-s-2 border-amber-500 ps-3"
          >
            <details className="group/drift">
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-auto max-w-full justify-start whitespace-normal px-0 text-start"
              >
                <summary className="list-none [&::-webkit-details-marker]:hidden">
                  <TriangleAlert
                    aria-hidden="true"
                    className="text-amber-600"
                  />
                  {t('providers.driftTitle')}
                  <ChevronDown
                    aria-hidden="true"
                    className="group-open/drift:rotate-180"
                  />
                </summary>
              </Button>
              <div className="flex max-w-3xl flex-col gap-2 py-2 text-sm text-muted-foreground">
                <p>{t('providers.driftReason')}</p>
                <p>{t('providers.driftResolution')}</p>
              </div>
            </details>
          </div>
        )}
        {data && windows && (
          <div className="provider-layout min-h-0 flex-1">
            <section
              aria-label={t('providers.list')}
              className="provider-library flex min-h-0 min-w-0 flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {t('providers.list')}{' '}
                  <span className="ms-1 text-muted-foreground">
                    {data.providers.length}
                  </span>
                </h2>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setSelection('new')
                    setError('')
                  }}
                >
                  <Plus />
                  {t('providers.add')}
                </Button>
              </div>
              <InputGroup>
                <InputGroupAddon>
                  <Search aria-hidden="true" />
                </InputGroupAddon>
                <InputGroupInput
                  aria-label={t('providers.search')}
                  placeholder={t('providers.search')}
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
              </InputGroup>
              <ul className="provider-list min-h-0 overflow-y-auto rounded-md border bg-card">
                {visibleProviders.map(provider => {
                  const active = provider.id === data.activeId
                  return (
                    <li key={provider.id} className="border-b last:border-b-0">
                      <Button
                        type="button"
                        variant="ghost"
                        className={cn(
                          'h-auto w-full justify-start whitespace-normal rounded-none border-s-2 border-transparent px-3 py-3 text-start',
                          selected === provider.id &&
                            'border-s-primary bg-accent text-accent-foreground'
                        )}
                        aria-pressed={selected === provider.id}
                        onClick={() => {
                          setSelection({ id: provider.id, mode: 'view' })
                          setError('')
                        }}
                      >
                        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="break-all font-medium">
                              {provider.config.name}
                            </span>
                            {active && (
                              <Badge variant="secondary">
                                <Check aria-hidden="true" />
                                {t(
                                  data.drifted
                                    ? 'providers.lastApplied'
                                    : 'providers.active'
                                )}
                              </Badge>
                            )}
                          </span>
                          <span
                            dir="ltr"
                            className="truncate text-xs font-normal text-muted-foreground"
                          >
                            {provider.config.baseUrl ||
                              t('providers.geminiDefault')}
                          </span>
                          <span className="break-all text-xs font-normal text-muted-foreground">
                            {cli === 'agy'
                              ? t('providers.agyModelSelection')
                              : provider.config.model ||
                                t('providers.defaultModel')}
                          </span>
                          {active && data.pendingChanges && (
                            <span className="text-xs font-normal">
                              {t('providers.pending')}
                            </span>
                          )}
                        </span>
                      </Button>
                    </li>
                  )
                })}
                {!visibleProviders.length && (
                  <li className="p-4 text-sm text-muted-foreground">
                    {t(
                      data.providers.length
                        ? 'providers.noMatches'
                        : 'providers.empty'
                    )}
                  </li>
                )}
              </ul>
            </section>
            <div className="provider-detail min-h-0 min-w-0">
              <div className="flex max-w-3xl flex-col gap-6">
                {selectedProvider && !editing ? (
                  <section
                    aria-label={t('providers.details')}
                    className="flex flex-col gap-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
                      <div className="flex min-w-0 flex-col gap-2">
                        <p className="text-xs text-muted-foreground">
                          {t('providers.details')}
                        </p>
                        <h2 className="break-all text-lg font-semibold">
                          {selectedProvider.config.name}
                        </h2>
                        {selectedActive && (
                          <span className="text-xs text-muted-foreground">
                            {t(
                              data.drifted
                                ? 'providers.lastApplied'
                                : 'providers.active'
                            )}
                            {data.pendingChanges &&
                              ' · ' + t('providers.pending')}
                          </span>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setSelection({
                            id: selectedProvider.id,
                            mode: 'edit',
                          })
                        }
                      >
                        <Pencil />
                        {t('providers.edit')}
                      </Button>
                    </div>
                    <dl className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-5 gap-y-4 text-sm">
                      <dt className="text-muted-foreground">
                        {t('providers.baseUrl')}
                      </dt>
                      <dd dir="ltr" className="break-all font-mono select-text">
                        {selectedProvider.config.baseUrl ||
                          t('providers.geminiDefault')}
                      </dd>
                      <dt className="text-muted-foreground">
                        {t('providers.model')}
                      </dt>
                      <dd className="break-all select-text">
                        {cli === 'agy'
                          ? t('providers.agyModelSelection')
                          : selectedProvider.config.model ||
                            t('providers.defaultModel')}
                      </dd>
                      {cli === 'claude' && (
                        <>
                          <dt className="text-muted-foreground">
                            {t('providers.authentication')}
                          </dt>
                          <dd>
                            {t(
                              `providers.auth.${selectedProvider.config.auth}`
                            )}
                          </dd>
                          {(
                            ['opusModel', 'sonnetModel', 'haikuModel'] as const
                          ).map(key => (
                            <div key={key} className="contents">
                              <dt className="text-muted-foreground">
                                {t(`providers.${key}`)}
                              </dt>
                              <dd className="break-all">
                                {selectedProvider.config[key] ||
                                  t('providers.defaultModel')}
                              </dd>
                            </div>
                          ))}
                        </>
                      )}
                      <dt className="text-muted-foreground">
                        {t('providers.apiKey')}
                      </dt>
                      <dd className="flex items-center gap-2">
                        <KeyRound
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                        {t(
                          selectedProvider.hasKey
                            ? 'providers.credentialStored'
                            : 'providers.missingKey'
                        )}
                      </dd>
                    </dl>
                    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                      <Button
                        size="sm"
                        disabled={busy || !selectedProvider.hasKey}
                        onClick={() => review(selectedProvider.id)}
                      >
                        <ArrowRightLeft />
                        {t(
                          selectedActive
                            ? 'providers.reapply'
                            : 'providers.switch'
                        )}
                      </Button>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={t('providers.copyNamed', {
                              name: selectedProvider.config.name,
                            })}
                            disabled={busy}
                            onClick={() =>
                              void act(async () => {
                                const copy = await duplicateProvider(
                                  cli,
                                  selectedProvider.id,
                                  t('providers.copyName', {
                                    name: selectedProvider.config.name,
                                  })
                                )
                                await refresh()
                                setSelection({ id: copy.id, mode: 'edit' })
                              })
                            }
                          >
                            <Copy />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {t('providers.copyNamed', {
                            name: selectedProvider.config.name,
                          })}
                        </TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={t('providers.deleteNamed', {
                              name: selectedProvider.config.name,
                            })}
                            disabled={busy || selectedActive}
                            onClick={() => {
                              setRemoving(selectedProvider)
                              setError('')
                            }}
                          >
                            <Trash2 />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {t('providers.deleteNamed', {
                            name: selectedProvider.config.name,
                          })}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </section>
                ) : (
                  <div>
                    <ProviderEditor
                      key={`${cli}-${selected ?? 'new'}`}
                      cli={cli}
                      provider={selectedProvider}
                      onSaved={async provider => {
                        await refresh()
                        setSelection({ id: provider.id, mode: 'view' })
                        setMessage(t('providers.saved'))
                      }}
                    />
                  </div>
                )}
                <details className="group/disclosure border-t pt-3">
                  <Button
                    asChild
                    variant="ghost"
                    size="sm"
                    className="h-auto max-w-full justify-start whitespace-normal px-0 text-start"
                  >
                    <summary className="list-none [&::-webkit-details-marker]:hidden">
                      <ChevronDown
                        aria-hidden="true"
                        className="group-open/disclosure:rotate-180"
                      />
                      {t('providers.guide.title', { platform: cliNames[cli] })}
                    </summary>
                  </Button>
                  <div className="mt-3 flex flex-col gap-2 text-sm text-muted-foreground">
                    <p>{t('providers.guide.workflow')}</p>
                    <p>{t('providers.storageHint')}</p>
                    <p>{t('providers.overrideHint')}</p>
                    <p>{t(`providers.guide.${cli}.connection`)}</p>
                    <p>{t(`providers.guide.${cli}.scope`)}</p>
                    <p>{t('providers.guide.fieldHelp')}</p>
                  </div>
                </details>
              </div>
            </div>
          </div>
        )}
      </div>
      <ProviderConfirmation
        plan={plan}
        removing={removing}
        busy={busy}
        error={error}
        onClose={() => {
          if (!busy) {
            setPlan(null)
            setRemoving(null)
          }
        }}
        onConfirm={confirm}
      />
    </main>
  )
}
