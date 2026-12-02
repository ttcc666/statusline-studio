import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Type } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import type { Cli } from '@/lib/tauri-bindings'
import type { StatusModule } from '@/lib/statusline/model'
import { validLink } from '@/lib/statusline/capabilities'
import { TextField, ToggleField } from './Fields'

export function TextStyleFields({
  cli,
  item,
  onChange,
}: {
  cli: Cli
  item: StatusModule
  onChange: (value: Partial<StatusModule>) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [href, setHref] = useState(item.href ?? '')
  const [invalid, setInvalid] = useState(false)
  const hasStyle =
    item.weight === 'bold' ||
    Boolean(item.italic) ||
    Boolean(item.underline) ||
    Boolean(item.href?.trim())
  return (
    <Popover
      open={open}
      onOpenChange={next => {
        setOpen(next)
        if (next) {
          setHref(item.href ?? '')
          setInvalid(false)
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          title={t('studio.textStyle')}
          aria-label={`${item.id} · ${t('studio.textStyle')}`}
          className={cn(
            'relative size-6 shrink-0 text-muted-foreground hover:text-foreground',
            hasStyle && 'bg-accent text-accent-foreground'
          )}
        >
          <Type className="size-3.5" aria-hidden="true" />
          {hasStyle && (
            <span
              aria-hidden="true"
              className="absolute top-0.5 end-0.5 size-1.5 rounded-full bg-primary"
            />
          )}
        </Button>
      </PopoverTrigger>
      {open && (
        <PopoverContent className="w-80 space-y-3">
          <ToggleField
            label={t('studio.bold')}
            value={item.weight === 'bold'}
            onChange={value => onChange({ weight: value ? 'bold' : 'normal' })}
          />
          <ToggleField
            label={t('studio.italic')}
            value={item.italic ?? false}
            onChange={italic => onChange({ italic })}
          />
          <ToggleField
            label={t('studio.underline')}
            value={item.underline ?? false}
            onChange={underline => onChange({ underline })}
          />
          {cli !== 'agy' && (
            <>
              <Field className="gap-1">
                <FieldLabel htmlFor={id}>{t('studio.link')}</FieldLabel>
                <Input
                  id={id}
                  type="url"
                  value={href}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? `${id}-error` : undefined}
                  onChange={event => {
                    setHref(event.target.value)
                    setInvalid(false)
                  }}
                  onBlur={() => {
                    const valid = validLink(href)
                    setInvalid(!valid)
                    if (valid) onChange({ href })
                  }}
                />
                {invalid && (
                  <p
                    id={`${id}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {t('studio.invalidLink')}
                  </p>
                )}
              </Field>
              {cli === 'codex' && (
                <TextField
                  label={t('studio.linkTitle')}
                  value={item.linkTitle ?? ''}
                  maxLength={65536}
                  onChange={linkTitle => onChange({ linkTitle })}
                />
              )}
            </>
          )}
        </PopoverContent>
      )}
    </Popover>
  )
}
