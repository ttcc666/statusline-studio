import { TitleBar } from '@/components/titlebar/TitleBar'
import { MainWindowContent } from './MainWindowContent'
import { CommandPalette } from '@/components/command-palette/CommandPalette'
import { PreferencesDialog } from '@/components/preferences/PreferencesDialog'
import { Toaster, toast } from 'sonner'
import { Copy, Terminal } from 'lucide-react'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { useTheme } from '@/hooks/use-theme'
import { usePlatform } from '@/hooks/use-platform'
import { useMainWindowEventListeners } from '@/hooks/useMainWindowEventListeners'
import { useTranslation } from 'react-i18next'
import { useUIStore } from '@/store/ui-store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export function MainWindow() {
  const { resolvedTheme } = useTheme()
  const platform = usePlatform()
  const { t } = useTranslation()
  const aboutOpen = useUIStore(state => state.aboutOpen)
  const setAboutOpen = useUIStore(state => state.setAboutOpen)

  // Set up global event listeners (keyboard shortcuts, etc.)
  useMainWindowEventListeners()

  const copyVersion = () => {
    void writeText(`Statusline Studio ${__APP_VERSION__} (${platform})`).then(
      () => toast.success(t('control.copied')),
      error => toast.error(String(error))
    )
  }

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden rounded-[var(--app-corner-radius)] bg-background">
      <TitleBar title="Statusline Studio" />

      <MainWindowContent />

      {/* Global UI Components (hidden until triggered) */}
      <CommandPalette />
      <PreferencesDialog />
      <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-accent text-accent-foreground">
                <Terminal className="size-5" aria-hidden="true" />
              </div>
              <div className="flex flex-col gap-1">
                <DialogTitle className="flex items-center gap-2">
                  <span>Statusline Studio</span>
                  <Badge variant="secondary" className="font-mono">
                    v{__APP_VERSION__}
                  </Badge>
                </DialogTitle>
                <DialogDescription>{t('about.description')}</DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border bg-muted/40 p-3 text-xs">
            <dt className="text-muted-foreground">{t('about.version')}</dt>
            <dd className="font-mono select-text">{__APP_VERSION__}</dd>
            <dt className="text-muted-foreground">{t('about.platform')}</dt>
            <dd className="font-mono capitalize">{platform}</dd>
            <dt className="text-muted-foreground">{t('about.targets')}</dt>
            <dd>Antigravity CLI · Claude Code · Codex CLI</dd>
          </dl>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={copyVersion}>
              <Copy data-icon="inline-start" />
              {t('about.copyInfo')}
            </Button>
            <Button size="sm" onClick={() => setAboutOpen(false)}>
              {t('common.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Toaster
        position="bottom-right"
        theme={resolvedTheme}
        className="toaster group"
        toastOptions={{
          classNames: {
            toast:
              'group toast group-[.toaster]:bg-card group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg',
            description: 'group-[.toast]:text-muted-foreground',
            actionButton:
              'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
            cancelButton:
              'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
          },
        }}
      />
    </div>
  )
}
