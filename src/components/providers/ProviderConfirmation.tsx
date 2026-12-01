import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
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
        className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl"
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
        <AlertDialogHeader>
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
        {plan && !plan.changes.length && (
          <p className="mt-3 text-sm">{t('providers.sameConfiguration')}</p>
        )}
        {plan && (
          <ul className="my-5 space-y-3">
            {plan.changes.map(change => (
              <li key={change.path} className="rounded-lg border p-3">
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
          <p role="alert" className="my-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <p role="status" className="min-h-6 text-sm text-muted-foreground">
          {busy ? t('providers.applying') : ''}
        </p>
        <AlertDialogFooter>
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
            {t(removing ? 'providers.delete' : 'studio.apply')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
