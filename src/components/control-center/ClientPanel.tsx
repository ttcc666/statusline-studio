import { useTranslation } from 'react-i18next'
import { Monitor, ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item'
import { cliNames } from '@/lib/statusline/model'
import type { ClientVersion, ControlStatus } from '@/lib/tauri-bindings'

export function ClientPanel({
  targets,
  versions,
  disabled,
  onDetect,
}: {
  targets: ControlStatus['targets']
  versions: ClientVersion[]
  disabled: boolean
  onDetect: () => void
}) {
  const { t } = useTranslation()
  const activation = {
    agy: 'control.activationAgy',
    claude: 'control.activationClaude',
    codex: 'control.activationCodex',
  }
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-xl font-semibold tracking-tight">
            {t('control.clientsTab')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('control.clientsDescription')}
          </p>
        </div>
        <Button variant="outline" disabled={disabled} onClick={onDetect}>
          <ScanLine />
          {t('control.detect')}
        </Button>
      </div>
      <ItemGroup aria-label={t('control.clients')} className="gap-4">
        {targets.map(target => {
          const version = versions.find(item => item.cli === target.cli)
          return (
            <Item
              key={target.cli}
              role="listitem"
              variant="outline"
              className="bg-card"
            >
              <ItemMedia variant="icon">
                <Monitor />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{cliNames[target.cli]}</ItemTitle>
                <ItemDescription className="text-xs">
                  {version?.version ??
                    version?.error ??
                    t('control.versionUnknown')}
                </ItemDescription>
              </ItemContent>
              <dl className="grid w-full grid-cols-[5rem_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
                <dt className="text-muted-foreground">
                  {t('control.mcpPath')}
                </dt>
                <dd
                  dir="ltr"
                  className="break-all font-mono text-xs leading-relaxed select-text"
                >
                  {target.mcpPath}
                </dd>
                <dt className="text-muted-foreground">
                  {t('control.skillsPath')}
                </dt>
                <dd
                  dir="ltr"
                  className="break-all font-mono text-xs leading-relaxed select-text"
                >
                  {target.skillsPath}
                </dd>
              </dl>
              {target.error && (
                <p role="alert" className="w-full text-sm text-destructive">
                  {target.error}
                </p>
              )}
              <p className="w-full border-t pt-3 text-xs leading-relaxed text-muted-foreground">
                {t(activation[target.cli])}
              </p>
            </Item>
          )
        })}
      </ItemGroup>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t('control.activationHelp')}
      </p>
    </section>
  )
}
