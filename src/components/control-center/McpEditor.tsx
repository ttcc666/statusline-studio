import { useContext, useId, useRef, useState, type FormEvent } from 'react'
import { ControlScopeContext } from './scope-context'
import { useTranslation } from 'react-i18next'
import { LoaderCircle, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { controlActions } from '@/lib/commands/control-center-commands'
import type {
  McpEditor as EditorData,
  ResourceSummary,
  McpConfig,
  Cli,
} from '@/lib/tauri-bindings'
import { TargetPicker } from './TargetPicker'

export function McpEditor({
  resource,
  detail,
  onSaved,
  onClose,
}: {
  resource?: ResourceSummary
  detail?: EditorData
  onSaved: () => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const scope = useContext(ControlScopeContext)
  const id = useId()
  const errorRef = useRef<HTMLDivElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const [name, setName] = useState(resource?.name ?? '')
  const [targets, setTargets] = useState<Cli[]>(
    resource?.targets ?? ['agy', 'claude', 'codex']
  )
  const [config, setConfig] = useState<McpConfig>(
    detail?.config ?? {
      transport: 'http',
      command: '',
      args: [],
      url: '',
      oauth: false,
    }
  )
  const [args, setArgs] = useState(JSON.stringify(config.args))
  const [argDraft, setArgDraft] = useState('')
  const [env, setEnv] = useState('')
  const [headers, setHeaders] = useState('')
  const [pairKey, setPairKey] = useState('')
  const [pairValue, setPairValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [invalid, setInvalid] = useState<string | null>(null)

  function appendArg() {
    const trimmed = argDraft.trim()
    if (!trimmed) return
    let current: string[] = []
    try {
      const parsed: unknown = JSON.parse(args || '[]')
      if (
        Array.isArray(parsed) &&
        parsed.every(item => typeof item === 'string')
      ) {
        current = parsed
      }
    } catch {
      return
    }
    setArgs(JSON.stringify([...current, trimmed]))
    setArgDraft('')
    setInvalid(null)
    setError('')
  }

  function appendSecretPair() {
    const key = pairKey.trim()
    if (!key) return
    const raw = config.transport === 'http' ? headers : env
    let current: Record<string, string> = {}
    if (raw.trim()) {
      try {
        const parsed: unknown = JSON.parse(raw)
        if (
          parsed &&
          !Array.isArray(parsed) &&
          typeof parsed === 'object' &&
          Object.values(parsed).every(item => typeof item === 'string')
        ) {
          current = parsed as Record<string, string>
        } else {
          return
        }
      } catch {
        return
      }
    }
    const next = JSON.stringify({ ...current, [key]: pairValue }, null, 2)
    if (config.transport === 'http') setHeaders(next)
    else setEnv(next)
    setPairKey('')
    setPairValue('')
    setInvalid(null)
    setError('')
  }

  function parseObject(
    text: string,
    field: string
  ): Record<string, string> | null {
    if (!text.trim()) return null
    let value: unknown
    try {
      value = JSON.parse(text)
    } catch {
      throw new Error(t('control.invalidMap', { field }))
    }
    if (
      !value ||
      Array.isArray(value) ||
      typeof value !== 'object' ||
      Object.values(value).some(item => typeof item !== 'string')
    ) {
      throw new Error(t('control.invalidMap', { field }))
    }
    return value as Record<string, string>
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    let field = 'name'
    try {
      const invalidControl = event.currentTarget.querySelector<
        HTMLInputElement | HTMLTextAreaElement
      >('input:invalid, textarea:invalid')
      if (invalidControl) {
        field = invalidControl.name
        throw new Error(
          t(
            invalidControl.validity.valueMissing
              ? 'control.requiredField'
              : 'control.invalidField',
            { field: t(`control.${field}`) }
          )
        )
      }
      field = 'args'
      const parsed: unknown =
        config.transport === 'stdio' ? JSON.parse(args) : []
      if (!Array.isArray(parsed) || parsed.some(arg => typeof arg !== 'string'))
        throw new Error(t('control.invalidArgs'))
      field = 'env'
      const envMap = config.transport === 'stdio' ? parseObject(env, 'env') : {}
      field = 'headers'
      const headerMap =
        config.transport === 'http' ? parseObject(headers, 'headers') : {}
      field = 'server'
      await controlActions.save(
        {
          id: resource?.id ?? null,
          revision: resource?.revision ?? null,
          name,
          targets,
          config: { ...config, args: parsed as string[] },
          env: envMap,
          headers: headerMap,
        },
        scope
      )
      setEnv('')
      setHeaders('')
      await onSaved()
    } catch (cause) {
      setInvalid(field)
      setError(
        field === 'args'
          ? t('control.invalidArgs')
          : cause instanceof Error
            ? cause.message
            : String(cause)
      )
      requestAnimationFrame(() => errorRef.current?.focus())
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        aria-labelledby={`${id}-title`}
        showCloseButton={false}
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
        onInteractOutside={event => event.preventDefault()}
        onOpenAutoFocus={() => {
          openerRef.current = document.activeElement as HTMLElement
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          openerRef.current?.focus()
        }}
      >
        <DialogHeader className="shrink-0 border-b px-6 py-5">
          <DialogTitle id={`${id}-title`}>
            {t(resource ? 'control.editMcp' : 'control.addMcp')}
          </DialogTitle>
          <DialogDescription>
            {t('control.editorDescription')}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={event => void submit(event)}
          aria-labelledby={`${id}-title`}
          className="flex min-h-0 flex-col"
          onInput={() => {
            setInvalid(null)
            setError('')
          }}
        >
          <div className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain p-6">
            <FieldSet disabled={busy}>
              <FieldLegend className="sr-only">
                {t('control.connection')}
              </FieldLegend>
              <FieldGroup className="gap-5">
                <Field data-invalid={invalid === 'name'}>
                  <Label htmlFor={`${id}-name`}>{t('control.name')}</Label>
                  <Input
                    id={`${id}-name`}
                    name="name"
                    aria-invalid={invalid === 'name'}
                    aria-describedby={
                      invalid === 'name' ? `${id}-error` : undefined
                    }
                    value={name}
                    onChange={event => setName(event.target.value)}
                    required
                    maxLength={64}
                    readOnly={!!resource}
                    spellCheck={false}
                    autoCapitalize="none"
                  />
                </Field>
                <FieldSet className="gap-2">
                  <FieldLegend variant="label" className="mb-0">
                    {t('control.transport')}
                  </FieldLegend>
                  <RadioGroup
                    aria-label={t('control.transport')}
                    value={config.transport}
                    disabled={busy}
                    className="flex gap-5"
                    onValueChange={value => {
                      const transport = value as McpConfig['transport']
                      setConfig({
                        transport,
                        command: '',
                        args: [],
                        url: '',
                        oauth: false,
                      })
                      setArgs('[]')
                      setEnv('')
                      setHeaders('')
                      setInvalid(null)
                      setError('')
                    }}
                  >
                    {(['http', 'stdio'] as const).map(transport => (
                      <div
                        key={transport}
                        className="flex items-center gap-2 text-sm"
                      >
                        <RadioGroupItem
                          id={`${id}-${transport}`}
                          value={transport}
                        />
                        <Label htmlFor={`${id}-${transport}`}>
                          {transport === 'http' ? 'Streamable HTTP' : 'stdio'}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                </FieldSet>
                {config.transport === 'http' ? (
                  <>
                    <Field data-invalid={invalid === 'url'}>
                      <Label htmlFor={`${id}-url`}>{t('control.url')}</Label>
                      <Input
                        id={`${id}-url`}
                        name="url"
                        aria-invalid={invalid === 'url'}
                        aria-describedby={
                          invalid === 'url' ? `${id}-error` : undefined
                        }
                        type="url"
                        value={config.url}
                        onChange={event =>
                          setConfig({ ...config, url: event.target.value })
                        }
                        required
                        maxLength={4096}
                        spellCheck={false}
                        autoCapitalize="none"
                      />
                    </Field>
                    <Field orientation="horizontal">
                      <Checkbox
                        id={`${id}-oauth`}
                        name="oauth"
                        disabled={busy}
                        checked={config.oauth}
                        onCheckedChange={checked =>
                          setConfig({ ...config, oauth: checked === true })
                        }
                      />
                      <Label htmlFor={`${id}-oauth`}>
                        {t('control.oauth')}
                      </Label>
                    </Field>
                  </>
                ) : (
                  <>
                    <Field data-invalid={invalid === 'command'}>
                      <Label htmlFor={`${id}-command`}>
                        {t('control.command')}
                      </Label>
                      <Input
                        id={`${id}-command`}
                        name="command"
                        aria-invalid={invalid === 'command'}
                        aria-describedby={
                          invalid === 'command' ? `${id}-error` : undefined
                        }
                        value={config.command}
                        onChange={event =>
                          setConfig({ ...config, command: event.target.value })
                        }
                        required
                        maxLength={4096}
                        spellCheck={false}
                      />
                    </Field>
                    <Field data-invalid={invalid === 'args'}>
                      <Label htmlFor={`${id}-args`}>{t('control.args')}</Label>
                      <Textarea
                        id={`${id}-args`}
                        name="args"
                        className="min-h-20 font-mono text-xs"
                        value={args}
                        onChange={event => setArgs(event.target.value)}
                        required
                        spellCheck={false}
                        aria-invalid={invalid === 'args'}
                        aria-describedby={
                          invalid === 'args' ? `${id}-error` : undefined
                        }
                      />
                      <div className="flex items-center gap-2 pt-1">
                        <Input
                          value={argDraft}
                          disabled={busy}
                          placeholder={t('control.addArgPlaceholder')}
                          aria-label={t('control.addArg')}
                          className="h-8 font-mono text-xs"
                          spellCheck={false}
                          onChange={event => setArgDraft(event.target.value)}
                          onKeyDown={event => {
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              appendArg()
                            }
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy || !argDraft.trim()}
                          onClick={appendArg}
                        >
                          <Plus data-icon="inline-start" />
                          {t('control.addArg')}
                        </Button>
                      </div>
                    </Field>
                  </>
                )}
                <Field
                  data-invalid={invalid === 'headers' || invalid === 'env'}
                >
                  <Label htmlFor={`${id}-secrets`}>
                    {t(
                      config.transport === 'http'
                        ? 'control.headers'
                        : 'control.env'
                    )}
                  </Label>
                  <Textarea
                    id={`${id}-secrets`}
                    name="credentials"
                    className="min-h-20 font-mono text-xs"
                    value={config.transport === 'http' ? headers : env}
                    onChange={event =>
                      config.transport === 'http'
                        ? setHeaders(event.target.value)
                        : setEnv(event.target.value)
                    }
                    spellCheck={false}
                    aria-invalid={invalid === 'headers' || invalid === 'env'}
                    aria-describedby={`${id}-secret-help${invalid === 'headers' || invalid === 'env' ? ` ${id}-error` : ''}`}
                    placeholder='{"KEY": "value"}'
                  />
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Input
                      value={pairKey}
                      disabled={busy}
                      placeholder={t('control.pairKey')}
                      aria-label={t('control.pairKey')}
                      className="h-8 min-w-28 flex-1 font-mono text-xs"
                      spellCheck={false}
                      autoCapitalize="none"
                      onChange={event => setPairKey(event.target.value)}
                    />
                    <Input
                      value={pairValue}
                      disabled={busy}
                      placeholder={t('control.pairValue')}
                      aria-label={t('control.pairValue')}
                      className="h-8 min-w-28 flex-1 font-mono text-xs"
                      spellCheck={false}
                      autoCapitalize="none"
                      onChange={event => setPairValue(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          appendSecretPair()
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || !pairKey.trim()}
                      onClick={appendSecretPair}
                    >
                      <Plus data-icon="inline-start" />
                      {t('control.addPair')}
                    </Button>
                  </div>
                  <FieldDescription
                    id={`${id}-secret-help`}
                    className="text-xs"
                  >
                    {t('control.secretHelp')}
                  </FieldDescription>
                  {detail && (
                    <p className="text-xs text-muted-foreground">
                      {t('control.savedKeys', {
                        names:
                          (config.transport === 'http'
                            ? detail.headerNames
                            : detail.envNames
                          ).join(', ') || '—',
                      })}
                    </p>
                  )}
                </Field>
                <TargetPicker
                  value={targets}
                  disabled={busy}
                  onChange={setTargets}
                />
              </FieldGroup>
            </FieldSet>
            <p className="text-xs text-muted-foreground">
              {t('control.storageHint')}
            </p>
          </div>
          <DialogFooter className="shrink-0 flex-col border-t px-6 py-4 sm:flex-col">
            {error && (
              <FieldError ref={errorRef} id={`${id}-error`} tabIndex={-1}>
                {error}
              </FieldError>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={onClose}
              >
                {t('studio.cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && (
                  <LoaderCircle
                    className="animate-spin"
                    data-icon="inline-start"
                  />
                )}
                {t(busy ? 'control.saving' : 'control.save')}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
