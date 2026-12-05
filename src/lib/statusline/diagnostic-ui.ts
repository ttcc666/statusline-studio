import { validColor, validLink } from './capabilities'
import type { Token } from './preview'
import { badgeColors, codexIcons } from './codex-layout'

export class CodexUiLimitError extends Error {}

export function codexUiRows(tree: unknown): Token[][] {
  if (new TextEncoder().encode(JSON.stringify(tree)).length > 65536)
    throw new CodexUiLimitError('Codex UI exceeds 64 KiB')
  let nodes = 0
  let bytes = 0
  function visit(
    node: unknown,
    inherited: Omit<Token, 'text'>,
    depth: number
  ): Token | null {
    if (node === null) return null
    if (++nodes > 256 || depth > 16)
      throw new CodexUiLimitError('Codex UI exceeds node or depth limit')
    if (typeof node === 'string') {
      bytes += new TextEncoder().encode(node).length
      if (bytes > 16384)
        throw new CodexUiLimitError('Codex UI exceeds text limit')
      return { ...inherited, text: node }
    }
    if (typeof node !== 'object' || !node || Array.isArray(node))
      throw new Error('Invalid Codex UI node')
    const input = node as Record<string, unknown>
    if (
      typeof input.type !== 'string' ||
      ![
        'text',
        'row',
        'col',
        'box',
        'spacer',
        'badge',
        'code',
        'list',
        'list-item',
        'icon',
        'link',
        'bold',
        'italic',
        'underline',
      ].includes(input.type) ||
      (input.children === undefined
        ? !['spacer', 'icon'].includes(input.type)
        : !Array.isArray(input.children)) ||
      Object.keys(input).some(
        key => !['type', 'props', 'children'].includes(key)
      )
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
    const type = input.type as string
    const allowed: Record<string, string[]> = {
      text: [
        'color',
        'weight',
        'italic',
        'underline',
        'preserveWhitespace',
        'maxLines',
      ],
      row: ['gap', 'background', 'wrap', 'justify'],
      col: ['gap'],
      box:
        props.direction === 'row'
          ? ['direction', 'gap', 'background', 'wrap', 'justify']
          : ['direction', 'gap'],
      link: ['href', 'title'],
      badge: ['color'],
      icon: ['name', 'inline'],
      list: ['marker'],
    }
    if (
      (input.props !== undefined && !Object.hasOwn(allowed, type)) ||
      Object.keys(props).some(key => !allowed[type]?.includes(key))
    )
      throw new Error('Invalid Codex UI property')
    if (
      type === 'box' &&
      props.direction !== undefined &&
      !['row', 'col'].includes(props.direction as string)
    )
      throw new Error('Invalid Codex box direction')
    const rawChildren = (input.children ?? []) as unknown[]
    if (['spacer', 'icon'].includes(type) && rawChildren.length)
      throw new Error('Invalid Codex leaf children')
    if (
      type === 'list' &&
      (rawChildren.some(child => child === null) ||
        (props.marker !== undefined &&
          !['bullet', 'number', 'none'].includes(props.marker as string)))
    )
      throw new Error('Invalid Codex list')
    if (type === 'badge') {
      const labels = rawChildren.filter(
        child => typeof child === 'string'
      ).length
      const icons = rawChildren.filter(
        child =>
          typeof child === 'object' &&
          child !== null &&
          (child as Record<string, unknown>).type === 'icon'
      ).length
      if (
        labels > 1 ||
        icons > 1 ||
        labels + icons !== rawChildren.length ||
        !rawChildren.length ||
        (props.color !== undefined &&
          !badgeColors.includes(props.color as (typeof badgeColors)[number]))
      )
        throw new Error('Invalid Codex badge')
    }
    if (
      type === 'icon' &&
      (typeof props.name !== 'string' ||
        !Object.hasOwn(codexIcons, props.name) ||
        (props.inline !== undefined && typeof props.inline !== 'boolean'))
    )
      throw new Error('Invalid Codex icon')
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
      if (
        props.preserveWhitespace !== undefined &&
        typeof props.preserveWhitespace !== 'boolean'
      )
        throw new Error('Invalid Codex whitespace preservation')
      if (
        props.maxLines !== undefined &&
        (!Number.isSafeInteger(props.maxLines) ||
          (props.maxLines as number) < 1)
      )
        throw new Error('Invalid Codex text maxLines')
      style.preserveWhitespace =
        inherited.preserveWhitespace === true ||
        (props.preserveWhitespace === true && props.maxLines === undefined)
      style.maxLines = props.maxLines as number | undefined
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
    } else if (['row', 'col', 'box'].includes(type)) {
      if (!Number.isSafeInteger(props.gap) || (props.gap as number) < 0)
        throw new Error('Invalid Codex row gap')
      if (
        props.wrap !== undefined &&
        props.wrap !== 'wrap' &&
        props.wrap !== 'nowrap'
      )
        throw new Error('Invalid Codex row wrap')
      if (
        props.justify !== undefined &&
        !['start', 'center', 'end', 'between'].includes(props.justify as string)
      )
        throw new Error('Invalid Codex row justify')
      if (props.background != null) {
        if (!validColor(props.background, true) || !props.background)
          throw new Error('Invalid Codex row background')
        style.background = props.background
      }
    }
    if (type === 'code') {
      style.code = true
      style.preserveWhitespace = true
      style.weight = 'normal'
      delete style.color
      delete style.background
    }
    if (type === 'badge')
      style.badge = (props.color ?? 'secondary') as NonNullable<Token['badge']>
    if (type === 'icon')
      return {
        ...style,
        text: codexIcons[props.name as keyof typeof codexIcons],
        icon: true,
      }
    if (type === 'spacer') return { ...style, text: '', spacer: true }
    // Layout and clamping apply to this node, not every descendant.
    const inheritedStyle = { ...style }
    delete inheritedStyle.maxLines
    delete inheritedStyle.badge
    let children = rawChildren
      .map(child => visit(child, inheritedStyle, depth + 1))
      .filter((child): child is Token => child !== null)
    const horizontal =
      type === 'row' || (type === 'box' && props.direction === 'row')
    const vertical =
      type === 'col' || (type === 'box' && props.direction !== 'row')
    const groupStrings =
      vertical ||
      type === 'box' ||
      (horizontal &&
        (props.justify !== undefined || children.some(child => child.spacer)))
    if (groupStrings) {
      const grouped: Token[] = []
      let previousWasString = false
      for (let index = 0, childIndex = 0; index < rawChildren.length; index++) {
        const raw = rawChildren[index]
        if (raw === null) continue
        const child = children[childIndex++] as Token
        const previous = grouped.at(-1)
        if (typeof raw === 'string' && previousWasString && previous)
          previous.text += child.text
        else grouped.push(child)
        previousWasString = typeof raw === 'string'
      }
      children = grouped
    }
    if (horizontal) {
      children.forEach((child, index) => {
        if (index > 0) child.gap = props.gap as number
      })
    }
    if (type === 'badge') {
      children = children.map(child => ({
        ...child,
        text: child.text.replace(/\s+/g, ' ').trim(),
      }))
    }
    if (type === 'list') {
      children = children.map(child =>
        child.listItem
          ? child
          : { text: child.text, children: [child], listItem: true }
      )
      const items: Token[] = []
      function collectItems(node: Token) {
        if (node.layout === 'list') return
        if (node.listItem) items.push(node)
        node.children?.forEach(collectItems)
      }
      children.forEach(collectItems)
      const marker = props.marker ?? 'bullet'
      const indent =
        marker === 'none'
          ? 0
          : marker === 'number'
            ? String(items.length).length + 2
            : 3
      items.forEach((item, index) => {
        item.listPrefix =
          marker === 'none' ? '' : marker === 'number' ? `${index + 1}.` : '•'
        item.listIndent = indent
      })
    }
    return {
      ...style,
      text: children.map(child => child.text).join(''),
      children,
      layout: horizontal
        ? 'row'
        : vertical
          ? 'col'
          : type === 'list'
            ? 'list'
            : undefined,
      layoutGap: vertical ? (props.gap as number) : undefined,
      justify: horizontal ? (props.justify as Token['justify']) : undefined,
      marker:
        type === 'list'
          ? ((props.marker ?? 'bullet') as Token['marker'])
          : undefined,
      textBlock: type === 'text',
      listItem: type === 'list-item',
      wrap: horizontal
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
