import type { Draft, StatusModule } from './model'

export const codexIcons = {
  check: '✓',
  x: '✗',
  error: '!',
  warning: '⚠',
  info: 'ⓘ',
  clock: '◷',
  circle: '●',
  'empty-circle': '○',
  'circle-dashed': '◌',
  'arrow-up': '↑',
  'arrow-down': '↓',
  'arrow-left': '←',
  'arrow-right': '→',
  timer: '⏱',
  branch: '⑂',
  code: '</>',
} as const

export const badgeColors = [
  'secondary',
  'info',
  'success',
  'warning',
  'danger',
] as const

export interface CodexLayout {
  kind: 'row' | 'rows' | 'col' | 'box-row' | 'box-col' | 'list'
  justify: 'default' | 'start' | 'center' | 'end' | 'between'
  columnGap: number
  marker: 'bullet' | 'number' | 'none'
}

export interface CodexModuleStyle {
  appearance: 'text' | 'badge' | 'code'
  badgeColor: (typeof badgeColors)[number]
  iconName: '' | keyof typeof codexIcons
  spacerBefore: boolean
  preserveWhitespace: boolean
  maxLines: number
}

export const defaultCodexLayout: CodexLayout = {
  kind: 'row',
  justify: 'default',
  columnGap: 0,
  marker: 'bullet',
}

export const defaultCodexModuleStyle: CodexModuleStyle = {
  appearance: 'text',
  badgeColor: 'secondary',
  iconName: '',
  spacerBefore: false,
  preserveWhitespace: false,
  maxLines: 0,
}

export function validCodexLayout(value: CodexLayout) {
  return (
    value &&
    ['row', 'rows', 'col', 'box-row', 'box-col', 'list'].includes(value.kind) &&
    ['default', 'start', 'center', 'end', 'between'].includes(value.justify) &&
    Number.isSafeInteger(value.columnGap) &&
    value.columnGap >= 0 &&
    ['bullet', 'number', 'none'].includes(value.marker)
  )
}

export function validCodexModuleStyle(value: CodexModuleStyle | undefined) {
  return (
    value === undefined ||
    (value &&
      ['text', 'badge', 'code'].includes(value.appearance) &&
      badgeColors.includes(value.badgeColor) &&
      typeof value.iconName === 'string' &&
      (value.iconName === '' || Object.hasOwn(codexIcons, value.iconName)) &&
      typeof value.spacerBefore === 'boolean' &&
      typeof value.preserveWhitespace === 'boolean' &&
      Number.isSafeInteger(value.maxLines) &&
      value.maxLines >= 0)
  )
}

export function codexNeedsModernUi(draft: Draft) {
  return (
    draft.codexLayout.kind !== 'row' ||
    draft.codexLayout.justify !== 'default' ||
    draft.modules.some(
      module =>
        module.row === 1 &&
        module.codex &&
        (module.codex.appearance !== 'text' ||
          (module.showIcon && module.codex.iconName !== '') ||
          module.codex.spacerBefore ||
          module.codex.preserveWhitespace ||
          module.codex.maxLines > 0)
    )
  )
}

export type CodexNode =
  | string
  | {
      type: string
      props?: Record<string, unknown>
      children?: (CodexNode | null)[]
    }

export function codexTree(
  draft: Draft,
  entries: {
    module: StatusModule
    value: string
    icon: string
    color: string
  }[]
): CodexNode | null {
  const layout = draft.codexLayout
  const groups = new Map<number, CodexNode[]>()
  for (const { module, value, icon, color } of entries) {
    if (
      !value ||
      module.row === 0 ||
      (layout.kind === 'row' && module.row !== 1)
    )
      continue
    const style = module.codex ?? defaultCodexModuleStyle
    const namedIcon =
      module.showIcon && style.iconName
        ? { type: 'icon', props: { name: style.iconName } }
        : null
    const label = namedIcon ? value : icon ? `${icon} ${value}` : value
    let node: CodexNode
    if (style.appearance === 'badge') {
      node = {
        type: 'badge',
        props: { color: style.badgeColor },
        children: namedIcon ? [namedIcon, value] : [label],
      }
    } else {
      const props: Record<string, unknown> = {
        color: color || null,
        weight: module.weight ?? 'normal',
        italic: module.italic ?? false,
        underline: module.underline ?? false,
      }
      if (style.preserveWhitespace) props.preserveWhitespace = true
      if (style.maxLines) props.maxLines = style.maxLines
      const content: CodexNode[] = namedIcon
        ? [namedIcon, ` ${value}`]
        : [label]
      node = {
        type: 'text',
        props,
        children:
          style.appearance === 'code'
            ? [{ type: 'code', children: content }]
            : content,
      }
    }
    if (module.href)
      node = {
        type: 'link',
        props: {
          href: module.href,
          ...(module.linkTitle ? { title: module.linkTitle } : {}),
        },
        children: [node],
      }
    const key = layout.kind === 'rows' ? module.row : 1
    const children = groups.get(key) ?? []
    const horizontal = ['row', 'rows', 'box-row'].includes(layout.kind)
    if (children.length && horizontal && draft.sepChar)
      children.push({
        type: 'text',
        props: { color: draft.sepColor || null },
        children: [draft.sepChar],
      })
    if (style.spacerBefore && horizontal) children.push({ type: 'spacer' })
    children.push(
      layout.kind === 'list' ? { type: 'list-item', children: [node] } : node
    )
    groups.set(key, children)
  }
  if (!groups.size) return null
  const rowProps = {
    gap: draft.gap,
    wrap: draft.wrap,
    ...(draft.useBg && draft.bgColor ? { background: draft.bgColor } : {}),
    ...(layout.justify !== 'default' ? { justify: layout.justify } : {}),
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => a - b)
  if (layout.kind === 'rows')
    return {
      type: 'col',
      props: { gap: layout.columnGap },
      children: ordered.map(([, children]) => ({
        type: 'row',
        props: rowProps,
        children,
      })),
    }
  const children = ordered.flatMap(([, children]) => children)
  if (layout.kind === 'list')
    return { type: 'list', props: { marker: layout.marker }, children }
  if (layout.kind === 'col')
    return { type: 'col', props: { gap: layout.columnGap }, children }
  if (layout.kind === 'box-col')
    return {
      type: 'box',
      props: { direction: 'col', gap: layout.columnGap },
      children,
    }
  return {
    type: layout.kind === 'box-row' ? 'box' : 'row',
    props: {
      ...rowProps,
      ...(layout.kind === 'box-row' ? { direction: 'row' } : {}),
    },
    children,
  }
}

export const pythonCodexLayout = String.raw`
def _modern_ui_supported(version):
    # Only stable versions have a verified support contract.
    match = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)(?:\+[0-9A-Za-z.-]+)?", version)
    return match is not None and tuple(int(part) for part in match.groups()) >= (0, 174, 0)


def _codex_tree(entries):
    groups = {}
    plain_groups = {}
    kind = LAYOUT["kind"]
    horizontal = kind in ("row", "rows", "box-row")
    for mod, value, icon, color in entries:
        style = mod["codex"]
        named_icon = {"type": "icon", "props": {"name": style["iconName"]}} if mod["showIcon"] and style["iconName"] else None
        label = value if named_icon else f"{icon} {value}" if icon else value
        plain_label = f'{CODEX_ICONS[style["iconName"]]} {value}' if named_icon else label
        if style["appearance"] == "badge":
            node = {"type": "badge", "props": {"color": style["badgeColor"]}, "children": [named_icon, value] if named_icon else [label]}
        else:
            props = {"color": color or None, "weight": mod["weight"], "italic": mod["italic"], "underline": mod["underline"]}
            if style["preserveWhitespace"]:
                props["preserveWhitespace"] = True
            if style["maxLines"]:
                props["maxLines"] = style["maxLines"]
            children = [named_icon, " " + value] if named_icon else [label]
            if style["appearance"] == "code":
                children = [{"type": "code", "children": children}]
            node = {"type": "text", "props": props, "children": children}
        if mod["href"]:
            props = {"href": mod["href"]}
            if mod["title"]:
                props["title"] = mod["title"]
            node = {"type": "link", "props": props, "children": [node]}
        key = mod["row"] if kind == "rows" else 1
        children = groups.setdefault(key, [])
        plain = plain_groups.setdefault(key, [])
        if children and horizontal and SEP_CHAR:
            children.append({"type": "text", "props": {"color": SEP_COLOR or None}, "children": [SEP_CHAR]})
            plain.append(SEP_CHAR)
        if style["spacerBefore"] and horizontal:
            children.append({"type": "spacer"})
        children.append({"type": "list-item", "children": [node]} if kind == "list" else node)
        plain.append(plain_label)
    if not groups:
        return None, ""
    row_props = {"gap": ROW_GAP, "wrap": ROW_WRAP}
    if ROW_BACKGROUND:
        row_props["background"] = ROW_BACKGROUND
    if LAYOUT["justify"] != "default":
        row_props["justify"] = LAYOUT["justify"]
    ordered = sorted(groups)
    if kind == "rows":
        tree = {"type": "col", "props": {"gap": LAYOUT["columnGap"]}, "children": [{"type": "row", "props": row_props, "children": groups[key]} for key in ordered]}
        plain = "\n".join(" ".join(plain_groups[key]) for key in ordered)
    else:
        children = [node for key in ordered for node in groups[key]]
        labels = [label for key in ordered for label in plain_groups[key]]
        if kind == "list":
            tree = {"type": "list", "props": {"marker": LAYOUT["marker"]}, "children": children}
            marker = LAYOUT["marker"]
            plain = "\n".join((f"{index + 1}. " if marker == "number" else "• " if marker == "bullet" else "") + label for index, label in enumerate(labels))
        elif kind in ("col", "box-col"):
            tree = {"type": "col" if kind == "col" else "box", "props": {"gap": LAYOUT["columnGap"]}, "children": children}
            if kind == "box-col":
                tree["props"]["direction"] = "col"
            plain = "\n".join(labels)
        else:
            if kind == "box-row":
                row_props["direction"] = "row"
            tree = {"type": "box" if kind == "box-row" else "row", "props": row_props, "children": children}
            plain = " ".join(labels)
    return tree, plain
`
