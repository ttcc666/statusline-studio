import type { BorderGlyphs } from './custom-styles'

export const codexColors = [
  'primary',
  'surface',
  'accent',
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'status-model',
  'status-path',
  'status-branch',
  'status-state',
  'status-usage',
  'status-limit',
  'status-metadata',
  'status-mode',
  'status-thread',
  'status-progress',
] as const

export const borderCharacters = {
  none: ['', '', '', '', '', ''],
  single: ['┌', '┐', '└', '┘', '─', '│'],
  rounded: ['╭', '╮', '╰', '╯', '─', '│'],
  double: ['╔', '╗', '╚', '╝', '═', '║'],
  ascii: ['+', '+', '+', '+', '-', '|'],
} as const

export interface Border {
  style: keyof typeof borderCharacters | 'custom'
  scope: 'block' | 'row'
  color: string
  paddingX: number
  paddingY: number
  width: 'content' | 'terminal'
}

export function resolveBorder(style: Border['style'], custom: BorderGlyphs) {
  return style === 'custom' ? custom : borderCharacters[style]
}

export interface TextStyle {
  weight?: 'normal' | 'bold'
  italic?: boolean
  underline?: boolean
  href?: string
  linkTitle?: string
}

export const defaultBorder: Border = {
  style: 'none',
  scope: 'block',
  color: '',
  paddingX: 1,
  paddingY: 0,
  width: 'content',
}

export function validColor(value: unknown, codex = false): value is string {
  return (
    typeof value === 'string' &&
    (value === '' ||
      /^#[\da-f]{6}$/i.test(value) ||
      (codex && codexColors.some(color => color === value)))
  )
}

export function validLink(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (value === '') return true
  if (!/^https?:\/\//i.test(value)) return false
  if (/\p{Cc}|\s/u.test(value) || new TextEncoder().encode(value).length > 8192)
    return false
  // URL.canParse is not available in every supported WebView/test runtime.
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname)
  } catch {
    return false
  }
}

export function validTextStyle(value: TextStyle) {
  return (
    (value.weight === undefined || ['normal', 'bold'].includes(value.weight)) &&
    (value.italic === undefined || typeof value.italic === 'boolean') &&
    (value.underline === undefined || typeof value.underline === 'boolean') &&
    (value.href === undefined || validLink(value.href)) &&
    (value.linkTitle === undefined || typeof value.linkTitle === 'string')
  )
}

// Illustrative colors only. Codex resolves the exported names against its theme.
const previewColors: Record<string, string> = {
  primary: '#e5e7eb',
  surface: '#1e2230',
  accent: '#8ea7ff',
  black: '#18181b',
  red: '#ef4444',
  green: '#22c55e',
  yellow: '#eab308',
  blue: '#60a5fa',
  magenta: '#d78aff',
  cyan: '#66d8c8',
  white: '#fafafa',
  'status-model': '#8ea7ff',
  'status-path': '#66d8c8',
  'status-branch': '#ffbd78',
  'status-state': '#22c55e',
  'status-usage': '#60a5fa',
  'status-limit': '#eab308',
  'status-metadata': '#a1a1aa',
  'status-mode': '#d78aff',
  'status-thread': '#66d8c8',
  'status-progress': '#60a5fa',
}

export function displayColor(color?: string) {
  return color ? (previewColors[color] ?? color) : undefined
}
