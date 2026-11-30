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
        className="flex max-h-[85dvh] flex-col overflow-hidden sm:max-w-3xl"
        onInteractOutside={event => event.preventDefault()}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          opener.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {t('skillUpdate.title', { name: resource.name })}
          </DialogTitle>
          <DialogDescription>{t('skillUpdate.help')}</DialogDescription>
        </DialogHeader>
        <div
          className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain"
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
                <dt>{t('skillUpdate.current')}</dt>
                <dd className="break-all font-mono text-xs">
                  {resource.origin?.version}
                </dd>
                <dt>{t('skillUpdate.upstream')}</dt>
                <dd className="break-all font-mono text-xs">
                  {data.detail.entry.version}
                </dd>
              </dl>
              <Button
                variant="link"
                size="sm"
                className="self-start"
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
                  <TabsTrigger value="current">
                    {t('skillUpdate.currentContent')}
                  </TabsTrigger>
                  <TabsTrigger value="files">
                    {t('skillUpdate.files')}
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="new">
                  <pre className="max-h-72 overflow-auto rounded-md border bg-muted/30 p-4 font-mono text-xs whitespace-pre-wrap">
                    {preview.content}
                  </pre>
                </TabsContent>
                <TabsContent value="current">
                  <pre className="max-h-72 overflow-auto rounded-md border bg-muted/30 p-4 font-mono text-xs whitespace-pre-wrap">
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
                  <pre className="max-h-64 overflow-auto rounded-md border p-4 text-xs">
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
        <DialogFooter>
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
