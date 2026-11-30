import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { ControlScopeContext } from './scope-context'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ExternalLink, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Field,
  FieldLabel,
  FieldGroup,
  FieldDescription,
  FieldError,
} from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemActions,
  ItemGroup,
} from '@/components/ui/item'
import { Skeleton } from '@/components/ui/skeleton'
import { controlActions } from '@/lib/commands/control-center-commands'
import type {
  Cli,
  MarketEntry,
  MarketReference,
  ResourceSummary,
} from '@/lib/tauri-bindings'
import { TargetPicker } from './TargetPicker'

export function MarketplaceInstallDialog({
  entry,
  resources,
  onClose,
  onSaved,
}: {
  entry: MarketEntry & { reference: MarketReference }
  resources: ResourceSummary[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { t } = useTranslation()
  const scope = useContext(ControlScopeContext)
  const id = useId()
  const opener = useRef<HTMLElement | null>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const running = useRef<string | null>(null)
  const mounted = useRef(true)
  const [reference, setReference] = useState(entry.reference)
  const knownInstalled = resources.find(
    resource =>
      resource.origin &&
      (resource.origin.id === entry.id ||
        resource.origin.discoveryId === entry.id)
  )
  const detail = useQuery({
    queryKey: ['control-market-detail', reference],
    queryFn: () => controlActions.marketDetail(reference),
    retry: false,
    staleTime: 5 * 60 * 1000,
    enabled: !knownInstalled,
  })
  const [name, setName] = useState(
    entry.name
      .replace(/^.*\//, '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .slice(0, 64)
  )
  const [targets, setTargets] = useState<Cli[]>(['agy', 'claude', 'codex'])
  const [choiceId, setChoiceId] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [oauth, setOauth] = useState(false)
  const [downloadId, setDownloadId] = useState<string | null>(null)
  const [binding, setBinding] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState('')
  const [invalid, setInvalid] = useState<string | null>(null)
  const data = detail.data
  const choice =
    data?.choices.find(item => item.id === choiceId) ??
    data?.choices.find(item => !item.problem)
  const installed =
    knownInstalled ??
    (data && resources.find(resource => resource.origin?.id === data.entry.id))
  const canInstall =
    installed ||
    (data &&
      !data.candidates.length &&
      (data.skill || (choice && !choice.problem)))
  const busy = binding || downloadId !== null

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (running.current)
        void controlActions.cancelDownload(running.current).catch(console.error)
    }
  }, [])

  function showError(cause: unknown) {
    setError(cause instanceof Error ? cause.message : String(cause))
    requestAnimationFrame(() => errorRef.current?.focus())
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (installed) {
      setBinding(true)
      try {
        await controlActions.targets(
          installed.id,
          installed.revision,
          targets,
          scope
        )
        await onSaved()
      } catch (cause) {
        showError(cause)
      } finally {
        setBinding(false)
      }
      return
    }
    const invalidInput =
      event.currentTarget.querySelector<HTMLInputElement>('input:invalid')
    if (invalidInput) {
      setInvalid(invalidInput.name)
      showError(t('market.invalidField'))
      return
    }
    if (!data?.entry.reference || !canInstall) return
    const requestId = crypto.randomUUID()
    running.current = requestId
    setDownloadId(requestId)
    try {
      await controlActions.installMarket(
        {
          reference: data.entry.reference,
          discoveryId: entry.id,
          name,
          targets,
          choice: choice?.id ?? '',
          values: Object.fromEntries(
            (choice?.fields ?? []).map(field => [
              field.key,
              values[field.key] ?? field.defaultValue,
            ])
          ),
          oauth,
          downloadId: requestId,
        },
        scope
      )
      running.current = null
      if (mounted.current) {
        setValues({})
        await onSaved()
      }
    } catch (cause) {
      if (mounted.current) showError(cause)
    } finally {
      running.current = null
      if (mounted.current) {
        setDownloadId(null)
        setCancelling(false)
      }
    }
  }

  async function cancel() {
    if (!downloadId) {
      onClose()
      return
    }
    setCancelling(true)
    try {
      await controlActions.cancelDownload(downloadId)
    } catch (cause) {
      setCancelling(false)
      showError(cause)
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
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
        onInteractOutside={event => event.preventDefault()}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          opener.current?.focus()
        }}
      >
        <DialogHeader className="shrink-0 border-b px-6 py-5">
          <DialogTitle id={`${id}-title`}>{entry.name}</DialogTitle>
          <DialogDescription>
            {t(installed ? 'project.reuseHelp' : 'market.installHelp')}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={event => void submit(event)}
          aria-labelledby={`${id}-title`}
          className="flex min-h-0 flex-col"
          onInput={() => {
            setError('')
            setInvalid(null)
          }}
        >
          <div className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain p-6">
            {!installed && detail.isPending && (
              <Skeleton className="h-40 w-full" />
            )}
            {!installed && detail.error && (
              <Alert variant="destructive">
                <AlertDescription>
                  {String(detail.error)}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void detail.refetch()}
                  >
                    {t('market.retry')}
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            {installed && (
              <FieldGroup>
                <p className="text-sm font-medium">{installed.name}</p>
                <TargetPicker
                  sharedSkill={!!scope && installed.kind === 'skill'}
                  value={targets}
                  onChange={setTargets}
                  disabled={busy}
                />
              </FieldGroup>
            )}
            {!installed && data && (
              <>
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-muted-foreground">
                    {data.entry.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="secondary"
                      className="max-w-full break-all whitespace-normal"
                    >
                      {data.entry.version}
                    </Badge>
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() =>
                        void controlActions
                          .openMarketSource(data.entry.url)
                          .catch(showError)
                      }
                    >
                      <ExternalLink data-icon="inline-start" />
                      {t('market.original')}
                    </Button>
                  </div>
                </div>
                {data.candidates.length > 0 && (
                  <ItemGroup className="gap-2">
                    {data.candidates.map(candidate => (
                      <Item key={candidate.id} variant="outline">
                        <ItemContent className="min-w-0">
                          <ItemTitle>{candidate.name}</ItemTitle>
                          <ItemDescription className="break-all">
                            {candidate.description}
                          </ItemDescription>
                        </ItemContent>
                        <ItemActions>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={!candidate.reference}
                            onClick={() => {
                              if (candidate.reference)
                                setReference(candidate.reference)
                            }}
                          >
                            {t('market.selectDirectory')}
                          </Button>
                        </ItemActions>
                      </Item>
                    ))}
                  </ItemGroup>
                )}
                {!data.candidates.length && (
                  <FieldGroup>
                    <Field data-invalid={invalid === 'name'}>
                      <FieldLabel htmlFor={`${id}-name`}>
                        {t('control.name')} *
                      </FieldLabel>
                      <Input
                        id={`${id}-name`}
                        name="name"
                        required
                        maxLength={64}
                        pattern="[a-zA-Z0-9._-]+"
                        value={name}
                        onChange={event => setName(event.target.value)}
                        disabled={busy || !!installed}
                        spellCheck={false}
                        aria-invalid={invalid === 'name'}
                        aria-describedby={
                          invalid === 'name' ? `${id}-error` : undefined
                        }
                      />
                    </Field>
                    {!data.skill && (
                      <Field>
                        <FieldLabel htmlFor={`${id}-method`}>
                          {t('market.method')}
                        </FieldLabel>
                        <Select
                          value={choice?.id ?? ''}
                          onValueChange={value => {
                            setChoiceId(value)
                            setValues({})
                            setOauth(false)
                            setError('')
                          }}
                          disabled={busy || !!installed}
                        >
                          <SelectTrigger id={`${id}-method`} className="w-full">
                            <SelectValue placeholder={t('market.noMethod')} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {data.choices.map(item => (
                                <SelectItem key={item.id} value={item.id}>
                                  {item.label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                    )}
                    {choice?.problem && (
                      <Alert variant="destructive">
                        <AlertDescription>{choice.problem}</AlertDescription>
                      </Alert>
                    )}
                    {!data.skill && !data.choices.length && (
                      <Alert>
                        <AlertDescription>
                          {t('market.noMethod')}
                        </AlertDescription>
                      </Alert>
                    )}
                    {choice?.config && (
                      <>
                        <FieldDescription>
                          {t(
                            choice.config.transport === 'http'
                              ? 'market.remoteHelp'
                              : 'market.packageHelp'
                          )}
                        </FieldDescription>
                        <pre className="max-h-36 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap break-all">
                          {choice.config.transport === 'http'
                            ? choice.config.url
                            : `${choice.config.command} ${choice.config.args.map(arg => JSON.stringify(arg)).join(' ')}`}
                        </pre>
                      </>
                    )}
                    {choice?.fields.map(field => (
                      <Field
                        key={field.key}
                        data-invalid={invalid === field.key}
                      >
                        <FieldLabel htmlFor={`${id}-${field.key}`}>
                          {field.label}
                          {field.required && ' *'}
                        </FieldLabel>
                        <FieldDescription id={`${id}-${field.key}-help`}>
                          {field.description}
                        </FieldDescription>
                        <Input
                          id={`${id}-${field.key}`}
                          name={field.key}
                          type={field.secret ? 'password' : 'text'}
                          autoComplete={field.secret ? 'new-password' : 'off'}
                          value={values[field.key] ?? field.defaultValue}
                          onChange={event =>
                            setValues({
                              ...values,
                              [field.key]: event.target.value,
                            })
                          }
                          disabled={busy}
                          required={field.required}
                          maxLength={8192}
                          spellCheck={false}
                          aria-invalid={invalid === field.key}
                          aria-describedby={`${id}-${field.key}-help${invalid === field.key ? ` ${id}-error` : ''}`}
                        />
                        {!!field.choices.length && (
                          <FieldDescription>
                            {t('market.allowedValues', {
                              values: field.choices.join(', '),
                            })}
                          </FieldDescription>
                        )}
                      </Field>
                    ))}
                    {choice?.config?.transport === 'http' && (
                      <Field orientation="horizontal">
                        <Checkbox
                          id={`${id}-oauth`}
                          checked={oauth}
                          onCheckedChange={checked =>
                            setOauth(checked === true)
                          }
                          disabled={busy}
                        />
                        <FieldLabel htmlFor={`${id}-oauth`}>
                          {t('control.oauth')}
                        </FieldLabel>
                      </Field>
                    )}
                    {data.skill && (
                      <>
                        <Alert>
                          <AlertDescription>
                            {t('market.skillDependencies')}
                          </AlertDescription>
                        </Alert>
                        <Tabs defaultValue="content">
                          <TabsList
                            className="group-data-[orientation=vertical]/tabs:h-9 group-data-[orientation=vertical]/tabs:flex-row"
                            aria-label={t('market.preview')}
                          >
                            <TabsTrigger
                              value="content"
                              className="group-data-[orientation=vertical]/tabs:w-auto group-data-[orientation=vertical]/tabs:justify-center"
                            >
                              SKILL.md
                            </TabsTrigger>
                            <TabsTrigger
                              value="files"
                              className="group-data-[orientation=vertical]/tabs:w-auto group-data-[orientation=vertical]/tabs:justify-center"
                            >
                              {t('market.files', {
                                count: data.skill.files.length,
                              })}
                            </TabsTrigger>
                          </TabsList>
                          <TabsContent
                            value="content"
                            className="data-[state=inactive]:hidden"
                          >
                            <pre className="max-h-64 overflow-auto rounded-md bg-muted p-4 text-xs whitespace-pre-wrap break-words">
                              {data.skill.content}
                            </pre>
                          </TabsContent>
                          <TabsContent
                            value="files"
                            className="data-[state=inactive]:hidden"
                          >
                            <p className="mb-2 text-xs text-muted-foreground">
                              {t('market.downloadSize', {
                                size: (data.skill.bytes / 1024).toFixed(1),
                              })}
                            </p>
                            <ul className="max-h-64 overflow-auto rounded-md bg-muted p-4 font-mono text-xs">
                              {data.skill.files.map(file => (
                                <li key={file} className="break-all">
                                  {file}
                                </li>
                              ))}
                            </ul>
                          </TabsContent>
                        </Tabs>
                      </>
                    )}
                    <TargetPicker
                      sharedSkill={!!scope && !!data.skill}
                      value={targets}
                      onChange={setTargets}
                      disabled={busy}
                    />
                  </FieldGroup>
                )}
              </>
            )}
            <div ref={errorRef} tabIndex={-1} id={`${id}-error`}>
              <FieldError>{error}</FieldError>
            </div>
            {busy && (
              <p role="status" className="text-sm text-muted-foreground">
                {t(
                  installed
                    ? 'project.saving'
                    : cancelling
                      ? 'market.cancelling'
                      : 'market.downloading'
                )}
              </p>
            )}
            {installed && (
              <Alert>
                <AlertDescription>{t('control.inLibrary')}</AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter className="shrink-0 border-t px-6 py-4">
            <Button
              type="button"
              variant="outline"
              disabled={cancelling || (busy && !!installed)}
              onClick={() => void cancel()}
            >
              {t(downloadId ? 'market.cancelDownload' : 'market.cancel')}
            </Button>
            <Button type="submit" disabled={busy || !canInstall}>
              {busy && (
                <LoaderCircle
                  className="animate-spin"
                  data-icon="inline-start"
                />
              )}
              {t(
                installed
                  ? 'project.installExisting'
                  : data?.skill
                    ? 'market.download'
                    : 'market.configure'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
