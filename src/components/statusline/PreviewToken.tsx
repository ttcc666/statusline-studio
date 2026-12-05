import { openUrl } from '@tauri-apps/plugin-opener'
import { toast } from 'sonner'
import type { Token } from '@/lib/statusline/preview'
import { displayColor } from '@/lib/statusline/capabilities'
import type { CSSProperties } from 'react'
import { clampCodexText } from '@/lib/statusline/codex-text'

export function PreviewToken({
  token,
  columns = 120,
  insideRow = false,
}: {
  token: Token
  columns?: number
  insideRow?: boolean
}) {
  if (token.maxLines) {
    return (
      <span
        style={{
          display: 'inline-block',
          maxInlineSize: '100%',
          marginInlineStart:
            token.gap === undefined ? undefined : `${token.gap}ch`,
        }}
      >
        {clampCodexText(token, Math.max(1, columns)).map((line, index) => (
          <span key={index} style={{ display: 'block', whiteSpace: 'pre' }}>
            {line.map((leaf, i) => (
              <PreviewToken key={i} token={leaf} columns={columns} />
            ))}
          </span>
        ))}
      </span>
    )
  }
  const href = token.href
  const vertical = token.layout === 'col' || token.layout === 'list'
  const style: CSSProperties = {
    color: displayColor(token.color),
    backgroundColor: displayColor(token.background),
    fontWeight: token.children ? undefined : token.weight,
    fontStyle: token.children ? undefined : token.italic ? 'italic' : 'normal',
    textDecoration: token.children
      ? undefined
      : token.underline
        ? 'underline'
        : 'none',
    marginInlineStart: token.gap === undefined ? undefined : `${token.gap}ch`,
    display:
      token.layout || token.wrap
        ? 'inline-flex'
        : token.textBlock
          ? 'inline-block'
          : undefined,
    flexDirection: vertical ? 'column' : undefined,
    inlineSize: token.layout && !insideRow ? '100%' : undefined,
    minInlineSize: 0,
    rowGap: vertical ? `${token.layoutGap ?? 0}lh` : undefined,
    columnGap:
      token.layout === 'row' ? `${token.children?.[1]?.gap ?? 0}ch` : undefined,
    justifyContent: token.justify
      ? {
          start: 'flex-start',
          center: 'center',
          end: 'flex-end',
          between: 'space-between',
        }[token.justify]
      : undefined,
    maxWidth: token.wrap === 'wrap' ? '100%' : undefined,
    flexWrap: token.wrap === 'wrap' ? ('wrap' as const) : ('nowrap' as const),
    flexShrink: 0,
    flex: token.spacer ? '1 1 0' : undefined,
    whiteSpace:
      token.code || token.preserveWhitespace
        ? 'pre-wrap'
        : token.textBlock
          ? 'pre-line'
          : undefined,
    tabSize: 8,
    ...(token.code
      ? {
          backgroundColor: displayColor(token.background) ?? 'var(--muted)',
          color: displayColor(token.color) ?? 'var(--foreground)',
        }
      : {}),
    ...(token.badge
      ? {
          display: 'inline-flex',
          gap: '1ch',
          paddingInline: '1ch',
          borderRadius: '0.3em',
          whiteSpace: 'nowrap',
          backgroundColor: {
            secondary: '#334155',
            info: '#164e63',
            success: '#14532d',
            warning: '#713f12',
            danger: '#7f1d1d',
          }[token.badge],
          color: '#ffffff',
        }
      : {}),
  }
  if (token.layout === 'list')
    return (
      <span style={style} role="list">
        {token.children?.map((child, index) => (
          <PreviewToken key={index} token={child} columns={columns} />
        ))}
      </span>
    )
  if (token.listItem)
    return (
      <span
        role="listitem"
        style={{ ...style, display: 'flex', minBlockSize: '1lh' }}
      >
        {token.listPrefix && (
          <span
            style={{ flex: `0 0 ${token.listIndent}ch`, whiteSpace: 'pre' }}
          >
            {token.listPrefix + ' '}
          </span>
        )}
        <span style={{ minInlineSize: 0 }}>
          {token.children?.map((child, index) => (
            <PreviewToken
              key={index}
              token={child}
              columns={Math.max(1, columns - (token.listIndent ?? 0))}
            />
          ))}
        </span>
      </span>
    )
  const content = token.children
    ? token.children.map((child, index) =>
        vertical ? (
          <span key={index} style={{ minBlockSize: '1lh' }}>
            <PreviewToken token={child} columns={columns} />
          </span>
        ) : (
          <PreviewToken
            key={index}
            token={
              token.layout === 'row' ? { ...child, gap: undefined } : child
            }
            columns={columns}
            insideRow={token.layout === 'row' || insideRow}
          />
        )
      )
    : token.text
  return href && !token.children ? (
    <a
      href={href}
      title={token.linkTitle ?? href}
      style={style}
      className="cursor-pointer hover:underline"
      onClick={event => {
        event.preventDefault()
        void openUrl(href).catch(error => toast.error(String(error)))
      }}
    >
      {content}
    </a>
  ) : (
    <span style={style}>{content}</span>
  )
}
