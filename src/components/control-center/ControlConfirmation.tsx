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
import { cliNames } from '@/lib/statusline/model'
import type { ControlPlan, ResourceSummary } from '@/lib/tauri-bindings'

export function ControlConfirmation({
  plan,
  removing,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  plan: ControlPlan | null
  removing: ResourceSummary | null
  busy: boolean
  error: string
  onClose: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const openerRef = useRef<HTMLElement | null>(null)
  const open = !!plan || !!removing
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
          openerRef.current = document.activeElement as HTMLElement
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          openerRef.current?.focus()
        }}
      >
        <AlertDialogHeader className="shrink-0 border-b px-6 py-5">
          <AlertDialogTitle>
            {t(
              removing
                ? 'control.delete'
                : plan?.restoring
                  ? 'control.restore'
                  : 'control.review'
            )}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {removing
              ? t('control.deleteHelp', { name: removing.name })
              : t('control.reviewHelp')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-6">
          {plan && (
            <p className="text-sm break-all">
              {t('project.scope')}: {plan.project?.path ?? t('project.global')}
            </p>
          )}
          {plan?.plaintextCredentials && (
            <p className="mt-3 rounded-lg border p-3 text-sm">
              {t('control.plaintext')}
            </p>
          )}
          {plan && !plan.changes.length && (
            <p className="mt-4 text-sm">{t('control.noChanges')}</p>
          )}
          <ul className="flex flex-col gap-3">
            {plan?.changes.map((change, index) => (
              <li
                key={`${change.path}-${index}`}
                className="rounded-lg border p-3"
              >
                <p className="text-sm font-medium">
                  {plan?.project &&
                  change.kind === 'skill' &&
                  change.cli === 'agy'
                    ? t('project.sharedSkill')
                    : cliNames[change.cli]}{' '}
                  · {change.name} · {t(`control.action.${change.action}`)}
                </p>
                <p
                  className="mt-1 break-all font-mono text-xs text-muted-foreground select-text"
                  dir="ltr"
                >
                  {change.path}
                </p>
                {change.kind === 'skill' && (
                  <p className="mt-1 text-xs">
                    {t('control.fileCount', { count: change.files })}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {open && error && (
            <p role="alert" className="my-3 text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <AlertDialogFooter className="shrink-0 border-t px-6 py-4">
          <AlertDialogCancel disabled={busy}>
            {t('studio.cancel')}
          </AlertDialogCancel>
          <Button
            type="button"
            disabled={busy}
            variant={removing ? 'destructive' : 'default'}
            onClick={onConfirm}
          >
            {busy && (
              <LoaderCircle className="animate-spin" data-icon="inline-start" />
            )}
            {t(
              busy
                ? 'control.applying'
                : removing
                  ? 'control.delete'
                  : 'control.apply'
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
