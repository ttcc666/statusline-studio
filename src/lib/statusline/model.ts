import type { Cli, DeployRequest } from '@/lib/tauri-bindings'
import {
  agyModules,
  agyTitles,
  claudeModules,
  claudeTitles,
  codexModules,
  codexTitles,
} from './catalog'
import { generateAgyScript } from './agy-script'
import { generateAgyTitleScript } from './agy-title-script'
import { generateClaudeScript } from './claude-script'
import { generateCodexScript } from './codex-script'
import { extraModules } from './extra-modules'
import {
  defaultPresentation,
  validThresholds,
  barStyles,
  type Presentation,
} from './presentation'

export interface StatusModule {
  id: string
  name: string
  cat: string
  desc: string
  field?: string
  row: number
  showIcon: boolean
  hex: string
  color: string
  priority?: number
}

export interface TitleItem {
  id: string
  name: string
  desc: string
  enabled: boolean
}

export interface Draft {
  presentation: Presentation
  quotaPool: 'auto' | 'all' | 'gemini' | '3p' | 'gemini-argon-wtu'
  agyTitleMode: 'native' | 'osc' | 'unmanaged'
  agyCustomTitle: string
  modules: StatusModule[]
  native: string[]
  titleItems: TitleItem[]
  mode: 'native' | 'mcp'
  useColors: boolean
  exportTitle: boolean
  oscTitleSync: boolean
  sepChar: string
  sepPad: number
  sepColor: string
  syncSubSepPad: boolean
  autoTruncate: boolean
  costSource: 'auto' | 'estimate'
  inPrice: number
  outPrice: number
  padding: number
  refreshInterval: number
  hideVimIndicator: boolean
  useBg: boolean
  bgColor: string
  asyncGit: boolean
  gap: number
  sim: {
    model: string
    modelId: string
    scenario: 'normal' | 'missing' | 'cold' | 'expired'
    folder: string
    branch: string
    effort: string
    context: number
    columns: number
    cache: number
    tokens: number
    speed: number
    fiveHour: number
    weekly: number
    cost: string
    lines: string
    state: string
    vim: string
  }
}

export const CLIS: Cli[] = ['agy', 'claude', 'codex']
export const cliNames = {
  agy: 'Antigravity CLI',
  claude: 'Claude Code',
  codex: 'Codex CLI',
}
export const nativeDefaults = [
  'model-with-reasoning',
  'context-remaining',
  'five-hour-limit',
  'weekly-limit',
  'current-dir',
  'git-branch',
]
export const nativeFields = [
  ...nativeDefaults,
  'context-used',
  'context-window-size',
  'used-tokens',
  'total-input-tokens',
  'total-output-tokens',
  'thread-credits',
  'estimated-thread-cost',
  'model',
  'reasoning',
  'fast-mode',
  'provider',
  'profile',
  'project-name',
  'hostname',
  'pull-request-number',
  'branch-changes',
  'run-state',
  'approval-mode',
  'permissions',
  'task-progress',
  'thread-name',
  'thread-title',
  'thread-id',
  'raw-output',
  'daybreak',
  'workspace-headline',
  'codex-version',
]

const modulesByCli = {
  agy: [...agyModules, ...extraModules.agy],
  claude: [...claudeModules, ...extraModules.claude],
  codex: [...codexModules, ...extraModules.codex],
}
const titlesByCli = {
  agy: agyTitles,
  claude: [
    ...claudeTitles,
    {
      id: 'sessionName',
      name: '会话名称',
      desc: '手动或自动会话名称',
      enabled: false,
    },
  ],
  codex: codexTitles,
}
const simulationModels = {
  agy: 'Gemini 4 Neon',
  claude: 'Claude Sonnet 4.6',
  codex: 'GPT-6.2 Sol',
}

export function defaultDraft(cli: Cli): Draft {
  return {
    presentation: { ...defaultPresentation, modelThresholds: [] },
    quotaPool: 'auto',
    agyTitleMode: 'native',
    agyCustomTitle: '',
    modules: modulesByCli[cli],
    native: nativeDefaults,
    titleItems: titlesByCli[cli],
    mode: 'native',
    useColors: true,
    exportTitle: true,
    oscTitleSync: cli === 'claude',
    sepChar: '|',
    sepPad: 1,
    sepColor: cli === 'agy' ? '#9ca3af' : '#71717a',
    syncSubSepPad: true,
    autoTruncate: true,
    costSource: 'auto',
    inPrice: 1.25,
    outPrice: 10,
    padding: 0,
    refreshInterval: 5,
    hideVimIndicator: true,
    useBg: false,
    bgColor: '#1e2230',
    asyncGit: true,
    gap: 1,
    sim: {
      model: simulationModels[cli],
      scenario: 'normal',
      modelId: {
        agy: 'gemini-4-neon',
        claude: 'claude-sonnet-4-6',
        codex: 'gpt-6.2-sol',
      }[cli],
      folder: 'my-workspace',
      branch: 'main',
      effort: 'High',
      context: 42,
      columns: 120,
      cache: 78,
      tokens: 56,
      speed: 87,
      fiveHour: 74,
      weekly: 91,
      cost: cli === 'agy' ? '$0.03' : '$0.34',
      lines: '+142 / -28',
      state: 'READY',
      vim: 'NORMAL',
    },
  }
}

export function readDraft(cli: Cli, text: string | null): Draft {
  const defaults = defaultDraft(cli)
  if (text === null) return defaults
  const saved = JSON.parse(text) as Draft
  const modules = new Map(defaults.modules.map(module => [module.id, module]))
  const titles = new Map(defaults.titleItems.map(item => [item.id, item]))
  const draft: Draft = {
    ...defaults,
    ...saved,
    modules: saved.modules.map(input => {
      const module = modules.get(input.id)
      if (!module) throw new Error(`Unknown module: ${input.id}`)
      modules.delete(input.id)
      return {
        ...module,
        row: input.row,
        color: input.color,
        hex: input.hex,
        showIcon: input.showIcon,
        priority: input.priority,
      }
    }),
    titleItems: saved.titleItems.map(input => {
      const title = titles.get(input.id)
      if (!title) throw new Error(`Unknown title field: ${input.id}`)
      titles.delete(input.id)
      return { ...title, enabled: input.enabled }
    }),
    native: saved.native.filter(id => nativeFields.includes(id)),
    sim: { ...defaults.sim, ...saved.sim },
    presentation: saved.presentation ?? {
      ...defaultPresentation,
      healthColors: false,
      adaptiveLayout: false,
    },
    agyTitleMode:
      saved.agyTitleMode ?? (saved.oscTitleSync ? 'osc' : 'unmanaged'),
  }
  const colors = [
    draft.sepColor,
    draft.bgColor,
    ...draft.modules.map(module => module.color),
  ]
  if (
    !validThresholds(draft.presentation) ||
    !['normal', 'missing', 'cold', 'expired'].includes(draft.sim.scenario) ||
    !(draft.presentation.barStyle in barStyles) ||
    typeof draft.presentation.healthColors !== 'boolean' ||
    typeof draft.presentation.adaptiveLayout !== 'boolean' ||
    !['auto', 'all', 'gemini', '3p', 'gemini-argon-wtu'].includes(
      draft.quotaPool
    ) ||
    !['native', 'osc', 'unmanaged'].includes(draft.agyTitleMode) ||
    typeof draft.agyCustomTitle !== 'string' ||
    draft.agyCustomTitle.length > 200 ||
    /\p{Cc}/u.test(draft.agyCustomTitle) ||
    !Array.isArray(draft.presentation.modelThresholds) ||
    draft.presentation.modelThresholds.some(
      entry =>
        !entry.model ||
        /\p{Cc}/u.test(entry.model) ||
        !validThresholds(entry.thresholds)
    ) ||
    new Set(draft.presentation.modelThresholds.map(entry => entry.model))
      .size !== draft.presentation.modelThresholds.length ||
    colors.some(color => !/^#[0-9a-f]{6}$/i.test(color)) ||
    draft.modules.some(
      module =>
        ![0, 1, 2].includes(module.row) ||
        !validIcon(module.hex) ||
        (module.priority !== undefined && ![0, 1, 2].includes(module.priority))
    ) ||
    ![draft.sepPad, draft.gap].every(pad => [0, 1, 2, 3].includes(pad)) ||
    !['auto', 'estimate'].includes(draft.costSource) ||
    !['native', 'mcp'].includes(draft.mode) ||
    typeof draft.sepChar !== 'string' ||
    [...draft.sepChar].some(character => character.charCodeAt(0) < 32) ||
    ![draft.inPrice, draft.outPrice].every(
      price => Number.isFinite(price) && price >= 0
    )
  )
    throw new Error('Invalid statusline draft')
  draft.modules.push(...modules.values())
  draft.titleItems.push(...titles.values())
  return draft
}

export function validIcon(hex: string) {
  if (hex === 'DYNAMIC_RING') return true
  const code = Number.parseInt(hex, 16)
  return (
    /^[\da-f]{1,6}$/i.test(hex) &&
    code >= 32 &&
    code <= 0x10ffff &&
    !(code >= 0xd800 && code <= 0xdfff)
  )
}

export function moveItem<T>(items: T[], from: number, to: number) {
  const reordered = [...items]
  const moved = reordered.splice(from, 1)
  reordered.splice(to, 0, ...moved)
  return reordered
}

const bottomPresets = {
  agy: {
    minimal: [
      ['agentState', 'modelName', 'effort', 'context', 'sessCost', 'vcsBranch'],
    ],
    full: [
      [
        'agentState',
        'modelName',
        'effort',
        'context',
        'exceeds200k',
        'cacheHit',
        'sessCost',
        'subagentCost',
        'todayCost',
        'quota',
      ],
      [
        'duration',
        'speed',
        'subagents',
        'taskCount',
        'artifactCount',
        'folder',
        'vcsBranch',
        'gitDiff',
        'cycleMode',
        'sandbox',
        'vimMode',
      ],
    ],
  },
  claude: {
    minimal: [['modelName', 'contextUsed', 'sessCost', 'folder', 'gitBranch']],
    full: [
      [
        'modelName',
        'contextUsed',
        'cacheHit',
        'sessCost',
        'todayCost',
        'spendLimit',
        'limit5h',
        'limitWeekly',
        'cacheState',
      ],
      [
        'effort',
        'fastMode',
        'thinking',
        'sessionName',
        'pullRequest',
        'cacheMiss',
        'linesDiff',
        'duration',
        'folder',
        'gitBranch',
        'gitDiff',
        'vimMode',
        'agentName',
      ],
    ],
  },
  codex: {
    minimal: [['model', 'context', 'limit5h', 'folder', 'gitBranch']],
    full: [
      [
        'runState',
        'model',
        'context',
        'limit5h',
        'limitWeekly',
        'tokens',
        'sessCost',
        'todayCost',
        'cacheHit',
        'cacheTokens',
      ],
    ],
  },
}

export function bottomPreset(
  cli: Cli,
  name: 'default' | 'minimal' | 'full',
  draft: Draft
): Draft {
  if (cli === 'codex' && draft.mode === 'native') {
    const native =
      name === 'default'
        ? nativeDefaults
        : name === 'full'
          ? ['run-state', ...nativeDefaults, 'used-tokens', 'task-progress']
          : ['model-with-reasoning', 'context-remaining', 'current-dir']
    return { ...draft, native }
  }
  const modules = modulesByCli[cli]
  if (name === 'default') return { ...draft, modules }
  const rows = bottomPresets[cli][name]
  const firstRow = rows.flat()
  const ordered =
    cli === 'codex'
      ? [
          ...modules
            .filter(module => firstRow.includes(module.id))
            .sort((a, b) => firstRow.indexOf(a.id) - firstRow.indexOf(b.id)),
          ...modules.filter(module => !firstRow.includes(module.id)),
        ]
      : modules
  return {
    ...draft,
    modules: ordered.map(module => ({
      ...module,
      row: rows.findIndex(row => row.includes(module.id)) + 1,
    })),
    sim:
      cli === 'agy' && name === 'full'
        ? { ...draft.sim, state: 'WORKING' }
        : draft.sim,
  }
}

const titlePresets = {
  agy: {
    default: ['agentState', 'appName', 'folder'],
    minimal: ['spinner', 'folder'],
    full: ['agentState', 'folder', 'vcsBranch', 'model'],
  },
  claude: {
    default: ['appName', 'folder', 'gitBranch'],
    minimal: ['folder', 'gitBranch', 'model'],
    full: ['appName', 'agentName', 'vimMode', 'folder', 'gitBranch'],
  },
  codex: {
    default: ['run-state', 'app-name', 'project'],
    minimal: ['spinner', 'project'],
    full: ['run-state', 'project', 'git-branch', 'model'],
  },
}

export function titlePreset(
  cli: Cli,
  name: keyof typeof titlePresets.agy,
  draft: Draft
): Draft {
  const ids = titlePresets[cli][name]
  const titles = titlesByCli[cli]
  return {
    ...draft,
    titleItems: [
      ...titles
        .filter(item => ids.includes(item.id))
        .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
        .map(item => ({ ...item, enabled: true })),
      ...titles
        .filter(item => !ids.includes(item.id))
        .map(item => ({ ...item, enabled: false })),
    ],
    exportTitle: true,
    oscTitleSync: cli === 'claude' || draft.oscTitleSync,
  }
}

export interface Source {
  name: string
  language: 'json' | 'toml' | 'powershell' | 'python' | 'text'
  text: string
}

const wrapper =
  '@echo off\r\nif exist "%ProgramFiles%\\PowerShell\\7\\pwsh.exe" (\r\n  "%ProgramFiles%\\PowerShell\\7\\pwsh.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0statusline-studio.ps1"\r\n) else (\r\n  "%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0statusline-studio.ps1"\r\n)\r\n'

export function generateOutput(cli: Cli, draft: Draft, configPath?: string) {
  const titles = draft.titleItems.filter(item => item.enabled)
  const request: DeployRequest = {
    cli,
    mode: cli === 'codex' ? draft.mode : 'shell',
    script: null,
    titleScript:
      cli === 'agy' && draft.agyTitleMode === 'native'
        ? generateAgyTitleScript(draft)
        : null,
    agyTitleMode: cli === 'agy' ? draft.agyTitleMode : null,
    statusFields: draft.native,
    useColors: draft.useColors,
    titleFields:
      cli === 'codex' && draft.exportTitle ? titles.map(item => item.id) : null,
    oscTitle:
      (cli === 'agy' ? draft.agyTitleMode === 'osc' : draft.oscTitleSync) &&
      titles.length > 0,
    padding: draft.padding,
    refreshInterval: draft.refreshInterval,
    hideVimIndicator: draft.hideVimIndicator,
  }
  let sources: [Source, ...Source[]]
  if (cli === 'codex') {
    const entries =
      request.mode === 'native'
        ? [
            '[tui]',
            `status_line = ${JSON.stringify(request.statusFields)}`,
            `status_line_use_colors = ${request.useColors}`,
          ]
        : [
            '[features]',
            'tui_extensions_statusline = true',
            '',
            '[mcp_servers.statusline_studio]',
            'command = "python"',
            `args = ${JSON.stringify(['-u', configPath ? configPath.replace(/[^\\/]+$/, 'statusline_studio_mcp.py') : 'statusline_studio_mcp.py'])}`,
            '',
            '[tui]',
            'status_line_provider = { server = "statusline_studio", tool = "codex_statusline" }',
          ]
    if (request.titleFields)
      entries.push(`terminal_title = ${JSON.stringify(request.titleFields)}`)
    sources = [
      {
        name: 'config.statusline.toml',
        language: 'toml',
        text: entries.join('\n') + '\n',
      },
    ]
    if (request.mode === 'mcp') {
      request.script = generateCodexScript(draft)
      sources.push({
        name: 'statusline_studio_mcp.py',
        language: 'python',
        text: request.script,
      })
    }
  } else {
    const draftForScript = { ...draft, oscTitleSync: request.oscTitle }
    request.script =
      cli === 'agy'
        ? generateAgyScript(draftForScript)
        : generateClaudeScript(draftForScript)
    const wrapperPath = configPath
      ? configPath.replace(/[^\\/]+$/, 'statusline-studio.cmd')
      : cli === 'agy'
        ? '~/.gemini/antigravity-cli/statusline-studio.cmd'
        : '~/.claude/statusline-studio.cmd'
    const statusLine = {
      type: 'command',
      // Keep exports aligned with Rust's agy cmd /c escaping.
      command:
        cli === 'agy'
          ? wrapperPath.replace(/[ \t^&|<>()]/g, '^$&')
          : configPath
            ? `"${wrapperPath}"`
            : wrapperPath,
      ...(cli === 'claude' && {
        padding: request.padding,
        ...(request.refreshInterval > 0 && {
          refreshInterval: request.refreshInterval,
        }),
        ...(request.hideVimIndicator && { hideVimModeIndicator: true }),
      }),
    }
    sources = [
      {
        name: 'statusline-studio.ps1',
        language: 'powershell',
        text: request.script,
      },
    ]
    sources.push({
      name: 'settings.statusline.json',
      language: 'json',
      text:
        JSON.stringify(
          {
            statusLine,
            ...(cli === 'agy' &&
              draft.agyTitleMode !== 'unmanaged' && {
                title:
                  draft.agyTitleMode === 'native'
                    ? {
                        type: 'command',
                        command: wrapperPath
                          .replace(
                            'statusline-studio.cmd',
                            'statusline-studio-title.cmd'
                          )
                          .replace(/[ \t^&|<>()]/g, '^$&'),
                        enabled: true,
                      }
                    : { enabled: false },
              }),
            ...(cli === 'claude' &&
              request.oscTitle && {
                env: { CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1' },
              }),
          },
          null,
          2
        ) + '\n',
    })
    sources.push({
      name: 'statusline-studio.cmd',
      language: 'text',
      text: wrapper,
    })
    if (request.titleScript) {
      sources.push({
        name: 'statusline-studio-title.ps1',
        language: 'powershell',
        text: request.titleScript,
      })
      sources.push({
        name: 'statusline-studio-title.cmd',
        language: 'text',
        text: wrapper.replaceAll(
          'statusline-studio.ps1',
          'statusline-studio-title.ps1'
        ),
      })
    }
  }
  return { request, sources }
}
