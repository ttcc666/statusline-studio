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
import { officialModules, officialTitles } from './official-fields'
import { canonicalTitleId } from './title-fields'
import {
  defaultCodexLayout,
  validCodexLayout,
  validCodexModuleStyle,
  type CodexLayout,
  type CodexModuleStyle,
} from './codex-layout'
import {
  defaultCustomStyles,
  validCustomStyles,
  type CustomStyles,
} from './custom-styles'
import {
  borderCharacters,
  defaultBorder,
  validColor,
  validTextStyle,
  type Border,
  type TextStyle,
} from './capabilities'
import {
  defaultPresentation,
  validThresholds,
  barStyles,
  type Presentation,
} from './presentation'

export interface StatusModule extends TextStyle {
  codex?: CodexModuleStyle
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
  category?: string
}

export interface Draft {
  codexLayout: CodexLayout
  customStyles: CustomStyles
  rowCount: number
  border: Border
  agyStatus: {
    enabled: boolean | null
    stack: boolean | null
    padding: number | null
  }
  wrap: 'wrap' | 'nowrap'
  autoHeight: boolean
  reserveRows: number
  presentation: Presentation
  quotaPool: 'auto' | 'all' | 'gemini' | '3p' | 'gemini-argon-wtu'
  agyTitleMode: 'native' | 'osc' | 'paused' | 'unmanaged'
  claudeTitleMode: 'native' | 'osc' | 'disabled' | 'unmanaged'
  terminalTitleFromRename: boolean | null
  terminalProgressBarEnabled: boolean | null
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
    terminalLines: number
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
  agy: [...agyModules, ...extraModules.agy, ...officialModules('agy')],
  claude: [
    ...claudeModules,
    ...extraModules.claude,
    ...officialModules('claude'),
  ],
  codex: [...codexModules, ...extraModules.codex, ...officialModules('codex')],
}
const titlesByCli = {
  agy: [...agyTitles, ...officialTitles('agy')],
  claude: [
    ...claudeTitles,
    ...officialTitles('claude'),
    {
      id: 'sessionName',
      name: '会话名称',
      desc: '已有名称或 /rename；启用自定义标题会停止自动命名',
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
    codexLayout: { ...defaultCodexLayout },
    customStyles: defaultCustomStyles(),
    rowCount: 2,
    border: { ...defaultBorder },
    agyStatus: { enabled: null, stack: null, padding: null },
    wrap: 'wrap',
    autoHeight: false,
    reserveRows: 8,
    presentation: { ...defaultPresentation, modelThresholds: [] },
    quotaPool: 'auto',
    agyTitleMode: 'native',
    claudeTitleMode: 'osc',
    terminalTitleFromRename: null,
    terminalProgressBarEnabled: null,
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
      terminalLines: 40,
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
        weight: input.weight,
        italic: input.italic,
        underline: input.underline,
        href: input.href,
        linkTitle: input.linkTitle,
        codex: input.codex,
      }
    }),
    titleItems: saved.titleItems.map(input => {
      const id = cli === 'codex' ? canonicalTitleId(input.id) : input.id
      const title = titles.get(id)
      if (!title) throw new Error(`Unknown title field: ${input.id}`)
      titles.delete(id)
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
    claudeTitleMode:
      saved.claudeTitleMode ?? (saved.oscTitleSync ? 'osc' : 'unmanaged'),
  }
  const colors = [
    draft.sepColor,
    draft.bgColor,
    ...draft.modules.map(module => module.color),
  ]
  if (
    !validCodexLayout(draft.codexLayout) ||
    !Number.isSafeInteger(draft.rowCount) ||
    draft.rowCount < 1 ||
    draft.rowCount > 128 ||
    !['wrap', 'nowrap'].includes(draft.wrap) ||
    typeof draft.autoHeight !== 'boolean' ||
    !Number.isSafeInteger(draft.reserveRows) ||
    draft.reserveRows < 0 ||
    draft.reserveRows > 512 ||
    !Number.isSafeInteger(draft.sim.terminalLines) ||
    draft.sim.terminalLines < 0 ||
    draft.sim.terminalLines > 512 ||
    !Number.isSafeInteger(draft.sim.columns) ||
    draft.sim.columns < 0 ||
    draft.sim.columns > 512 ||
    !draft.agyStatus ||
    !draft.border ||
    ![null, true, false].includes(draft.agyStatus.enabled) ||
    ![null, true, false].includes(draft.agyStatus.stack) ||
    (draft.agyStatus.padding !== null &&
      (!Number.isSafeInteger(draft.agyStatus.padding) ||
        draft.agyStatus.padding < 0 ||
        draft.agyStatus.padding > 255)) ||
    !validCustomStyles(draft.customStyles) ||
    !(
      draft.border.style === 'custom' ||
      Object.hasOwn(borderCharacters, draft.border.style)
    ) ||
    !['block', 'row'].includes(draft.border.scope) ||
    !['content', 'terminal'].includes(draft.border.width) ||
    !validColor(draft.border.color) ||
    ![draft.border.paddingX, draft.border.paddingY].every(
      value => Number.isSafeInteger(value) && value >= 0 && value <= 30
    ) ||
    !validThresholds(draft.presentation) ||
    !['normal', 'missing', 'cold', 'expired'].includes(draft.sim.scenario) ||
    !(
      draft.presentation.barStyle === 'custom' ||
      Object.hasOwn(barStyles, draft.presentation.barStyle)
    ) ||
    typeof draft.presentation.healthColors !== 'boolean' ||
    typeof draft.presentation.adaptiveLayout !== 'boolean' ||
    !['auto', 'all', 'gemini', '3p', 'gemini-argon-wtu'].includes(
      draft.quotaPool
    ) ||
    !['native', 'osc', 'paused', 'unmanaged'].includes(draft.agyTitleMode) ||
    !['native', 'osc', 'disabled', 'unmanaged'].includes(
      draft.claudeTitleMode
    ) ||
    ![null, true, false].includes(draft.terminalTitleFromRename) ||
    ![null, true, false].includes(draft.terminalProgressBarEnabled) ||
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
    colors.some(color => !validColor(color, cli === 'codex')) ||
    draft.modules.some(
      module =>
        !Number.isSafeInteger(module.row) ||
        module.row < 0 ||
        module.row > draft.rowCount ||
        !validTextStyle(module) ||
        !validCodexModuleStyle(module.codex) ||
        !validIcon(module.hex) ||
        (module.priority !== undefined && ![0, 1, 2].includes(module.priority))
    ) ||
    ![0, 1, 2, 3].includes(draft.sepPad) ||
    !Number.isSafeInteger(draft.gap) ||
    draft.gap < 0 ||
    !['auto', 'estimate'].includes(draft.costSource) ||
    !['native', 'mcp'].includes(draft.mode) ||
    typeof draft.sepChar !== 'string' ||
    [...draft.sepChar].some(
      character =>
        character.charCodeAt(0) < 32 && !(cli === 'codex' && character === '\t')
    ) ||
    ![draft.inPrice, draft.outPrice].every(
      price => Number.isFinite(price) && price >= 0
    )
  )
    throw new Error('Invalid statusline draft')
  draft.modules.push(
    ...[...modules.values()].map(module => ({ ...module, row: 0 }))
  )
  draft.titleItems.push(
    ...[...titles.values()].map(item => ({ ...item, enabled: false }))
  )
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
  if (name === 'default')
    return { ...draft, rowCount: Math.max(2, draft.rowCount), modules }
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
    rowCount: Math.max(draft.rowCount, rows.length),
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
    default: ['run-state', 'app-name', 'project-name'],
    minimal: ['activity', 'project-name'],
    full: ['run-state', 'project-name', 'git-branch', 'model'],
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
    claudeTitleMode: cli === 'claude' ? 'osc' : draft.claudeTitleMode,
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

export function generateOutput(cli: Cli, input: Draft, configPath?: string) {
  // This is also the export/deployment boundary, including programmatic callers.
  const draft = readDraft(cli, JSON.stringify(input))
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
    claudeTitleMode: cli === 'claude' ? draft.claudeTitleMode : null,
    terminalTitleFromRename:
      cli === 'claude' && draft.claudeTitleMode === 'native'
        ? draft.terminalTitleFromRename
        : null,
    terminalProgressBarEnabled:
      cli === 'claude' ? draft.terminalProgressBarEnabled : null,
    statusFields: draft.native,
    useColors: draft.useColors,
    titleFields:
      cli === 'codex' && draft.exportTitle ? titles.map(item => item.id) : null,
    oscTitle:
      (cli === 'agy'
        ? draft.agyTitleMode === 'osc'
        : draft.claudeTitleMode === 'osc') && titles.length > 0,
    padding: draft.padding,
    refreshInterval: draft.refreshInterval,
    hideVimIndicator: draft.hideVimIndicator,
    agyEnabled: cli === 'agy' ? draft.agyStatus.enabled : null,
    agyStack: cli === 'agy' ? draft.agyStatus.stack : null,
    agyPadding: cli === 'agy' ? draft.agyStatus.padding : null,
  }
  let sources: [Source, ...Source[]]
  if (cli === 'codex') {
    const entries =
      request.mode === 'native'
        ? [
            '[tui]',
            'status_line_provider = "default"',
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
        hideVimModeIndicator: request.hideVimIndicator,
      }),
      ...(cli === 'agy' && {
        ...(draft.agyStatus.enabled !== null && {
          enabled: draft.agyStatus.enabled,
        }),
        ...(draft.agyStatus.stack !== null && {
          stack_with_default: draft.agyStatus.stack,
        }),
        ...(draft.agyStatus.padding !== null && {
          padding: draft.agyStatus.padding,
        }),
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
              draft.claudeTitleMode !== 'unmanaged' && {
                env: {
                  CLAUDE_CODE_DISABLE_TERMINAL_TITLE:
                    draft.claudeTitleMode === 'native' ? '0' : '1',
                },
              }),
            ...(request.terminalTitleFromRename !== null && {
              terminalTitleFromRename: request.terminalTitleFromRename,
            }),
            ...(request.terminalProgressBarEnabled !== null && {
              terminalProgressBarEnabled: request.terminalProgressBarEnabled,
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
