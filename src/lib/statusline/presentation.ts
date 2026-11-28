import type { StatusModule } from './model'
import { defaultCustomBar, type CustomBar } from './custom-styles'

export const barStyles = {
  none: ['', ''],
  segments: ['▮', '▯'],
  squares: ['■', '□'],
  dots: ['●', '○'],
  ascii: ['#', '-'],
} as const

export interface Thresholds {
  contextWarn: number
  contextDanger: number
  quotaWarn: number
  quotaDanger: number
}

export interface Presentation extends Thresholds {
  healthColors: boolean
  barStyle: keyof typeof barStyles | 'custom'
  adaptiveLayout: boolean
  modelThresholds: { model: string; thresholds: Thresholds }[]
}

export const defaultPresentation: Presentation = {
  healthColors: true,
  barStyle: 'none',
  adaptiveLayout: true,
  contextWarn: 70,
  contextDanger: 88,
  quotaWarn: 25,
  quotaDanger: 10,
  modelThresholds: [],
}

export function validThresholds(value: Thresholds) {
  return (
    [
      value.contextWarn,
      value.contextDanger,
      value.quotaWarn,
      value.quotaDanger,
    ].every(
      number => Number.isFinite(number) && number >= 0 && number <= 100
    ) &&
    value.contextWarn < value.contextDanger &&
    value.quotaDanger < value.quotaWarn
  )
}

export function thresholdsFor(
  settings: Presentation,
  model: string
): Thresholds {
  return (
    settings.modelThresholds.find(entry => entry.model === model)?.thresholds ??
    settings
  )
}

export function metricColor(
  settings: Presentation,
  model: string,
  kind: 'context' | 'quota',
  value: number | undefined,
  base: string
) {
  if (!settings.healthColors || value === undefined) return base
  const limits = thresholdsFor(settings, model)
  const danger =
    kind === 'context'
      ? value >= limits.contextDanger
      : value <= limits.quotaDanger
  const warning =
    kind === 'context' ? value >= limits.contextWarn : value <= limits.quotaWarn
  return danger ? '#ef4444' : warning ? '#f59e0b' : '#22c55e'
}

export function resolveBar(
  style: Presentation['barStyle'],
  custom: CustomBar
): CustomBar {
  if (style === 'custom') return custom
  const [full, empty] = barStyles[style]
  return {
    full,
    empty,
    length: 8,
    prefix: '',
    suffix: '',
    showPercentage: true,
  }
}

export function gauge(
  value: number,
  style: Presentation['barStyle'],
  custom = defaultCustomBar
) {
  if (style === 'none') return ''
  const bar = resolveBar(style, custom)
  const count = Math.floor(
    (Math.max(0, Math.min(100, value)) * bar.length) / 100 + 0.5
  )
  return (
    bar.prefix +
    bar.full.repeat(count) +
    bar.empty.repeat(bar.length - count) +
    bar.suffix +
    ' '
  )
}

export function gaugeMetric(
  value: number,
  style: Presentation['barStyle'],
  custom: CustomBar
) {
  const bar = gauge(value, style, custom)
  return style === 'custom' && !custom.showPercentage
    ? bar.slice(0, -1)
    : `${bar}${value}%`
}

export function modulePriority(module: StatusModule) {
  return (
    module.priority ??
    ([
      'agentState',
      'runState',
      'context',
      'contextUsed',
      'quota',
      'limit5h',
      'limitWeekly',
    ].includes(module.id)
      ? 2
      : 1)
  )
}
