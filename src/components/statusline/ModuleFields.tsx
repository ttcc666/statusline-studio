import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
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
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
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
import { CodexModuleFields } from './CodexModuleFields'
import {
  codexIcons,
  defaultCodexModuleStyle,
  type CodexModuleStyle,
} from '@/lib/statusline/codex-layout'

const categoryKeys: Record<string, string> = {
  模型与上下文: 'studio.cat.modelContext',
  费用与配额: 'studio.cat.costQuota',
  运行与任务: 'studio.cat.runtimeTasks',
  性能与环境: 'studio.cat.perfEnv',
  代码与耗时: 'studio.cat.codeDuration',
  工作区与模式: 'studio.cat.workspaceMode',
  状态与模型: 'studio.cat.stateModel',
  配额与Token: 'studio.cat.quotaTokens',
  费用与任务: 'studio.cat.costTasks',
  开发与Git: 'studio.cat.devGit',
  AI与模型: 'studio.iconCat.ai',
  状态与运行: 'studio.iconCat.status',
  性能与计时: 'studio.iconCat.performance',
  数据与缓存: 'studio.iconCat.data',
  开发与环境: 'studio.iconCat.dev',
}

const iconCategories = [...new Set(nerdIcons.map(icon => icon.cat))]
const fontIconChoices = nerdIcons.map(icon => ({
  ...icon,
  iconName: '' as CodexModuleStyle['iconName'],
}))
const codexIconChoices = [
  ...Object.keys(codexIcons).map(name => ({
    name,
    hex: '',
    kw: name,
    cat: '__codex__',
    iconName: name as keyof typeof codexIcons,
  })),
  ...fontIconChoices,
]

function ChooseIcon({
  item,
  mcp,
  onChange,
}: {
  item: StatusModule
  mcp: boolean
  onChange: (value: Partial<StatusModule>) => void
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [iconCat, setIconCat] = useState('')
  const [custom, setCustom] = useState('')
  const selectedName = mcp ? (item.codex?.iconName ?? '') : ''
  const selectedGlyph = selectedName
    ? codexIcons[selectedName]
    : iconGlyph(item.hex)
  const categories = mcp ? ['__codex__', ...iconCategories] : iconCategories
  const translateCat = (cat: string) => {
    if (cat === '__codex__') return t('studio.codex.iconCategory')
    if (i18n.language.startsWith('zh')) return cat
    const key = categoryKeys[cat]
    return key ? t(key) : cat
  }
  const select = (hex: string, iconName: CodexModuleStyle['iconName'] = '') => {
    onChange({
      hex: iconName ? item.hex : hex,
      showIcon: true,
      ...(mcp && {
        codex: { ...(item.codex ?? defaultCodexModuleStyle), iconName },
      }),
    })
    setOpen(false)
  }
  const matches = open
    ? (mcp ? codexIconChoices : fontIconChoices).filter(
        icon =>
          (!iconCat || icon.cat === iconCat) &&
          [icon.name, icon.kw, icon.cat, icon.hex].some(value =>
            value.toLowerCase().includes(search.trim().toLowerCase())
          )
      )
    : []
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        setOpen(next)
        if (next) {
          setSearch('')
          setIconCat('')
          setCustom('')
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="icon-sm"
          className="statusline-glyph"
          title={`${item.name} · ${t('studio.icons')}`}
          aria-label={`${item.name} · ${t('studio.icons')}`}
        >
          {selectedGlyph}
        </Button>
      </DialogTrigger>
      {open && (
        <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogHeader className="shrink-0 border-b px-6 py-5">
            <DialogTitle className="flex items-center gap-2">
              <span>{t('studio.icons')}</span>
              <Badge variant="secondary" className="font-mono">
                <span className="statusline-glyph me-1">{selectedGlyph}</span>
                {selectedName || item.hex}
              </Badge>
            </DialogTitle>
            <DialogDescription>{item.name}</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
            <TextField
              label={t('studio.searchIcons')}
              value={search}
              onChange={setSearch}
            />
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={iconCat === '' ? 'secondary' : 'ghost'}
                onClick={() => setIconCat('')}
              >
                {t('studio.all')}
              </Button>
              {categories.map(cat => (
                <Button
                  key={cat}
                  type="button"
                  size="sm"
                  variant={iconCat === cat ? 'secondary' : 'ghost'}
                  onClick={() => setIconCat(cat)}
                >
                  {translateCat(cat)}
                </Button>
              ))}
            </div>
            <div className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-2 overflow-y-auto rounded-md border bg-muted/20 p-2">
              {matches.map(icon => {
                const active = icon.iconName
                  ? icon.iconName === selectedName
                  : !selectedName &&
                    icon.hex.toUpperCase() === item.hex.toUpperCase()
                return (
                  <Button
                    key={icon.iconName || icon.hex}
                    variant={active ? 'secondary' : 'outline'}
                    size="icon-sm"
                    className={cn(
                      'statusline-glyph',
                      active && 'border-primary bg-accent ring-1 ring-primary'
                    )}
                    title={
                      icon.iconName ? icon.name : `${icon.name} (${icon.hex})`
                    }
                    aria-label={icon.name}
                    aria-pressed={active}
                    onClick={() => select(icon.hex, icon.iconName)}
                  >
                    {icon.iconName
                      ? codexIcons[icon.iconName]
                      : iconGlyph(icon.hex)}
                  </Button>
                )
              })}
            </div>
            {matches.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {t('studio.noIcons')}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-end gap-2 border-t bg-card px-6 py-4">
            <div className="min-w-36 flex-1">
              <TextField
                label={t('studio.iconCode')}
                value={custom}
                maxLength={6}
                onChange={setCustom}
              />
            </div>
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
      )}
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
  const [visibility, setVisibility] = useState<'all' | 'active' | 'hidden'>(
    'all'
  )
  const [showAdvanced, setShowAdvanced] = useState(false)
  const selected = new Set(draft.native)
  const translateCat = (cat: string) => {
    if (i18n.language.startsWith('zh')) return cat
    const key = categoryKeys[cat]
    return key ? t(key) : cat
  }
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
    (visibility === 'all' ||
      (visibility === 'active' ? item.row > 0 : item.row === 0)) &&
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
  const activeCount = draft.modules.filter(item => item.row > 0).length
  const shownCount = draft.modules.filter(visibleModule).length
  const hasFilters =
    Boolean(search.trim()) || !!category || visibility !== 'all'
  return (
    <>
      <Field className="shrink-0 gap-1">
        <FieldLabel htmlFor={addField}>{t('studio.filterModules')}</FieldLabel>
        <div className="flex gap-2">
          <InputGroup className="min-w-0 flex-1">
            <InputGroupInput
              id={addField}
              value={search}
              placeholder={t('studio.searchModulesHint')}
              onChange={event => setSearch(event.target.value)}
            />
            {search && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  aria-label={t('common.clearSearch')}
                  onClick={() => setSearch('')}
                >
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <Select
            value={category || '__all__'}
            onValueChange={value =>
              setCategory(value === '__all__' ? '' : value)
            }
          >
            <SelectTrigger
              className="w-32 shrink-0"
              aria-label={t('studio.category')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="__all__">{t('studio.all')}</SelectItem>
                {categorized.map(value => (
                  <SelectItem key={value} value={value}>
                    {translateCat(value)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </Field>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={visibility}
          aria-label={t('studio.visibilityFilter')}
          onValueChange={value => {
            if (value) setVisibility(value as 'all' | 'active' | 'hidden')
          }}
        >
          <ToggleGroupItem value="all" className="px-2.5 text-xs">
            {t('studio.all')}
          </ToggleGroupItem>
          <ToggleGroupItem value="active" className="px-2.5 text-xs">
            {t('studio.activeModules', { count: activeCount })}
          </ToggleGroupItem>
          <ToggleGroupItem value="hidden" className="px-2.5 text-xs">
            {t('studio.hidden')}
          </ToggleGroupItem>
        </ToggleGroup>
        <div className="flex items-center gap-3">
          <span className="text-xs tabular-nums text-muted-foreground">
            {t('control.resultCount', {
              shown: shownCount,
              total: draft.modules.length,
            })}
          </span>
          <ToggleField
            label={t('studio.showOfficialFields')}
            value={showAdvanced}
            onChange={setShowAdvanced}
          />
        </div>
      </div>
      {!mcp && draft.presentation.adaptiveLayout && (
        <div
          id={`${addField}-priority-help`}
          className="shrink-0 text-xs text-muted-foreground"
        >
          <p className="font-medium text-foreground">{t('studio.priority')}</p>
          <p>{t('studio.priorityHelp')}</p>
        </div>
      )}
      {shownCount === 0 && (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <p className="text-sm text-muted-foreground">
            {t('studio.noModules')}
          </p>
          {hasFilters && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSearch('')
                setCategory('')
                setVisibility('all')
              }}
            >
              {t('control.clearFilters')}
            </Button>
          )}
        </div>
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
              {t(
                mcp && draft.codexLayout.kind !== 'rows'
                  ? 'studio.columns.visible'
                  : 'studio.columns.position'
              )}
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
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {fieldName(item)}
                </span>
                <TextStyleFields
                  cli={cli}
                  item={item}
                  onChange={value => changeModule(item.id, value)}
                />
              </div>
              {mcp && (
                <CodexModuleFields
                  value={item.codex}
                  name={fieldName(item)}
                  onChange={codex => changeModule(item.id, { codex })}
                />
              )}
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
            {mcp && draft.codexLayout.kind !== 'rows' ? (
              <Checkbox
                checked={item.row > 0}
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
              mcp={mcp}
              onChange={value => changeModule(item.id, value)}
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
