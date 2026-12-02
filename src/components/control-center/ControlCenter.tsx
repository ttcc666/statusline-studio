import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  FolderCog,
  Monitor,
  Plug,
  Puzzle,
  RefreshCw,
  TriangleAlert,
  X,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Field, FieldLabel } from '@/components/ui/field'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  controlCenterQuery,
  controlScopesQuery,
} from '@/services/control-center'
import { ControlScopeContext, ControlScopeLockContext } from './scope-context'
import { controlActions } from '@/lib/commands/control-center-commands'
import { CLIS } from '@/lib/statusline/model'
import { useUIStore } from '@/store/ui-store'
import type {
  ClientVersion,
  ControlPlan,
  McpEditor as EditorData,
  ResourceSummary,
} from '@/lib/tauri-bindings'
import { McpEditor } from './McpEditor'
import { ControlConfirmation } from './ControlConfirmation'
import { ResourcePanel } from './ResourcePanel'
import { ClientPanel } from './ClientPanel'
import { SyncPanel } from './SyncPanel'
import { SkillUpdateDialog } from './SkillUpdateDialog'
import { PluginPanel } from './plugins/PluginPanel'
import { CopyControlValue } from './CopyControlValue'

export function ControlCenter() {
  const [scope, setScope] = useState<string | null>(null)
  return (
    <ControlScopeContext value={scope}>
      <ControlWorkspace
        key={scope ?? 'global'}
        scope={scope}
        onScopeChange={setScope}
      />
    </ControlScopeContext>
  )
}

function ControlWorkspace({
  scope,
  onScopeChange,
}: {
  scope: string | null
  onScopeChange: (scope: string | null) => void
}) {
  const { t } = useTranslation()
  const sidebarVisible = useUIStore(state => state.leftSidebarVisible)
  const queryClient = useQueryClient()
  const scopes = useQuery(controlScopesQuery)
  const status = useQuery(controlCenterQuery(scope))
  const [section, setSection] = useState('mcp')
  const [editor, setEditor] = useState<{
    resource?: ResourceSummary
    detail?: EditorData
  } | null>(null)
  const [plan, setPlan] = useState<ControlPlan | null>(null)
  const [removing, setRemoving] = useState<ResourceSummary | null>(null)
  const [updating, setUpdating] = useState<ResourceSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [marketOpen, setMarketOpen] = useState(false)
  const [pluginLocked, setPluginLocked] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [versions, setVersions] = useState<ClientVersion[]>([])
  const windows = navigator.userAgent.includes('Windows')
  const data = status.data
  const project = scopes.data?.projects.find(item => item.id === scope)
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['control-center'] }),
      queryClient.invalidateQueries({ queryKey: controlScopesQuery.queryKey }),
    ]).then(() => undefined)
  const recoveryScopes = scopes.data?.recoveryScopes ?? []
  const locked =
    busy ||
    !windows ||
    scopes.isPending ||
    !!scopes.error ||
    recoveryScopes.length > 0 ||
    !!data?.recoveryPending
  const pending =
    data?.resources.filter(resource =>
      resource.statuses.some(
        item => item.state !== 'inactive' && item.state !== 'deployed'
      )
    ) ?? []
  const scopeLocked =
    busy || marketOpen || !!editor || !!updating || !!plan || !!removing
  const review = () =>
    void act(async () => setPlan(await controlActions.review(scope)))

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

  function confirm() {
    void act(async () => {
      if (removing) {
        await controlActions.remove(removing.id, removing.revision)
        setRemoving(null)
        await refresh()
      } else if (plan) {
        try {
          await controlActions.apply(plan.id, scope)
        } finally {
          setPlan(null)
          await refresh()
        }
        setMessage(t('control.applied'))
      }
    })
  }

  return (
    <ControlScopeLockContext value={setMarketOpen}>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 flex-col gap-2 border-b bg-card px-6 py-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-lg font-semibold">{t('control.title')}</h1>
            </div>
            {section !== 'plugins' && (
              <Button
                size="sm"
                variant="outline"
                disabled={scopeLocked}
                onClick={() => void act(refresh)}
              >
                <RefreshCw
                  className={
                    status.isFetching || busy ? 'animate-spin' : undefined
                  }
                  data-icon="inline-start"
                />
                {t('control.refresh')}
              </Button>
            )}
          </div>
          {section !== 'plugins' && (
            <div className="flex flex-wrap items-center gap-3">
              <Field
                orientation="horizontal"
                className="min-w-56 flex-1 [&>[data-slot=field-label]]:flex-none"
              >
                <FieldLabel htmlFor="control-scope">
                  {t('project.scope')}
                </FieldLabel>
                <Select
                  value={scope ?? 'global'}
                  onValueChange={value =>
                    onScopeChange(value === 'global' ? null : value)
                  }
                  disabled={scopeLocked}
                >
                  <SelectTrigger id="control-scope" className="min-w-0 flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="global">
                        {t('project.global')}
                      </SelectItem>
                      {scopes.data?.projects.map(item => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name} · {item.path}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={locked || scopeLocked}
                  >
                    <FolderCog data-icon="inline-start" />
                    {t('project.manage')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      onSelect={() =>
                        void act(async () => {
                          const added = await controlActions.addProject()
                          await refresh()
                          if (added) onScopeChange(added.id)
                        })
                      }
                    >
                      {t('project.add')}
                    </DropdownMenuItem>
                    {scope && (
                      <DropdownMenuItem
                        onSelect={() =>
                          void act(async () => {
                            await controlActions.removeProject(scope)
                            await refresh()
                            onScopeChange(null)
                          })
                        }
                      >
                        {t('project.remove')}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
          {section !== 'plugins' && (
            <details className="group/scope min-w-0">
              <Button asChild variant="ghost" size="sm">
                <summary className="list-none [&::-webkit-details-marker]:hidden">
                  <ChevronDown
                    data-icon="inline-start"
                    className="group-open/scope:rotate-180"
                  />
                  {t(scope ? 'project.currentOnly' : 'project.globalSummary')}
                </summary>
              </Button>
              <div className="flex flex-col gap-2 pt-2 text-sm text-muted-foreground">
                {project && (
                  <div className="flex flex-wrap items-center gap-2">
                    <code dir="ltr" className="break-all select-text">
                      {project.path}
                    </code>
                    <CopyControlValue
                      value={project.path}
                      label={t('control.copyPath')}
                    />
                  </div>
                )}
                <p>{t(scope ? 'project.activation' : 'project.globalHelp')}</p>
              </div>
            </details>
          )}
        </header>
        <Tabs
          value={section}
          onValueChange={setSection}
          orientation="vertical"
          className="min-h-0 flex-1 gap-0"
        >
          {sidebarVisible && (
            <aside className="flex w-48 shrink-0 flex-col gap-5 border-e bg-sidebar p-3">
              <TabsList
                aria-label={t('control.sections')}
                className="w-full gap-1 bg-transparent p-0"
              >
                {(
                  [
                    ['mcp', Plug, 'control.kind.mcp'],
                    ['skill', BookOpen, 'control.kind.skill'],
                    ['plugins', Puzzle, 'plugins.title'],
                    ['clients', Monitor, 'control.clientsTab'],
                    ['sync', RefreshCw, 'control.syncTab'],
                  ] as const
                ).map(([value, Icon, label]) => (
                  <TabsTrigger
                    key={value}
                    value={value}
                    disabled={pluginLocked}
                    className="h-auto min-h-10 flex-none justify-start gap-2 px-3 py-2 data-[state=active]:border-s-2 data-[state=active]:border-s-primary data-[state=active]:bg-sidebar-accent data-[state=active]:text-sidebar-accent-foreground"
                  >
                    <Icon />
                    <span>{t(label)}</span>
                    {(value === 'mcp' || value === 'skill') && data && (
                      <span className="ms-auto text-xs tabular-nums text-muted-foreground">
                        {
                          data.resources.filter(item => item.kind === value)
                            .length
                        }
                      </span>
                    )}
                    {value === 'sync' && pending.length > 0 && (
                      <Badge variant="info" className="ms-auto tabular-nums">
                        {pending.length}
                      </Badge>
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
              <p className="mt-auto px-3 text-xs leading-relaxed text-muted-foreground">
                {t('control.navigationHelp')}
              </p>
            </aside>
          )}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
                <TabsContent
                  value="plugins"
                  className="data-[state=inactive]:hidden"
                >
                  <PluginPanel onBusyChange={setPluginLocked} />
                </TabsContent>
                {!windows && (
                  <Alert variant="destructive">
                    <TriangleAlert />
                    <AlertDescription>
                      {t('studio.windowsOnly')}
                    </AlertDescription>
                  </Alert>
                )}
                {section !== 'plugins' && status.isPending && (
                  <div role="status" className="flex flex-col gap-4">
                    <span className="text-sm text-muted-foreground">
                      {t('control.loading')}
                    </span>
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-40 w-full" />
                  </div>
                )}
                {section !== 'plugins' &&
                  (scopes.error ||
                    status.error ||
                    (error && !plan && !removing)) && (
                    <Alert variant="destructive">
                      <TriangleAlert />
                      <AlertDescription>
                        {String(scopes.error ?? status.error ?? error)}
                      </AlertDescription>
                    </Alert>
                  )}
                {section !== 'plugins' &&
                  recoveryScopes.some(item => item !== scope) && (
                    <Alert>
                      <AlertDescription className="flex flex-col gap-2">
                        {t('project.recovery')}
                        {recoveryScopes
                          .filter(item => item !== scope)
                          .map(item => (
                            <Button
                              key={item ?? 'global'}
                              variant="outline"
                              disabled={busy}
                              onClick={() => onScopeChange(item)}
                            >
                              {item === null
                                ? t('project.global')
                                : scopes.data?.projects.find(p => p.id === item)
                                    ?.name}
                            </Button>
                          ))}
                      </AlertDescription>
                    </Alert>
                  )}
                {section !== 'plugins' && message && (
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
                {section !== 'plugins' && data?.recoveryPending && (
                  <Alert>
                    <TriangleAlert />
                    <AlertDescription className="flex flex-col items-start gap-2">
                      {t('control.recoveryHelp')}
                      {section !== 'sync' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSection('sync')}
                        >
                          {t('control.goSync')}
                        </Button>
                      )}
                    </AlertDescription>
                  </Alert>
                )}
                {data && (
                  <>
                    {(['mcp', 'skill'] as const).map(kind => (
                      <TabsContent
                        key={kind}
                        value={kind}
                        className="data-[state=inactive]:hidden"
                      >
                        <ResourcePanel
                          kind={kind}
                          onSync={() => setSection('sync')}
                          data={data}
                          locked={locked}
                          onAdd={() => {
                            if (kind === 'mcp') {
                              setEditor({})
                              setError('')
                            } else
                              void act(async () => {
                                const imported =
                                  await controlActions.importSkill(
                                    null,
                                    null,
                                    CLIS,
                                    scope
                                  )
                                if (imported) {
                                  await refresh()
                                  setMessage(t('control.saved'))
                                }
                              })
                          }}
                          onEdit={resource =>
                            void act(async () => {
                              if (resource.kind === 'mcp')
                                setEditor({
                                  resource,
                                  detail: await controlActions.edit(
                                    resource.id
                                  ),
                                })
                              else if (
                                resource.origin?.id.startsWith('github:')
                              ) {
                                setUpdating(resource)
                              } else {
                                const imported =
                                  await controlActions.importSkill(
                                    resource.id,
                                    resource.revision,
                                    resource.targets,
                                    scope
                                  )
                                if (imported) {
                                  await refresh()
                                  setMessage(t('control.saved'))
                                }
                              }
                            })
                          }
                          onRemove={resource => {
                            setRemoving(resource)
                            setError('')
                          }}
                          onTargets={(resource, targets) =>
                            void act(async () => {
                              await controlActions.targets(
                                resource.id,
                                resource.revision,
                                targets,
                                scope
                              )
                              await refresh()
                            })
                          }
                          onImport={item =>
                            void act(async () => {
                              await controlActions.importExisting(
                                item.cli,
                                item.kind,
                                item.name,
                                scope
                              )
                              await refresh()
                              setMessage(t('control.saved'))
                            })
                          }
                        />
                      </TabsContent>
                    ))}
                    <TabsContent
                      value="clients"
                      className="data-[state=inactive]:hidden"
                    >
                      <ClientPanel
                        targets={data.targets}
                        versions={versions}
                        disabled={busy || !windows}
                        onDetect={() =>
                          void act(async () =>
                            setVersions(await controlActions.clients())
                          )
                        }
                      />
                    </TabsContent>
                    <TabsContent
                      value="sync"
                      className="data-[state=inactive]:hidden"
                    >
                      <SyncPanel
                        pending={pending}
                        data={data}
                        locked={locked}
                        restoreDisabled={
                          busy ||
                          !windows ||
                          (!data.canRestore && !data.recoveryPending)
                        }
                        onReview={review}
                        onRestore={() =>
                          void act(async () =>
                            setPlan(await controlActions.restore(scope))
                          )
                        }
                      />
                    </TabsContent>
                  </>
                )}
              </div>
            </div>
            {(section === 'mcp' || section === 'skill') &&
              pending.length > 0 && (
                <footer className="shrink-0 border-t bg-card px-6 py-3">
                  <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <p className="text-sm font-medium">
                        {t('control.pendingTitle', { count: pending.length })}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t('control.reviewScope', {
                          scope: project?.name ?? t('project.global'),
                        })}
                      </p>
                    </div>
                    <Button disabled={locked || scopeLocked} onClick={review}>
                      <RefreshCw data-icon="inline-start" />
                      {t('control.review')}
                    </Button>
                  </div>
                </footer>
              )}
          </div>
        </Tabs>
        {editor && (
          <McpEditor
            key={editor.resource?.id ?? 'new'}
            resource={editor.resource}
            detail={editor.detail}
            onClose={() => setEditor(null)}
            onSaved={async () => {
              setEditor(null)
              await refresh()
              setMessage(t('control.saved'))
            }}
          />
        )}
        {updating && (
          <SkillUpdateDialog
            resource={updating}
            onClose={() => setUpdating(null)}
            onUpdated={async () => {
              setUpdating(null)
              setSection('sync')
              await refresh()
              setMessage(t('skillUpdate.saved'))
            }}
          />
        )}
        <ControlConfirmation
          plan={plan}
          removing={removing}
          busy={busy}
          error={error}
          onConfirm={confirm}
          onClose={() => {
            setPlan(null)
            setRemoving(null)
          }}
        />
      </main>
    </ControlScopeLockContext>
  )
}
