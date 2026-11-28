import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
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
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const open = plan !== null || removing !== null
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      onClose={onClose}
      onCancel={event => {
        if (busy) event.preventDefault()
      }}
      className="m-auto max-h-[85dvh] w-[min(42rem,90vw)] overflow-auto overscroll-contain rounded-xl border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/50 backdrop:overflow-hidden backdrop:overscroll-contain"
    >
      <h1 id={`${id}-title`} className="text-lg font-semibold">
        {t(
          removing
            ? 'providers.delete'
            : plan?.restoring
              ? 'providers.restore'
              : 'providers.review'
        )}
      </h1>
      <p
        id={`${id}-description`}
        className="mt-2 text-sm text-muted-foreground"
      >
        {removing
          ? t('providers.deleteDescription', { name: removing.config.name })
          : t('providers.reviewDescription')}
      </p>
      {plan && !plan.changes.length && (
        <p className="mt-3 text-sm">{t('providers.sameConfiguration')}</p>
      )}
      {plan && (
        <ul className="my-5 space-y-3">
          {plan.changes.map(change => (
            <li key={change.path} className="rounded-lg border p-3">
              <p className="break-all font-mono text-xs select-text" dir="ltr">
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
      <div className="mt-3 flex justify-end gap-2">
        <form method="dialog">
          <Button autoFocus type="submit" variant="outline" disabled={busy}>
            {t('studio.cancel')}
          </Button>
        </form>
        <Button
          type="button"
          variant={removing ? 'destructive' : 'default'}
          disabled={busy}
          onClick={onConfirm}
        >
          {t(removing ? 'providers.delete' : 'studio.apply')}
        </Button>
      </div>
    </dialog>
  )
}
