import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Plus, Copy, Trash2, ArrowRightLeft, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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
  const [selected, setSelected] = useState<string | null>(null)
  const [plan, setPlan] = useState<ProviderPlan | null>(null)
  const [removing, setRemoving] = useState<ProviderSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const windows = navigator.userAgent.includes('Windows')
  const data = status.data
  const selectedProvider = data?.providers.find(p => p.id === selected)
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
        if (selected === removing.id) setSelected(null)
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
    <main className="flex min-h-0 flex-1 flex-col overflow-auto">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-5 py-4">
        <div>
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
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !windows || !data?.canRestore}
            onClick={() =>
              void act(async () => {
                setPlan(await reviewProviderRestore(cli))
              })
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
      </header>
      <div className="space-y-4 p-5">
        {!windows && (
          <p role="alert" className="text-sm text-destructive">
            {t('studio.windowsOnly')}
          </p>
        )}
        {status.isPending && <p role="status">{t('providers.loading')}</p>}
        {(status.error || (error && !removing)) && (
          <div
            role="alert"
            className="rounded-lg border border-destructive p-3 text-sm text-destructive"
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
          <p role="status" className="rounded-lg border p-3 text-sm">
            {message}
          </p>
        )}
        {data?.drifted && (
          <p role="status" className="rounded-lg border p-3 text-sm">
            {t('providers.drifted')}
          </p>
        )}
        {data && windows && (
          <>
            <p className="text-sm text-muted-foreground">
              {t('providers.storageHint')}
            </p>
            <p className="text-sm text-muted-foreground">
              {t('providers.overrideHint')}
            </p>
            <details className="rounded-xl border bg-card p-4" open>
              <summary className="cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
                {t('providers.guide.title', { platform: cliNames[cli] })}
              </summary>
              <div className="mt-3 flex flex-col gap-2 text-sm text-muted-foreground">
                <p>{t('providers.guide.workflow')}</p>
                <p>{t(`providers.guide.${cli}.connection`)}</p>
                <p>{t(`providers.guide.${cli}.scope`)}</p>
                <p>{t('providers.guide.fieldHelp')}</p>
              </div>
            </details>
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(18rem,1fr)_minmax(20rem,1fr)]">
              <section aria-label={t('providers.list')} className="space-y-3">
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setSelected(null)
                    setError('')
                  }}
                >
                  <Plus />
                  {t('providers.add')}
                </Button>
                {!data.providers.length && (
                  <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
                    {t('providers.empty')}
                  </p>
                )}
                <ul className="space-y-3">
                  {data.providers.map(provider => {
                    const active = provider.id === data.activeId
                    return (
                      <li
                        key={provider.id}
                        className={`rounded-xl border bg-card p-4 ${selected === provider.id ? 'border-primary' : ''}`}
                      >
                        <button
                          type="button"
                          className="w-full text-start focus-visible:outline-2 focus-visible:outline-ring"
                          aria-pressed={selected === provider.id}
                          onClick={() => {
                            setSelected(provider.id)
                            setError('')
                          }}
                        >
                          <span className="flex flex-wrap items-center gap-2 font-medium">
                            {provider.config.name}
                            {active && <Badge>{t('providers.active')}</Badge>}
                            {active && data.pendingChanges && (
                              <Badge variant="outline">
                                {t('providers.pending')}
                              </Badge>
                            )}
                          </span>
                          <span
                            className="mt-2 block break-all font-mono text-xs text-muted-foreground"
                            dir="ltr"
                          >
                            {provider.config.baseUrl ||
                              t('providers.geminiDefault')}
                          </span>
                          <span className="mt-1 block text-sm text-muted-foreground">
                            {cli === 'agy'
                              ? t('providers.agyModelSelection')
                              : provider.config.model ||
                                t('providers.defaultModel')}
                          </span>
                        </button>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            disabled={busy || !provider.hasKey}
                            onClick={() => review(provider.id)}
                          >
                            <ArrowRightLeft />
                            {t(
                              active ? 'providers.reapply' : 'providers.switch'
                            )}
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={t('providers.copyNamed', {
                              name: provider.config.name,
                            })}
                            disabled={busy}
                            onClick={() =>
                              void act(async () => {
                                const copy = await duplicateProvider(
                                  cli,
                                  provider.id,
                                  t('providers.copyName', {
                                    name: provider.config.name,
                                  })
                                )
                                await refresh()
                                setSelected(copy.id)
                              })
                            }
                          >
                            <Copy />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={t('providers.deleteNamed', {
                              name: provider.config.name,
                            })}
                            disabled={busy || active}
                            onClick={() => {
                              setRemoving(provider)
                              setError('')
                            }}
                          >
                            <Trash2 />
                          </Button>
                          {!provider.hasKey && (
                            <span className="text-xs text-muted-foreground">
                              {t('providers.missingKey')}
                            </span>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>
              <ProviderEditor
                key={`${cli}-${selected ?? 'new'}`}
                cli={cli}
                provider={selectedProvider}
                onSaved={async provider => {
                  await refresh()
                  setSelected(provider.id)
                  setMessage(t('providers.saved'))
                }}
              />
            </div>
          </>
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
