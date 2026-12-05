import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import type { ProviderPlan, ProviderSummary } from '@/lib/tauri-bindings'

export function ProviderConfirmation({
  plan,
  removing,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  plan: ProviderPlan | null
  removing: ProviderSummary | null
  busy: boolean
  error: string
  onClose: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const opener = useRef<HTMLElement | null>(null)
  const open = plan !== null || removing !== null
  return (
    <AlertDialog
      open={open}
      onOpenChange={value => {
        if (!value && !busy) onClose()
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
        onEscapeKeyDown={event => {
          if (busy) event.preventDefault()
        }}
      >
        <AlertDialogHeader className="shrink-0 border-b px-6 py-5">
          <AlertDialogTitle>
            {t(
              removing
                ? 'providers.delete'
                : plan?.restoring
                  ? 'providers.restore'
                  : 'providers.review'
            )}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {removing
              ? t('providers.deleteDescription', { name: removing.config.name })
              : t('providers.reviewDescription')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-6">
          {plan && plan.warnings.length > 0 && (
            <ul
              className="space-y-2 rounded-lg border p-3 text-sm"
              aria-label={t('providers.codexConnection.warnings')}
            >
              {plan.warnings.map(warning => (
                <li key={warning}>
                  {t(`providers.codexConnection.warning.${warning}`)}
                </li>
              ))}
            </ul>
          )}
          {plan && !plan.changes.length && (
            <p className="text-sm">{t('providers.sameConfiguration')}</p>
          )}
          {plan && plan.changes.length > 0 && (
            <ul className="space-y-3">
              {plan.changes.map(change => (
                <li key={change.path} className="rounded-lg border bg-card p-3">
                  <p
                    className="break-all font-mono text-xs select-text"
                    dir="ltr"
                  >
                    {change.path}
                  </p>
                  <ul className="mt-2 list-inside list-disc text-sm text-muted-foreground">
                    {change.fields.map(field => (
                      <li key={field}>{field}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {busy && (
            <p role="status" className="text-sm text-muted-foreground">
              {t('providers.applying')}
            </p>
          )}
        </div>
        <AlertDialogFooter className="shrink-0 border-t bg-card px-6 py-4">
          <AlertDialogCancel
            aria-disabled={busy}
            className="aria-disabled:opacity-50"
            onClick={event => {
              if (busy) event.preventDefault()
            }}
          >
            {t('studio.cancel')}
          </AlertDialogCancel>
          <Button
            type="button"
            variant={removing ? 'destructive' : 'default'}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy && (
              <LoaderCircle className="animate-spin" data-icon="inline-start" />
            )}
            {t(removing ? 'providers.delete' : 'studio.apply')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
