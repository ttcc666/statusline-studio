import { validColor, validLink } from './capabilities'
import type { Token } from './preview'

export function codexUiRows(tree: unknown): Token[][] {
  if (new TextEncoder().encode(JSON.stringify(tree)).length > 65536)
    throw new Error('Codex UI exceeds 64 KiB')
  let nodes = 0
  let bytes = 0
  function visit(
    node: unknown,
    inherited: Omit<Token, 'text'>,
    depth: number
  ): Token | null {
    if (node === null) return null
    if (++nodes > 256 || depth > 16)
      throw new Error('Codex UI exceeds node or depth limit')
    if (typeof node === 'string') {
      bytes += new TextEncoder().encode(node).length
      if (bytes > 16384) throw new Error('Codex UI exceeds text limit')
      return { ...inherited, text: node }
    }
    if (typeof node !== 'object' || !node || Array.isArray(node))
      throw new Error('Invalid Codex UI node')
    const input = node as Record<string, unknown>
    if (
      !['text', 'row', 'link', 'bold', 'italic', 'underline'].includes(
        String(input.type)
      ) ||
      !Array.isArray(input.children)
    )
      throw new Error('Invalid Codex UI element')
    if (
      input.props !== undefined &&
      (typeof input.props !== 'object' ||
        input.props === null ||
        Array.isArray(input.props))
    )
      throw new Error('Invalid Codex UI props')
    const props = (input.props ?? {}) as Record<string, unknown>
    const style = { ...inherited }
    if (input.type === 'text') {
      if (props.color != null) {
        if (!validColor(props.color, true) || !props.color)
          throw new Error('Invalid Codex text color')
        style.color = props.color
      }
      if (props.weight != null) {
        if (props.weight !== 'normal' && props.weight !== 'bold')
          throw new Error('Invalid Codex text weight')
        style.weight = props.weight
      }
      for (const key of ['italic', 'underline'] as const) {
        if (props[key] != null) {
          if (typeof props[key] !== 'boolean')
            throw new Error('Invalid Codex text style')
          style[key] = props[key]
        }
      }
    } else if (input.type === 'bold') style.weight = 'bold'
    else if (input.type === 'italic') style.italic = true
    else if (input.type === 'underline') style.underline = true
    else if (input.type === 'link') {
      if (!validLink(props.href) || !props.href)
        throw new Error('Invalid Codex link')
      if (props.title != null && typeof props.title !== 'string')
        throw new Error('Invalid Codex link title')
      style.href = props.href
      style.linkTitle =
        props.title == null ? undefined : (props.title as string)
    } else if (input.type === 'row') {
      if (!Number.isSafeInteger(props.gap) || (props.gap as number) < 0)
        throw new Error('Invalid Codex row gap')
      if (
        props.wrap !== undefined &&
        props.wrap !== 'wrap' &&
        props.wrap !== 'nowrap'
      )
        throw new Error('Invalid Codex row wrap')
      if (props.background != null) {
        if (!validColor(props.background, true) || !props.background)
          throw new Error('Invalid Codex row background')
        style.background = props.background
      }
    }
    const children = input.children
      .map(child => visit(child, style, depth + 1))
      .filter((child): child is Token => child !== null)
    if (input.type === 'row') {
      children.forEach((child, index) => {
        if (index > 0) child.gap = props.gap as number
      })
    }
    return {
      ...style,
      text: children.map(child => child.text).join(''),
      children,
      wrap:
        input.type === 'row'
          ? ((props.wrap as Token['wrap']) ?? 'nowrap')
          : undefined,
    }
  }
  const root = visit(tree, {}, 0)
  return root ? [[root]] : []
}

export function ansiRows(output: string): Token[][] {
  if (output === '') return []
  const style: Omit<Token, 'text'> = { color: undefined }
  // eslint-disable-next-line no-control-regex -- Parse SGR and OSC 8 without counting them as text.
  const controls = /(\x1b\[[0-9;]*m|\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\))/g
  return output
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
    .map(line => {
      const tokens: Token[] = []
      for (const part of line.split(controls)) {
        if (part.startsWith('\x1b[')) {
          const codes = part.slice(2, -1).split(';').map(Number)
          for (let i = 0; i < codes.length; i++) {
            const code = codes[i]
            if (code === 0) {
              delete style.color
              delete style.background
              delete style.weight
              delete style.italic
              delete style.underline
            } else if (code === 1 || code === 22)
              style.weight = code === 1 ? 'bold' : 'normal'
            else if (code === 3 || code === 23) style.italic = code === 3
            else if (code === 4 || code === 24) style.underline = code === 4
            else if (code === 39) delete style.color
            else if (code === 49) delete style.background
            else if ((code === 38 || code === 48) && codes[i + 1] === 2) {
              const rgb = codes.slice(i + 2, i + 5)
              if (
                rgb.length !== 3 ||
                rgb.some(value => value < 0 || value > 255)
              )
                throw new Error('Invalid ANSI RGB color')
              style[code === 38 ? 'color' : 'background'] =
                '#' +
                rgb.map(value => value.toString(16).padStart(2, '0')).join('')
              i += 4
            }
          }
        } else if (part.startsWith('\x1b]8;')) {
          const href = part
            .slice(part.indexOf(';', 4) + 1)
            // eslint-disable-next-line no-control-regex -- OSC uses BEL or ESC-backslash terminators.
            .replace(/(?:\u0007|\u001b\\)$/, '')
          if (!validLink(href)) throw new Error('Invalid ANSI link')
          if (href) style.href = href
          else delete style.href
        } else if (part) tokens.push({ ...style, text: part })
      }
      return tokens
    })
}
