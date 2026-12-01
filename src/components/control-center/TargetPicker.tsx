import { useId } from 'react'
import {
  CheckCircle2,
  CircleDashed,
  Download,
  RefreshCw,
  MinusCircle,
  TriangleAlert,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CLIS, cliNames } from '@/lib/statusline/model'
import type { Cli, ResourceSummary } from '@/lib/tauri-bindings'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'

const statusAppearance = {
  pending: { icon: Download, variant: 'default' },
  update_pending: { icon: RefreshCw, variant: 'default' },
  remove_pending: { icon: MinusCircle, variant: 'secondary' },
  conflict: { icon: TriangleAlert, variant: 'destructive' },
  deployed: { icon: CheckCircle2, variant: 'outline' },
  inactive: { icon: CircleDashed, variant: 'secondary' },
} as const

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
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-3">
        {CLIS.filter(cli => !sharedSkill || cli !== 'codex').map(cli => {
          const group =
            sharedSkill && cli === 'agy' ? (['agy', 'codex'] as const) : [cli]
          const state = statuses?.find(item => item.cli === cli)?.state
          const appearance = state
            ? statusAppearance[state as keyof typeof statusAppearance]
            : undefined
          const StatusIcon = appearance?.icon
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
                <FieldLabel htmlFor={`${id}-${cli}`}>
                  {sharedSkill && cli === 'agy'
                    ? t('project.sharedSkill')
                    : cliNames[cli]}
                </FieldLabel>
                {state && appearance && StatusIcon && (
                  <Badge
                    id={`${id}-${cli}-state`}
                    variant={appearance.variant}
                    className="max-w-full whitespace-normal"
                  >
                    <StatusIcon aria-hidden="true" className="shrink-0" />
                    {t(
                      state === 'deployed'
                        ? 'control.state.written'
                        : `control.state.${state}`
                    )}
                  </Badge>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {statuses?.some(item => item.state === 'deployed') && (
        <p className="text-xs text-muted-foreground">
          {t('control.activationUnverified')}
        </p>
      )}
    </FieldSet>
  )
}
