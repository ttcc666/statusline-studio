import {
  Boxes,
  PanelRight,
  Server,
  Settings,
  Sidebar,
  Terminal,
} from 'lucide-react'
import { useUIStore } from '@/store/ui-store'
import type { AppCommand } from './types'

export const navigationCommands: AppCommand[] = [
  {
    id: 'view-statusline',
    labelKey: 'commands.viewStatusline.label',
    descriptionKey: 'commands.viewStatusline.description',
    icon: Terminal,
    group: 'navigation',
    keywords: ['statusline', 'workspace', 'preview'],

    execute: () => {
      useUIStore.getState().setStudioView('statusline')
    },

    isAvailable: () => useUIStore.getState().studioView !== 'statusline',
  },

  {
    id: 'view-providers',
    labelKey: 'commands.viewProviders.label',
    descriptionKey: 'commands.viewProviders.description',
    icon: Server,
    group: 'navigation',
    keywords: ['providers', 'api', 'model', 'gateway'],

    execute: () => {
      useUIStore.getState().setStudioView('providers')
    },

    isAvailable: () => useUIStore.getState().studioView !== 'providers',
  },

  {
    id: 'view-control-center',
    labelKey: 'commands.viewControlCenter.label',
    descriptionKey: 'commands.viewControlCenter.description',
    icon: Boxes,
    group: 'navigation',
    keywords: ['control', 'mcp', 'skills', 'plugins', 'sync'],

    execute: () => {
      useUIStore.getState().setStudioView('control')
    },

    isAvailable: () => useUIStore.getState().studioView !== 'control',
  },

  {
    id: 'cli-agy',
    labelKey: 'commands.cliAgy.label',
    descriptionKey: 'commands.cliAgy.description',
    icon: Terminal,
    group: 'navigation',
    keywords: ['antigravity', 'agy', 'cli'],

    execute: () => {
      const store = useUIStore.getState()
      store.setStatuslineCli('agy')
      if (store.studioView === 'control') store.setStudioView('statusline')
    },
  },

  {
    id: 'cli-claude',
    labelKey: 'commands.cliClaude.label',
    descriptionKey: 'commands.cliClaude.description',
    icon: Terminal,
    group: 'navigation',
    keywords: ['claude', 'anthropic', 'cli'],

    execute: () => {
      const store = useUIStore.getState()
      store.setStatuslineCli('claude')
      if (store.studioView === 'control') store.setStudioView('statusline')
    },
  },

  {
    id: 'cli-codex',
    labelKey: 'commands.cliCodex.label',
    descriptionKey: 'commands.cliCodex.description',
    icon: Terminal,
    group: 'navigation',
    keywords: ['codex', 'openai', 'cli'],

    execute: () => {
      const store = useUIStore.getState()
      store.setStatuslineCli('codex')
      if (store.studioView === 'control') store.setStudioView('statusline')
    },
  },

  {
    id: 'show-left-sidebar',
    labelKey: 'commands.showLeftSidebar.label',
    descriptionKey: 'commands.showLeftSidebar.description',
    icon: Sidebar,
    group: 'navigation',
    shortcut: 'Mod+1',
    keywords: ['sidebar', 'left', 'panel', 'show'],

    execute: () => {
      useUIStore.getState().setLeftSidebarVisible(true)
    },

    isAvailable: () => !useUIStore.getState().leftSidebarVisible,
  },

  {
    id: 'hide-left-sidebar',
    labelKey: 'commands.hideLeftSidebar.label',
    descriptionKey: 'commands.hideLeftSidebar.description',
    icon: Sidebar,
    group: 'navigation',
    shortcut: 'Mod+1',
    keywords: ['sidebar', 'left', 'panel', 'hide'],

    execute: () => {
      useUIStore.getState().setLeftSidebarVisible(false)
    },

    isAvailable: () => useUIStore.getState().leftSidebarVisible,
  },

  {
    id: 'show-right-sidebar',
    labelKey: 'commands.showRightSidebar.label',
    descriptionKey: 'commands.showRightSidebar.description',
    icon: PanelRight,
    group: 'navigation',
    shortcut: 'Mod+2',
    keywords: ['sidebar', 'right', 'panel', 'show'],

    execute: () => {
      useUIStore.getState().setRightSidebarVisible(true)
    },

    isAvailable: () => !useUIStore.getState().rightSidebarVisible,
  },

  {
    id: 'hide-right-sidebar',
    labelKey: 'commands.hideRightSidebar.label',
    descriptionKey: 'commands.hideRightSidebar.description',
    icon: PanelRight,
    group: 'navigation',
    shortcut: 'Mod+2',
    keywords: ['sidebar', 'right', 'panel', 'hide'],

    execute: () => {
      useUIStore.getState().setRightSidebarVisible(false)
    },

    isAvailable: () => useUIStore.getState().rightSidebarVisible,
  },

  {
    id: 'open-preferences',
    labelKey: 'commands.openPreferences.label',
    descriptionKey: 'commands.openPreferences.description',
    icon: Settings,
    group: 'settings',
    shortcut: 'Mod+,',
    keywords: ['preferences', 'settings', 'config', 'options'],

    execute: context => {
      context.openPreferences()
    },
  },
]
