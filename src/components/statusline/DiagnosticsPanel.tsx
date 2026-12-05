import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  CheckCircle2,
  LoaderCircle,
  MinusCircle,
  TriangleAlert,
  XCircle,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field, FieldLabel } from '@/components/ui/field'
import { commands, unwrapResult, type Cli } from '@/lib/tauri-bindings'
import { generateOutput, type Draft } from '@/lib/statusline/model'
import {
  diagnosticRows,
  parsePayload,
  payloadLimit,
  payloadCapabilities,
} from '@/lib/statusline/payload'
import type { Token } from '@/lib/statusline/preview'

const checkMeta = {
  passed: { icon: CheckCircle2, variant: 'success' },
  failed: { icon: XCircle, variant: 'destructive' },
  missing: { icon: TriangleAlert, variant: 'warning' },
  not_applicable: { icon: MinusCircle, variant: 'secondary' },
} as const

export function DiagnosticsPanel({
  cli,
  draft,
  onPreview,
}: {
  cli: Cli
  draft: Draft
  onPreview: (rows: Token[][] | null, renderedDraft?: Draft) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [payload, setPayload] = useState('')
  const [inputError, setInputError] = useState('')
  const native = cli === 'codex' && draft.mode === 'native'
  const environment = useMutation({
    mutationFn: async () =>
      unwrapResult(await commands.diagnoseStatusline(cli)),
  })
  const run = useMutation({
    mutationFn: async () => {
      const parsed = parsePayload(cli, payload)
      const script = generateOutput(cli, draft).request.script
      if (!script) throw new Error(t('studio.diagnosticNative'))
      const result = unwrapResult(
        await commands.runStatuslineDiagnostic(
          cli,
          script,
          JSON.stringify(parsed),
          draft.sim.columns,
          draft.sim.terminalLines
        )
      )
      if (!result.success)
        throw new Error(result.stderr || t('studio.diagnosticFailed'))
      return {
        ...result,
        draft,
        compatibility:
          cli === 'codex'
            ? (JSON.parse(result.stdout) as { compatibility?: string })
                .compatibility
            : null,
        capabilities: payloadCapabilities(cli, parsed),
      }
    },
    onSuccess: result =>
      onPreview(diagnosticRows(cli, result.stdout), result.draft),
  })
  const capture = useMutation({
    mutationFn: async (action: 'start' | 'poll' | 'cancel') =>
      unwrapResult(await commands.captureStatusline(cli, action)),
    onSuccess: result => {
      if (result.sample) {
        setPayload(result.sample)
        onPreview(null)
      }
    },
  })
  const exportSample = useMutation({
    mutationFn: async () => {
      const redacted = parsePayload(cli, payload, true)
      return unwrapResult(
        await commands.exportStatuslineSource(
          `statusline-${cli}-sample.json`,
          JSON.stringify(redacted, null, 2) + '\n'
        )
      )
    },
  })
  const importFile = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > payloadLimit) throw new Error('Payload exceeds 256 KiB')
      const text = await file.text()
      parsePayload(cli, text)
      return text
    },
    onSuccess: text => {
      setPayload(text)
      setInputError('')
      onPreview(null)
    },
  })
  const busy =
    run.isPending ||
    environment.isPending ||
    capture.isPending ||
    exportSample.isPending ||
    importFile.isPending
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted-foreground">
        {t('studio.diagnosticHelp')}
      </p>
      {run.data?.compatibility === 'plain-text' && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('studio.codex.compatibility')}
        </p>
      )}
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => environment.mutate()}
      >
        {environment.isPending && (
          <LoaderCircle className="animate-spin" data-icon="inline-start" />
        )}
        {t('studio.checkEnvironment')}
      </Button>
      {environment.data && (
        <ul className="space-y-2 text-xs">
          {environment.data.map(check => {
            const status = check.status as keyof typeof checkMeta
            const meta = checkMeta[status] ?? checkMeta.not_applicable
            const StatusIcon = meta.icon
            return (
              <li key={check.name} className="rounded-lg border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="font-medium">{check.name}</strong>
                  <Badge variant={meta.variant}>
                    <StatusIcon aria-hidden="true" />
                    {t(`studio.check.${status}`)}
                  </Badge>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap break-all text-muted-foreground">
                  {check.detail}
                </p>
              </li>
            )
          })}
        </ul>
      )}
      <Field className="gap-2">
        <FieldLabel htmlFor={`${id}-file`}>
          {t('studio.importPayload')}
        </FieldLabel>
        <Input
          id={`${id}-file`}
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={event => {
            const file = event.target.files?.[0]
            if (file) importFile.mutate(file)
          }}
        />
      </Field>
      <Field className="gap-2">
        <FieldLabel htmlFor={id}>{t('studio.payload')}</FieldLabel>
        <Textarea
          id={id}
          className="min-h-48 font-mono"
          spellCheck={false}
          disabled={busy}
          value={payload}
          aria-invalid={Boolean(inputError)}
          aria-describedby={inputError ? `${id}-error` : undefined}
          onChange={event => {
            setPayload(event.target.value)
            onPreview(null)
          }}
          onBlur={() => {
            try {
              if (payload.trim()) parsePayload(cli, payload)
              setInputError('')
            } catch (error) {
              setInputError(String(error))
            }
          }}
        />
        {inputError && (
          <p
            id={`${id}-error`}
            role="alert"
            className="text-xs text-destructive"
          >
            {inputError}
          </p>
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy || native || !payload.trim()}
          onClick={() => run.mutate()}
        >
          {run.isPending && (
            <LoaderCircle className="animate-spin" data-icon="inline-start" />
          )}
          {t('studio.runDiagnostic')}
        </Button>
        <Button
          variant="outline"
          disabled={busy || !payload.trim()}
          onClick={() => exportSample.mutate()}
        >
          {t('studio.exportSample')}
        </Button>
        <Button variant="ghost" onClick={() => onPreview(null)}>
          {t('studio.useSimulation')}
        </Button>
      </div>
      {native && (
        <p className="text-xs text-muted-foreground">
          {t('studio.diagnosticNative')}
        </p>
      )}
      {run.data?.stderr && (
        <pre className="rounded-md border bg-muted/40 p-3 whitespace-pre-wrap break-all font-mono text-xs">
          {run.data.stderr}
        </pre>
      )}
      {run.data && (
        <ul className="space-y-1.5 rounded-lg border bg-card p-3 text-xs">
          {run.data.capabilities.map(item => (
            <li
              key={item.field}
              className="flex flex-wrap items-center justify-between gap-2 break-all"
            >
              <code className="font-mono">{item.field}</code>
              <Badge variant={item.provided ? 'success' : 'warning'}>
                {item.provided ? (
                  <CheckCircle2 aria-hidden="true" />
                ) : (
                  <TriangleAlert aria-hidden="true" />
                )}
                {t(
                  item.provided ? 'studio.check.passed' : 'studio.check.missing'
                )}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-3 rounded-md border p-3">
        <p className="text-xs">{t('studio.captureHelp')}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || native}
            onClick={() => capture.mutate('start')}
          >
            {t('studio.captureOnce')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => capture.mutate('poll')}
          >
            {t('studio.captureRefresh')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => capture.mutate('cancel')}
          >
            {t('studio.cancel')}
          </Button>
        </div>
        {capture.data && (
          <p role="status" className="break-all text-xs">
            {t(
              `studio.capture.${capture.data.state as 'idle' | 'pending' | 'working' | 'captured' | 'cancelled' | 'expired' | 'failed'}`
            )}{' '}
            · {capture.data.source}
            {capture.data.detail && ` · ${capture.data.detail}`}
          </p>
        )}
      </div>
      {[
        environment.error,
        run.error,
        capture.error,
        exportSample.error,
        importFile.error,
      ]
        .filter(Boolean)
        .map((error, index) => (
          <p
            key={index}
            role="alert"
            className="break-all text-xs text-destructive"
          >
            {String(error)}
          </p>
        ))}
    </div>
  )
}
