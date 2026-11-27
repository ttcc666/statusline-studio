import type { Cli } from '@/lib/tauri-bindings'
import type { Token } from './preview'

type Leaf = 'number' | 'percent' | 'fraction' | 'boolean' | 'string' | 'private'
type Schema = Leaf | { [key: string]: Schema } | readonly [Schema]
const quota: Schema = {
  remaining_fraction: 'fraction',
  remaining_amount: 'number',
  reset_time: 'string',
  reset_in_seconds: 'number',
  disabled: 'boolean',
}
const window: Schema = { used_percentage: 'percent', resets_at: 'number' }
const context: Schema = {
  used_percentage: 'percent',
  remaining_percentage: 'percent',
  context_window_size: 'number',
  total_input_tokens: 'number',
  total_output_tokens: 'number',
  current_usage: {
    input_tokens: 'number',
    output_tokens: 'number',
    cache_read_input_tokens: 'number',
    cache_creation_input_tokens: 'number',
  },
}

// A shared leaf-level allowlist: never copy an entire provider object.
export const payloadSchemas: Record<Cli, Schema> = {
  agy: {
    model: { id: 'string', display_name: 'string', effort: 'string' },
    context_window: context,
    cost: { total_usd: 'number', subagent_usd: 'number' },
    exceeds_200k_tokens: 'boolean',
    quota: {
      'gemini-5h': quota,
      'gemini-weekly': quota,
      '3p-5h': quota,
      '3p-weekly': quota,
      'gemini-argon-wtu-weekly': quota,
    },
    workspace: { current_dir: 'private', project_dir: 'private' },
    cwd: 'private',
    vcs: { branch: 'private', type: 'string' },
    conversation_id: 'private',
    conversation_title: 'private',
    agent_state: 'string',
    tool_confirmation_pending: 'boolean',
    agent: { name: 'private' },
    subagents: [{ status: 'string' }],
    task_count: 'number',
    artifact_count: 'number',
    pending_input_count: 'number',
    terminal_width: 'number',
    version: 'string',
    plan_tier: 'string',
    email: 'private',
    vim: { mode: 'string' },
    cycle_mode: 'string',
    sandbox: { enabled: 'boolean' },
  },
  claude: {
    model: { id: 'string', display_name: 'string' },
    context_window: context,
    cost: {
      total_cost_usd: 'number',
      total_duration_ms: 'number',
      total_api_duration_ms: 'number',
      total_lines_added: 'number',
      total_lines_removed: 'number',
    },
    rate_limits: {
      five_hour: window,
      seven_day: window,
      spend_limit: { used_percentage: 'number' },
    },
    prompt_cache: {
      warm: 'boolean',
      ttl: 'string',
      expires_at: 'number',
      hit_ratio: 'fraction',
      last_miss_cause: { causes: ['string'] },
    },
    effort: { level: 'string' },
    fast_mode: 'boolean',
    thinking: { enabled: 'boolean' },
    session_name: 'private',
    session_id: 'private',
    cwd: 'private',
    workspace: { current_dir: 'private', project_dir: 'private' },
    worktree: { branch: 'private' },
    pr: { number: 'number', kind: 'string', review_state: 'string' },
    agent: { name: 'private' },
    vim: { mode: 'string' },
    version: 'string',
  },
  codex: {
    app: { cli_version: 'string' },
    account: {
      rate_limits: [
        {
          limit_id: 'string',
          primary_limit: { used_percent: 'percent', resets_at: 'number' },
          secondary_limit: { used_percent: 'percent', resets_at: 'number' },
        },
      ],
    },
    thread: {
      id: 'private',
      name: 'private',
      model: {
        id: 'string',
        display_name: 'string',
        reasoning_level: 'string',
      },
      agent: { state: 'string' },
      permissions: { display_name: 'string' },
      workspace: { cwd: 'private' },
      usage: {
        context: { used_percentage: 'percent', used_tokens: 'number' },
        total: {
          total_input_tokens: 'number',
          output_tokens: 'number',
          cache_read_input_tokens: 'number',
          cache_write_input_tokens: 'number',
          other_input_tokens: 'number',
        },
        cost: { total_cost_usd: 'number' },
      },
    },
  },
}

export const payloadLimit = 256 * 1024

export function payloadCapabilities(
  cli: Cli,
  payload: Record<string, unknown>
) {
  const fields =
    cli === 'codex'
      ? [
          'thread.model.id',
          'thread.usage.context.used_percentage',
          'account.rate_limits',
          'thread.usage.total.cache_read_input_tokens',
          'thread.usage.total.cache_write_input_tokens',
          'thread.usage.total.other_input_tokens',
        ]
      : cli === 'agy'
        ? [
            'model.id',
            'context_window.used_percentage',
            'quota',
            'agent_state',
            'subagents',
            'conversation_title',
          ]
        : [
            'model.id',
            'context_window.used_percentage',
            'rate_limits.five_hour.used_percentage',
            'rate_limits.seven_day.used_percentage',
            'prompt_cache.hit_ratio',
            'prompt_cache.warm',
            'prompt_cache.expires_at',
            'prompt_cache.last_miss_cause.causes',
            'fast_mode',
            'thinking.enabled',
            'session_name',
            'pr.number',
          ]
  return fields.map(field => {
    let value: unknown = payload
    for (const part of field.split('.'))
      value =
        value && typeof value === 'object'
          ? (value as Record<string, unknown>)[part]
          : undefined
    return {
      field,
      provided:
        value !== undefined &&
        value !== null &&
        (typeof value !== 'object' || Object.keys(value).length > 0),
    }
  })
}

function select(
  value: unknown,
  schema: Schema,
  redact: boolean,
  path: string
): unknown {
  if (value === null) return null
  if (typeof schema === 'string') {
    if (schema === 'boolean' && typeof value === 'boolean') return value
    if (
      (schema === 'string' || schema === 'private') &&
      typeof value === 'string'
    ) {
      if (value.length > 4096)
        throw new Error(`${path}: string exceeds 4096 characters`)
      return redact && schema === 'private'
        ? '[redacted]'
        : value.replace(/\p{Cc}/gu, ' ')
    }
    if (
      ['number', 'percent', 'fraction'].includes(schema) &&
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= 0 &&
      (schema === 'number' || value <= (schema === 'percent' ? 100 : 1))
    )
      return value
    throw new Error(`${path}: expected ${schema}`)
  }
  if (Array.isArray(schema)) {
    if (!Array.isArray(value) || value.length > 256)
      throw new Error(`${path}: expected an array with at most 256 entries`)
    return value.map((item, index) =>
      select(item, schema[0] as Schema, redact, `${path}[${index}]`)
    )
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${path}: expected an object`)
  const source = value as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => Object.hasOwn(source, key))
      .map(([key, child]) => [
        key,
        select(source[key], child, redact, `${path}.${key}`),
      ])
  )
}

export function parsePayload(
  cli: Cli,
  text: string,
  redact = false
): Record<string, unknown> {
  if (new TextEncoder().encode(text).length > payloadLimit)
    throw new Error('Payload exceeds 256 KiB')
  const source: unknown = JSON.parse(text)
  if (!source || typeof source !== 'object' || Array.isArray(source))
    throw new Error('Expected a statusline JSON object')
  const obj = source as Record<string, unknown>
  if (
    cli === 'codex'
      ? !obj.thread || 'context_window' in obj
      : 'thread' in obj || 'account' in obj
  )
    throw new Error(`Payload does not match ${cli}`)
  if (
    cli === 'agy' &&
    ('prompt_cache' in obj || 'rate_limits' in obj || 'session_id' in obj)
  )
    throw new Error('Claude payload cannot be used as agy')
  if (
    cli === 'claude' &&
    ('quota' in obj || 'agent_state' in obj || 'conversation_id' in obj)
  )
    throw new Error('agy payload cannot be used as Claude')
  const selected = select(obj, payloadSchemas[cli], redact, cli) as Record<
    string,
    unknown
  >
  if (!Object.keys(selected).length)
    throw new Error('No recognized statusline fields')
  return selected
}

export function diagnosticRows(cli: Cli, output: string): Token[][] {
  if (cli === 'codex') {
    const result = JSON.parse(output) as {
      ui: {
        props: { gap: number }
        children: { props: { color?: string }; children: string[] }[]
      }
    }
    return [
      result.ui.children.map((node, index) => ({
        text:
          (index ? ' '.repeat(result.ui.props.gap) : '') +
          node.children.join(''),
        color: node.props.color,
      })),
    ]
  }
  return output
    .trimEnd()
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => {
      const tokens: Token[] = []
      let color: string | undefined
      // eslint-disable-next-line no-control-regex -- Parse ANSI color sequences from generated output.
      for (const part of line.split(/(\x1b\[[0-9;]*m)/)) {
        // eslint-disable-next-line no-control-regex -- Truecolor SGR starts with ESC.
        const rgb = /^\x1b\[38;2;(\d+);(\d+);(\d+)m$/.exec(part)
        if (rgb)
          color =
            '#' +
            rgb
              .slice(1)
              .map(channel => Number(channel).toString(16).padStart(2, '0'))
              .join('')
        else if (part.startsWith('\x1b[')) color = undefined
        else if (part) tokens.push({ text: part, color })
      }
      return tokens
    })
}
