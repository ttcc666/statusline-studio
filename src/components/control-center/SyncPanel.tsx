import { useTranslation } from 'react-i18next'
import { CheckCircle2, RefreshCw, RotateCcw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { Separator } from '@/components/ui/separator'
import { cliNames } from '@/lib/statusline/model'
import type { ControlStatus, ResourceSummary } from '@/lib/tauri-bindings'

export function SyncPanel({
  pending,
  data,
  locked,
  restoreDisabled,
  onReview,
  onRestore,
}: {
  pending: ResourceSummary[]
  data: ControlStatus
  locked: boolean
  restoreDisabled: boolean
  onReview: () => void
  onRestore: () => void
}) {
  const { t } = useTranslation()
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-semibold tracking-tight">
          {t('control.syncTab')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t('control.syncDescription')}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="font-medium">
            {t('control.pendingTitle', { count: pending.length })}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t('control.syncScope')}
          </p>
        </div>
        <Button disabled={locked} onClick={onReview}>
          <RefreshCw />
          {t('control.review')}
        </Button>
      </div>
      {pending.length ? (
        <ItemGroup className="gap-2">
          {pending.map(resource => (
            <Item key={resource.id} role="listitem" variant="outline">
              <ItemContent>
                <ItemTitle className="break-all">
                  {resource.name}
                  <Badge variant="outline">
                    {resource.kind === 'mcp' ? 'MCP' : 'Skill'}
                  </Badge>
                </ItemTitle>
                <ItemDescription className="text-xs">
                  {t('control.revision', { revision: resource.revision })}
                </ItemDescription>
              </ItemContent>
              <div className="flex w-full flex-wrap gap-2">
                {resource.statuses
                  .filter(
                    item =>
                      item.state !== 'inactive' && item.state !== 'deployed'
                  )
                  .map(item => (
                    <Badge
                      key={item.cli}
                      variant={
                        item.state === 'conflict'
                          ? 'destructive'
                          : item.state === 'remove_pending'
                            ? 'warning'
                            : 'info'
                      }
                    >
                      {cliNames[item.cli]} · {t(`control.state.${item.state}`)}
                    </Badge>
                  ))}
              </div>
            </Item>
          ))}
        </ItemGroup>
      ) : (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CheckCircle2 />
            </EmptyMedia>
            <EmptyTitle>{t('control.noPending')}</EmptyTitle>
            <EmptyDescription>{t('control.preflightHelp')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <Separator />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex max-w-lg flex-col gap-2">
          <h3 className="font-medium">{t('control.restoreTitle')}</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t(
              data.recoveryPending
                ? 'control.recoveryHelp'
                : data.canRestore
                  ? 'control.restoreHelp'
                  : 'control.noBackup'
            )}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={restoreDisabled}
          onClick={onRestore}
        >
          <RotateCcw />
          {t(data.recoveryPending ? 'control.recover' : 'control.restore')}
        </Button>
      </div>
    </section>
  )
}
