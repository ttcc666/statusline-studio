import { useContext } from 'react'
import { ControlScopeContext } from './scope-context'
import { useTranslation } from 'react-i18next'
import {
  BookOpen,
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
    <Item role="listitem" variant="outline" className="bg-card">
      <ItemMedia variant="icon">
        {resource.kind === 'mcp' ? <Plug /> : <BookOpen />}
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="break-all">{resource.name}</ItemTitle>
        <ItemDescription className="text-xs">
          {t('control.revision', { revision: resource.revision })}
          {resource.kind === 'skill' &&
            ` · ${t('control.fileCount', { count: resource.files })}`}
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
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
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
      {origin && (
        <div className="flex w-full flex-wrap items-center gap-2 text-xs text-muted-foreground">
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
          <span className="break-all">{origin.version}</span>
        </div>
      )}
      {(resource.source || resource.oauth) && (
        <div className="flex w-full flex-col gap-1 text-xs text-muted-foreground">
          {resource.source && (
            <p className="break-all font-mono select-text">{resource.source}</p>
          )}
          {resource.oauth && <p>{t('control.oauthPending')}</p>}
        </div>
      )}
      <ItemFooter className="border-t pt-3">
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
