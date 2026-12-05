import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, Save, Download, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { saveProvider } from '@/lib/commands/provider-commands'
import {
  commands,
  type Cli,
  type ProviderConfig,
  type ProviderSummary,
  type ProviderModel,
  type ModelDiscoveryError,
  type SaveProvider,
} from '@/lib/tauri-bindings'
import { ModelPicker } from './ModelPicker'
import { ProviderFieldHelp } from './ProviderFieldHelp'
import { CodexConnectionFields } from './CodexConnectionFields'

export function ProviderEditor({
  cli,
  provider,
  onSaved,
  onCancel,
  onDirtyChange,
}: {
  cli: Cli
  provider?: ProviderSummary
  onSaved: (provider: ProviderSummary) => Promise<void>
  onCancel?: () => void
  onDirtyChange?: (dirty: boolean) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const initialConfig: ProviderConfig = provider?.config ?? {
    name: '',
    baseUrl: '',
    model: '',
    auth: 'bearer',
    opusModel: '',
    sonnetModel: '',
    haikuModel: '',
    codexConnection: null,
  }
  const [config, setConfig] = useState<ProviderConfig>(initialConfig)
  const [key, setKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [revision, setRevision] = useState(provider?.revision ?? null)
  const [showKey, setShowKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [models, setModels] = useState<ProviderModel[] | null>(null)
  const [modelsBusy, setModelsBusy] = useState(false)
  const [modelsError, setModelsError] = useState<ModelDiscoveryError | null>(
    null
  )
  const modelRequest = useRef(0)
  const dirty =
    key.length > 0 ||
    clearKey ||
    config.name !== initialConfig.name ||
    config.baseUrl !== initialConfig.baseUrl ||
    config.model !== initialConfig.model ||
    config.auth !== initialConfig.auth ||
    config.opusModel !== initialConfig.opusModel ||
    config.sonnetModel !== initialConfig.sonnetModel ||
    config.haikuModel !== initialConfig.haikuModel ||
    JSON.stringify(config.codexConnection ?? null) !==
      JSON.stringify(initialConfig.codexConnection ?? null)

  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => onDirtyChange?.(false)
  }, [dirty, onDirtyChange])
  const helpValues = { providerId: provider?.id ?? 'studio_<id>' }
  const keyHelp = cli === 'claude' ? `claude.${config.auth}` : cli
  let keyChange: SaveProvider['key'] = { type: 'keep' }
  if (clearKey) {
    keyChange = { type: 'clear' }
  } else if (key) {
    keyChange = { type: 'replace', value: key }
  }

  useEffect(
    () => () => {
      modelRequest.current += 1
    },
    []
  )

  function invalidateModels() {
    modelRequest.current += 1
    setModels(null)
    setModelsBusy(false)
    setModelsError(null)
  }

  async function fetchModels() {
    const sequence = ++modelRequest.current
    setModels(null)
    setModelsError(null)
    setModelsBusy(true)
    try {
      // This request uses local form state, never a query/mutation cache.
      const result = await commands.listProviderModels({
        cli,
        id: provider?.id ?? null,
        revision,
        baseUrl: config.baseUrl,
        auth: config.auth,
        key: keyChange,
      })
      if (modelRequest.current !== sequence) return
      if (result.status === 'ok') setModels(result.data)
      else setModelsError(result.error)
    } catch {
      if (modelRequest.current === sequence) setModelsError({ type: 'network' })
    } finally {
      if (modelRequest.current === sequence) setModelsBusy(false)
    }
  }

  let modelErrorMessage = ''
  if (modelsError?.type === 'http') {
    const status = modelsError.status
    let category = 'http'
    if (status === 401 || status === 403) {
      category = 'authentication'
    } else if (status === 404 || status === 405) {
      category = 'unsupportedEndpoint'
    } else if (status === 429) {
      category = 'rateLimit'
    } else if (status >= 300 && status < 400) {
      category = 'redirect'
    }
    modelErrorMessage = t(`providers.models.errors.${category}`, { status })
  } else if (modelsError) {
    modelErrorMessage = t(`providers.models.errors.${modelsError.type}`)
  }

  let modelsAction = models
    ? 'providers.models.refresh'
    : 'providers.models.fetch'
  let modelsStatus = ''
  if (modelsBusy) {
    modelsAction = 'providers.models.loading'
    modelsStatus = t('providers.models.loading')
  } else if (models) {
    modelsStatus =
      models.length > 0
        ? t('providers.models.count', { count: models.length })
        : t('providers.models.empty')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSaved(false)
    invalidateModels()
    try {
      // Keep credentials out of TanStack Query's mutation variables/cache.
      const result = await saveProvider({
        cli,
        id: provider?.id ?? null,
        revision,
        config,
        key: keyChange,
      })
      setKey('')
      setShowKey(false)
      setClearKey(false)
      setRevision(result.revision)
      await onSaved(result)
      setSaved(true)
    } catch (cause) {
      setError(String(cause))
    } finally {
      setBusy(false)
    }
  }

  const fields: {
    name: keyof Pick<
      ProviderConfig,
      'name' | 'baseUrl' | 'model' | 'opusModel' | 'sonnetModel' | 'haikuModel'
    >
    required: boolean
    type: string
    limit: number
  }[] = [
    { name: 'name', required: true, type: 'text', limit: 120 },
    { name: 'baseUrl', required: cli !== 'agy', type: 'url', limit: 2048 },
    { name: 'model', required: cli === 'codex', type: 'text', limit: 256 },
    ...(cli === 'claude'
      ? (['opusModel', 'sonnetModel', 'haikuModel'] as const).map(name => ({
          name,
          required: false,
          type: 'text',
          limit: 256,
        }))
      : []),
  ]

  return (
    <form
      aria-labelledby={`${id}-title`}
      onSubmit={event => void submit(event)}
      className="space-y-5"
    >
      <div>
        <h2 id={`${id}-title`} className="font-semibold">
          {t(provider ? 'providers.edit' : 'providers.add')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('providers.saveHint')}
        </p>
      </div>
      <fieldset disabled={busy} className="space-y-4">
        <legend className="sr-only">{t('providers.connection')}</legend>
        {fields.map(field => (
          <div key={field.name} className="space-y-1.5">
            <div className="flex items-center gap-1">
              <Label htmlFor={`${id}-${field.name}`}>
                {t(
                  cli === 'agy' && field.name === 'model'
                    ? 'providers.agyModelReference'
                    : `providers.${field.name}`
                )}
                {field.required ? ' *' : ''}
              </Label>
              <ProviderFieldHelp
                label={t(
                  cli === 'agy' && field.name === 'model'
                    ? 'providers.agyModelReference'
                    : `providers.${field.name}`
                )}
                description={t(
                  `providers.help.${cli}.${field.name}.description`
                )}
                target={t(
                  `providers.help.${cli}.${field.name}.target`,
                  helpValues
                )}
              />
            </div>
            {cli === 'agy' && field.name === 'model' && (
              <p
                id={`${id}-model-hint`}
                className="text-xs text-muted-foreground"
              >
                {t('providers.agyModelHint')}
              </p>
            )}
            <div className="flex gap-2">
              <Input
                id={`${id}-${field.name}`}
                name={field.name}
                type={field.type}
                required={field.required}
                maxLength={field.limit}
                value={config[field.name]}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="user-invalid:border-destructive"
                aria-describedby={
                  [
                    field.name === 'baseUrl' && `${id}-url-hint`,
                    cli === 'agy' &&
                      field.name === 'model' &&
                      `${id}-model-hint`,
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                onChange={event => {
                  setSaved(false)
                  if (field.name === 'baseUrl') invalidateModels()
                  setConfig({ ...config, [field.name]: event.target.value })
                }}
              />
              {field.name !== 'name' &&
                field.name !== 'baseUrl' &&
                models &&
                models.length > 0 && (
                  <ModelPicker
                    models={models}
                    label={t(
                      cli === 'agy' && field.name === 'model'
                        ? 'providers.agyModelReference'
                        : `providers.${field.name}`
                    )}
                    onSelect={model => {
                      setConfig({ ...config, [field.name]: model })
                      setSaved(false)
                    }}
                  />
                )}
            </div>
            {field.name === 'baseUrl' && (
              <p
                id={`${id}-url-hint`}
                className="text-xs text-muted-foreground"
              >
                {t(`providers.protocol.${cli}`)}
              </p>
            )}
          </div>
        ))}
        {cli === 'codex' && (
          <CodexConnectionFields
            value={config.codexConnection ?? null}
            onChange={codexConnection => {
              setConfig({ ...config, codexConnection })
              setSaved(false)
            }}
          />
        )}
        {cli === 'claude' && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              <span className="inline-flex items-center gap-1">
                {t('providers.authentication')}
                <ProviderFieldHelp
                  label={t('providers.authentication')}
                  description={t('providers.help.claude.auth.description')}
                  target={t('providers.help.claude.auth.target')}
                />
              </span>
            </legend>
            <RadioGroup
              name="auth"
              value={config.auth}
              aria-label={t('providers.authentication')}
              className="flex flex-wrap gap-4"
              onValueChange={auth => {
                setSaved(false)
                invalidateModels()
                setConfig({ ...config, auth: auth as ProviderConfig['auth'] })
              }}
            >
              {(['bearer', 'api_key'] as const).map(auth => (
                <Label
                  key={auth}
                  htmlFor={`${id}-${auth}`}
                  className="flex items-center gap-2"
                >
                  <RadioGroupItem id={`${id}-${auth}`} value={auth} />
                  {t(`providers.auth.${auth}`)}
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
        )}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <Label htmlFor={`${id}-key`}>{t('providers.apiKey')}</Label>
            <ProviderFieldHelp
              label={t('providers.apiKey')}
              description={t(`providers.help.${keyHelp}.apiKey.description`)}
              target={t(`providers.help.${keyHelp}.apiKey.target`, helpValues)}
            />
          </div>
          <div className="flex gap-2">
            <Input
              id={`${id}-key`}
              name="apiKey"
              type={showKey ? 'text' : 'password'}
              value={key}
              maxLength={8192}
              autoComplete="new-password"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={clearKey}
              placeholder={
                provider?.hasKey ? t('providers.keySaved') : undefined
              }
              aria-describedby={`${id}-key-hint`}
              onChange={event => {
                setSaved(false)
                invalidateModels()
                setKey(event.target.value)
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t('providers.showKey')}
              aria-pressed={showKey}
              onClick={() => setShowKey(!showKey)}
            >
              {showKey ? <EyeOff /> : <Eye />}
            </Button>
          </div>
          <p id={`${id}-key-hint`} className="text-xs text-muted-foreground">
            {t('providers.keyHint')}
          </p>
          {provider?.hasKey && (
            <div className="flex items-center gap-1 pt-2">
              <Label
                htmlFor={`${id}-clear-key`}
                className="flex items-center gap-2"
              >
                <Checkbox
                  id={`${id}-clear-key`}
                  name="clearKey"
                  checked={clearKey}
                  onCheckedChange={checked => {
                    setClearKey(checked === true)
                    invalidateModels()
                    setKey('')
                    setSaved(false)
                  }}
                />
                {t('providers.clearKey')}
              </Label>
              <ProviderFieldHelp
                label={t('providers.clearKey')}
                description={t('providers.help.clearKey.description')}
                target={t('providers.help.clearKey.target')}
              />
            </div>
          )}
        </div>
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={modelsBusy}
              onClick={() => void fetchModels()}
            >
              {modelsBusy ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <Download />
              )}
              {t(modelsAction)}
            </Button>
            <span role="status" className="text-sm text-muted-foreground">
              {modelsStatus}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('providers.models.hint')}
          </p>
          {modelErrorMessage && (
            <p role="alert" className="text-sm text-destructive">
              {modelErrorMessage}
            </p>
          )}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button type="submit" disabled={busy}>
          {busy ? (
            <LoaderCircle className="animate-spin" data-icon="inline-start" />
          ) : (
            <Save data-icon="inline-start" />
          )}
          {t(busy ? 'providers.saving' : 'providers.save')}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onCancel}
          >
            {t('studio.cancel')}
          </Button>
        )}
        <span role="status" className="text-sm text-muted-foreground">
          {saved ? t('providers.saved') : ''}
        </span>
      </div>
    </form>
  )
}
