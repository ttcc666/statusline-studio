import {
  commands,
  unwrapResult,
  type Cli,
  type DeployRequest,
} from '@/lib/tauri-bindings'

export async function reviewStatusline(request: DeployRequest) {
  return unwrapResult(await commands.planStatusline(request))
}

export async function applyStatusline(id: number) {
  return unwrapResult(await commands.applyStatusline(id))
}

export async function restoreStatusline(cli: Cli) {
  return unwrapResult(await commands.rollbackStatusline(cli))
}
