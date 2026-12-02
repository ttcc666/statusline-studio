import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import type { Cli } from '@/lib/tauri-bindings'
import type { Draft } from '@/lib/statusline/model'
import {
  barStyles,
  validThresholds,
  type Thresholds,
} from '@/lib/statusline/presentation'
import { SelectField, TextField, ToggleField } from './Fields'
import { CustomStyleFields } from './CustomStyleFields'

function ThresholdFields({
  value,
  onChange,
}: {
  value: Thresholds
  onChange: (value: Thresholds) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const keys = [
    'contextWarn',
    'contextDanger',
    'quotaWarn',
    'quotaDanger',
  ] as const
  const [edited, setEdited] = useState<
    Partial<Record<keyof Thresholds, string>>
  >({})
  const [invalid, setInvalid] = useState(false)
  const commit = () => {
    const next = { ...value }
    for (const key of keys) {
      const input = edited[key]
      if (input !== undefined) next[key] = input.trim() ? Number(input) : NaN
    }
    const valid = validThresholds(next)
    setInvalid(!valid)
    if (valid) onChange(next)
  }
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        {keys.map(key => (
          <Field key={key} className="gap-1">
            <FieldLabel htmlFor={`${id}-${key}`}>
              {t(`studio.${key}`)}
            </FieldLabel>
            <Input
              id={`${id}-${key}`}
              type="number"
              min={0}
              max={100}
              value={edited[key] ?? String(value[key])}
              aria-invalid={invalid}
              aria-describedby={invalid ? `${id}-error` : undefined}
              onChange={event =>
                setEdited({ ...edited, [key]: event.target.value })
              }
              onBlur={commit}
            />
          </Field>
        ))}
      </div>
      {invalid && (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-2 text-xs text-destructive"
        >
          {t('studio.thresholdError')}
        </p>
      )}
    </div>
  )
}

export function PresentationFields({
  cli,
  draft,
  onChange,
}: {
  cli: Cli
  draft: Draft
  onChange: (draft: Draft) => void
}) {
  const { t } = useTranslation()
  const [model, setModel] = useState('')
  const settings = draft.presentation
  const set = (patch: Partial<Draft['presentation']>) =>
    onChange({ ...draft, presentation: { ...settings, ...patch } })
  return (
    <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      <h3 className="text-sm font-semibold">
        {t('studio.sections.presentation')}
      </h3>
      <ToggleField
        label={t('studio.healthColors')}
        value={settings.healthColors}
        onChange={healthColors => set({ healthColors })}
      />
      <SelectField
        label={t('studio.barStyle')}
        value={settings.barStyle}
        options={[...Object.keys(barStyles), 'custom'].map(style => [
          style,
          t(`studio.bars.${style}`),
        ])}
        onChange={barStyle =>
          set({ barStyle: barStyle as Draft['presentation']['barStyle'] })
        }
      />
      {settings.barStyle === 'custom' && (
        <CustomStyleFields
          key={JSON.stringify(draft.customStyles.bar)}
          kind="bar"
          styles={draft.customStyles}
          onChange={customStyles => onChange({ ...draft, customStyles })}
        />
      )}
      {cli !== 'codex' ? (
        <div className="flex flex-col gap-2">
          <ToggleField
            label={t('studio.adaptiveLayout')}
            value={settings.adaptiveLayout}
            onChange={adaptiveLayout => set({ adaptiveLayout })}
          />
          <p className="text-xs text-muted-foreground">
            {t('studio.priorityHelp')}
          </p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t('studio.nativeWrap')}
        </p>
      )}
      <ThresholdFields
        value={settings}
        onChange={thresholds => set(thresholds)}
      />
      {settings.modelThresholds.map(entry => (
        <div key={entry.model} className="space-y-3 rounded-md border p-3">
          <div className="flex items-center justify-between gap-2">
            <code className="break-all text-xs">{entry.model}</code>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                set({
                  modelThresholds: settings.modelThresholds.filter(
                    item => item.model !== entry.model
                  ),
                })
              }
            >
              {t('studio.remove')}
            </Button>
          </div>
          <ThresholdFields
            value={entry.thresholds}
            onChange={thresholds =>
              set({
                modelThresholds: settings.modelThresholds.map(item =>
                  item.model === entry.model ? { ...item, thresholds } : item
                ),
              })
            }
          />
        </div>
      ))}
      <TextField
        label={t('studio.modelOverride')}
        value={model}
        onChange={setModel}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={
          !model.trim() ||
          /\p{Cc}/u.test(model) ||
          settings.modelThresholds.some(entry => entry.model === model.trim())
        }
        onClick={() => {
          set({
            modelThresholds: [
              ...settings.modelThresholds,
              {
                model: model.trim(),
                thresholds: {
                  contextWarn: settings.contextWarn,
                  contextDanger: settings.contextDanger,
                  quotaWarn: settings.quotaWarn,
                  quotaDanger: settings.quotaDanger,
                },
              },
            ],
          })
          setModel('')
        }}
      >
        {t('studio.addOverride')}
      </Button>
      {cli === 'agy' && (
        <SelectField
          label={t('studio.quotaPool')}
          value={draft.quotaPool}
          options={['auto', 'all', 'gemini', '3p', 'gemini-argon-wtu'].map(
            pool => [pool, pool]
          )}
          onChange={quotaPool =>
            onChange({ ...draft, quotaPool: quotaPool as Draft['quotaPool'] })
          }
        />
      )}
    </div>
  )
}
