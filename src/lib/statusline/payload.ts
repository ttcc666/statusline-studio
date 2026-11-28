import type { Cli } from '@/lib/tauri-bindings'
import type { Token } from './preview'
import { ansiRows, codexUiRows } from './diagnostic-ui'
import {
  officialFields,
  officialSchema,
  officialValue,
  type PayloadSchema as Schema,
} from './official-fields'

export const payloadSchemas: Record<Cli, Schema> = {
  agy: officialSchema('agy'),
  claude: officialSchema('claude'),
  codex: officialSchema('codex'),
}

export const payloadLimit = 256 * 1024

export function payloadCapabilities(
  cli: Cli,
  payload: Record<string, unknown>
) {
  return officialFields[cli].map(({ path }) => ({
    field: path,
    provided: officialValue(payload, path) !== '',
  }))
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
      ['number', 'delta', 'percent', 'fraction'].includes(schema) &&
      typeof value === 'number' &&
      Number.isFinite(value) &&
      (schema === 'delta' || value >= 0) &&
      (['number', 'delta'].includes(schema) ||
        value <= (schema === 'percent' ? 100 : 1))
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
  if ('*' in schema) {
    const keys = Object.keys(source)
    if (
      keys.length > 256 ||
      keys.some(key => key.length > 256 || /\p{Cc}/u.test(key))
    )
      throw new Error(`${path}: invalid dictionary keys`)
    return Object.fromEntries(
      keys.map(key => [
        key,
        select(source[key], schema['*'] as Schema, redact, `${path}.${key}`),
      ])
    )
  }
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
  if (cli === 'agy' && ('prompt_cache' in obj || 'rate_limits' in obj))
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
    const result = JSON.parse(output) as { ui: unknown }
    return codexUiRows(result.ui)
  }
  return ansiRows(output)
}
