import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import type { Cli } from '@/lib/tauri-bindings'
import type { Draft } from '@/lib/statusline/model'
import type { CodexLayout } from '@/lib/statusline/codex-layout'
import { borderCharacters, type Border } from '@/lib/statusline/capabilities'
import { CustomStyleFields } from './CustomStyleFields'
import {
  ColorField,
  NumberField,
  ReorderList,
  SelectField,
  ToggleField,
} from './Fields'

export function LayoutFields({
  cli,
  draft,
  onChange,
}: {
  cli: Cli
  draft: Draft
  onChange: (draft: Draft) => void
}) {
  const { t } = useTranslation()
  const setBorder = (value: Partial<Border>) =>
    onChange({ ...draft, border: { ...draft.border, ...value } })
  if (cli === 'codex')
    return (
      <>
        <SelectField
          label={t('studio.codex.layout')}
          value={draft.codexLayout.kind}
          options={['row', 'rows', 'col', 'box-row', 'box-col', 'list'].map(
            kind => [kind, t(`studio.codex.layout.${kind}`)]
          )}
          onChange={kind =>
            onChange({
              ...draft,
              modules:
                kind === 'row'
                  ? draft.modules.map(module => ({
                      ...module,
                      row: module.row > 0 ? 1 : 0,
                    }))
                  : draft.modules,
              codexLayout: {
                ...draft.codexLayout,
                kind: kind as CodexLayout['kind'],
              },
            })
          }
        />
        {['row', 'rows', 'box-row'].includes(draft.codexLayout.kind) && (
          <SelectField
            label={t('studio.codex.justify')}
            value={draft.codexLayout.justify}
            options={['default', 'start', 'center', 'end', 'between'].map(
              value => [value, t(`studio.codex.justify.${value}`)]
            )}
            onChange={justify =>
              onChange({
                ...draft,
                codexLayout: {
                  ...draft.codexLayout,
                  justify: justify as CodexLayout['justify'],
                },
              })
            }
          />
        )}
        {['rows', 'col', 'box-col'].includes(draft.codexLayout.kind) && (
          <NumberField
            label={t('studio.codex.columnGap')}
            value={draft.codexLayout.columnGap}
            max={30}
            onChange={columnGap =>
              onChange({
                ...draft,
                codexLayout: { ...draft.codexLayout, columnGap },
              })
            }
          />
        )}
        {draft.codexLayout.kind === 'rows' && (
          <NumberField
            label={t('studio.contentRows')}
            value={draft.rowCount}
            min={1}
            max={128}
            onChange={rowCount =>
              onChange({
                ...draft,
                rowCount,
                modules: draft.modules.map(module => ({
                  ...module,
                  row: Math.min(module.row, rowCount),
                })),
              })
            }
          />
        )}
        {draft.codexLayout.kind === 'list' && (
          <SelectField
            label={t('studio.codex.marker')}
            value={draft.codexLayout.marker}
            options={['bullet', 'number', 'none'].map(marker => [
              marker,
              t(`studio.codex.marker.${marker}`),
            ])}
            onChange={marker =>
              onChange({
                ...draft,
                codexLayout: {
                  ...draft.codexLayout,
                  marker: marker as CodexLayout['marker'],
                },
              })
            }
          />
        )}
        <SelectField
          label={t('studio.wrap')}
          value={draft.wrap}
          options={[
            ['wrap', t('studio.wrapOn')],
            ['nowrap', t('studio.wrapOff')],
          ]}
          onChange={wrap => onChange({ ...draft, wrap: wrap as Draft['wrap'] })}
        />
        <p className="text-xs text-muted-foreground">
          {t('studio.themeColorsHint')}
        </p>
        <p className="text-xs text-muted-foreground">
          {t('studio.codex.stableHelp')}
        </p>
      </>
    )
  const rows = Array.from({ length: draft.rowCount }, (_, index) => index + 1)
  return (
    <>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t('studio.contentRows')}</p>
        <ReorderList
          items={rows}
          identify={String}
          name={row => t('studio.rowNumber', { row })}
          onChange={order =>
            onChange({
              ...draft,
              modules: draft.modules.map(item => ({
                ...item,
                row: item.row === 0 ? 0 : order.indexOf(item.row) + 1,
              })),
            })
          }
        >
          {row => (
            <>
              <span className="flex-1 text-xs">
                {t('studio.rowNumber', { row })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('studio.removeRow', { row })}
                disabled={
                  draft.rowCount === 1 ||
                  draft.modules.some(item => item.row === row)
                }
                onClick={() =>
                  onChange({
                    ...draft,
                    rowCount: draft.rowCount - 1,
                    modules: draft.modules.map(item => ({
                      ...item,
                      row: item.row > row ? item.row - 1 : item.row,
                    })),
                  })
                }
              >
                {t('studio.remove')}
              </Button>
            </>
          )}
        </ReorderList>
        <Button
          variant="outline"
          size="sm"
          disabled={draft.rowCount >= 128}
          onClick={() => onChange({ ...draft, rowCount: draft.rowCount + 1 })}
        >
          {t('studio.addRow')}
        </Button>
        <p className="text-xs text-muted-foreground">{t('studio.rowsHint')}</p>
      </div>
      <SelectField
        label={t('studio.border')}
        value={draft.border.style}
        options={[...Object.keys(borderCharacters), 'custom'].map(style => [
          style,
          t(`studio.border.${style}`),
        ])}
        onChange={style => setBorder({ style: style as Border['style'] })}
      />
      {draft.border.style === 'custom' && (
        <CustomStyleFields
          key={JSON.stringify(draft.customStyles.border)}
          kind="border"
          styles={draft.customStyles}
          onChange={customStyles => onChange({ ...draft, customStyles })}
        />
      )}
      {draft.border.style !== 'none' && (
        <>
          <SelectField
            label={t('studio.borderScope')}
            value={draft.border.scope}
            options={['block', 'row'].map(scope => [
              scope,
              t(`studio.border.${scope}`),
            ])}
            onChange={scope => setBorder({ scope: scope as Border['scope'] })}
          />
          <SelectField
            label={t('studio.borderWidth')}
            value={draft.border.width}
            options={['content', 'terminal'].map(width => [
              width,
              t(`studio.border.${width}`),
            ])}
            onChange={width => setBorder({ width: width as Border['width'] })}
          />
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label={t('studio.borderPaddingX')}
              value={draft.border.paddingX}
              max={30}
              onChange={paddingX => setBorder({ paddingX })}
            />
            <NumberField
              label={t('studio.borderPaddingY')}
              value={draft.border.paddingY}
              max={30}
              onChange={paddingY => setBorder({ paddingY })}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm">{t('studio.borderColor')}</span>
            <ColorField
              label={t('studio.borderColor')}
              value={draft.border.color}
              onChange={color => setBorder({ color })}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {t('studio.borderHint')}
          </p>
        </>
      )}
      {cli === 'agy' && (
        <>
          {(['enabled', 'stack'] as const).map(key => (
            <SelectField
              key={key}
              label={t(`studio.agy.${key}`)}
              value={String(draft.agyStatus[key])}
              options={[
                ['null', t('studio.preserve')],
                ['true', t(`studio.agy.${key}.true`)],
                ['false', t(`studio.agy.${key}.false`)],
              ]}
              onChange={value =>
                onChange({
                  ...draft,
                  agyStatus: {
                    ...draft.agyStatus,
                    [key]: value === 'null' ? null : value === 'true',
                  },
                })
              }
            />
          ))}
          <ToggleField
            label={t('studio.agy.managePadding')}
            value={draft.agyStatus.padding !== null}
            onChange={value =>
              onChange({
                ...draft,
                agyStatus: { ...draft.agyStatus, padding: value ? 0 : null },
              })
            }
          />
          {draft.agyStatus.padding !== null && (
            <NumberField
              label={t('studio.agy.padding')}
              value={draft.agyStatus.padding}
              max={255}
              onChange={padding =>
                onChange({
                  ...draft,
                  agyStatus: { ...draft.agyStatus, padding },
                })
              }
            />
          )}
          <p className="text-xs text-muted-foreground">
            {t('studio.agy.runtimeHint')}
          </p>
        </>
      )}
      {cli === 'claude' && (
        <>
          <ToggleField
            label={t('studio.autoHeight')}
            value={draft.autoHeight}
            onChange={autoHeight => onChange({ ...draft, autoHeight })}
          />
          {draft.autoHeight && (
            <>
              <NumberField
                label={t('studio.reserveRows')}
                value={draft.reserveRows}
                max={512}
                onChange={reserveRows => onChange({ ...draft, reserveRows })}
              />
              <p className="text-xs text-muted-foreground">
                {t('studio.heightHint')}
              </p>
            </>
          )}
        </>
      )}
    </>
  )
}
