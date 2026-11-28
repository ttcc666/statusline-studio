import { queryOptions } from '@tanstack/react-query'
import { commands, unwrapResult, type Cli } from '@/lib/tauri-bindings'

export function providersQuery(cli: Cli) {
  return queryOptions({
    queryKey: ['providers', cli],
    queryFn: async () => unwrapResult(await commands.readProviders(cli)),
    retry: false,
  })
}
