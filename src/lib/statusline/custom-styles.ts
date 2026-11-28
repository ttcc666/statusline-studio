import { terminalCellWidth } from './terminal-width'

export type BorderGlyphs = [string, string, string, string, string, string]

export interface CustomBar {
  full: string
  empty: string
  length: number
  prefix: string
  suffix: string
  showPercentage: boolean
}

export interface StylePreset<T> {
  name: string
  value: T
}

export interface CustomStyles {
  border: BorderGlyphs
  bar: CustomBar
  borderPresets: StylePreset<BorderGlyphs>[]
  barPresets: StylePreset<CustomBar>[]
}

export const defaultCustomBar: CustomBar = {
  full: '█',
  empty: '░',
  length: 8,
  prefix: '[',
  suffix: ']',
  showPercentage: true,
}

export function defaultCustomStyles(): CustomStyles {
  return {
    border: ['╭', '╮', '╰', '╯', '─', '│'],
    bar: { ...defaultCustomBar },
    borderPresets: [],
    barPresets: [],
  }
}

export function validStyleText(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    [...value].length <= max &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)
  )
}

export function validCell(value: unknown): value is string {
  return (
    validStyleText(value, 1) &&
    value.length > 0 &&
    !/[\p{M}\p{Emoji_Presentation}]/u.test(value) &&
    terminalCellWidth(value) === 1
  )
}

export function validBorderGlyphs(value: unknown): value is BorderGlyphs {
  return (
    Array.isArray(value) &&
    value.length === 6 &&
    value.every(char => validCell(char) && char.trim().length > 0)
  )
}

export function validCustomBar(value: unknown): value is CustomBar {
  if (!value || typeof value !== 'object') return false
  const bar = value as CustomBar
  return (
    validCell(bar.full) &&
    bar.full.trim().length > 0 &&
    validCell(bar.empty) &&
    Number.isSafeInteger(bar.length) &&
    bar.length >= 1 &&
    bar.length <= 64 &&
    validStyleText(bar.prefix, 8) &&
    validStyleText(bar.suffix, 8) &&
    typeof bar.showPercentage === 'boolean'
  )
}

export function validPresetName(value: unknown): value is string {
  return (
    validStyleText(value, 40) &&
    value.trim().length > 0 &&
    value === value.trim()
  )
}

function validPresets<T>(value: unknown, valid: (item: unknown) => item is T) {
  return (
    Array.isArray(value) &&
    value.length <= 32 &&
    value.every(
      item => item && validPresetName(item.name) && valid(item.value)
    ) &&
    new Set(value.map(item => item.name)).size === value.length
  )
}

export function validCustomStyles(value: unknown): value is CustomStyles {
  if (!value || typeof value !== 'object') return false
  const styles = value as CustomStyles
  return (
    validBorderGlyphs(styles.border) &&
    validCustomBar(styles.bar) &&
    validPresets(styles.borderPresets, validBorderGlyphs) &&
    validPresets(styles.barPresets, validCustomBar)
  )
}
