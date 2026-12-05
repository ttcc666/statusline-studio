import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import {
  badgeColors,
  defaultCodexModuleStyle,
  type CodexModuleStyle,
} from '@/lib/statusline/codex-layout'
import { NumberField, SelectField, ToggleField } from './Fields'

export function CodexModuleFields({
  value = defaultCodexModuleStyle,
  name,
  onChange,
}: {
  value?: CodexModuleStyle
  name: string
  onChange: (value: CodexModuleStyle) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const label = (key: string) => `${name} · ${t(`studio.codex.${key}`)}`
  return (
    <details
      className="mt-2 rounded-md border p-2"
      onToggle={event => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-xs">
        {label('moduleStyle')}
      </summary>
      {open && (
        <div className="mt-3 grid gap-3">
          <SelectField
            label={label('appearance')}
            value={value.appearance}
            options={['text', 'badge', 'code'].map(kind => [
              kind,
              t(`studio.codex.${kind}`),
            ])}
            onChange={appearance =>
              onChange({
                ...value,
                appearance: appearance as CodexModuleStyle['appearance'],
              })
            }
          />
          {value.appearance === 'badge' ? (
            <SelectField
              label={label('badgeColor')}
              value={value.badgeColor}
              options={badgeColors.map(color => [
                color,
                t(`studio.codex.badge.${color}`),
              ])}
              onChange={badgeColor =>
                onChange({
                  ...value,
                  badgeColor: badgeColor as CodexModuleStyle['badgeColor'],
                })
              }
            />
          ) : (
            <>
              <ToggleField
                label={label('preserveWhitespace')}
                value={value.preserveWhitespace}
                onChange={preserveWhitespace =>
                  onChange({ ...value, preserveWhitespace })
                }
              />
              <NumberField
                label={label('maxLines')}
                value={value.maxLines}
                max={128}
                onChange={maxLines => onChange({ ...value, maxLines })}
              />
            </>
          )}
          <ToggleField
            label={label('spacerBefore')}
            value={value.spacerBefore}
            onChange={spacerBefore => onChange({ ...value, spacerBefore })}
          />
        </div>
      )}
    </details>
  )
}
