import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { cliNames } from '@/lib/statusline/model'
import type { NativePlugin, PluginPlan } from '@/lib/tauri-bindings'

export function PluginConfirmation({
  plan,
  plugin,
  busy,
  error,
  onConfirm,
  onClose,
  onCancel,
}: {
  plan: PluginPlan
  plugin?: NativePlugin
  busy: boolean
  error: string
  onConfirm: () => void
  onClose: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const opener = useRef<HTMLElement | null>(null)
  const destructive = ['uninstall', 'remove_marketplace'].includes(
    plan.request.action
  )
  return (
    <AlertDialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose()
      }}
    >
      <AlertDialogContent
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          opener.current?.focus()
        }}
      >
        <AlertDialogHeader className="shrink-0 border-b px-6 py-5">
          <AlertDialogTitle>
            {t(
              plan.approvalCommand
                ? 'plugins.commandApproval'
                : 'plugins.review'
            )}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('plugins.reviewHelp')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-6">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{t('plugins.client')}</dt>
            <dd>{cliNames[plan.request.cli]}</dd>
            <dt className="text-muted-foreground">{t('plugins.operation')}</dt>
            <dd>{t(`plugins.action.${plan.request.action}`)}</dd>
            <dt className="text-muted-foreground">{t('plugins.target')}</dt>
            <dd className="break-all font-mono text-xs select-text">
              {plan.request.target}
            </dd>
            <dt className="text-muted-foreground">{t('plugins.scope')}</dt>
            <dd>{t('plugins.userScope')}</dd>
            {plugin?.version && (
              <>
                <dt className="text-muted-foreground">
                  {t('plugins.version')}
                </dt>
                <dd>{plugin.version}</dd>
              </>
            )}
          </dl>
          {plugin?.source && (
            <p className="break-all text-sm select-text">
              {t('plugins.source')}: {plugin.source}
            </p>
          )}
          <p className="text-sm">
            {t('plugins.components')}:{' '}
            {plugin?.components.join(', ') || t('plugins.inventoryUnknown')}
          </p>
          {plan.request.action === 'remove_marketplace' && (
            <Alert variant="destructive">
              <AlertDescription>
                {t('plugins.removeMarketplaceWarning')}
              </AlertDescription>
            </Alert>
          )}
          {plan.request.cli === 'claude' &&
            plan.request.action === 'uninstall' && (
              <Alert variant="destructive">
                <AlertDescription>
                  {t('plugins.claudeUninstallWarning')}
                </AlertDescription>
              </Alert>
            )}
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">{t('plugins.arguments')}</p>
            <pre
              dir="ltr"
              className="overflow-x-auto rounded-md border bg-muted/30 p-3 font-mono text-xs select-text"
            >
              {JSON.stringify(plan.args, null, 2)}
            </pre>
          </div>
          {plan.approvalCommand && (
            <Alert>
              <AlertDescription className="flex flex-col gap-2">
                <p>{t('plugins.approvalHelp')}</p>
                <pre
                  dir="ltr"
                  className="whitespace-pre-wrap break-all font-mono select-text"
                >
                  {plan.approvalCommand}
                </pre>
              </AlertDescription>
            </Alert>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {busy && (
            <p role="status" className="text-sm text-muted-foreground">
              {t('plugins.running')}
            </p>
          )}
        </div>
        <AlertDialogFooter className="shrink-0 border-t bg-card px-6 py-4">
          {busy ? (
            <Button type="button" variant="outline" onClick={onCancel}>
              {t('plugins.stop')}
            </Button>
          ) : (
            <AlertDialogCancel>{t('studio.cancel')}</AlertDialogCancel>
          )}
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy && (
              <LoaderCircle className="animate-spin" data-icon="inline-start" />
            )}
            {t(
              plan.approvalCommand ? 'plugins.acceptCommand' : 'plugins.execute'
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
