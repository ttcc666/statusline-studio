import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type { CodexConnection } from '@/lib/tauri-bindings'
import { ProviderFieldHelp } from './ProviderFieldHelp'

const numericFields = [
  [
    'websocketConnectTimeoutMs',
    'websocket_connect_timeout_ms',
    15000,
    4294967295,
  ],
  ['streamIdleTimeoutMs', 'stream_idle_timeout_ms', 300000, 4294967295],
  ['requestMaxRetries', 'request_max_retries', 4, 100],
  ['streamMaxRetries', 'stream_max_retries', 5, 100],
] as const

export function CodexConnectionFields({
  value,
  onChange,
}: {
  value: CodexConnection | null
  onChange: (value: CodexConnection | null) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">
        {t('providers.codexConnection.title')}
      </legend>
      <Label htmlFor={`${id}-enabled`} className="flex items-center gap-2">
        <Checkbox
          id={`${id}-enabled`}
          name="customConnection"
          checked={value !== null}
          aria-controls={`${id}-options`}
          aria-describedby={`${id}-hint`}
          onCheckedChange={checked =>
            onChange(
              checked === true
                ? {
                    supportsWebsockets: false,
                    websocketConnectTimeoutMs: null,
                    streamIdleTimeoutMs: null,
                    requestMaxRetries: null,
                    streamMaxRetries: null,
                  }
                : null
            )
          }
        />
        {t('providers.codexConnection.enable')}
      </Label>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t('providers.codexConnection.hint')}
      </p>
      <div id={`${id}-options`} hidden={value === null} className="space-y-3">
        {value !== null && (
          <>
            <div className="flex items-center gap-1">
              <span className="text-sm font-medium">
                {t('providers.codexConnection.transport')}
              </span>
              <ProviderFieldHelp
                label={t('providers.codexConnection.transport')}
                description={t('providers.codexConnection.transportHelp')}
                target="config.toml → model_providers.custom.supports_websockets"
              />
            </div>
            <RadioGroup
              name="codexTransport"
              aria-label={t('providers.codexConnection.transport')}
              value={value.supportsWebsockets ? 'websocket' : 'http'}
              onValueChange={transport =>
                onChange({
                  ...value,
                  supportsWebsockets: transport === 'websocket',
                })
              }
              className="flex flex-wrap gap-4"
            >
              {(['http', 'websocket'] as const).map(transport => (
                <Label
                  key={transport}
                  htmlFor={`${id}-${transport}`}
                  className="flex items-center gap-2"
                >
                  <RadioGroupItem id={`${id}-${transport}`} value={transport} />
                  {t(`providers.codexConnection.${transport}`)}
                </Label>
              ))}
            </RadioGroup>
            <p className="text-xs text-muted-foreground">
              {t('providers.codexConnection.transportHelp')}
            </p>
            {numericFields.map(([field, key, defaultValue, max]) => (
              <div key={field} className="space-y-1.5">
                <Label htmlFor={`${id}-${field}`}>
                  {t(`providers.codexConnection.${field}`)}
                </Label>
                <p
                  id={`${id}-${field}-hint`}
                  className="text-xs text-muted-foreground"
                >
                  {t('providers.codexConnection.defaultHint', {
                    defaultValue,
                    max,
                  })}
                </p>
                <Input
                  id={`${id}-${field}`}
                  name={key}
                  type="number"
                  min={0}
                  max={max}
                  step={1}
                  value={value[field] ?? ''}
                  aria-describedby={`${id}-${field}-hint`}
                  className="user-invalid:border-destructive"
                  onChange={event =>
                    onChange({
                      ...value,
                      [field]:
                        event.target.value === ''
                          ? null
                          : Number(event.target.value),
                    })
                  }
                />
              </div>
            ))}
          </>
        )}
      </div>
    </fieldset>
  )
}
