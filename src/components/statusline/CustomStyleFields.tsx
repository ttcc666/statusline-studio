import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import {
  validBorderGlyphs,
  validCustomBar,
  validPresetName,
  validCell,
  validStyleText,
  type BorderGlyphs,
  type CustomStyles,
} from '@/lib/statusline/custom-styles'
import { ToggleField } from './Fields'

const corners = [
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
  'horizontal',
  'vertical',
] as const

export function CustomStyleFields({
  kind,
  styles,
  onChange,
}: {
  kind: 'border' | 'bar'
  styles: CustomStyles
  onChange: (styles: CustomStyles) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const form = useRef<HTMLFormElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const [border, setBorder] = useState(styles.border)
  const [bar, setBar] = useState(styles.bar)
  const [length, setLength] = useState(String(styles.bar.length))
  const [attempted, setAttempted] = useState(false)
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState(false)
  const presets =
    kind === 'border'
      ? styles.borderPresets.map(preset => ({
          ...preset,
          kind: 'border' as const,
        }))
      : styles.barPresets.map(preset => ({ ...preset, kind: 'bar' as const }))
  const fields =
    kind === 'border'
      ? ([0, 1, 2, 3, 4, 5] as const).map(index => ({
          key: corners[index],
          value: border[index],
          maxLength: 2,
          valid: validCell(border[index]) && border[index].trim().length > 0,
          error: 'glyphError',
          change: (value: string) =>
            setBorder(
              border.map((char, at) =>
                at === index ? value : char
              ) as BorderGlyphs
            ),
        }))
      : (['full', 'empty', 'prefix', 'suffix', 'length'] as const).map(key => {
          const cell = key === 'full' || key === 'empty'
          const value = key === 'length' ? length : bar[key]
          return {
            key,
            value,
            maxLength: cell ? 2 : 16,
            valid:
              key === 'length'
                ? length.trim() !== '' &&
                  Number.isSafeInteger(Number(length)) &&
                  Number(length) >= 1 &&
                  Number(length) <= 64
                : cell
                  ? validCell(value) &&
                    (key === 'empty' || value.trim().length > 0)
                  : validStyleText(value, 8),
            error:
              key === 'length'
                ? 'lengthError'
                : cell
                  ? 'glyphError'
                  : 'decorationError',
            change: (value: string) =>
              key === 'length'
                ? setLength(value)
                : setBar({ ...bar, [key]: value }),
          }
        })

  const apply = (save: boolean) => {
    const nextBar = { ...bar, length: length.trim() ? Number(length) : NaN }
    const valid =
      kind === 'border' ? validBorderGlyphs(border) : validCustomBar(nextBar)
    setAttempted(true)
    if (!valid) {
      form.current
        ?.querySelector<HTMLInputElement>('[data-invalid="true"]')
        ?.focus()
      return
    }
    const trimmed = name.trim()
    if (
      save &&
      (!validPresetName(trimmed) ||
        presets.some(preset => preset.name === trimmed) ||
        presets.length >= 32)
    ) {
      setNameError(true)
      nameInput.current?.focus()
      return
    }
    onChange(
      kind === 'border'
        ? {
            ...styles,
            border,
            borderPresets: save
              ? [...styles.borderPresets, { name: trimmed, value: [...border] }]
              : styles.borderPresets,
          }
        : {
            ...styles,
            bar: nextBar,
            barPresets: save
              ? [...styles.barPresets, { name: trimmed, value: { ...nextBar } }]
              : styles.barPresets,
          }
    )
    setAttempted(false)
    if (save) {
      setName('')
      setNameError(false)
    }
  }

  return (
    <div className="space-y-3 rounded-md border p-3">
      <form
        ref={form}
        noValidate
        aria-label={t(`studio.custom.${kind}Editor`)}
        onSubmit={event => {
          event.preventDefault()
          apply(false)
        }}
      >
        <p id={`${id}-hint`} className="mb-3 text-xs text-muted-foreground">
          {t(`studio.custom.${kind}Hint`)}
        </p>
        <div className="grid grid-cols-2 gap-3">
          {fields.map(field => {
            const invalid = attempted && !field.valid
            return (
              <Field key={field.key} className="gap-1">
                <FieldLabel htmlFor={`${id}-${field.key}`}>
                  {t(`studio.custom.${field.key}`)}
                </FieldLabel>
                <Input
                  id={`${id}-${field.key}`}
                  name={field.key}
                  value={field.value}
                  type={field.key === 'length' ? 'number' : 'text'}
                  min={field.key === 'length' ? 1 : undefined}
                  max={field.key === 'length' ? 64 : undefined}
                  step={1}
                  required={!['prefix', 'suffix'].includes(field.key)}
                  maxLength={field.maxLength}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  data-invalid={!field.valid}
                  aria-invalid={invalid}
                  aria-describedby={`${id}-hint${invalid ? ` ${id}-${field.key}-error` : ''}`}
                  onChange={event => field.change(event.target.value)}
                />
                {invalid && (
                  <p
                    id={`${id}-${field.key}-error`}
                    className="text-xs text-destructive"
                  >
                    {t(`studio.custom.${field.error}`)}
                  </p>
                )}
              </Field>
            )
          })}
        </div>
        {kind === 'bar' && (
          <div className="mt-3">
            <ToggleField
              label={t('studio.custom.showPercentage')}
              value={bar.showPercentage}
              onChange={showPercentage => setBar({ ...bar, showPercentage })}
            />
          </div>
        )}
        <Button type="submit" variant="outline" size="sm" className="mt-3">
          {t('studio.custom.apply')}
        </Button>
      </form>
      <Field className="gap-1">
        <FieldLabel htmlFor={`${id}-name`}>
          {t('studio.custom.presetName')}
        </FieldLabel>
        <Input
          ref={nameInput}
          id={`${id}-name`}
          value={name}
          maxLength={40}
          aria-invalid={nameError}
          aria-describedby={nameError ? `${id}-name-error` : undefined}
          onChange={event => {
            setName(event.target.value)
            setNameError(false)
          }}
        />
        {nameError && (
          <p id={`${id}-name-error`} className="text-xs text-destructive">
            {t('studio.custom.nameError')}
          </p>
        )}
      </Field>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => apply(true)}
      >
        {t('studio.custom.savePreset')}
      </Button>
      <p className="text-xs text-muted-foreground">
        {t('studio.custom.presetsHint')}
      </p>
      {presets.map(preset => (
        <div key={preset.name} className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 break-all text-sm">
            {preset.name}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t('studio.custom.loadNamed', { name: preset.name })}
            onClick={() => {
              if (preset.kind === 'border') {
                const value = preset.value
                setBorder([...value])
                onChange({ ...styles, border: [...value] })
              } else {
                const value = preset.value
                setBar({ ...value })
                setLength(String(value.length))
                onChange({ ...styles, bar: { ...value } })
              }
              setAttempted(false)
            }}
          >
            {t('studio.custom.load')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t('studio.custom.deleteNamed', { name: preset.name })}
            onClick={() =>
              onChange(
                kind === 'border'
                  ? {
                      ...styles,
                      borderPresets: styles.borderPresets.filter(
                        item => item.name !== preset.name
                      ),
                    }
                  : {
                      ...styles,
                      barPresets: styles.barPresets.filter(
                        item => item.name !== preset.name
                      ),
                    }
              )
            }
          >
            {t('studio.remove')}
          </Button>
        </div>
      ))}
    </div>
  )
}
