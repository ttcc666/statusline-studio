import { openUrl } from '@tauri-apps/plugin-opener'
import { toast } from 'sonner'
import type { Token } from '@/lib/statusline/preview'
import { displayColor } from '@/lib/statusline/capabilities'

export function PreviewToken({ token }: { token: Token }) {
  const href = token.href
  const style = {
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
    display: token.wrap ? 'inline-flex' : undefined,
    maxWidth: token.wrap === 'wrap' ? '100%' : undefined,
    flexWrap: token.wrap === 'wrap' ? ('wrap' as const) : ('nowrap' as const),
    flexShrink: 0,
  }
  const content = token.children
    ? token.children.map((child, index) => (
        <PreviewToken key={index} token={child} />
      ))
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
