import { Copy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { controlActions } from '@/lib/commands/control-center-commands'

export function CopyControlValue({
  value,
  label,
}: {
  value: string
  label: string
}) {
  const { t } = useTranslation()
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={label}
      onClick={() =>
        void controlActions
          .copyText(value)
          .then(() => toast.success(t('control.copied')))
          .catch(cause => toast.error(String(cause)))
      }
    >
      <Copy data-icon="inline-start" />
      {t('control.copy')}
    </Button>
  )
}
