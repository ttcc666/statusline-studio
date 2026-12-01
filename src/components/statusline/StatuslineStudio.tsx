import { useEffect, useRef, useState } from 'react'
import {
  replaceEqualDeep,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  FileCode2,
  ChevronDown,
  RotateCcw,
  Save,
  Terminal,
  Upload,
  FolderOpen,
  Moon,
  Sun,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/components/ui/resizable'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import {
  applyStatusline,
  restoreStatusline,
  reviewStatusline,
} from '@/lib/commands/statusline-commands'
import {
  bottomPreset,
  CLIS,
  cliNames,
  defaultDraft,
  generateOutput,
  readDraft,
  titlePreset,
  type Draft,
} from '@/lib/statusline/model'
import { preview, type Token } from '@/lib/statusline/preview'
import type { Cli, DeploymentPlan, DeployRequest } from '@/lib/tauri-bindings'
import { useUIStore } from '@/store/ui-store'
import { useTheme } from '@/hooks/use-theme'
import { saveStatuslineDraft, statuslineQuery } from '@/services/statusline'
import { ModuleFields, TitleFields } from './ModuleFields'
import { PreviewToken } from './PreviewToken'
import { displayColor } from '@/lib/statusline/capabilities'
import { SimulationFields, StyleFields } from './Options'
import { SelectField } from './Fields'
import { TitleOptions } from './TitleOptions'
import { SourcePanel } from './SourcePanel'
import { DiagnosticsPanel } from './DiagnosticsPanel'
import { ProviderStudio } from '@/components/providers/ProviderStudio'
import { ControlCenter } from '@/components/control-center/ControlCenter'

const cliIcons = {
  agy: '/icons/lobehub/antigravity-color.svg',
  claude: '/icons/lobehub/claudecode-color.svg',
  codex: '/icons/lobehub/codex.svg',
}
const presets = ['default', 'minimal', 'full'] as const

function Workbench({
  cli,
  unsaved,
  onChange,
}: {
  cli: Cli
  unsaved?: Draft
  onChange: (draft: Draft | undefined) => void
}) {
  const { t } = useTranslation()
  const { theme } = useTheme()
  const queryClient = useQueryClient()
  const options = statuslineQuery(cli)
  const status = useQuery(options)
  const draft = unsaved ?? status.data?.draft ?? defaultDraft(cli)
  const dirty =
    !!unsaved &&
    !!status.data &&
    replaceEqualDeep(
      status.data.draft,
      status.data.hasSavedDraft
        ? readDraft(cli, JSON.stringify(unsaved))
        : unsaved
    ) !== status.data.draft
  const workspace = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)
  const [sourcePreference, setSourcePreference] = useState(() =>
    localStorage.getItem('studio.sourceExpanded')
  )
  const sourceExpanded =
    sourcePreference === null ? !compact : sourcePreference === 'true'
  useEffect(() => {
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) setCompact(entry.contentRect.width < 900)
    })
    if (workspace.current) observer.observe(workspace.current)
    return () => observer.disconnect()
  }, [])
  const configPath = status.data?.configPath
  const { request, sources } = generateOutput(cli, draft, configPath)
  const [realPreview, setRealPreview] = useState<{
    draft: Draft
    rows: Token[][]
  } | null>(null)
  const real = realPreview?.draft === draft
  const terminal = real
    ? { title: cliNames[cli], rows: realPreview.rows }
    : preview(cli, draft)
  const [plan, setPlan] = useState<DeploymentPlan | null>(null)
  const [confirmRestore, setConfirmRestore] = useState(false)
  const [darkTerminal, setDarkTerminal] = useState(true)
  const previewVisible = useUIStore(state => state.rightSidebarVisible)
  const togglePreview = useUIStore(state => state.toggleRightSidebar)
  const lastAction = useRef<HTMLButtonElement | null>(null)
  const saveAction = useRef<HTMLButtonElement | null>(null)
  const windows = navigator.userAgent.includes('Windows')
  const isCodex = cli === 'codex'
  const native = isCodex && draft.mode === 'native'
  const mcp = isCodex && draft.mode === 'mcp'
  const showError = (error: unknown) => toast.error(String(error))
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: options.queryKey })
  const save = useMutation({
    mutationFn: (draftToSave: Draft) => saveStatuslineDraft(cli, draftToSave),
    onSuccess: async () => {
      await refresh()
      toast.success(t('studio.saved'))
    },
    onError: showError,
  })
  const inspect = useMutation({
    mutationFn: ({ payload }: { payload: DeployRequest; draft: Draft }) =>
      reviewStatusline(payload),
    onSuccess: result => setPlan(result),
    onError: showError,
  })
  const apply = useMutation({
    mutationFn: applyStatusline,
    onSettled: () => inspect.reset(),
    onSuccess: async () => {
      setPlan(null)
      await refresh()
      toast.success(t('studio.applied'))
    },
    onError: error => {
      setPlan(null)
      void refresh()
      showError(error)
    },
  })
  const rollback = useMutation({
    mutationFn: () => restoreStatusline(cli),
    onMutate: () => inspect.reset(),
    onSuccess: async () => {
      setConfirmRestore(false)
      await refresh()
      toast.success(t('studio.restored'))
    },
    onError: error => {
      setConfirmRestore(false)
      void refresh()
      showError(error)
    },
  })
  const busy = inspect.isPending || apply.isPending || rollback.isPending
  const writable =
    windows && !status.isPending && !status.error && !status.data?.configError
  const statusLabel = status.data?.mode
    ? t(`studio.modes.${status.data.mode}`)
    : t('studio.unconfigured')
  const inspectRequest = (
    target: HTMLButtonElement,
    payload: DeployRequest
  ) => {
    lastAction.current = target
    setPlan(null)
    inspect.mutate({ payload, draft })
  }

  function focusAction(event: Event) {
    event.preventDefault()
    const target = lastAction.current
    if (target && !target.disabled) target.focus()
    else saveAction.current?.focus()
  }

  return (
    <main
      ref={workspace}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col"
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-card px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">
              {cliNames[cli]}
            </h1>
            {status.isSuccess && (
              <>
                <Badge variant="secondary">{statusLabel}</Badge>
                <span role="status" className="text-xs text-muted-foreground">
                  {t(
                    dirty
                      ? 'studio.draftDirty'
                      : status.data.hasSavedDraft
                        ? 'studio.saved'
                        : 'studio.draftNew'
                  )}
                </span>
              </>
            )}
          </div>
          {inspect.isSuccess && inspect.variables.draft === draft && (
            <p role="status" className="mt-1 text-xs">
              {t(
                inspect.variables.payload.mode === 'title_only'
                  ? 'studio.titleReviewResult'
                  : 'studio.reviewResult',
                { count: inspect.data.changes.length }
              )}
            </p>
          )}
          {configPath && (
            <p
              className="mt-1 truncate font-mono text-xs text-muted-foreground select-text"
              title={configPath}
              dir="ltr"
            >
              {configPath}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!previewVisible && (
            <Button size="sm" variant="ghost" onClick={togglePreview}>
              <Terminal data-icon="inline-start" />
              {t('studio.preview')}
            </Button>
          )}
          <Button
            ref={saveAction}
            variant="outline"
            size="sm"
            disabled={save.isPending || status.isPending}
            onClick={() => save.mutate(draft)}
          >
            <Save data-icon="inline-start" />
            {t('studio.save')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!status.data?.backupPath || busy || !windows}
            onClick={event => {
              lastAction.current = event.currentTarget
              setConfirmRestore(true)
            }}
          >
            <RotateCcw data-icon="inline-start" />
            {t('studio.restore')}
          </Button>
          <Button
            size="sm"
            disabled={!writable || busy}
            onClick={event => inspectRequest(event.currentTarget, request)}
          >
            <Upload data-icon="inline-start" />
            {t('studio.review')}
          </Button>
        </div>
      </header>
      {(status.error || status.data?.configError || !windows) && (
        <Alert
          variant={windows ? 'destructive' : 'default'}
          className="m-3 w-auto shrink-0"
        >
          <AlertDescription>
            {status.data?.configError ??
              (status.error ? String(status.error) : t('studio.windowsOnly'))}
          </AlertDescription>
          {status.error && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void status.refetch()}
            >
              {t('studio.retry')}
            </Button>
          )}
        </Alert>
      )}
      <ResizablePanelGroup
        key={String(previewVisible) + String(compact)}
        direction={compact ? 'vertical' : 'horizontal'}
        className="min-h-0 flex-1"
      >
        <ResizablePanel minSize={38} defaultSize={compact ? 60 : 55}>
          <div className="flex h-full min-h-0 flex-col p-4">
            {isCodex && (
              <div className="mb-3 flex shrink-0 flex-col gap-2 rounded-lg border bg-card px-3 py-2">
                <SelectField
                  label={t('studio.mode')}
                  value={draft.mode}
                  options={[
                    ['native', t('studio.modes.native')],
                    ['mcp', t('studio.modes.mcp')],
                  ]}
                  onChange={mode =>
                    onChange({ ...draft, mode: mode as Draft['mode'] })
                  }
                />
                {mcp && (
                  <p className="text-xs text-muted-foreground">
                    {t('studio.experimental')}
                  </p>
                )}
                {status.data?.provider && (
                  <p className="break-all text-xs text-muted-foreground">
                    {t('studio.provider', { name: status.data.provider })}
                  </p>
                )}
              </div>
            )}
            <Tabs defaultValue="fields" className="min-h-0 flex-1 gap-4">
              <TabsList
                aria-label={t('studio.configuration')}
                className="w-full shrink-0"
              >
                <TabsTrigger value="fields">{t('studio.fields')}</TabsTrigger>
                <TabsTrigger value="title">
                  {t('studio.titleFields')}
                </TabsTrigger>
                <TabsTrigger value="style">{t('studio.style')}</TabsTrigger>
                <TabsTrigger value="simulation">
                  {t('studio.simulation')}
                </TabsTrigger>
                <TabsTrigger value="diagnostics">
                  {t('studio.diagnostics')}
                </TabsTrigger>
              </TabsList>
              <TabsContent
                value="fields"
                className="flex min-h-0 flex-col gap-3"
              >
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <span className="me-1 text-xs text-muted-foreground">
                    {t('studio.presetsLabel')}
                  </span>
                  {presets.map(name => (
                    <Button
                      key={name}
                      size="sm"
                      variant="outline"
                      onClick={() => onChange(bottomPreset(cli, name, draft))}
                    >
                      {t(`studio.presets.${name}`)}
                    </Button>
                  ))}
                </div>
                <ModuleFields
                  cli={cli}
                  draft={draft}
                  native={native}
                  mcp={mcp}
                  onChange={onChange}
                />
              </TabsContent>
              <TabsContent
                value="title"
                className="flex min-h-0 flex-col gap-3 overflow-y-auto"
              >
                <TitleOptions cli={cli} draft={draft} onChange={onChange} />
                <div className="flex flex-wrap gap-1.5">
                  {presets.map(name => (
                    <Button
                      key={name}
                      size="sm"
                      variant="outline"
                      onClick={() => onChange(titlePreset(cli, name, draft))}
                    >
                      {t(`studio.presets.${name}`)}
                    </Button>
                  ))}
                </div>
                <TitleFields draft={draft} onChange={onChange} />
                {((isCodex && request.titleFields) ||
                  (cli === 'agy' && draft.agyTitleMode !== 'osc')) && (
                  <Button
                    variant="outline"
                    disabled={busy || !writable}
                    onClick={event =>
                      inspectRequest(event.currentTarget, {
                        ...request,
                        mode: 'title_only',
                        script: null,
                      })
                    }
                  >
                    {t('studio.titleOnly')}
                  </Button>
                )}
              </TabsContent>
              <TabsContent
                value="style"
                className="min-h-0 overflow-y-auto px-1"
              >
                <StyleFields
                  cli={cli}
                  draft={draft}
                  native={native}
                  onChange={onChange}
                />
              </TabsContent>
              <TabsContent
                value="simulation"
                className="min-h-0 overflow-y-auto px-1"
              >
                <SimulationFields cli={cli} draft={draft} onChange={onChange} />
              </TabsContent>
              <TabsContent
                value="diagnostics"
                className="min-h-0 overflow-y-auto px-1"
              >
                <DiagnosticsPanel
                  cli={cli}
                  draft={draft}
                  onPreview={(rows, renderedDraft) =>
                    setRealPreview(
                      rows && renderedDraft
                        ? { draft: renderedDraft, rows }
                        : null
                    )
                  }
                />
              </TabsContent>
            </Tabs>
          </div>
        </ResizablePanel>
        {previewVisible && (
          <>
            <ResizableHandle withHandle />
            <ResizablePanel
              minSize={compact ? 25 : 34}
              defaultSize={compact ? 40 : 45}
            >
              <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto bg-card/50 p-4">
                <div className="flex shrink-0 items-center justify-between">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <Terminal className="size-4" />
                    {t(real ? 'studio.realPreview' : 'studio.simulatedPreview')}
                  </h2>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDarkTerminal(!darkTerminal)}
                  >
                    {darkTerminal ? (
                      <Sun data-icon="inline-start" />
                    ) : (
                      <Moon data-icon="inline-start" />
                    )}
                    {darkTerminal
                      ? t('studio.lightTerminal')
                      : t('studio.darkTerminal')}
                  </Button>
                </div>
                <div
                  className={cn(
                    'shrink-0 overflow-hidden rounded-xl border font-mono text-[13px] shadow-sm',
                    darkTerminal
                      ? 'border-slate-700 bg-slate-950 text-slate-100'
                      : 'border-slate-300 bg-slate-50 text-slate-900'
                  )}
                  dir="ltr"
                >
                  <div className="flex items-center gap-2 border-b border-current/15 px-3 py-2">
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full bg-emerald-400"
                    />
                    <span className="truncate" title={terminal.title}>
                      {terminal.title}
                    </span>
                  </div>
                  <div
                    className="statusline-glyph min-h-24 overflow-x-auto px-4 py-4 select-text"
                    style={
                      !native && (mcp || draft.useColors) && draft.useBg
                        ? { backgroundColor: displayColor(draft.bgColor) }
                        : undefined
                    }
                  >
                    {terminal.rows.length ? (
                      terminal.rows.map((row, rowIndex) => (
                        <div
                          className={cn(
                            'min-h-6 whitespace-pre leading-6',
                            mcp &&
                              (draft.wrap === 'wrap'
                                ? 'flex flex-wrap'
                                : 'flex flex-nowrap')
                          )}
                          key={rowIndex}
                        >
                          {row.map((token, index) => (
                            <PreviewToken key={index} token={token} />
                          ))}
                        </div>
                      ))
                    ) : (
                      <p className="opacity-70">{t('studio.emptyPreview')}</p>
                    )}
                  </div>
                </div>
                {cli === 'agy' && (
                  <p className="text-xs text-muted-foreground">
                    {t('studio.agy.previewHint')}{' '}
                    {t('studio.agy.previewState', {
                      enabled: t(
                        draft.agyStatus.enabled === null
                          ? 'studio.preserve'
                          : `studio.agy.enabled.${draft.agyStatus.enabled}`
                      ),
                      stack: t(
                        draft.agyStatus.stack === null
                          ? 'studio.preserve'
                          : `studio.agy.stack.${draft.agyStatus.stack}`
                      ),
                      padding: draft.agyStatus.padding ?? t('studio.preserve'),
                    })}
                  </p>
                )}
                <h2 className="shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={sourceExpanded}
                    onClick={() => {
                      const value = String(!sourceExpanded)
                      localStorage.setItem('studio.sourceExpanded', value)
                      setSourcePreference(value)
                    }}
                  >
                    <FileCode2 />
                    {t('studio.source')}
                    <ChevronDown
                      className={sourceExpanded ? 'rotate-180' : ''}
                    />
                  </Button>
                </h2>
                {sourceExpanded && (
                  <div className="flex min-h-52 flex-1 flex-col">
                    <SourcePanel
                      key={sources.map(source => source.name).join(',')}
                      sources={sources}
                      darkMode={
                        theme === 'dark' ||
                        (theme === 'system' &&
                          window.matchMedia('(prefers-color-scheme: dark)')
                            .matches)
                      }
                    />
                  </div>
                )}
              </div>
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
      <AlertDialog
        open={plan !== null && inspect.variables?.draft === draft}
        onOpenChange={isOpen => {
          if (!isOpen && !apply.isPending) setPlan(null)
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={focusAction}
          className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[800px]"
        >
          <AlertDialogHeader className="shrink-0 border-b px-6 py-5">
            <AlertDialogTitle>{t('studio.review')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('studio.reviewDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {plan?.changes.length ? (
            <ul
              className="flex min-h-0 flex-col gap-4 overflow-y-auto p-6"
              dir="ltr"
            >
              {[...new Set(plan.changes.map(change => change.path))].map(
                path => (
                  <li
                    className="min-w-0 shrink-0 overflow-hidden rounded-lg border bg-card"
                    key={path}
                  >
                    <div className="flex items-start gap-2 border-b bg-muted/50 px-4 py-3">
                      <FolderOpen className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <p className="break-all font-mono text-xs select-text">
                        {path}
                      </p>
                    </div>
                    <div className="flex flex-col gap-4 p-4">
                      {plan.changes
                        .filter(change => change.path === path)
                        .map(change => (
                          <div className="min-w-0" key={change.key}>
                            <p className="mb-2 font-mono text-xs font-semibold select-text">
                              {change.key || t('studio.generatedFile')}
                            </p>
                            {change.key ? (
                              <div className="grid gap-3 sm:grid-cols-2">
                                <div className="min-w-0 rounded-md border p-3">
                                  <p className="mb-2 text-xs text-muted-foreground">
                                    {t('studio.before')}
                                  </p>
                                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-xs select-text">
                                    {change.before === 'configured'
                                      ? t('studio.configuredValue')
                                      : (change.before ?? t('studio.notSet'))}
                                  </pre>
                                </div>
                                <div className="min-w-0 rounded-md border border-primary/25 bg-accent/30 p-3">
                                  <p className="mb-2 text-xs text-muted-foreground">
                                    {t('studio.after')}
                                  </p>
                                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-xs select-text">
                                    {change.after ?? t('studio.removedValue')}
                                  </pre>
                                </div>
                              </div>
                            ) : (
                              <p className="text-sm text-muted-foreground">
                                {t(
                                  change.before
                                    ? 'studio.updateGenerated'
                                    : 'studio.createGenerated'
                                )}
                              </p>
                            )}
                          </div>
                        ))}
                    </div>
                  </li>
                )
              )}
            </ul>
          ) : (
            <p className="p-6 text-sm">{t('studio.noChanges')}</p>
          )}
          <AlertDialogFooter className="shrink-0 border-t bg-card px-6 py-4">
            <AlertDialogCancel disabled={apply.isPending}>
              {t('studio.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={!plan?.changes.length || apply.isPending}
              onClick={event => {
                event.preventDefault()
                if (plan) apply.mutate(plan.id)
              }}
            >
              {t('studio.apply')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={confirmRestore}
        onOpenChange={isOpen => {
          if (!rollback.isPending) setConfirmRestore(isOpen)
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={focusAction}
          className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t('studio.restore')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('studio.restoreDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <code
            className="rounded-md border bg-muted/50 p-3 break-all text-xs select-text"
            dir="ltr"
          >
            {status.data?.backupPath}
          </code>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rollback.isPending}>
              {t('studio.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={rollback.isPending}
              onClick={event => {
                event.preventDefault()
                rollback.mutate()
              }}
            >
              {t('studio.restore')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}

export function StatuslineStudio() {
  const { t } = useTranslation()
  const cli = useUIStore(state => state.statuslineCli)
  const setCli = useUIStore(state => state.setStatuslineCli)
  const navigationVisible = useUIStore(state => state.leftSidebarVisible)
  const view = useUIStore(state => state.studioView)
  const setView = useUIStore(state => state.setStudioView)
  const [drafts, setDrafts] = useState<Partial<Record<Cli, Draft>>>({})
  return (
    <div className="flex h-full min-h-0">
      {navigationVisible && view !== 'control' && (
        <aside className="flex w-44 shrink-0 flex-col gap-4 border-e bg-card p-3 pt-5">
          <h2 className="px-2 text-xs font-semibold text-muted-foreground">
            {t('studio.workspaces')}
          </h2>
          <nav
            className="flex flex-col gap-1"
            aria-label={t('studio.workspaces')}
          >
            {CLIS.map(target => (
              <Button
                key={target}
                variant={cli === target ? 'secondary' : 'ghost'}
                aria-current={cli === target ? 'page' : undefined}
                onClick={() => setCli(target)}
                className={cn(
                  'justify-start',
                  cli === target &&
                    'bg-sidebar-accent text-sidebar-accent-foreground'
                )}
              >
                {target === 'codex' ? (
                  <span
                    aria-hidden="true"
                    data-icon="inline-start"
                    className="pointer-events-none size-4 shrink-0 bg-current [forced-color-adjust:none]"
                    style={{
                      mask: `url(${cliIcons[target]}) center / contain no-repeat`,
                    }}
                  />
                ) : (
                  <img
                    src={cliIcons[target]}
                    alt=""
                    width={16}
                    height={16}
                    data-icon="inline-start"
                    className="pointer-events-none size-4 shrink-0"
                  />
                )}
                {cliNames[target]}
              </Button>
            ))}
          </nav>
        </aside>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          className="flex shrink-0 gap-2 border-b px-5 py-2"
          role="group"
          aria-label={t('providers.workspaceView')}
        >
          <Button
            variant={view === 'statusline' ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={view === 'statusline'}
            onClick={() => setView('statusline')}
          >
            {t('providers.statusline')}
          </Button>
          <Button
            variant={view === 'providers' ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={view === 'providers'}
            onClick={() => setView('providers')}
          >
            {t('providers.title')}
          </Button>
          <Button
            variant={view === 'control' ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={view === 'control'}
            onClick={() => setView('control')}
          >
            {t('control.title')}
          </Button>
        </div>
        {view === 'control' ? (
          <ControlCenter />
        ) : view === 'providers' ? (
          <ProviderStudio key={cli} cli={cli} />
        ) : (
          <Workbench
            key={cli}
            cli={cli}
            unsaved={drafts[cli]}
            onChange={draft =>
              setDrafts(current => ({ ...current, [cli]: draft }))
            }
          />
        )}
      </div>
    </div>
  )
}
