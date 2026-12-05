import { useTranslation } from 'react-i18next'
import type { Cli } from '@/lib/tauri-bindings'
import type { Draft } from '@/lib/statusline/model'
import { SelectField, TextField, ToggleField } from './Fields'

export function TitleOptions({
  cli,
  draft,
  onChange,
}: {
  cli: Cli
  draft: Draft
  onChange: (draft: Draft) => void
}) {
  const { t } = useTranslation()
  const optional = [
    ['keep', t('studio.preserveSetting')],
    ['true', t('studio.settingOn')],
    ['false', t('studio.settingOff')],
  ] as const
  if (cli === 'codex')
    return (
      <ToggleField
        label={t('studio.exportTitle')}
        value={draft.exportTitle}
        onChange={exportTitle => onChange({ ...draft, exportTitle })}
      />
    )
  if (cli === 'agy')
    return (
      <>
        <SelectField
          label={t('studio.agyTitleMode')}
          value={draft.agyTitleMode}
          options={[
            ['native', t('studio.titleNative')],
            ['osc', t('studio.titleOsc')],
            ['paused', t('studio.titlePaused')],
            ['unmanaged', t('studio.titleUnmanaged')],
          ]}
          description={
            draft.agyTitleMode === 'paused'
              ? t('studio.titlePausedHelp')
              : undefined
          }
          onChange={mode =>
            onChange({
              ...draft,
              agyTitleMode: mode as Draft['agyTitleMode'],
              oscTitleSync: mode === 'osc',
            })
          }
        />
        <TextField
          label={t('studio.customTitle')}
          value={draft.agyCustomTitle}
          maxLength={200}
          onChange={agyCustomTitle => onChange({ ...draft, agyCustomTitle })}
        />
      </>
    )
  return (
    <>
      <p className="text-xs text-muted-foreground">
        {t('studio.claudeTitleVersionHelp')}
      </p>
      <SelectField
        label={t('studio.claudeTitleMode')}
        value={draft.claudeTitleMode}
        options={[
          ['native', t('studio.claudeTitleNative')],
          ['osc', t('studio.titleOsc')],
          ['disabled', t('studio.titleDisabled')],
          ['unmanaged', t('studio.titleUnmanaged')],
        ]}
        description={
          ['osc', 'disabled'].includes(draft.claudeTitleMode)
            ? t('studio.claudeTitleEffects')
            : t('studio.claudeNativeHelp')
        }
        onChange={mode =>
          onChange({
            ...draft,
            claudeTitleMode: mode as Draft['claudeTitleMode'],
          })
        }
      />
      {draft.claudeTitleMode === 'native' && (
        <SelectField
          label={t('studio.titleFromRename')}
          value={
            draft.terminalTitleFromRename === null
              ? 'keep'
              : String(draft.terminalTitleFromRename)
          }
          options={optional}
          onChange={value =>
            onChange({
              ...draft,
              terminalTitleFromRename:
                value === 'keep' ? null : value === 'true',
            })
          }
        />
      )}
      <SelectField
        label={t('studio.terminalProgressBar')}
        value={
          draft.terminalProgressBarEnabled === null
            ? 'keep'
            : String(draft.terminalProgressBarEnabled)
        }
        options={optional}
        description={t('studio.terminalProgressHelp')}
        onChange={value =>
          onChange({
            ...draft,
            terminalProgressBarEnabled:
              value === 'keep' ? null : value === 'true',
          })
        }
      />
    </>
  )
}
