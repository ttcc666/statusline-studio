import type { TitleItem } from './model'

const titleAliases: Record<string, string> = {
  spinner: 'activity',
  project: 'project-name',
  thread: 'thread-title',
  status: 'run-state',
  'context-usage': 'context-used',
  'session-id': 'thread-id',
  'model-name': 'model',
}

export function canonicalTitleId(id: string) {
  return titleAliases[id] ?? id
}

export function codexTitle(items: TitleItem[], values: Record<string, string>) {
  let previous = ''
  return items
    .filter(item => item.enabled)
    .reduce((text, item) => {
      const id = canonicalTitleId(item.id)
      const value = values[id]
      if (!value) return text
      const separator = !text
        ? ''
        : id === 'activity' || previous === 'activity'
          ? ' '
          : ' | '
      previous = id
      return text + separator + value
    }, '')
}
