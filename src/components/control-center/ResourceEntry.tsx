import { useContext } from 'react'
import { ControlScopeContext } from './scope-context'
import { useTranslation } from 'react-i18next'
import {
  BookOpen,
  ChevronDown,
  FolderOpen,
  Pencil,
  Plug,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item'
import type { Cli, ResourceSummary } from '@/lib/tauri-bindings'
import { controlActions } from '@/lib/commands/control-center-commands'
import { toast } from 'sonner'
import { TargetPicker } from './TargetPicker'
import { CopyControlValue } from './CopyControlValue'

export function ResourceEntry({
  resource,
  locked,
  onEdit,
  onRemove,
  onTargets,
}: {
  resource: ResourceSummary
  locked: boolean
  onEdit: () => void
  onRemove: () => void
  onTargets: (targets: Cli[]) => void
}) {
  const { t } = useTranslation()
  const scope = useContext(ControlScopeContext)
  const origin = resource.origin
  const upstream = resource.kind === 'skill' && origin?.id.startsWith('github:')
  const deployed = resource.statuses.some(item =>
    ['deployed', 'update_pending', 'remove_pending', 'conflict'].includes(
      item.state
    )
  )
  return (
    <Item role="listitem" variant="outline" size="sm" className="bg-card">
      <ItemMedia variant="icon">
        {resource.kind === 'mcp' ? <Plug /> : <BookOpen />}
      </ItemMedia>
      <ItemContent className="min-w-40">
        <ItemTitle className="max-w-full wrap-anywhere">
          {resource.name}
        </ItemTitle>
        <ItemDescription className="text-xs">
          {t('control.revision', { revision: resource.revision })}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          size="sm"
          variant="ghost"
          disabled={locked}
          aria-label={t(
            resource.kind === 'mcp'
              ? 'control.editNamed'
              : upstream
                ? 'skillUpdate.checkNamed'
                : 'control.updateNamed',
            { name: resource.name }
          )}
          onClick={onEdit}
        >
          {resource.kind === 'mcp' ? (
            <Pencil />
          ) : upstream ? (
            <RefreshCw />
          ) : (
            <FolderOpen />
          )}
          {t(
            resource.kind === 'mcp'
              ? 'control.edit'
              : upstream
                ? 'skillUpdate.check'
                : 'control.update'
          )}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              aria-disabled={locked || deployed}
              className="hover:bg-destructive/10 hover:text-destructive aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-current"
              aria-label={t('control.deleteNamed', { name: resource.name })}
              onClick={() => {
                if (!locked && !deployed) onRemove()
              }}
            >
              <Trash2 />
            </Button>
          </TooltipTrigger>
          <TooltipContent className="max-w-72">
            {deployed
              ? t('control.removeHelp')
              : t('control.deleteNamed', { name: resource.name })}
          </TooltipContent>
        </Tooltip>
      </ItemActions>
      <div className="flex w-full flex-wrap items-start gap-2">
        {origin && (
          <Button
            variant="link"
            size="sm"
            onClick={() =>
              void controlActions
                .openMarketSource(origin.url)
                .catch(cause => toast.error(String(cause)))
            }
          >
            {t('market.original')}
          </Button>
        )}
        <details className="group/resource min-w-0 flex-1">
          <Button asChild variant="ghost" size="sm">
            <summary className="list-none [&::-webkit-details-marker]:hidden">
              <ChevronDown
                data-icon="inline-start"
                className="group-open/resource:rotate-180"
              />
              {t('control.resourceDetails')}
            </summary>
          </Button>
          <dl className="flex flex-col gap-3 py-3 text-sm">
            {resource.kind === 'skill' && (
              <div>
                <dt className="text-muted-foreground">
                  {t('control.contents')}
                </dt>
                <dd>{t('control.fileCount', { count: resource.files })}</dd>
              </div>
            )}
            {origin && (
              <div>
                <dt className="text-muted-foreground">
                  {t('control.sourceVersion')}
                </dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <code dir="ltr" className="break-all select-text">
                    {origin.version}
                  </code>
                  <CopyControlValue
                    value={origin.version}
                    label={t('control.copyVersion')}
                  />
                </dd>
              </div>
            )}
            {resource.source && (
              <div>
                <dt className="text-muted-foreground">
                  {t('control.sourcePath')}
                </dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <code dir="ltr" className="break-all select-text">
                    {resource.source}
                  </code>
                  <CopyControlValue
                    value={resource.source}
                    label={t('control.copyPath')}
                  />
                </dd>
              </div>
            )}
            <div>
              <dt className="text-muted-foreground">
                {t('control.identifier')}
              </dt>
              <dd className="break-all select-text">{resource.id}</dd>
            </div>
          </dl>
        </details>
      </div>
      {resource.oauth && (
        <p className="w-full text-sm text-muted-foreground">
          {t('control.oauthPending')}
        </p>
      )}
      <ItemFooter>
        <TargetPicker
          sharedSkill={!!scope && resource.kind === 'skill'}
          value={resource.targets}
          statuses={resource.statuses}
          disabled={locked}
          onChange={onTargets}
        />
      </ItemFooter>
    </Item>
  )
}
