import {
  commands,
  unwrapResult,
  type Cli,
  type SaveProvider,
  type SwitchProvider,
} from '@/lib/tauri-bindings'

export async function saveProvider(request: SaveProvider) {
  return unwrapResult(await commands.saveProvider(request))
}

export async function duplicateProvider(cli: Cli, id: string, name: string) {
  return unwrapResult(await commands.duplicateProvider(cli, id, name))
}

export async function deleteProvider(cli: Cli, id: string, revision: number) {
  return unwrapResult(await commands.deleteProvider(cli, id, revision))
}

export async function reviewProvider(request: SwitchProvider) {
  return unwrapResult(await commands.planProvider(request))
}

export async function reviewProviderRestore(cli: Cli) {
  return unwrapResult(await commands.planProviderRestore(cli))
}

export async function applyProvider(cli: Cli, id: number) {
  return unwrapResult(await commands.applyProvider(cli, id))
}
