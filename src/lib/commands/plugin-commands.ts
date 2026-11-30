import {
  commands,
  unwrapResult,
  type Cli,
  type PluginRequest,
} from '@/lib/tauri-bindings'

export const pluginActions = {
  read: async (cli: Cli, operationId: string) =>
    unwrapResult(await commands.readPluginCenter(cli, operationId)),
  preview: async (request: PluginRequest) =>
    unwrapResult(await commands.previewPluginAction(request)),
  apply: async (id: number, operationId: string) =>
    unwrapResult(await commands.applyPluginAction(id, operationId)),
  cancel: async (operationId: string) =>
    unwrapResult(await commands.cancelPluginOperation(operationId)),
}
