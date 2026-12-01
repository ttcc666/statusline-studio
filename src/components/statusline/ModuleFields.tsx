import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { nerdIcons } from '@/lib/statusline/catalog'
import {
  nativeFields,
  validIcon,
  type Draft,
  type StatusModule,
} from '@/lib/statusline/model'
import { iconGlyph } from '@/lib/statusline/preview'
import { modulePriority } from '@/lib/statusline/presentation'
import {
  ColorField,
  ReorderList,
  SelectField,
  TextField,
  ToggleField,
} from './Fields'
import { cn } from '@/lib/utils'
import type { Cli } from '@/lib/tauri-bindings'
import { TextStyleFields } from './TextStyleFields'

function ChooseIcon({
  item,
  onChange,
}: {
  item: StatusModule
  onChange: (hex: string) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [custom, setCustom] = useState('')
  const select = (hex: string) => {
    onChange(hex)
    setOpen(false)
  }
  const matches = nerdIcons.filter(icon =>
    [icon.name, icon.kw, icon.cat, icon.hex].some(value =>
      value.toLowerCase().includes(search.trim().toLowerCase())
    )
  )
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="icon-sm"
          className="statusline-glyph"
          title={`${item.name} · ${t('studio.icons')}`}
          aria-label={`${item.name} · ${t('studio.icons')}`}
        >
          {iconGlyph(item.hex)}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('studio.icons')}</DialogTitle>
          <DialogDescription>{item.name}</DialogDescription>
        </DialogHeader>
        <TextField
          label={t('studio.searchIcons')}
          value={search}
          onChange={setSearch}
        />
        <div className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] gap-2 overflow-y-auto p-1">
          {matches.map(icon => (
            <Button
              key={icon.hex}
              variant="outline"
              size="icon-sm"
              className="statusline-glyph"
              title={icon.name}
              aria-label={icon.name}
              onClick={() => select(icon.hex)}
            >
              {iconGlyph(icon.hex)}
            </Button>
          ))}
        </div>
        {matches.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('studio.noIcons')}</p>
        )}
        <div className="flex items-end gap-2">
          <TextField
            label={t('studio.iconCode')}
            value={custom}
            maxLength={6}
            onChange={setCustom}
          />
          <Button
            disabled={!validIcon(custom)}
            onClick={() => select(custom.toUpperCase())}
          >
            {t('studio.select')}
          </Button>
          <Button variant="outline" onClick={() => select('DYNAMIC_RING')}>
            {t('studio.dynamicRing')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function ModuleFields({
  cli,
  draft,
  native,
  mcp,
  onChange,
}: {
  cli: Cli
  draft: Draft
  native: boolean
  mcp: boolean
  onChange: (draft: Draft) => void
}) {
  const { t, i18n } = useTranslation()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const selected = new Set(draft.native)
  const fieldName = (item: StatusModule) =>
    i18n.language.startsWith('zh')
      ? item.name
      : item.id.startsWith('data:')
        ? `JSON · ${item.field}`
        : (item.field ?? item.id)
  const matches = (value: string) =>
    value.toLowerCase().includes(search.trim().toLowerCase())
  const visibleModule = (item: StatusModule) =>
    (!category || item.cat === category) &&
    [item.name, item.id, item.field ?? ''].some(matches) &&
    (!item.id.startsWith('data:') ||
      item.row > 0 ||
      showAdvanced ||
      Boolean(search.trim()) ||
      category.startsWith('JSON'))
  const changeModule = (id: string, value: Partial<StatusModule>) =>
    onChange({
      ...draft,
      modules: draft.modules.map(item =>
        item.id === id ? { ...item, ...value } : item
      ),
    })
  const addField = useId()

  if (native)
    return (
      <>
        <Field className="shrink-0 gap-1">
          <FieldLabel htmlFor={addField}>{t('studio.addField')}</FieldLabel>
          <Select
            value=""
            onValueChange={value =>
              onChange({ ...draft, native: [...draft.native, value] })
            }
            disabled={draft.native.length === nativeFields.length}
          >
            <SelectTrigger id={addField} className="w-full">
              <SelectValue placeholder={t('studio.chooseField')} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {nativeFields
                  .filter(id => !selected.has(id))
                  .map(id => (
                    <SelectItem key={id} value={id}>
                      {id}
                    </SelectItem>
                  ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <ReorderList
          items={draft.native}
          identify={id => id}
          name={id => id}
          onChange={value => onChange({ ...draft, native: value })}
        >
          {id => (
            <>
              <code className="min-w-0 flex-1 truncate text-xs">{id}</code>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  onChange({
                    ...draft,
                    native: draft.native.filter(field => field !== id),
                  })
                }
              >
                {t('studio.remove')}
              </Button>
            </>
          )}
        </ReorderList>
        {draft.native.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {t('studio.emptyNative')}
          </p>
        )}
      </>
    )

  const categorized = [...new Set(draft.modules.map(item => item.cat))]
  return (
    <>
      <Field className="shrink-0 gap-1">
        <FieldLabel htmlFor={addField}>{t('studio.filterModules')}</FieldLabel>
        <div className="flex gap-2">
          <Input
            id={addField}
            value={search}
            placeholder={t('studio.searchModulesHint')}
            onChange={event => setSearch(event.target.value)}
          />
          {i18n.language.startsWith('zh') && (
            <Select
              value={category || '__all__'}
              onValueChange={value =>
                setCategory(value === '__all__' ? '' : value)
              }
            >
              <SelectTrigger
                className="w-28 shrink-0"
                aria-label={t('studio.category')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="__all__">{t('studio.all')}</SelectItem>
                  {categorized.map(value => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
        </div>
      </Field>
      <ToggleField
        label={t('studio.showOfficialFields')}
        value={showAdvanced}
        onChange={setShowAdvanced}
      />
      {!mcp && draft.presentation.adaptiveLayout && (
        <div
          id={`${addField}-priority-help`}
          className="shrink-0 text-xs text-muted-foreground"
        >
          <p className="font-medium text-foreground">{t('studio.priority')}</p>
          <p>{t('studio.priorityHelp')}</p>
        </div>
      )}
      {!draft.modules.some(visibleModule) && (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t('studio.noModules')}
        </p>
      )}
      <ReorderList
        className="studio-module-columns"
        header={
          <>
            <span />
            <span className="studio-module-heading text-start">
              {t('studio.columns.module')}
            </span>
            <span>
              {t(mcp ? 'studio.columns.visible' : 'studio.columns.position')}
            </span>
            <span>{t('studio.columns.showIcon')}</span>
            <span>{t('studio.columns.chooseIcon')}</span>
            <span>{t('studio.columns.color')}</span>
            <span>{t('studio.columns.reorder')}</span>
          </>
        }
        items={draft.modules}
        identify={item => item.id}
        name={fieldName}
        visible={visibleModule}
        onChange={modules => onChange({ ...draft, modules })}
      >
        {item => (
          <>
            <div
              className={cn(
                'studio-module-name min-w-0 flex-1',
                item.row === 0 && 'text-muted-foreground'
              )}
              title={
                i18n.language.startsWith('zh')
                  ? item.desc
                  : (item.field ?? item.id)
              }
            >
              <div className="truncate text-sm font-medium">
                {fieldName(item)}
              </div>
              <TextStyleFields
                cli={cli}
                item={item}
                onChange={value => changeModule(item.id, value)}
              />
              {!mcp && draft.presentation.adaptiveLayout && (
                <Select
                  value={String(modulePriority(item))}
                  onValueChange={value =>
                    changeModule(item.id, {
                      priority: Number(value),
                    })
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="mt-1 w-full min-w-0"
                    aria-label={`${fieldName(item)} · ${t('studio.priority')}`}
                    aria-describedby={`${addField}-priority-help`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {[0, 1, 2].map(priority => (
                        <SelectItem key={priority} value={String(priority)}>
                          {t(`studio.priority.${priority}`)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              )}
            </div>
            {mcp ? (
              <Checkbox
                checked={item.row === 1}
                aria-label={fieldName(item)}
                onCheckedChange={checked =>
                  changeModule(item.id, { row: checked === true ? 1 : 0 })
                }
              />
            ) : (
              <Select
                value={String(item.row)}
                onValueChange={value =>
                  changeModule(item.id, { row: Number(value) })
                }
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={t('studio.moduleRow', { item: fieldName(item) })}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="0">{t('studio.hidden')}</SelectItem>
                    {Array.from({ length: draft.rowCount }, (_, index) => (
                      <SelectItem key={index + 1} value={String(index + 1)}>
                        {t('studio.rowNumber', { row: index + 1 })}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}
            <Checkbox
              checked={item.showIcon}
              title={t('studio.showIcon', { item: fieldName(item) })}
              aria-label={t('studio.showIcon', { item: fieldName(item) })}
              onCheckedChange={checked =>
                changeModule(item.id, { showIcon: checked === true })
              }
            />
            <ChooseIcon
              item={item}
              onChange={hex => changeModule(item.id, { hex, showIcon: true })}
            />
            <ColorField
              codex={mcp}
              value={item.color}
              label={t('studio.moduleColor', { item: fieldName(item) })}
              onChange={color => changeModule(item.id, { color })}
            />
          </>
        )}
      </ReorderList>
    </>
  )
}

export function TitleFields({
  draft,
  onChange,
}: {
  draft: Draft
  onChange: (draft: Draft) => void
}) {
  const { i18n, t } = useTranslation()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const id = useId()
  const matches = (item: Draft['titleItems'][number]) =>
    (!category || (item.category ?? 'preset') === category) &&
    [item.name, item.id, item.desc].some(value =>
      value.toLowerCase().includes(query.trim().toLowerCase())
    )
  const categories = [
    ...new Set(draft.titleItems.map(item => item.category ?? 'preset')),
  ]
  return (
    <>
      <search className="space-y-2">
        <Field>
          <FieldLabel htmlFor={id}>{t('studio.searchTitles')}</FieldLabel>
          <Input
            id={id}
            type="search"
            value={query}
            maxLength={128}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={event => setQuery(event.target.value)}
          />
        </Field>
        <SelectField
          label={t('studio.category')}
          value={category}
          options={[
            ['', t('studio.all')],
            ...categories.map(
              value =>
                [
                  value,
                  value === 'preset' ? t('studio.titlePresetCategory') : value,
                ] as const
            ),
          ]}
          onChange={setCategory}
        />
      </search>
      {!draft.titleItems.some(matches) && (
        <p className="text-sm text-muted-foreground">{t('studio.noModules')}</p>
      )}
      <ReorderList
        items={draft.titleItems}
        visible={matches}
        identify={item => item.id}
        name={item => (i18n.language.startsWith('zh') ? item.name : item.id)}
        onChange={titleItems => onChange({ ...draft, titleItems })}
      >
        {item => (
          <ToggleField
            label={i18n.language.startsWith('zh') ? item.name : item.id}
            value={item.enabled}
            onChange={enabled =>
              onChange({
                ...draft,
                titleItems: draft.titleItems.map(field =>
                  field.id === item.id ? { ...field, enabled } : field
                ),
              })
            }
          />
        )}
      </ReorderList>
    </>
  )
}
