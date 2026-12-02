import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useUIStore } from '@/store/ui-store'
import { usePlatform } from '@/hooks/use-platform'
import { formatShortcut } from '@/lib/platform-strings'
import { executeCommand, useCommandContext } from '@/lib/commands'
import {
  Command as CommandIcon,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelRightClose,
  Settings,
} from 'lucide-react'

/**
 * Left-side toolbar actions (sidebar toggle).
 * Place this after window controls on macOS, or at the start on Windows/Linux.
 */
export function TitleBarLeftActions() {
  const { t } = useTranslation()
  const platform = usePlatform()
  const leftSidebarVisible = useUIStore(state => state.leftSidebarVisible)
  const toggleLeftSidebar = useUIStore(state => state.toggleLeftSidebar)
  const label = t(
    leftSidebarVisible ? 'titlebar.hideLeftSidebar' : 'titlebar.showLeftSidebar'
  )

  return (
    <div className="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            onClick={toggleLeftSidebar}
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-foreground/75 hover:text-foreground"
            aria-label={label}
          >
            {leftSidebarVisible ? (
              <PanelLeftClose className="size-3.5" />
            ) : (
              <PanelLeft className="size-3.5" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {label} ({formatShortcut(platform, '1')})
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

/**
 * Right-side toolbar actions (command palette, settings, preview toggle).
 * Place this before window controls on Windows, or at the end on macOS/Linux.
 */
export function TitleBarRightActions() {
  const { t } = useTranslation()
  const platform = usePlatform()
  const showPreviewAction = useUIStore(
    state => state.studioView === 'statusline'
  )
  const rightSidebarVisible = useUIStore(state => state.rightSidebarVisible)
  const toggleRightSidebar = useUIStore(state => state.toggleRightSidebar)
  const toggleCommandPalette = useUIStore(state => state.toggleCommandPalette)
  const commandContext = useCommandContext()

  const handleOpenPreferences = async () => {
    const result = await executeCommand('open-preferences', commandContext)
    if (!result.success && result.error) {
      commandContext.showToast(result.error, 'error')
    }
  }

  const previewLabel = t(
    rightSidebarVisible
      ? 'titlebar.hideRightSidebar'
      : 'titlebar.showRightSidebar'
  )

  return (
    <div className="flex items-center gap-0.5 pe-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            onClick={toggleCommandPalette}
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-foreground/75 hover:text-foreground"
            aria-label={t('commandPalette.title')}
          >
            <CommandIcon className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {t('commandPalette.title')} ({formatShortcut(platform, 'K')})
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            onClick={handleOpenPreferences}
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-foreground/75 hover:text-foreground"
            aria-label={t('titlebar.settings')}
          >
            <Settings className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {t('titlebar.settings')} ({formatShortcut(platform, ',')})
        </TooltipContent>
      </Tooltip>

      {showPreviewAction && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              onClick={toggleRightSidebar}
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-foreground/75 hover:text-foreground"
              aria-label={previewLabel}
            >
              {rightSidebarVisible ? (
                <PanelRightClose className="size-3.5" />
              ) : (
                <PanelRight className="size-3.5" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {previewLabel} ({formatShortcut(platform, '2')})
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

interface TitleBarTitleProps {
  title?: string
}

/**
 * Centered title for the title bar.
 * Uses absolute positioning to stay centered regardless of other content.
 */
export function TitleBarTitle({
  title = 'Statusline Studio',
}: TitleBarTitleProps) {
  return (
    <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
      <span className="text-xs font-semibold tracking-tight text-foreground/80">
        {title}
      </span>
    </div>
  )
}

/**
 * Combined toolbar content for simple layouts.
 * Use this for Linux or when you want all toolbar items in one fragment.
 *
 * For more control, use TitleBarLeftActions, TitleBarRightActions, and TitleBarTitle separately.
 */
export function TitleBarContent({
  title = 'Statusline Studio',
}: TitleBarTitleProps) {
  return (
    <>
      <TitleBarLeftActions />
      <TitleBarTitle title={title} />
      <TitleBarRightActions />
    </>
  )
}
