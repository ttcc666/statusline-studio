import { queryOptions } from '@tanstack/react-query'
import type { Cli } from '@/lib/tauri-bindings'
import { pluginActions } from '@/lib/commands/plugin-commands'

export const pluginInventoryQuery = (cli: Cli, operationId: string) =>
  queryOptions({
    queryKey: ['plugins', cli],
    queryFn: () => pluginActions.read(cli, operationId),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
