import { queryOptions } from '@tanstack/react-query'
import { commands, unwrapResult, type MarketSearch } from '@/lib/tauri-bindings'
import { controlActions } from '@/lib/commands/control-center-commands'

export const controlCenterQuery = (scope: string | null) =>
  queryOptions({
    queryKey: ['control-center', scope],
    queryFn: async () => unwrapResult(await commands.readControlCenter(scope)),
    retry: false,
  })

export const controlScopesQuery = queryOptions({
  queryKey: ['control-scopes'],
  queryFn: async () => unwrapResult(await commands.readControlScopes()),
  retry: false,
})

export const marketSourcesQuery = queryOptions({
  queryKey: ['control-market-sources'],
  queryFn: controlActions.marketSources,
  retry: false,
})

export const marketSearchQuery = (request: MarketSearch) =>
  queryOptions({
    queryKey: ['control-market-search', request],
    queryFn: () => controlActions.searchMarket(request),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
