import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CircleHelp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

export function ProviderFieldHelp({
  label,
  description,
  target,
}: {
  label: string
  description: string
  target: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('providers.help.show', { field: label })}
          aria-expanded={open}
          onClick={event => {
            // Keep an already hovered hint open when clicked; also support touch.
            event.preventDefault()
            setOpen(true)
          }}
        >
          <CircleHelp aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        align="start"
        sideOffset={6}
        className="max-w-[min(24rem,calc(100vw-2rem))]"
      >
        <div className="flex flex-col gap-2">
          <p>{description}</p>
          <p>{t('providers.help.target')}</p>
          <code className="block break-words whitespace-pre-wrap" dir="ltr">
            {target}
          </code>
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
