import { useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { moveItem } from '@/lib/statusline/model'
import { cn } from '@/lib/utils'
import {
  codexColors,
  displayColor,
  validColor,
} from '@/lib/statusline/capabilities'

export function ToggleField({
  label,
  value,
  onChange,
}: {
  label: string
  value: boolean
  onChange: (value: boolean) => void
}) {
  const id = useId()
  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Switch id={id} checked={value} onCheckedChange={onChange} />
    </Field>
  )
}

export function TextField({
  label,
  value,
  onChange,
  maxLength = 120,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  maxLength?: number
}) {
  const id = useId()
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        value={value}
        maxLength={maxLength}
        onChange={event => onChange(event.target.value)}
      />
    </Field>
  )
}

export function NumberField({
  label,
  value,
  onChange,
  max,
  min = 0,
  step = 1,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  max: number
  min?: number
  step?: number
}) {
  const id = useId()
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={event => {
          const number = Number(event.target.value)
          if (Number.isFinite(number))
            onChange(
              Math.max(
                min,
                Math.min(max, step === 1 ? Math.trunc(number) : number)
              )
            )
        }}
      />
    </Field>
  )
}

export function SelectField({
  label,
  value,
  options,
  onChange,
  description,
}: {
  label: string
  value: string
  options: readonly (readonly [string, string])[]
  onChange: (value: string) => void
  description?: string
}) {
  const id = useId()
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        value={value || '__empty__'}
        onValueChange={next => onChange(next === '__empty__' ? '' : next)}
      >
        <SelectTrigger
          id={id}
          className="w-full"
          aria-describedby={description ? `${id}-description` : undefined}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {options.map(([key, text]) => (
              <SelectItem key={key} value={key || '__empty__'}>
                {text}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {description && (
        <FieldDescription id={`${id}-description`}>
          {description}
        </FieldDescription>
      )}
    </Field>
  )
}

const palette = [
  '#5B8DEF',
  '#8B5CF6',
  '#22B8CF',
  '#10B981',
  '#EAB308',
  '#F97316',
  '#EF4444',
  '#EC4899',
  '#94A3B8',
  '#FFFFFF',
  '#334155',
  '#000000',
]

export function ColorField({
  label,
  value,
  onChange,
  codex = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  codex?: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState(value)
  const valid = validColor(input, codex)
  return (
    <Popover
      open={open}
      onOpenChange={next => {
        setOpen(next)
        if (next) setInput(value)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={label}
          title={`${label} · ${value}`}
        >
          <span
            className="size-4 rounded-sm border border-black/15"
            style={{ backgroundColor: displayColor(value) }}
          />
        </Button>
      </PopoverTrigger>
      {open && (
        <PopoverContent align="end" className="w-64" aria-label={label}>
          <form
            className="flex flex-col gap-4"
            onSubmit={event => {
              event.preventDefault()
              if (valid) {
                onChange(input.startsWith('#') ? input.toUpperCase() : input)
                setOpen(false)
              }
            }}
          >
            <p className="text-sm font-medium">{label}</p>
            <SelectField
              label={t('studio.colorSource')}
              value={value.startsWith('#') ? 'rgb' : value}
              options={[
                ['', t('studio.terminalDefault')],
                ['rgb', t('studio.rgbColor')],
                ...(codex
                  ? codexColors.map(color => [color, color] as const)
                  : []),
              ]}
              onChange={color => {
                const next = color === 'rgb' ? '#FFFFFF' : color
                setInput(next)
                onChange(next)
              }}
            />
            <div className="grid grid-cols-6 gap-2">
              {palette.map(color => (
                <Button
                  key={color}
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label={color}
                  aria-pressed={color.toLowerCase() === value.toLowerCase()}
                  onClick={() => {
                    onChange(color)
                    setInput(color)
                  }}
                >
                  <span
                    className="size-5 rounded-sm border border-black/15"
                    style={{ backgroundColor: color }}
                  />
                </Button>
              ))}
            </div>
            <Field className="gap-2" data-invalid={!valid}>
              <FieldLabel htmlFor={id}>{t('studio.hexColor')}</FieldLabel>
              <Input
                id={id}
                value={input}
                onChange={event => setInput(event.target.value)}
                maxLength={7}
                spellCheck={false}
                aria-invalid={!valid}
                aria-describedby={`${id}-hint`}
                className="font-mono"
              />
              <FieldDescription id={`${id}-hint`}>
                {t(valid ? 'studio.colorHint' : 'studio.invalidColor')}
              </FieldDescription>
            </Field>
            <Button type="submit" size="sm" disabled={!valid}>
              {t('studio.useColor')}
            </Button>
          </form>
        </PopoverContent>
      )}
    </Popover>
  )
}

export function ReorderList<T>({
  items,
  visible,
  identify,
  name,
  onChange,
  className,
  header,
  children,
}: {
  items: T[]
  visible?: (item: T) => boolean
  identify: (item: T) => string
  name: (item: T) => string
  onChange: (items: T[]) => void
  className?: string
  header?: ReactNode
  children: (item: T) => ReactNode
}) {
  const { t } = useTranslation()
  const dragging = useRef<number | null>(null)
  const displayed = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !visible || visible(item))
  return (
    <ul
      className={cn(
        'studio-module-list flex min-h-0 flex-col overflow-auto rounded-lg border bg-card',
        className
      )}
    >
      {header && (
        <li
          aria-hidden="true"
          className="studio-module-header sticky top-0 z-10 shrink-0 border-b bg-muted px-2 py-2 text-center text-xs leading-4 font-medium text-muted-foreground"
        >
          {header}
        </li>
      )}
      {displayed.map(({ item, index }, position) => {
        const previous = displayed[position - 1]
        const next = displayed[position + 1]
        return (
          <li
            key={identify(item)}
            className="studio-module-row flex shrink-0 items-center gap-1 border-b px-2 py-2 last:border-b-0 hover:bg-accent/35 focus-within:bg-accent/35"
            onDragOver={event => {
              if (dragging.current !== null) event.preventDefault()
            }}
            onDrop={event => {
              event.preventDefault()
              if (dragging.current !== null && dragging.current !== index)
                onChange(moveItem(items, dragging.current, index))
              dragging.current = null
            }}
          >
            <span
              draggable
              aria-hidden="true"
              className="shrink-0 cursor-grab p-1 text-muted-foreground"
              onDragStart={event => {
                dragging.current = index
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', identify(item))
              }}
              onDragEnd={() => {
                dragging.current = null
              }}
            >
              <GripVertical className="size-3.5" />
            </span>
            <div className="studio-module-content flex min-w-0 flex-1 items-center gap-2">
              {children(item)}
            </div>
            <div className="flex shrink-0 items-center">
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={!previous}
                aria-label={t('studio.moveUp', { item: name(item) })}
                title={t('studio.moveUp', { item: name(item) })}
                onClick={() => {
                  if (previous) onChange(moveItem(items, index, previous.index))
                }}
              >
                <ArrowUp />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={!next}
                aria-label={t('studio.moveDown', { item: name(item) })}
                title={t('studio.moveDown', { item: name(item) })}
                onClick={() => {
                  if (next) onChange(moveItem(items, index, next.index))
                }}
              >
                <ArrowDown />
              </Button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
