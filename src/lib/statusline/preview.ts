import type { Cli } from '@/lib/tauri-bindings'
import { cliNames, type Draft } from './model'
import { shellSeparator } from './powershell'
import { terminalCellWidth } from './terminal-width'
import {
  gauge,
  metricColor,
  modulePriority,
  thresholdsFor,
} from './presentation'

export interface Token {
  text: string
  color?: string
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

export function preview(cli: Cli, draft: Draft) {
  const sim = draft.sim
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
  const ring = `${gauge(sim.context, draft.presentation.barStyle)}${sim.context}% · ${sim.tokens}k`
  const codex = {
    model: `${model} · ${sim.effort}`,
    runState: sim.state,
    limit5h: `5h ${gauge(sim.fiveHour, barStyle)}${sim.fiveHour}% (1h42m)`,
    limitWeekly: `7d ${gauge(sim.weekly, barStyle)}${sim.weekly}%`,
    cacheTokens: 'read 48k / write 8k / other 8k',
    tokens: '64k in / 8.2k out',
    taskProgress: '3/5',
    gitDiff: sim.lines,
    prNumber: '#42',
    permissions: 'on-request',
    threadName: 'refactor-mcp',
    codexVer: 'v0.172.0',
  }
  const common = {
    modelName: model,
    modelId: sim.modelId,
    context: ring,
    contextUsed: ring,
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
                    `${pool}-5h ${gauge(sim.fiveHour, barStyle)}${sim.fiveHour}%`,
                  ]),
              `${pool}-weekly ${gauge(sim.weekly, barStyle)}${sim.weekly}%`,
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
          cliVersion: 'agy v1.5.18',
        }
      : cli === 'claude'
        ? {
            ...common,
            tokenDetail: '42.0k in / 3.8k out',
            spendLimit: '42% limit',
            linesDiff: sim.lines,
            agentName: '@architect',
            sessionId: '#a8f31c09',
            cliVersion: 'v2.1.317',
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
  if (sim.scenario === 'missing') {
    for (const id of [
      'context',
      'contextUsed',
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
  const titleValues: Record<string, string> =
    cli === 'codex'
      ? {
          spinner: busy ? '⠋' : '•',
          'run-state': sim.state,
          'app-name': 'codex',
          project: folder,
          'git-branch': branch,
          model,
          thread: codex.threadName,
          'task-progress': codex.taskProgress,
        }
      : {
          ...values,
          spinner: busy ? '⠋' : '',
          appName: cli,
          model: cli === 'agy' ? `${model} · ${sim.effort}` : model,
        }
  const title = draft.titleItems
    .filter(item => item.enabled)
    .map(item => titleValues[item.id])
    .filter(Boolean)
    .join(' · ')
  const titleIsCustom =
    cli === 'codex'
      ? draft.exportTitle
      : cli === 'agy'
        ? draft.agyTitleMode !== 'unmanaged'
        : draft.oscTitleSync
  let rows: Token[][]
  if (cli === 'codex' && draft.mode === 'native') {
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
    const separator =
      cli === 'codex'
        ? ' '.repeat(draft.gap) + draft.sepChar + ' '.repeat(draft.gap)
        : shellSeparator(draft)
    const modelIds = ['modelName', 'effort', 'modelSlug']
    rows = [1, 2].map(row => {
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
      if (
        cli !== 'codex' &&
        draft.autoTruncate &&
        draft.presentation.adaptiveLayout &&
        sim.columns > 20
      ) {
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
        const max = sim.columns - (cli === 'agy' ? 2 : 4)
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
        }
        if (index === 0) return [token]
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
            color:
              cli !== 'codex' && !draft.useColors ? undefined : draft.sepColor,
          },
          token,
        ]
      })
    })
  }
  const max = draft.sim.columns - (cli === 'agy' ? 2 : 4)
  if (cli !== 'codex' && draft.autoTruncate && draft.sim.columns > 20) {
    rows = rows.map(row => {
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
          if (cells >= max)
            return [...clipped, { text: text + '…', color: token.color }]
          text += character
        }
        clipped.push({ ...token, text })
      }
      return clipped
    })
  }
  return {
    title: titleIsCustom && title ? title : cliNames[cli],
    rows: rows.filter(row => row.length > 0),
  }
}
