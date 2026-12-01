import { queryOptions } from '@tanstack/react-query'
import { commands, unwrapResult, type Cli } from '@/lib/tauri-bindings'
import { readDraft, type Draft } from '@/lib/statusline/model'

export function statuslineQuery(cli: Cli) {
  return queryOptions({
    queryKey: ['statusline', cli],
    queryFn: async () => {
      const status = unwrapResult(await commands.readStatusline(cli))
      return {
        ...status,
        hasSavedDraft: status.draft !== null,
        draft: readDraft(cli, status.draft),
      }
    },
    retry: false,
  })
}

export async function saveStatuslineDraft(cli: Cli, draft: Draft) {
  return unwrapResult(
    await commands.saveStatuslineDraft(cli, JSON.stringify(draft))
  )
}
