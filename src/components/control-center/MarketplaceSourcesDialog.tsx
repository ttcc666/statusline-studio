import { useId, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
  FieldGroup,
  FieldLabel,
  FieldDescription,
  FieldError,
} from '@/components/ui/field'
import {
  Item,
  ItemGroup,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemActions,
} from '@/components/ui/item'
import { controlActions } from '@/lib/commands/control-center-commands'
import { marketSourcesQuery } from '@/services/control-center'
import type { GithubSource } from '@/lib/tauri-bindings'
import { parseGithubSource } from './market-source'

export function MarketplaceSourcesDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const id = useId()
  const opener = useRef<HTMLElement | null>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const queryClient = useQueryClient()
  const sources = useQuery(marketSourcesQuery)
  const [repository, setRepository] = useState('')
  const [reference, setReference] = useState('HEAD')
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event?: FormEvent, remove?: GithubSource) {
    event?.preventDefault()
    setBusy(true)
    setError('')
    try {
      const source = remove ?? parseGithubSource(repository, reference, path)
      await controlActions.saveMarketSource(source, !!remove)
      await queryClient.invalidateQueries({
        queryKey: marketSourcesQuery.queryKey,
      })
      if (!remove) {
        setRepository('')
        setPath('')
        setReference('HEAD')
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message.startsWith('market.') ? t(message) : message)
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
        showCloseButton={false}
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          opener.current?.focus()
        }}
        onInteractOutside={event => event.preventDefault()}
      >
        <DialogHeader className="border-b px-6 py-5">
          <DialogTitle>{t('market.sources')}</DialogTitle>
          <DialogDescription>{t('market.sourcesHelp')}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-6 overflow-y-auto p-6">
          <ItemGroup className="gap-2">
            {sources.data?.map(source => (
              <Item key={JSON.stringify(source)} variant="outline" size="sm">
                <ItemContent className="min-w-0">
                  <ItemTitle className="break-all">
                    {source.repository}
                  </ItemTitle>
                  <ItemDescription className="break-all">
                    {source.reference} · {source.path || '/'}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={t('market.removeSourceNamed', {
                      name: source.repository,
                    })}
                    onClick={() => void save(undefined, source)}
                  >
                    {t('market.removeSource')}
                  </Button>
                </ItemActions>
              </Item>
            ))}
          </ItemGroup>
          <form
            id={`${id}-form`}
            noValidate
            aria-label={t('market.addSource')}
            onSubmit={event => void save(event)}
            onInput={() => setError('')}
          >
            <FieldGroup>
              <Field data-invalid={!!error}>
                <FieldLabel htmlFor={`${id}-repo`}>
                  {t('market.repository')}
                </FieldLabel>
                <Input
                  id={`${id}-repo`}
                  name="repository"
                  value={repository}
                  onChange={event => setRepository(event.target.value)}
                  disabled={busy}
                  placeholder="owner/repo"
                  required
                  maxLength={1024}
                  spellCheck={false}
                  autoCapitalize="none"
                  aria-invalid={!!error}
                  aria-describedby={`${id}-error`}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-ref`}>
                  {t('market.reference')}
                </FieldLabel>
                <FieldDescription>{t('market.referenceHelp')}</FieldDescription>
                <Input
                  id={`${id}-ref`}
                  name="reference"
                  value={reference}
                  onChange={event => setReference(event.target.value)}
                  disabled={busy}
                  spellCheck={false}
                  maxLength={200}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-path`}>
                  {t('market.directory')}
                </FieldLabel>
                <Input
                  id={`${id}-path`}
                  name="path"
                  value={path}
                  onChange={event => setPath(event.target.value)}
                  disabled={busy}
                  spellCheck={false}
                  placeholder="skills"
                  maxLength={1024}
                />
              </Field>
            </FieldGroup>
          </form>
          <div ref={errorRef} tabIndex={-1} id={`${id}-error`}>
            <FieldError>
              {error || (sources.error ? String(sources.error) : '')}
            </FieldError>
          </div>
        </div>
        <DialogFooter className="border-t px-6 py-4">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('market.close')}
          </Button>
          <Button type="submit" form={`${id}-form`} disabled={busy}>
            {t(busy ? 'market.saving' : 'market.addSource')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
