import type { Cli } from '@/lib/tauri-bindings'
import { cliNames, type Draft } from './model'
import { shellSeparator } from './powershell'
import { terminalCellWidth } from './terminal-width'
import type { TextStyle } from './capabilities'
import { layoutBudget, frameRows } from './layout'
import { officialFields } from './official-fields'
import { codexTitle } from './title-fields'
import { modelTitle } from './shell-title'
import { codexNeedsModernUi, codexTree } from './codex-layout'
import { CodexUiLimitError, codexUiRows } from './diagnostic-ui'
import {
  gaugeMetric,
  metricColor,
  modulePriority,
  thresholdsFor,
} from './presentation'

export interface Token extends TextStyle {
  text: string
  color?: string
  background?: string
  gap?: number
  children?: Token[]
  wrap?: 'wrap' | 'nowrap'
  layout?: 'row' | 'col' | 'list'
  layoutGap?: number
  justify?: 'start' | 'center' | 'end' | 'between'
  marker?: 'bullet' | 'number' | 'none'
  listItem?: boolean
  listPrefix?: string
  listIndent?: number
  spacer?: boolean
  icon?: boolean
  code?: boolean
  badge?: 'secondary' | 'info' | 'success' | 'warning' | 'danger'
  preserveWhitespace?: boolean
  maxLines?: number
  textBlock?: boolean
}

export function iconGlyph(hex: string, context = 42) {
  const code =
    hex === 'DYNAMIC_RING'
      ? context < 15
        ? 0xf0a9e
        : context < 35
          ? 0xf0a9f
          : context < 60
            ? 0xf0aa1
            : context < 85
              ? 0xf0aa3
              : 0xf0aa5
      : Number.parseInt(hex, 16)
  return String.fromCodePoint(code)
}

export function preview(
  cli: Cli,
  draft: Draft
): {
  title: string
  rows: Token[][]
  error?: string
} {
  const sim = draft.sim
  const knownWidth =
    sim.columns > (cli === 'agy' && draft.border.style === 'none' ? 20 : 0)
      ? Math.max(0, sim.columns - (cli === 'agy' ? 2 : 4 + 2 * draft.padding))
      : -1
  const busy = sim.state !== 'READY'
  const model = sim.model.trim()
  const folder = sim.folder.trim()
  const branch = sim.branch.trim()
  const native = cli === 'codex' && draft.mode === 'native'
  const barStyle = native ? 'none' : draft.presentation.barStyle
  const modelKey = `${sim.modelId} ${sim.model}`.toLowerCase()
  const quotaPool =
    draft.quotaPool === 'auto'
      ? /claude|sonnet|opus|haiku/.test(modelKey)
        ? '3p'
        : /argon/.test(modelKey)
          ? 'gemini-argon-wtu'
          : /gemini/.test(modelKey)
            ? 'gemini'
            : 'all'
      : draft.quotaPool
  const quotaPools =
    quotaPool === 'all' ? ['gemini', '3p', 'gemini-argon-wtu'] : [quotaPool]
  const ring = `${gaugeMetric(sim.context, barStyle, draft.customStyles.bar)} · ${sim.tokens}k`
  const codex = {
    model: `${model} · ${sim.effort}`,
    runState: sim.state,
    limit5h: `5h ${gaugeMetric(sim.fiveHour, barStyle, draft.customStyles.bar)} (1h42m)`,
    limitWeekly: `7d ${gaugeMetric(sim.weekly, barStyle, draft.customStyles.bar)}`,
    cacheTokens: 'read 48k / write 8k / other 8k',
    tokens: '64k in / 8.2k out',
    taskProgress: '3/5',
    gitDiff: sim.lines,
    prNumber: '#42',
    permissions: 'workspace',
    threadName: 'refactor-mcp',
    codexVer: 'v0.174.0',
  }
  const common = {
    modelName: model,
    modelId: sim.modelId,
    context: ring,
    contextUsed: ring,
    contextFull: `${Math.round(((sim.tokens * 1000) / 256000) * 10000) / 100}% full`,
    contextRem: `${100 - sim.context}% left`,
    ctxRemain: `${100 - sim.context}% left`,
    cacheHit: `${sim.cache}% hit`,
    folder,
    gitBranch: branch,
    sessCost: sim.cost,
    todayCost: '$1.92 today',
    duration: busy ? '18.4s' : '1.4s',
    vimMode: sim.vim,
  }
  const values: Record<string, string> =
    cli === 'agy'
      ? {
          ...common,
          effort: sim.effort,
          modelSlug: common.modelId,
          tokenDetail: '23.2k in / 1.4k out',
          exceeds200k: busy || sim.tokens > 200 ? '>200K' : '',
          subagentCost: busy ? '+$0.01 sub' : '',
          quota: quotaPools
            .flatMap(pool => [
              ...(pool === 'gemini-argon-wtu'
                ? []
                : [
                    `${pool}-5h ${gaugeMetric(sim.fiveHour, barStyle, draft.customStyles.bar)}`,
                  ]),
              `${pool}-weekly ${gaugeMetric(sim.weekly, barStyle, draft.customStyles.bar)}`,
            ])
            .join(' / '),
          gitDiff: `${sim.lines} * ?1`,
          accountInfo: busy ? 'Pro' : '',
          agentState: sim.state,
          agentName: busy ? '@architect' : '',
          subagents: busy ? '1/2 agents' : '',
          taskCount: busy ? '1 task' : '',
          artifactCount: busy ? '2 artifacts' : '',
          pendingInput: busy ? '1 queued' : '',
          speed: `${sim.speed} tok/s`,
          projectDir: folder,
          vcsBranch: branch ? `git:${branch}` : '',
          cycleMode: 'accept-edits',
          sandbox: 'sandbox',
          convTitle: draft.agyCustomTitle || 'Refactor statusline',
          cliVersion: 'agy v1.5.24',
        }
      : cli === 'claude'
        ? {
            ...common,
            tokenDetail: '42.0k in / 3.8k out',
            spendLimit: '42% limit',
            linesDiff: sim.lines,
            agentName: '@architect',
            sessionId: '#a8f31c09',
            cliVersion: 'v2.1.332',
            limit5h: codex.limit5h,
            limitWeekly: codex.limitWeekly,
            cacheState: 'warm 5m (3m)',
            cacheMiss: sim.cache === 0 ? 'expired' : '',
            effort: sim.effort,
            fastMode: 'Fast off',
            thinking: 'Thinking on',
            sessionName: 'Refactor statusline',
            pullRequest: 'PR#42 approved',
            gitDiff: `${sim.lines} * ?1`,
          }
        : {
            ...common,
            ...codex,
            cacheHit: `${sim.cache}% cached`,
            ...(!draft.asyncGit && { gitBranch: '', gitDiff: '' }),
          }
  Object.assign(
    values,
    Object.fromEntries(
      officialFields[cli].map(field => [
        field.id,
        sim.scenario === 'missing' ? '' : field.example,
      ])
    )
  )
  if (sim.scenario !== 'missing') {
    Object.assign(values, {
      'data:model.display_name': model,
      'data:thread.model.display_name': model,
      'data:model.id': sim.modelId,
      'data:thread.model.id': sim.modelId,
      'data:model.effort': sim.effort.toLowerCase(),
      'data:effort.level': sim.effort.toLowerCase(),
      'data:thread.model.reasoning_level': sim.effort.toLowerCase(),
      'data:context_window.used_percentage': String(sim.context),
      'data:thread.usage.context.used_percentage': String(sim.context),
      'data:context_window.remaining_percentage': String(100 - sim.context),
      'data:thread.usage.context.used_tokens': String(sim.tokens * 1000),
    })
  }
  if (sim.scenario === 'missing') {
    for (const id of [
      'context',
      'contextUsed',
      'contextFull',
      'ctxRemain',
      'contextRem',
      'quota',
      'limit5h',
      'limitWeekly',
      'cacheHit',
      'cacheState',
      'cacheMiss',
      'cacheTokens',
      'tokenDetail',
      'tokens',
      'effort',
      'fastMode',
      'thinking',
      'sessionName',
      'pullRequest',
    ])
      values[id] = ''
  } else if (sim.scenario === 'cold') {
    values.cacheHit = cli === 'codex' ? '0% cached' : '0% hit'
    values.cacheState = 'cold 5m'
    values.cacheMiss = 'expired'
  } else if (sim.scenario === 'expired') {
    for (const id of ['quota', 'limit5h', 'limitWeekly'])
      if (values[id])
        values[id] =
          values[id].replace(/ \([^)]*\)/g, '') + ' (refresh pending)'
    values.cacheState = 'warm 5m expired'
  }
  const nativeValues: Record<string, string> = {
    'model-with-reasoning': codex.model,
    model,
    reasoning: sim.effort,
    'context-remaining': common.contextRem,
    'context-used': `${sim.context}% used`,
    'five-hour-limit': codex.limit5h,
    'weekly-limit': codex.limitWeekly,
    'current-dir': folder,
    'project-name': folder,
    'git-branch': branch,
    hostname: 'workstation',
    'context-window-size': '256k context',
    'used-tokens': `${sim.tokens}k tokens`,
    'total-input-tokens': '64k in',
    'total-output-tokens': '8.2k out',
    'thread-credits': '4 credits',
    'estimated-thread-cost': sim.cost,
    'fast-mode': 'Fast',
    provider: 'OpenAI',
    profile: 'default',
    'pull-request-number': codex.prNumber,
    'branch-changes': sim.lines,
    'run-state': sim.state,
    'approval-mode': 'on-request',
    permissions: 'workspace',
    'task-progress': '3/5',
    'thread-name': codex.threadName,
    'thread-title': 'Refactor statusline',
    'thread-id': '0198a26c…',
    'raw-output': 'raw',
    daybreak: 'Daybreak',
    'workspace-headline': 'Workspace',
    'codex-version': codex.codexVer,
  }
  if (sim.scenario === 'missing') {
    for (const id of [
      'thread-name',
      'context-remaining',
      'context-used',
      'five-hour-limit',
      'weekly-limit',
      'used-tokens',
      'total-input-tokens',
      'total-output-tokens',
      'thread-credits',
      'estimated-thread-cost',
      'fast-mode',
      'daybreak',
      'reasoning',
      'workspace-headline',
      'task-progress',
      'pull-request-number',
    ])
      nativeValues[id] = ''
    nativeValues['thread-title'] = nativeValues['thread-id'] as string
    nativeValues['model-with-reasoning'] = model
  }
  const titleValues: Record<string, string> =
    cli === 'codex'
      ? {
          ...nativeValues,
          activity: busy ? '⠋' : '',
          'app-name': 'codex',
        }
      : {
          ...values,
          spinner: busy ? '*' : '',
          appName: cli,
          model: cli === 'agy' ? modelTitle(model, sim.effort) : model,
        }
  const title =
    cli === 'codex'
      ? codexTitle(draft.titleItems, titleValues)
      : draft.titleItems
          .filter(item => item.enabled)
          .map(item => titleValues[item.id])
          .filter(Boolean)
          .join(' · ')
  const titleIsCustom =
    cli === 'codex'
      ? draft.exportTitle
      : cli === 'agy'
        ? ['native', 'osc'].includes(draft.agyTitleMode)
        : draft.claudeTitleMode === 'osc'
  let rows: Token[][]
  const count = new Set(
    draft.modules
      .filter(module => module.row > 0 && values[module.id])
      .map(module => module.row)
  ).size
  const budget = layoutBudget(
    draft,
    knownWidth,
    cli === 'claude' && draft.autoHeight && sim.terminalLines > 0
      ? Math.max(0, sim.terminalLines - draft.reserveRows)
      : -1,
    count
  )
  const max = budget.inner
  const truncate = cli !== 'codex' && max >= 0
  if (cli === 'codex' && draft.mode === 'native') {
    const tokens = draft.native.flatMap<Token>((id, index) => {
      const text = nativeValues[id]
      return text
        ? [
            {
              text,
              color: draft.useColors
                ? ['#8ea7ff', '#66d8c8', '#ffbd78'][index % 3]
                : undefined,
            },
          ]
        : []
    })
    rows = [
      tokens.flatMap((token, index) =>
        index ? [{ text: ' · ' }, token] : [token]
      ),
    ]
  } else {
    const separator = cli === 'codex' ? draft.sepChar : shellSeparator(draft)
    const modelIds = ['modelName', 'effort', 'modelSlug']
    rows = Array.from(
      { length: cli === 'codex' ? 1 : draft.rowCount },
      (_, index) => index + 1
    ).map(row => {
      let active = draft.modules.filter(
        module => module.row === row && values[module.id]
      )
      const limits = thresholdsFor(draft.presentation, common.modelId)
      const metric = (
        id: string
      ): ['context' | 'quota', number] | undefined => {
        if (['context', 'contextUsed', 'contextRem', 'ctxRemain'].includes(id))
          return ['context', sim.context]
        if (id === 'limit5h') return ['quota', sim.fiveHour]
        if (id === 'limitWeekly') return ['quota', sim.weekly]
        if (id === 'quota') return ['quota', Math.min(sim.fiveHour, sim.weekly)]
      }
      const priority = (module: (typeof active)[number]) => {
        const value = metric(module.id)
        const warning =
          value &&
          (value[0] === 'context'
            ? value[1] >= limits.contextWarn
            : value[1] <= limits.quotaWarn)
        return warning ||
          (module.id === 'agentState' &&
            ['CONFIRM!', 'REVIEW', 'ERROR'].includes(sim.state))
          ? 3
          : modulePriority(module)
      }
      if (truncate && draft.presentation.adaptiveLayout && max > 0) {
        const width = () =>
          [
            ...active
              .map(
                module =>
                  (module.showIcon
                    ? iconGlyph(module.hex, sim.context) + ' '
                    : '') + values[module.id]
              )
              .join(separator),
          ].reduce((sum, char) => sum + terminalCellWidth(char), 0)
        if (width() > max) {
          for (const module of active.filter(module =>
            ['folder', 'projectDir'].includes(module.id)
          )) {
            const leaf = (values[module.id] as string)
              .split(/[\\/]/)
              .at(-1) as string
            let cells = 0
            let short = ''
            for (const char of leaf) {
              cells += terminalCellWidth(char)
              if (cells >= 18) break
              short += char
            }
            values[module.id] =
              [...leaf].reduce(
                (sum, char) => sum + terminalCellWidth(char),
                0
              ) > 18
                ? short + '…'
                : leaf
          }
        }
        while (active.length > 1 && width() > max) {
          const drop = active
            .map((module, index) => ({ module, index, rank: priority(module) }))
            .filter(item => item.rank < 3)
            .sort((a, b) => a.rank - b.rank || b.index - a.index)[0]
          if (!drop) break
          active = active.filter(module => module !== drop.module)
        }
      }
      return active.flatMap((module, index) => {
        const value = metric(module.id)
        const token = {
          text:
            (module.showIcon ? iconGlyph(module.hex, sim.context) + ' ' : '') +
            values[module.id],
          color:
            cli !== 'codex' && !draft.useColors
              ? undefined
              : value
                ? metricColor(
                    draft.presentation,
                    common.modelId,
                    value[0],
                    value[1],
                    module.color
                  )
                : module.color,
          weight: module.weight,
          italic: module.italic,
          underline: module.underline,
          href: cli !== 'agy' ? module.href : undefined,
          linkTitle: cli === 'codex' ? module.linkTitle : undefined,
          background:
            (cli === 'codex' || draft.useColors) && draft.useBg
              ? draft.bgColor
              : undefined,
          gap: cli === 'codex' && index > 0 ? draft.gap : undefined,
        }
        if (index === 0 || (cli === 'codex' && !draft.sepChar)) return [token]
        const prior = active[index - 1]
        const sub =
          cli === 'agy' &&
          prior &&
          modelIds.includes(module.id) &&
          modelIds.includes(prior.id)
        const pad = ' '.repeat(draft.syncSubSepPad ? draft.sepPad : 1)
        return [
          {
            text: sub ? `${pad}·${pad}` : separator,
            gap: cli === 'codex' ? draft.gap : undefined,
            background:
              (cli === 'codex' || draft.useColors) && draft.useBg
                ? draft.bgColor
                : undefined,
            color:
              cli !== 'codex' && !draft.useColors ? undefined : draft.sepColor,
          },
          token,
        ]
      })
    })
  }
  if (truncate) {
    rows = rows.map(row => {
      if (max <= 0) return []
      const width = row.reduce(
        (total, token) =>
          total +
          [...token.text].reduce(
            (cells, character) => cells + terminalCellWidth(character),
            0
          ),
        0
      )
      if (width <= max) return row
      let cells = 0
      const clipped: Token[] = []
      for (const token of row) {
        let text = ''
        for (const character of token.text) {
          cells += terminalCellWidth(character)
          if (cells >= max) return [...clipped, { ...token, text: text + '…' }]
          text += character
        }
        clipped.push({ ...token, text })
      }
      return clipped
    })
  }
  try {
    return {
      title: titleIsCustom ? title : cliNames[cli],
      rows:
        cli === 'codex'
          ? draft.mode === 'mcp' && codexNeedsModernUi(draft)
            ? codexUiRows(
                codexTree(
                  draft,
                  draft.modules.map(module => ({
                    module,
                    value: values[module.id] ?? '',
                    icon: module.showIcon
                      ? iconGlyph(module.hex, sim.context)
                      : '',
                    color: ['context', 'limit5h', 'limitWeekly'].includes(
                      module.id
                    )
                      ? metricColor(
                          draft.presentation,
                          common.modelId,
                          module.id === 'context' ? 'context' : 'quota',
                          module.id === 'context'
                            ? sim.context
                            : module.id === 'limit5h'
                              ? sim.fiveHour
                              : sim.weekly,
                          module.color
                        )
                      : module.color,
                  }))
                )
              )
            : rows.filter(row => row.length > 0)
          : frameRows(rows, draft, knownWidth, budget),
    }
  } catch (error) {
    if (!(error instanceof CodexUiLimitError)) throw error
    return {
      title: titleIsCustom ? title : cliNames[cli],
      rows: [],
      error: error.message,
    }
  }
}
