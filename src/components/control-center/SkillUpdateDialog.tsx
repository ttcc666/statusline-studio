import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Download, ExternalLink, LoaderCircle } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { diffLines } from '@/lib/diff'
import { controlActions } from '@/lib/commands/control-center-commands'
import type { ResourceSummary } from '@/lib/tauri-bindings'

export function SkillUpdateDialog({
  resource,
  onClose,
  onUpdated,
}: {
  resource: ResourceSummary
  onClose: () => void
  onUpdated: () => Promise<void>
}) {
  const { t } = useTranslation()
  const opener = useRef<HTMLElement | null>(null)
  const running = useRef<string | null>(null)
  const mounted = useRef(true)
  const [downloadId, setDownloadId] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState('')
  const update = useQuery({
    queryKey: ['control-skill-update', resource.id, resource.revision],
    queryFn: () =>
      controlActions.checkSkillUpdate(resource.id, resource.revision),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const data = update.data
  const preview = data?.detail.skill
  const busy = downloadId !== null

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (running.current)
        void controlActions.cancelDownload(running.current).catch(console.error)
    }
  }, [])

  async function apply() {
    if (!data) return
    const id = crypto.randomUUID()
    running.current = id
    setDownloadId(id)
    setError('')
    try {
      await controlActions.updateSkill(
        resource.id,
        resource.revision,
        data.detail.entry.version,
        id
      )
      running.current = null
      if (mounted.current) await onUpdated()
    } catch (cause) {
      if (mounted.current) setError(String(cause))
    } finally {
      running.current = null
      if (mounted.current) {
        setDownloadId(null)
        setCancelling(false)
      }
    }
  }

  async function cancel() {
    if (!downloadId) {
      onClose()
      return
    }
    setCancelling(true)
    try {
      await controlActions.cancelDownload(downloadId)
    } catch (cause) {
      setError(String(cause))
      setCancelling(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
        onInteractOutside={event => event.preventDefault()}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          opener.current?.focus()
        }}
      >
        <DialogHeader className="shrink-0 border-b px-6 py-5">
          <DialogTitle>
            {t('skillUpdate.title', { name: resource.name })}
          </DialogTitle>
          <DialogDescription>{t('skillUpdate.help')}</DialogDescription>
        </DialogHeader>
        <div
          className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-6"
          aria-busy={update.isFetching || busy}
        >
          {update.isFetching && <Skeleton className="h-24 w-full" />}
          {update.error && (
            <Alert variant="destructive">
              <AlertDescription>
                {String(update.error)}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={update.isFetching}
                  onClick={() => void update.refetch()}
                >
                  {t('market.retry')}
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {data === null && !update.error && !update.isFetching && (
            <Alert>
              <AlertDescription>{t('skillUpdate.latest')}</AlertDescription>
            </Alert>
          )}
          {data && preview && (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">
                  {t('skillUpdate.current')}
                </dt>
                <dd className="break-all font-mono text-xs select-text">
                  {resource.origin?.version}
                </dd>
                <dt className="text-muted-foreground">
                  {t('skillUpdate.upstream')}
                </dt>
                <dd className="break-all font-mono text-xs select-text">
                  {data.detail.entry.version}
                </dd>
              </dl>
              <Button
                variant="link"
                size="sm"
                className="self-start px-0"
                onClick={() =>
                  void controlActions
                    .openMarketSource(data.detail.entry.url)
                    .catch(cause => setError(String(cause)))
                }
              >
                <ExternalLink data-icon="inline-start" />
                {t('market.original')}
              </Button>
              <Tabs defaultValue="new">
                <TabsList>
                  <TabsTrigger value="new">
                    {t('skillUpdate.newContent')}
                  </TabsTrigger>
                  <TabsTrigger value="diff">
                    {t('skillUpdate.diff')}
                  </TabsTrigger>
                  <TabsTrigger value="current">
                    {t('skillUpdate.currentContent')}
                  </TabsTrigger>
                  <TabsTrigger value="files">
                    {t('skillUpdate.files')}
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="new">
                  <pre className="max-h-72 overflow-auto rounded-md border bg-muted/30 p-4 font-mono text-xs whitespace-pre-wrap select-text">
                    {preview.content}
                  </pre>
                </TabsContent>
                <TabsContent value="diff">
                  <pre
                    dir="ltr"
                    className="max-h-72 overflow-auto rounded-md border bg-muted/20 p-2 font-mono text-xs select-text"
                  >
                    {diffLines(data.currentContent, preview.content).map(
                      (line, index) => (
                        <div
                          key={index}
                          className={cn(
                            'whitespace-pre-wrap break-words px-2 py-0.5',
                            line.kind === 'add' &&
                              'bg-success-subtle text-success-foreground',
                            line.kind === 'remove' &&
                              'bg-destructive/15 text-destructive'
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className="me-2 inline-block w-3 select-none opacity-70"
                          >
                            {line.kind === 'add'
                              ? '+'
                              : line.kind === 'remove'
                                ? '-'
                                : ' '}
                          </span>
                          {line.text}
                        </div>
                      )
                    )}
                  </pre>
                </TabsContent>
                <TabsContent value="current">
                  <pre className="max-h-72 overflow-auto rounded-md border bg-muted/30 p-4 font-mono text-xs whitespace-pre-wrap select-text">
                    {data.currentContent}
                  </pre>
                </TabsContent>
                <TabsContent value="files" className="flex flex-col gap-3">
                  {(['added', 'removed'] as const).map(kind => (
                    <div key={kind}>
                      <p className="text-sm font-medium">
                        {t(`skillUpdate.${kind}`, { count: data[kind].length })}
                      </p>
                      <ul className="text-xs text-muted-foreground">
                        {data[kind].map(path => (
                          <li className="break-all" key={path}>
                            {path}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  <p className="text-sm font-medium">
                    {t('skillUpdate.allFiles')}
                  </p>
                  <pre className="max-h-64 overflow-auto rounded-md border p-4 font-mono text-xs select-text">
                    {preview.files.join('\n')}
                  </pre>
                </TabsContent>
              </Tabs>
              <p className="text-sm text-muted-foreground">
                {t('skillUpdate.previewHelp')}
              </p>
            </>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {busy && (
            <p role="status" className="text-sm text-muted-foreground">
              {t(cancelling ? 'market.cancelling' : 'skillUpdate.downloading')}
            </p>
          )}
        </div>
        <DialogFooter className="shrink-0 border-t bg-card px-6 py-4">
          <Button
            variant="outline"
            disabled={cancelling}
            onClick={() => void cancel()}
          >
            {t(busy ? 'market.cancelDownload' : 'market.cancel')}
          </Button>
          {data && (
            <Button
              disabled={busy || update.isFetching || !!update.error}
              onClick={() => void apply()}
            >
              {busy ? (
                <LoaderCircle
                  className="animate-spin"
                  data-icon="inline-start"
                />
              ) : (
                <Download data-icon="inline-start" />
              )}
              {t('skillUpdate.apply')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
