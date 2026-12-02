import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  BookOpen,
  ChevronDown,
  Download,
  FolderOpen,
  Plug,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { CLIS, cliNames } from '@/lib/statusline/model'
import type {
  Cli,
  ControlStatus,
  ResourceKind,
  ResourceSummary,
} from '@/lib/tauri-bindings'
import { ResourceEntry } from './ResourceEntry'
import { MarketplacePanel } from './MarketplacePanel'

export function ResourcePanel({
  kind,
  data,
  locked,
  onAdd,
  onEdit,
  onRemove,
  onTargets,
  onImport,
  onSync,
}: {
  kind: ResourceKind
  data: ControlStatus
  locked: boolean
  onAdd: () => void
  onEdit: (resource: ResourceSummary) => void
  onRemove: (resource: ResourceSummary) => void
  onTargets: (resource: ResourceSummary, targets: Cli[]) => void
  onImport: (item: ControlStatus['existing'][number]) => void
  onSync: () => void
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [client, setClient] = useState('all')
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'conflict' | 'deployed'
  >('all')
  const [view, setView] = useState('library')
  const [selectedOnly, setSelectedOnly] = useState(false)
  const library = data.resources.filter(item => item.kind === kind)
  const discovered = data.existing.filter(item => item.kind === kind)
  const query = search.trim().toLowerCase()
  const matchesStatus = (item: ResourceSummary) => {
    if (statusFilter === 'all') return true
    if (statusFilter === 'pending') {
      return item.statuses.some(
        entry => entry.state !== 'inactive' && entry.state !== 'deployed'
      )
    }
    return item.statuses.some(entry => entry.state === statusFilter)
  }
  const resources = library.filter(
    item =>
      item.name.toLowerCase().includes(query) &&
      (!selectedOnly || item.targets.length > 0) &&
      (client === 'all' || item.targets.some(target => target === client)) &&
      matchesStatus(item)
  )
  const existing = discovered.filter(
    item =>
      item.name.toLowerCase().includes(query) &&
      (client === 'all' || item.cli === client)
  )
  const filtered =
    !!query ||
    client !== 'all' ||
    (view === 'library' && (selectedOnly || statusFilter !== 'all'))
  const hasDeployed = resources.some(item =>
    item.statuses.some(entry => entry.state === 'deployed')
  )
  const Icon = kind === 'mcp' ? Plug : BookOpen
  const empty = (
    <Empty className="min-h-48 border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>
          {t(filtered ? 'control.noMatches' : 'control.noResources')}
        </EmptyTitle>
        <EmptyDescription>
          {t(filtered ? 'control.searchHelp' : `control.empty.${kind}`)}
        </EmptyDescription>
      </EmptyHeader>
      {filtered && (
        <Button
          variant="outline"
          onClick={() => {
            setSearch('')
            setClient('all')
            setStatusFilter('all')
            setSelectedOnly(false)
          }}
        >
          {t('control.clearFilters')}
        </Button>
      )}
    </Empty>
  )

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-xl font-semibold tracking-tight">
            {t(`control.kind.${kind}`)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t(`control.description.${kind}`)}
          </p>
        </div>
        <Button disabled={locked} onClick={onAdd}>
          {kind === 'mcp' ? <Plus /> : <FolderOpen />}
          {t(kind === 'mcp' ? 'control.addMcp' : 'control.importSkill')}
        </Button>
      </div>
      <Tabs value={view} onValueChange={setView} className="gap-4">
        <TabsList
          aria-label={t('control.resourceViews')}
          className="group-data-[orientation=vertical]/tabs:h-9 group-data-[orientation=vertical]/tabs:flex-row"
        >
          <TabsTrigger
            value="library"
            className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary group-data-[orientation=vertical]/tabs:w-auto group-data-[orientation=vertical]/tabs:justify-center"
          >
            {t('control.library')}
            <span className="text-xs tabular-nums text-muted-foreground">
              {library.length}
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="discover"
            className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary group-data-[orientation=vertical]/tabs:w-auto group-data-[orientation=vertical]/tabs:justify-center"
          >
            {t('control.discover')}
            <span className="text-xs tabular-nums text-muted-foreground">
              {discovered.length}
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="market"
            className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary group-data-[orientation=vertical]/tabs:w-auto group-data-[orientation=vertical]/tabs:justify-center"
          >
            {t('market.title')}
          </TabsTrigger>
        </TabsList>
        {view !== 'market' && (
          <div className="flex flex-wrap gap-3">
            <InputGroup className="min-w-40 flex-1">
              <InputGroupInput
                aria-label={t('control.search')}
                placeholder={t('control.search')}
                value={search}
                onChange={event => setSearch(event.target.value)}
              />
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              {search && (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    aria-label={t('common.clearSearch')}
                    onClick={() => setSearch('')}
                  >
                    <X />
                  </InputGroupButton>
                </InputGroupAddon>
              )}
            </InputGroup>
            <Select value={client} onValueChange={setClient}>
              <SelectTrigger
                aria-label={t('control.clientFilter')}
                className="w-44"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">{t('control.allClients')}</SelectItem>
                  {CLIS.map(cli => (
                    <SelectItem key={cli} value={cli}>
                      {cliNames[cli]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            {view === 'library' && (
              <Select
                value={statusFilter}
                onValueChange={value =>
                  setStatusFilter(
                    value as 'all' | 'pending' | 'conflict' | 'deployed'
                  )
                }
              >
                <SelectTrigger
                  aria-label={t('control.statusFilter')}
                  className="w-40"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="all">
                      {t('control.statusAll')}
                    </SelectItem>
                    <SelectItem value="pending">
                      {t('control.statusPending')}
                    </SelectItem>
                    <SelectItem value="conflict">
                      {t('control.state.conflict')}
                    </SelectItem>
                    <SelectItem value="deployed">
                      {t('control.state.written')}
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}
          </div>
        )}
        <TabsContent
          value="library"
          className="flex flex-col gap-4 data-[state=inactive]:hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Field orientation="horizontal" className="w-auto">
              <Checkbox
                id={`selected-${kind}`}
                checked={selectedOnly}
                onCheckedChange={value => setSelectedOnly(value === true)}
              />
              <FieldLabel htmlFor={`selected-${kind}`}>
                {t('project.selectedOnly')}
              </FieldLabel>
            </Field>
            <span className="text-sm tabular-nums text-muted-foreground">
              {t('control.resultCount', {
                shown: resources.length,
                total: library.length,
              })}
            </span>
          </div>
          {resources.length ? (
            <>
              <ItemGroup className="gap-3" aria-label={t('control.library')}>
                {resources.map(resource => (
                  <ResourceEntry
                    key={resource.id}
                    resource={resource}
                    locked={locked}
                    onEdit={() => onEdit(resource)}
                    onRemove={() => onRemove(resource)}
                    onTargets={targets => onTargets(resource, targets)}
                  />
                ))}
              </ItemGroup>
              {hasDeployed && (
                <p className="text-xs text-muted-foreground">
                  {t('control.activationUnverified')}
                </p>
              )}
            </>
          ) : (
            empty
          )}
          <details className="group/rules text-sm text-muted-foreground">
            <Button asChild variant="ghost" size="sm">
              <summary className="list-none [&::-webkit-details-marker]:hidden">
                <ChevronDown
                  data-icon="inline-start"
                  className="group-open/rules:rotate-180"
                />
                {t('control.libraryRules')}
              </summary>
            </Button>
            <div className="flex flex-col gap-2 pt-2">
              <p>{t('project.libraryHelp')}</p>
              <p>{t('control.workflow')}</p>
            </div>
          </details>
        </TabsContent>
        <TabsContent
          value="discover"
          className="flex flex-col gap-4 data-[state=inactive]:hidden"
        >
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t('control.existingHelp')}
          </p>
          {existing.length ? (
            <ItemGroup className="gap-2" aria-label={t('control.existing')}>
              {existing.map(item => {
                const inLibrary = library.some(
                  resource =>
                    resource.name.toLowerCase() === item.name.toLowerCase()
                )
                return (
                  <Item
                    role="listitem"
                    key={`${item.cli}-${item.name}`}
                    variant="outline"
                    size="sm"
                  >
                    <ItemContent className="min-w-0">
                      <ItemTitle className="max-w-full flex-wrap break-all">
                        {item.name}
                        <Badge variant="secondary">{cliNames[item.cli]}</Badge>
                      </ItemTitle>
                      <ItemDescription className="break-all font-mono text-xs select-text">
                        {item.path}
                      </ItemDescription>
                      {item.problem && (
                        <p className="text-xs text-destructive">
                          {item.problem}
                        </p>
                      )}
                    </ItemContent>
                    <ItemActions>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={locked || item.managed || !!item.problem}
                        onClick={() => onImport(item)}
                      >
                        <Download />
                        {t(
                          item.managed
                            ? 'control.managed'
                            : inLibrary
                              ? 'project.linkExisting'
                              : 'control.import'
                        )}
                      </Button>
                    </ItemActions>
                  </Item>
                )
              })}
            </ItemGroup>
          ) : (
            empty
          )}
        </TabsContent>
        <TabsContent value="market" className="data-[state=inactive]:hidden">
          <MarketplacePanel
            kind={kind}
            resources={data.resources}
            locked={locked}
            onSync={onSync}
          />
        </TabsContent>
      </Tabs>
    </section>
  )
}
