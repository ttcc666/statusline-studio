import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { initializeCommandSystem } from './lib/commands'
import { buildAppMenu, setupMenuLanguageListener } from './lib/menu'
import { initializeLanguage } from './i18n/language-init'
import { logger } from './lib/logger'
import { cleanupOldFiles } from './lib/recovery'
import { preferencesQuery } from './services/preferences'
import { statuslineQuery } from './services/statusline'
import { useUIStore } from './store/ui-store'
import { useIsWindows } from './hooks/use-platform'
import './App.css'
import { MainWindow } from './components/layout/MainWindow'
import { ThemeProvider } from './components/ThemeProvider'
import { ErrorBoundary } from './components/ErrorBoundary'
import { TooltipProvider } from './components/ui/tooltip'
import { useSquareCornersEffect } from './hooks/useSquareCornersEffect'

function App() {
  useSquareCornersEffect()
  const queryClient = useQueryClient()
  const isWindows = useIsWindows()
  const [initialized, setInitialized] = useState(false)

  // Initialize command system and cleanup on app startup
  useEffect(() => {
    logger.info('🚀 Frontend application starting up')
    initializeCommandSystem()
    logger.debug('Command system initialized')

    // Share startup reads with the UI so its first render uses saved values.
    const initialize = async () => {
      try {
        await Promise.all([
          queryClient
            .ensureQueryData(preferencesQuery)
            .then(preferences => initializeLanguage(preferences.language)),
          queryClient.prefetchQuery(
            statuslineQuery(useUIStore.getState().statuslineCli)
          ),
        ])
      } catch (error) {
        logger.error('Failed to initialize application preferences', { error })
      } finally {
        // Keep the window closable even if startup reads fail.
        setInitialized(true)
      }
    }

    void initialize()

    // Example of logging with context
    logger.info('App environment', {
      isDev: import.meta.env.DEV,
      mode: import.meta.env.MODE,
    })
  }, [queryClient])

  useEffect(() => {
    if (!initialized) return

    const finishStartup = async () => {
      // Fonts.ready resolves after font loading and layout. Unlike rAF it also
      // works while WebView2 is hidden, without a fixed startup delay.
      await document.fonts.ready
      if (isWindows) {
        const window = getCurrentWindow()
        await window.show()
        await window.setFocus()
      }
      logger.info('Main window ready')

      // Menus and recovery maintenance do not block the first usable screen.
      await Promise.all([
        buildAppMenu().then(() => setupMenuLanguageListener()),
        cleanupOldFiles(),
      ])
    }

    void finishStartup().catch(error => {
      logger.error('Failed to finish application startup', { error })
    })
  }, [initialized, isWindows])

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <TooltipProvider delayDuration={300}>
          {initialized && <MainWindow />}
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}

export default App
