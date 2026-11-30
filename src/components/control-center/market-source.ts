import type { GithubSource } from '@/lib/tauri-bindings'

// Directory URLs require the explicit ref so branches containing '/' remain unambiguous.
export function parseGithubSource(
  repository: string,
  reference: string,
  path: string
): GithubSource {
  const input = repository.trim()
  const ref = reference.trim() || 'HEAD'
  if (!input.startsWith('https://'))
    return { repository: input, reference: ref, path: path.trim() }
  const url = new URL(input)
  if (
    url.hostname !== 'github.com' ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  )
    throw new Error('market.invalidGithubUrl')
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const [owner, name] = parts
  if (!owner || !name) throw new Error('market.invalidGithubUrl')
  const repo = `${owner}/${name.replace(/\.git$/, '')}`
  if (parts.length === 2)
    return { repository: repo, reference: ref, path: path.trim() }
  if (parts[2] !== 'tree') throw new Error('market.invalidGithubUrl')
  const tail = parts.slice(3).join('/')
  if (ref === 'HEAD' || (tail !== ref && !tail.startsWith(`${ref}/`)))
    throw new Error('market.explicitRef')
  return {
    repository: repo,
    reference: ref,
    path: tail.slice(ref.length).replace(/^\//, ''),
  }
}
