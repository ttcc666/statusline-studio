import { useContext, useEffect, useId, useState, type FormEvent } from 'react'
import { ControlScopeLockContext } from './scope-context'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ExternalLink, Search, Settings2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@/components/ui/select'
import {
  Item,
  ItemGroup,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemActions,
} from '@/components/ui/item'
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { controlActions } from '@/lib/commands/control-center-commands'
import {
  marketSourcesQuery,
  marketSearchQuery,
} from '@/services/control-center'
import type {
  MarketEntry,
  MarketReference,
  MarketSearch,
  ResourceKind,
  ResourceSummary,
} from '@/lib/tauri-bindings'
import { MarketplaceSourcesDialog } from './MarketplaceSourcesDialog'
import { MarketplaceInstallDialog } from './MarketplaceInstallDialog'

export function MarketplacePanel({
  kind,
  resources,
  locked,
  onSync,
}: {
  kind: ResourceKind
  resources: ResourceSummary[]
  locked: boolean
  onSync: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const queryClient = useQueryClient()
  const [source, setSource] = useState('public')
  const [query, setQuery] = useState('')
  const [pageNumber, setPageNumber] = useState(1)
  const [request, setRequest] = useState<MarketSearch | null>(null)
  const [managing, setManaging] = useState(false)
  const [selected, setSelected] = useState<
    (MarketEntry & { reference: MarketReference }) | null
  >(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const lockScope = useContext(ControlScopeLockContext)
  useEffect(() => {
    lockScope?.(managing || selected !== null)
    return () => lockScope?.(false)
  }, [lockScope, managing, selected])
  const sources = useQuery({ ...marketSourcesQuery, enabled: kind === 'skill' })
  const results = useQuery({
    ...marketSearchQuery(request ?? { type: 'skills_sh', query: '' }),
    enabled: request !== null,
  })

  function search(event: FormEvent) {
    event.preventDefault()
    setError('')
    let next: MarketSearch
    if (kind === 'mcp') next = { type: 'registry', query, cursor: null }
    else if (source === 'public') next = { type: 'skills_sh', query }
    else {
      const repository = sources.data?.find(
        item => JSON.stringify(item) === source
      )
      if (!repository) {
        setError(t('market.selectSource'))
        return
      }
      next = { type: 'github', source: repository, query }
    }
    setPageNumber(1)
    if (JSON.stringify(next) === JSON.stringify(request)) void results.refetch()
    else setRequest(next)
  }
  const nextCursor = results.data?.nextCursor

  return (
    <section className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        {t(kind === 'mcp' ? 'market.mcpHelp' : 'market.skillsHelp')}
      </p>
      <search>
        <form onSubmit={search} aria-label={t('market.search')}>
          <FieldGroup className="flex-row flex-wrap items-end gap-3">
            {kind === 'skill' && (
              <Field className="w-full sm:w-60">
                <FieldLabel htmlFor={`${id}-source`}>
                  {t('market.source')}
                </FieldLabel>
                <Select value={source} onValueChange={setSource}>
                  <SelectTrigger id={`${id}-source`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="public">Skills.sh</SelectItem>
                      {sources.data?.map(item => (
                        <SelectItem
                          key={JSON.stringify(item)}
                          value={JSON.stringify(item)}
                        >
                          {item.repository} · {item.path || '/'}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            )}
            <Field className="min-w-40 flex-1">
              <FieldLabel htmlFor={`${id}-query`}>
                {t('market.search')}
              </FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id={`${id}-query`}
                  name="query"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  maxLength={200}
                  type="search"
                  spellCheck={false}
                  autoCapitalize="none"
                  onKeyDown={event => {
                    if (event.key === 'Enter' && event.nativeEvent.isComposing)
                      event.preventDefault()
                  }}
                  placeholder={t(
                    kind === 'mcp'
                      ? 'market.mcpPlaceholder'
                      : 'market.skillsPlaceholder'
                  )}
                />
                {query && (
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      aria-label={t('common.clearSearch')}
                      onClick={() => setQuery('')}
                    >
                      <X />
                    </InputGroupButton>
                  </InputGroupAddon>
                )}
              </InputGroup>
            </Field>
            <Button type="submit" disabled={results.isFetching}>
              <Search data-icon="inline-start" />
              {t('market.search')}
            </Button>
            {kind === 'skill' && (
              <Button
                type="button"
                variant="outline"
                disabled={locked}
                onClick={() => setManaging(true)}
              >
                <Settings2 data-icon="inline-start" />
                {t('market.sources')}
              </Button>
            )}
          </FieldGroup>
        </form>
      </search>
      {(error || results.error || sources.error) && (
        <Alert variant="destructive">
          <AlertDescription>
            {error || String(results.error ?? sources.error)}
          </AlertDescription>
        </Alert>
      )}
      {saved && (
        <Alert role="status">
          <AlertDescription className="flex flex-col items-start gap-2">
            {t('market.saved')}
            <Button variant="outline" size="sm" onClick={onSync}>
              {t('control.goSync')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {results.isFetching && <Skeleton className="h-32 w-full" />}
      {!results.isFetching && results.data && (
        <>
          <p role="status" className="text-xs text-muted-foreground">
            {t('market.results', { count: results.data.entries.length })}
          </p>
          <ItemGroup className="gap-3" aria-label={t('market.resultsLabel')}>
            {results.data.entries.map(entry => {
              const installed = resources.find(
                resource =>
                  resource.origin &&
                  (resource.origin.id === entry.id ||
                    resource.origin.discoveryId === entry.id)
              )
              return (
                <Item key={entry.id} variant="outline" className="bg-card">
                  <ItemContent className="min-w-0">
                    <ItemTitle className="flex-wrap break-all">
                      {entry.name}
                      {entry.version && (
                        <Badge variant="secondary">
                          {entry.version.slice(0, 16)}
                        </Badge>
                      )}
                    </ItemTitle>
                    <ItemDescription className="break-words">
                      {entry.description}
                    </ItemDescription>
                    {entry.installs !== null && (
                      <p className="text-xs text-muted-foreground">
                        {t('market.installs', { count: entry.installs })}
                      </p>
                    )}
                    {entry.problem && (
                      <p className="text-xs text-muted-foreground">
                        {entry.problem}
                      </p>
                    )}
                  </ItemContent>
                  <ItemActions className="flex-wrap">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('market.originalNamed', {
                        name: entry.name,
                      })}
                      onClick={() =>
                        void controlActions
                          .openMarketSource(entry.url)
                          .catch(cause => setError(String(cause)))
                      }
                    >
                      <ExternalLink data-icon="inline-start" />
                      {t('market.original')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={
                        locked ||
                        (!!installed && installed.targets.length > 0) ||
                        !entry.reference
                      }
                      onClick={() => {
                        if (entry.reference)
                          setSelected({ ...entry, reference: entry.reference })
                      }}
                    >
                      {t(
                        installed
                          ? installed.targets.length > 0
                            ? 'project.selected'
                            : 'project.installExisting'
                          : 'market.details'
                      )}
                    </Button>
                  </ItemActions>
                </Item>
              )
            })}
          </ItemGroup>
          {!results.data.entries.length && (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyTitle>{t('control.noMatches')}</EmptyTitle>
                <EmptyDescription>{t('market.emptyHelp')}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {request?.type === 'registry' && (request.cursor || nextCursor) && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                disabled={!request.cursor}
                onClick={() => {
                  setPageNumber(1)
                  setRequest({ ...request, cursor: null })
                }}
              >
                {t('market.firstPage')}
              </Button>
              <span className="px-1 text-xs tabular-nums text-muted-foreground">
                {t('market.pageNumber', { page: pageNumber })}
              </span>
              <Button
                variant="outline"
                disabled={!nextCursor}
                onClick={() => {
                  if (nextCursor) {
                    setPageNumber(current => current + 1)
                    setRequest({ ...request, cursor: nextCursor })
                  }
                }}
              >
                {t('market.nextPage')}
              </Button>
            </div>
          )}
        </>
      )}
      {!request && (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyTitle>{t('market.startSearch')}</EmptyTitle>
            <EmptyDescription>{t('market.startHelp')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <p className="text-xs text-muted-foreground">
        {t(kind === 'mcp' ? 'market.registryCredit' : 'market.skillsCredit')}
      </p>
      {managing && (
        <MarketplaceSourcesDialog onClose={() => setManaging(false)} />
      )}
      {selected && (
        <MarketplaceInstallDialog
          entry={selected}
          resources={resources}
          onClose={() => setSelected(null)}
          onSaved={async () => {
            setSelected(null)
            setSaved(true)
            await queryClient.invalidateQueries({
              queryKey: ['control-center'],
            })
          }}
        />
      )}
    </section>
  )
}
