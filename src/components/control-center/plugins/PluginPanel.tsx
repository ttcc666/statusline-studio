import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  CheckCircle2,
  ChevronDown,
  Puzzle,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Skeleton } from '@/components/ui/skeleton'
import { CLIS, cliNames } from '@/lib/statusline/model'
import type {
  Cli,
  NativePlugin,
  PluginAction,
  PluginPlan,
} from '@/lib/tauri-bindings'
import { pluginActions } from '@/lib/commands/plugin-commands'
import { pluginInventoryQuery } from '@/services/plugins'
import { CopyControlValue } from '../CopyControlValue'
import { PluginConfirmation } from './PluginConfirmation'

export function PluginPanel({
  onBusyChange,
}: {
  onBusyChange: (busy: boolean) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const errorRef = useRef<HTMLDivElement>(null)
  const [cli, setCli] = useState<Cli>('agy')
  const readId = `read-${cli}`
  const [view, setView] = useState('installed')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [target, setTarget] = useState('')
  const [formError, setFormError] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [running, setRunning] = useState<string | null>(null)
  const [review, setReview] = useState<{
    plan: PluginPlan
    plugin?: NativePlugin
  } | null>(null)
  const windows = navigator.userAgent.includes('Windows')
  const query = useQuery({
    ...pluginInventoryQuery(cli, readId),
    enabled: windows,
  })
  const busy = preparing || !!running || query.isFetching
  const locked = busy || !!review
  const data = query.data
  const needle = search.trim().toLowerCase()
  const plugins = (data?.plugins ?? []).filter(
    plugin =>
      plugin.installed === (view === 'installed') &&
      `${plugin.id} ${plugin.name} ${plugin.marketplace ?? ''}`
        .toLowerCase()
        .includes(needle)
  )
  const markets = (data?.marketplaces ?? []).filter(market =>
    market.name.toLowerCase().includes(needle)
  )
  const total = view === 'marketplaces' ? markets.length : plugins.length
  const lastPage = Math.max(0, Math.ceil(total / 50) - 1)
  const currentPage = Math.min(page, lastPage)
  const canAct = windows && !!data && !query.error && !locked

  useEffect(() => {
    onBusyChange(locked)
    return () => onBusyChange(false)
  }, [locked, onBusyChange])

  async function prepare(
    action: PluginAction,
    value: string,
    plugin?: NativePlugin
  ) {
    setPreparing(true)
    setError('')
    setMessage('')
    try {
      const plan = await pluginActions.preview({ cli, action, target: value })
      setReview({ plan, plugin })
    } catch (cause) {
      setError(String(cause))
    } finally {
      setPreparing(false)
    }
  }

  async function confirm() {
    if (!review) return
    const operationId = crypto.randomUUID()
    setRunning(operationId)
    setError('')
    try {
      const result = await pluginActions.apply(review.plan.id, operationId)
      if (result.status === 'approval_required') {
        setReview({ plan: result.plan, plugin: review.plugin })
      } else {
        setReview(null)
        setTarget('')
        setMessage(t('plugins.completed'))
        await query.refetch()
      }
    } catch (cause) {
      // The backend consumes plans once. A failure requires a fresh review.
      setReview(null)
      setError(String(cause))
      await query.refetch()
    } finally {
      setRunning(null)
    }
  }

  async function cancel() {
    try {
      await pluginActions.cancel(running ?? readId)
    } catch (cause) {
      setError(String(cause))
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!event.currentTarget.checkValidity()) {
      setFormError(t('plugins.required'))
      requestAnimationFrame(() => errorRef.current?.focus())
      return
    }
    void prepare(
      view === 'marketplaces' ? 'add_marketplace' : 'install',
      target.trim()
    )
  }

  const installedCount = (data?.plugins ?? []).filter(p => p.installed).length
  const availableCount = (data?.plugins ?? []).filter(p => !p.installed).length
  const marketsCount = data?.marketplaces.length ?? 0
  const tabCounts = {
    installed: installedCount,
    available: availableCount,
    marketplaces: marketsCount,
  } as const

  const empty = (
    <Empty className="min-h-40 border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Puzzle />
        </EmptyMedia>
        <EmptyTitle>
          {t(needle ? 'plugins.noMatches' : 'plugins.empty')}
        </EmptyTitle>
        <EmptyDescription>{t('plugins.emptyHelp')}</EmptyDescription>
      </EmptyHeader>
      {needle && (
        <Button
          variant="outline"
          onClick={() => {
            setSearch('')
            setPage(0)
          }}
        >
          {t('control.clearFilters')}
        </Button>
      )}
    </Empty>
  )

  const manualActionForm = (view === 'available' ||
    (view === 'marketplaces' && cli !== 'agy')) && (
    <form
      noValidate
      onSubmit={submit}
      aria-label={t(
        view === 'marketplaces'
          ? 'plugins.action.add_marketplace'
          : 'plugins.action.install'
      )}
      className="rounded-lg border bg-card p-4"
    >
      <FieldGroup className="gap-3">
        <Field data-invalid={!!formError}>
          <FieldLabel htmlFor={`${id}-target`}>
            {t(
              view === 'marketplaces'
                ? 'plugins.marketplaceSource'
                : cli === 'agy'
                  ? 'plugins.installSource'
                  : 'plugins.pluginId'
            )}
          </FieldLabel>
          <FieldDescription id={`${id}-hint`}>
            {t(
              view === 'marketplaces'
                ? 'plugins.marketplaceHelp'
                : 'plugins.installHelp'
            )}
          </FieldDescription>
          <div className="flex flex-wrap items-start gap-2">
            <Input
              id={`${id}-target`}
              name="pluginTarget"
              required
              maxLength={2048}
              value={target}
              disabled={locked}
              spellCheck={false}
              autoCapitalize="none"
              className="min-w-48 flex-1 font-mono text-xs"
              aria-invalid={!!formError}
              aria-describedby={`${id}-hint ${id}-error`}
              onChange={event => {
                setTarget(event.target.value)
                setFormError('')
              }}
            />
            <Button type="submit" disabled={!canAct}>
              {t('plugins.review')}
            </Button>
          </div>
          <div ref={errorRef} id={`${id}-error`} tabIndex={-1}>
            {formError && <FieldError>{formError}</FieldError>}
          </div>
        </Field>
      </FieldGroup>
    </form>
  )

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold">{t('plugins.title')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('plugins.description')}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={locked || !windows}
          onClick={() => {
            setError('')
            setMessage('')
            void query.refetch()
          }}
        >
          <RefreshCw
            className={query.isFetching ? 'animate-spin' : undefined}
            data-icon="inline-start"
          />
          {t('control.refresh')}
        </Button>
      </div>
      <FieldSet className="gap-2">
        <FieldLegend variant="label" className="mb-0">
          {t('plugins.client')}
        </FieldLegend>
        <div className="flex flex-wrap items-center gap-3">
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label={t('plugins.client')}
            value={cli}
            disabled={locked}
            onValueChange={value => {
              if (value) {
                setCli(value as Cli)
                setSearch('')
                setPage(0)
                setTarget('')
                setError('')
                setMessage('')
                setFormError('')
              }
            }}
          >
            {CLIS.map(value => (
              <ToggleGroupItem key={value} value={value} className="px-3">
                {cliNames[value]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <span className="text-sm text-muted-foreground">
            {data?.version ?? t('plugins.notRead')}
          </span>
        </div>
      </FieldSet>
      <div className="rounded-md border bg-card px-3 py-2">
        <p className="text-sm text-muted-foreground">
          {t('plugins.scopeSummary')}
        </p>
        <details className="group/rules">
          <Button asChild variant="ghost" size="sm">
            <summary className="list-none [&::-webkit-details-marker]:hidden">
              <ChevronDown
                data-icon="inline-start"
                className="group-open/rules:rotate-180"
              />
              {t('plugins.managementRules')}
            </summary>
          </Button>
          <div className="flex flex-col gap-2 pt-2 text-sm text-muted-foreground">
            <p>{t('plugins.scopeHelp')}</p>
            {cli === 'agy' && <p>{t('plugins.agyHelp')}</p>}
          </div>
        </details>
      </div>
      {cli === 'codex' && (
        <Alert>
          <AlertDescription>
            {t('plugins.codexHelp')} <code>/plugins</code> · <code>/hooks</code>
          </AlertDescription>
        </Alert>
      )}
      {(query.error || error) && (
        <Alert variant="destructive">
          <AlertDescription>{String(error || query.error)}</AlertDescription>
        </Alert>
      )}
      {message && (
        <Alert
          role="status"
          className="border-success/30 bg-success-subtle text-success-foreground"
        >
          <CheckCircle2 className="text-success" />
          <AlertDescription className="flex items-center justify-between gap-2 text-success-foreground">
            <span>{message}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-6 shrink-0 text-success-foreground hover:bg-success/15"
              aria-label={t('common.close')}
              onClick={() => setMessage('')}
            >
              <X className="size-3.5" />
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {query.isFetching && (
        <div className="flex flex-col gap-3" aria-busy="true">
          <p className="text-sm">{t('plugins.reading')}</p>
          <Skeleton className="h-24" />
          <Button
            variant="outline"
            className="self-start"
            onClick={() => void cancel()}
          >
            {t('plugins.stop')}
          </Button>
        </div>
      )}
      <Tabs
        value={view}
        onValueChange={value => {
          setView(value)
          setPage(0)
          setTarget('')
          setFormError('')
        }}
        className="gap-4"
      >
        <TabsList
          aria-label={t('plugins.views')}
          className="max-w-full overflow-x-auto group-data-[orientation=vertical]/tabs:h-9 group-data-[orientation=vertical]/tabs:flex-row"
        >
          {(['installed', 'available', 'marketplaces'] as const).map(value => (
            <TabsTrigger
              key={value}
              value={value}
              disabled={locked}
              className="flex-none after:absolute after:inset-x-2 after:bottom-0 after:border-b-2 after:border-transparent data-[state=active]:after:border-primary group-data-[orientation=vertical]/tabs:w-auto"
            >
              {t(`plugins.${value}`)}
              {data && (
                <span
                  aria-hidden="true"
                  className="text-xs tabular-nums text-muted-foreground"
                >
                  {tabCounts[value]}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        {manualActionForm}
        <search>
          <Field>
            <FieldLabel htmlFor={`${id}-search`}>
              {t('plugins.search')}
            </FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                id={`${id}-search`}
                type="search"
                name="pluginSearch"
                value={search}
                onChange={event => {
                  setSearch(event.target.value)
                  setPage(0)
                }}
                spellCheck={false}
                autoCapitalize="none"
              />
              {search && (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    aria-label={t('common.clearSearch')}
                    onClick={() => {
                      setSearch('')
                      setPage(0)
                    }}
                  >
                    <X />
                  </InputGroupButton>
                </InputGroupAddon>
              )}
            </InputGroup>
          </Field>
        </search>
        {(['installed', 'available'] as const).map(value => (
          <TabsContent
            key={value}
            value={value}
            className="data-[state=inactive]:hidden"
          >
            <div className="flex flex-col gap-4">
              {plugins.length ? (
                <ItemGroup className="gap-3" aria-label={t(`plugins.${value}`)}>
                  {plugins
                    .slice(currentPage * 50, (currentPage + 1) * 50)
                    .map((plugin, index) => {
                      const userManaged =
                        cli !== 'claude' || plugin.scope === 'user'
                      return (
                        <Item
                          role="listitem"
                          key={`${plugin.id}-${plugin.scope}-${index}`}
                          variant="outline"
                          size="sm"
                          className="bg-card"
                        >
                          <ItemContent className="min-w-0">
                            <ItemTitle className="flex-wrap break-all">
                              {plugin.name}
                              <Badge
                                variant={
                                  !plugin.installed
                                    ? 'info'
                                    : plugin.enabled === true
                                      ? 'success'
                                      : 'secondary'
                                }
                              >
                                {plugin.installed
                                  ? t(
                                      plugin.enabled === null
                                        ? 'plugins.unknownState'
                                        : plugin.enabled
                                          ? 'plugins.enabled'
                                          : 'plugins.disabled'
                                    )
                                  : t('plugins.available')}
                              </Badge>
                            </ItemTitle>
                            <ItemDescription className="break-all select-text">
                              {plugin.id} ·{' '}
                              {plugin.version ?? t('plugins.unknownVersion')} ·{' '}
                              {plugin.scope ?? t('plugins.nativeScope')}
                            </ItemDescription>
                          </ItemContent>
                          <ItemActions className="flex-wrap">
                            {!plugin.installed ? (
                              <Button
                                size="sm"
                                disabled={!canAct}
                                onClick={() =>
                                  void prepare('install', plugin.id, plugin)
                                }
                              >
                                {t('plugins.action.install')}
                              </Button>
                            ) : (
                              userManaged && (
                                <>
                                  {cli !== 'codex' &&
                                    plugin.enabled !== null && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={!canAct}
                                        onClick={() =>
                                          void prepare(
                                            plugin.enabled
                                              ? 'disable'
                                              : 'enable',
                                            plugin.id,
                                            plugin
                                          )
                                        }
                                      >
                                        {t(
                                          plugin.enabled
                                            ? 'plugins.action.disable'
                                            : 'plugins.action.enable'
                                        )}
                                      </Button>
                                    )}
                                  {cli === 'claude' && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={!canAct}
                                      onClick={() =>
                                        void prepare(
                                          'update',
                                          plugin.id,
                                          plugin
                                        )
                                      }
                                    >
                                      {t('plugins.action.update')}
                                    </Button>
                                  )}
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    disabled={!canAct}
                                    onClick={() =>
                                      void prepare(
                                        'uninstall',
                                        plugin.id,
                                        plugin
                                      )
                                    }
                                  >
                                    {t('plugins.action.uninstall')}
                                  </Button>
                                </>
                              )
                            )}
                          </ItemActions>
                          {!userManaged && (
                            <p className="w-full text-xs text-muted-foreground">
                              {t('plugins.readOnlyScope')}
                            </p>
                          )}
                          <details className="group/disclosure w-full min-w-0">
                            <Button asChild variant="ghost" size="sm">
                              <summary className="list-none [&::-webkit-details-marker]:hidden">
                                <ChevronDown
                                  aria-hidden="true"
                                  className="group-open/disclosure:rotate-180"
                                />
                                {t('plugins.details')}
                              </summary>
                            </Button>
                            <div className="mt-2 flex flex-col gap-2">
                              {plugin.components.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {plugin.components.map(component => (
                                    <Badge
                                      key={component}
                                      variant="outline"
                                      className="font-mono text-[11px]"
                                    >
                                      {component}
                                    </Badge>
                                  ))}
                                </div>
                              )}
                              <div className="flex justify-end">
                                <CopyControlValue
                                  value={plugin.metadata}
                                  label={`${plugin.name} · ${t('plugins.details')}`}
                                />
                              </div>
                              <pre
                                dir="ltr"
                                className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-muted/30 p-3 font-mono text-xs select-text"
                              >
                                {plugin.metadata}
                              </pre>
                            </div>
                          </details>
                        </Item>
                      )
                    })}
                </ItemGroup>
              ) : (
                !query.isFetching && data && empty
              )}
            </div>
          </TabsContent>
        ))}
        <TabsContent
          value="marketplaces"
          className="data-[state=inactive]:hidden"
        >
          <div className="flex flex-col gap-4">
            {data?.marketplacesError && (
              <Alert variant="destructive">
                <AlertDescription>{data.marketplacesError}</AlertDescription>
              </Alert>
            )}
            {markets.length ? (
              <ItemGroup
                className="gap-3"
                aria-label={t('plugins.marketplaces')}
              >
                {markets
                  .slice(currentPage * 50, (currentPage + 1) * 50)
                  .map(market => (
                    <Item
                      role="listitem"
                      key={market.name}
                      variant="outline"
                      className="bg-card"
                    >
                      <ItemContent className="min-w-0">
                        <ItemTitle className="break-all">
                          {market.name}
                        </ItemTitle>
                        <ItemDescription className="break-all select-text">
                          {market.source}
                        </ItemDescription>
                      </ItemContent>
                      <ItemActions>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!canAct}
                          onClick={() =>
                            void prepare('refresh_marketplace', market.name)
                          }
                        >
                          {t('plugins.action.refresh_marketplace')}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          disabled={!canAct}
                          onClick={() =>
                            void prepare('remove_marketplace', market.name)
                          }
                        >
                          {t('plugins.action.remove_marketplace')}
                        </Button>
                      </ItemActions>
                    </Item>
                  ))}
              </ItemGroup>
            ) : (
              !query.isFetching &&
              data &&
              cli !== 'agy' &&
              !data.marketplacesError &&
              empty
            )}
          </div>
        </TabsContent>
        {total > 50 && (
          <nav
            aria-label={t('plugins.pagination')}
            className="flex flex-wrap items-center gap-3"
          >
            <Button
              variant="outline"
              disabled={currentPage === 0 || locked}
              onClick={() => setPage(currentPage - 1)}
            >
              {t('plugins.previous')}
            </Button>
            <span className="text-sm tabular-nums">
              {t('plugins.page', {
                page: currentPage + 1,
                count: lastPage + 1,
              })}
            </span>
            <Button
              variant="outline"
              disabled={currentPage === lastPage || locked}
              onClick={() => setPage(currentPage + 1)}
            >
              {t('plugins.next')}
            </Button>
          </nav>
        )}
      </Tabs>
      {review && (
        <PluginConfirmation
          plan={review.plan}
          plugin={review.plugin}
          busy={!!running}
          error={error}
          onClose={() => {
            setReview(null)
            setError('')
          }}
          onConfirm={() => void confirm()}
          onCancel={() => void cancel()}
        />
      )}
    </section>
  )
}
