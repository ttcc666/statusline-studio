import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { CLIS, cliNames } from '@/lib/statusline/model'
import type { Cli, ResourceSummary } from '@/lib/tauri-bindings'
import { Checkbox } from '@/components/ui/checkbox'
import { FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'

export function TargetPicker({
  value,
  disabled,
  statuses,
  sharedSkill = false,
  onChange,
}: {
  value: Cli[]
  disabled?: boolean
  statuses?: ResourceSummary['statuses']
  sharedSkill?: boolean
  onChange: (value: Cli[]) => void
}) {
  const id = useId()
  const { t } = useTranslation()
  return (
    <FieldSet disabled={disabled} className="w-full gap-2">
      <FieldLegend
        variant="label"
        className="mb-0 text-xs text-muted-foreground"
      >
        {t('control.targets')}
      </FieldLegend>
      <div className="grid grid-cols-3 gap-3">
        {CLIS.filter(cli => !sharedSkill || cli !== 'codex').map(cli => {
          const group =
            sharedSkill && cli === 'agy' ? (['agy', 'codex'] as const) : [cli]
          const state = statuses?.find(item => item.cli === cli)?.state
          return (
            <div key={cli} className="flex items-start gap-2">
              <Checkbox
                id={`${id}-${cli}`}
                name="targets"
                value={cli}
                disabled={disabled}
                checked={value.includes(cli)}
                aria-describedby={state ? `${id}-${cli}-state` : undefined}
                className="mt-0.5"
                onCheckedChange={checked =>
                  onChange(
                    checked === true
                      ? [
                          ...value.filter(
                            item => !group.some(member => member === item)
                          ),
                          ...group,
                        ]
                      : value.filter(
                          item => !group.some(member => member === item)
                        )
                  )
                }
              />
              <div className="flex min-w-0 flex-col gap-1">
                <FieldLabel htmlFor={`${id}-${cli}`} className="text-xs">
                  {sharedSkill && cli === 'agy'
                    ? t('project.sharedSkill')
                    : cliNames[cli]}
                </FieldLabel>
                {state && (
                  <span
                    id={`${id}-${cli}-state`}
                    className={
                      state === 'conflict'
                        ? 'text-xs text-destructive'
                        : 'text-xs text-muted-foreground'
                    }
                  >
                    {t(`control.state.${state}`)}
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </FieldSet>
  )
}
