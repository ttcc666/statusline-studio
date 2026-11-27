import { useTranslation } from 'react-i18next'
import { Settings, Palette, X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogClose,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useUIStore } from '@/store/ui-store'
import { GeneralPane } from './panes/GeneralPane'
import { AppearancePane } from './panes/AppearancePane'

export function PreferencesDialog() {
  const { t } = useTranslation()
  const preferencesOpen = useUIStore(state => state.preferencesOpen)
  const setPreferencesOpen = useUIStore(state => state.setPreferencesOpen)

  return (
    <Dialog open={preferencesOpen} onOpenChange={setPreferencesOpen}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[min(560px,85dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[760px]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b bg-card px-6 py-5">
          <div className="flex flex-col gap-2">
            <DialogTitle>{t('preferences.title')}</DialogTitle>
            <DialogDescription>
              {t('preferences.description')}
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('common.close')}
            >
              <X />
            </Button>
          </DialogClose>
        </header>
        <Tabs
          defaultValue="appearance"
          orientation="vertical"
          className="min-h-0 flex-1 gap-0"
        >
          <TabsList
            aria-label={t('preferences.title')}
            variant="line"
            className="w-40 shrink-0 items-stretch justify-start border-e p-3"
          >
            <TabsTrigger value="appearance" className="flex-none">
              <Palette />
              {t('preferences.appearance')}
            </TabsTrigger>
            <TabsTrigger value="general" className="flex-none">
              <Settings />
              {t('preferences.general')}
            </TabsTrigger>
          </TabsList>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-card p-6">
            <TabsContent value="appearance">
              <AppearancePane />
            </TabsContent>
            <TabsContent value="general">
              <GeneralPane />
            </TabsContent>
          </div>
        </Tabs>
        <footer className="shrink-0 border-t px-6 py-3 text-xs text-muted-foreground">
          {t('preferences.autoSave')}
        </footer>
      </DialogContent>
    </Dialog>
  )
}
