import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import type { Cli } from '@/lib/tauri-bindings'
import type { Draft } from '@/lib/statusline/model'
import { PresentationFields } from './PresentationFields'
import { LayoutFields } from './LayoutFields'
import {
  ColorField,
  NumberField,
  SelectField,
  TextField,
  ToggleField,
} from './Fields'

export function StyleFields({
  cli,
  draft,
  native,
  onChange,
}: {
  cli: Cli
  draft: Draft
  native: boolean
  onChange: (draft: Draft) => void
}) {
  const { t } = useTranslation()
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    onChange({ ...draft, [key]: value })
  if (native)
    return (
      <ToggleField
        label={t('studio.colors')}
        value={draft.useColors}
        onChange={value => set('useColors', value)}
      />
    )
  return (
    <FieldGroup className="gap-4 pb-2">
      <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
        <h3 className="text-sm font-semibold">
          {t('studio.sections.appearance')}
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('studio.separator')}
            value={draft.sepChar}
            maxLength={12}
            onChange={value => set('sepChar', value)}
          />
          <NumberField
            label={t('studio.spacing')}
            value={cli === 'codex' ? draft.gap : draft.sepPad}
            max={cli === 'codex' ? Number.MAX_SAFE_INTEGER : 3}
            onChange={value => set(cli === 'codex' ? 'gap' : 'sepPad', value)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm">{t('studio.separatorColor')}</span>
          <ColorField
            codex={cli === 'codex'}
            label={t('studio.separatorColor')}
            value={draft.sepColor}
            onChange={value => set('sepColor', value)}
          />
        </div>
        <ToggleField
          label={t('studio.background')}
          value={draft.useBg}
          onChange={value => set('useBg', value)}
        />
        {draft.useBg && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm">{t('studio.backgroundColor')}</span>
            <ColorField
              codex={cli === 'codex'}
              label={t('studio.background')}
              value={draft.bgColor}
              onChange={value => set('bgColor', value)}
            />
          </div>
        )}
        {cli === 'codex' ? (
          <ToggleField
            label={t('studio.asyncGit')}
            value={draft.asyncGit}
            onChange={value => set('asyncGit', value)}
          />
        ) : (
          <ToggleField
            label={t('studio.truncate')}
            value={draft.autoTruncate}
            onChange={value => set('autoTruncate', value)}
          />
        )}
      </section>
      <PresentationFields cli={cli} draft={draft} onChange={onChange} />
      <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
        <h3 className="text-sm font-semibold">{t('studio.sections.layout')}</h3>
        <LayoutFields cli={cli} draft={draft} onChange={onChange} />
      </section>
      {cli === 'agy' && (
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <h3 className="text-sm font-semibold">
            {t('studio.sections.cliSpecific')}
          </h3>
          <ToggleField
            label={t('studio.syncSpacing')}
            value={draft.syncSubSepPad}
            onChange={value => set('syncSubSepPad', value)}
          />
          <SelectField
            label={t('studio.costSource')}
            value={draft.costSource}
            options={[
              ['auto', t('studio.automatic')],
              ['estimate', t('studio.estimate')],
            ]}
            onChange={value => set('costSource', value as Draft['costSource'])}
          />
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label={t('studio.inputPrice')}
              value={draft.inPrice}
              max={10000}
              step={0.01}
              onChange={value => set('inPrice', value)}
            />
            <NumberField
              label={t('studio.outputPrice')}
              value={draft.outPrice}
              max={10000}
              step={0.01}
              onChange={value => set('outPrice', value)}
            />
          </div>
        </section>
      )}
      {cli === 'claude' && (
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <h3 className="text-sm font-semibold">
            {t('studio.sections.cliSpecific')}
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label={t('studio.padding')}
              value={draft.padding}
              max={30}
              onChange={value => set('padding', value)}
            />
            <NumberField
              label={t('studio.refresh')}
              value={draft.refreshInterval}
              max={3600}
              onChange={value => set('refreshInterval', value)}
            />
          </div>
          <ToggleField
            label={t('studio.hideVim')}
            value={draft.hideVimIndicator}
            onChange={value => set('hideVimIndicator', value)}
          />
        </section>
      )}
    </FieldGroup>
  )
}

function PercentField({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <NumberField label={label} value={value} max={100} onChange={onChange} />
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        aria-label={`${label} slider`}
        className="h-1.5 w-full cursor-pointer accent-primary"
        onChange={event => onChange(Number(event.target.value))}
      />
    </div>
  )
}

const simPresets = [
  { key: 'healthy', context: 32, cache: 84, fiveHour: 78, weekly: 86 },
  { key: 'warning', context: 76, cache: 42, fiveHour: 28, weekly: 35 },
  { key: 'critical', context: 94, cache: 12, fiveHour: 8, weekly: 12 },
] as const

export function SimulationFields({
  cli,
  draft,
  onChange,
}: {
  cli: Cli
  draft: Draft
  onChange: (draft: Draft) => void
}) {
  const { t } = useTranslation()
  const sim = draft.sim
  const set = <K extends keyof Draft['sim']>(key: K, value: Draft['sim'][K]) =>
    onChange({ ...draft, sim: { ...sim, [key]: value } })
  const applyPreset = (preset: (typeof simPresets)[number]) =>
    onChange({
      ...draft,
      sim: {
        ...sim,
        context: preset.context,
        cache: preset.cache,
        fiveHour: preset.fiveHour,
        weekly: preset.weekly,
      },
    })
  return (
    <FieldGroup className="gap-4 pb-2">
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-card p-3">
        <span className="me-1 text-xs text-muted-foreground">
          {t('studio.simPresetsLabel')}
        </span>
        {simPresets.map(preset => (
          <Button
            key={preset.key}
            type="button"
            size="sm"
            variant="outline"
            onClick={() => applyPreset(preset)}
          >
            {t(`studio.simPresets.${preset.key}`)}
          </Button>
        ))}
      </div>
      {!(cli === 'codex' && draft.mode === 'native') && (
        <SelectField
          label={t('studio.scenario')}
          value={sim.scenario}
          options={(['normal', 'missing', 'cold', 'expired'] as const).map(
            scenario => [scenario, t(`studio.scenario.${scenario}`)]
          )}
          onChange={scenario =>
            set('scenario', scenario as Draft['sim']['scenario'])
          }
        />
      )}
      <TextField
        label={t('studio.model')}
        value={sim.model}
        onChange={value => set('model', value)}
      />
      <TextField
        label={t('studio.modelId')}
        value={sim.modelId}
        onChange={value => set('modelId', value)}
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t('studio.folder')}
          value={sim.folder}
          onChange={value => set('folder', value)}
        />
        <TextField
          label={t('studio.branch')}
          value={sim.branch}
          onChange={value => set('branch', value)}
        />
        <PercentField
          label={t('studio.context')}
          value={sim.context}
          onChange={value => set('context', value)}
        />
        {cli !== 'codex' && (
          <NumberField
            label={t('studio.columns')}
            value={sim.columns}
            max={512}
            onChange={value => set('columns', value)}
          />
        )}
        <NumberField
          label={t('studio.tokens')}
          value={sim.tokens}
          max={10000}
          onChange={value => set('tokens', value)}
        />
        <TextField
          label={t('studio.simCost')}
          value={sim.cost}
          onChange={value => set('cost', value)}
        />
        {cli !== 'claude' && (
          <>
            <SelectField
              label={t('studio.state')}
              value={sim.state}
              options={['READY', 'WORKING', 'THINKING', 'TOOL', 'REVIEW'].map(
                state => [state, state]
              )}
              onChange={value => set('state', value)}
            />
            <SelectField
              label={t('studio.effort')}
              value={sim.effort}
              options={['Low', 'Medium', 'High', 'XHigh', 'Max'].map(level => [
                level,
                level,
              ])}
              onChange={value => set('effort', value)}
            />
          </>
        )}
        {cli === 'agy' && (
          <NumberField
            label={t('studio.speed')}
            value={sim.speed}
            max={10000}
            onChange={value => set('speed', value)}
          />
        )}
        <PercentField
          label={t('studio.cache')}
          value={sim.cache}
          onChange={value => set('cache', value)}
        />
        <PercentField
          label={t('studio.fiveHour')}
          value={sim.fiveHour}
          onChange={value => set('fiveHour', value)}
        />
        <PercentField
          label={t('studio.weekly')}
          value={sim.weekly}
          onChange={value => set('weekly', value)}
        />
        {cli === 'claude' && (
          <>
            <NumberField
              label={t('studio.terminalLines')}
              value={sim.terminalLines}
              max={512}
              onChange={value => set('terminalLines', value)}
            />
            <TextField
              label={t('studio.lines')}
              value={sim.lines}
              onChange={value => set('lines', value)}
            />
            <SelectField
              label={t('studio.vim')}
              value={sim.vim}
              options={['NORMAL', 'INSERT', 'VISUAL', ''].map(mode => [
                mode,
                mode || t('studio.hidden'),
              ])}
              onChange={value => set('vim', value)}
            />
          </>
        )}
      </div>
    </FieldGroup>
  )
}
