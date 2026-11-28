import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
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
  const [href, setHref] = useState(item.href ?? '')
  const [invalid, setInvalid] = useState(false)
  return (
    <Popover
      onOpenChange={open => {
        if (open) {
          setHref(item.href ?? '')
          setInvalid(false)
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`${item.id} · ${t('studio.textStyle')}`}
        >
          {t('studio.textStyle')}
        </Button>
      </PopoverTrigger>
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
    </Popover>
  )
}
