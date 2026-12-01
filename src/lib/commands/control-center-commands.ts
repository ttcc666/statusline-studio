import {
  commands,
  unwrapResult,
  type Cli,
  type ResourceKind,
  type SaveMcp,
  type GithubSource,
  type MarketSearch,
  type MarketReference,
  type MarketInstall,
} from '@/lib/tauri-bindings'
import { openUrl } from '@tauri-apps/plugin-opener'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'

export const controlActions = {
  copyText: writeText,
  addProject: async () => unwrapResult(await commands.addControlProject()),
  removeProject: async (id: string) =>
    unwrapResult(await commands.removeControlProject(id)),
  marketSources: async () => unwrapResult(await commands.readMarketSources()),
  saveMarketSource: async (source: GithubSource, remove: boolean) =>
    unwrapResult(await commands.saveMarketSource(source, remove)),
  searchMarket: async (request: MarketSearch) =>
    unwrapResult(await commands.searchMarketplace(request)),
  marketDetail: async (reference: MarketReference) =>
    unwrapResult(await commands.readMarketDetail(reference)),
  checkSkillUpdate: async (id: string, revision: number) =>
    unwrapResult(await commands.checkControlSkillUpdate(id, revision)),
  updateSkill: async (
    id: string,
    revision: number,
    version: string,
    downloadId: string
  ) =>
    unwrapResult(
      await commands.updateControlSkill(id, revision, version, downloadId)
    ),
  installMarket: async (request: MarketInstall, scope: string | null) =>
    unwrapResult(await commands.installMarketResource(request, scope)),
  cancelDownload: async (id: string) =>
    unwrapResult(await commands.cancelMarketDownload(id)),
  openMarketSource: async (address: string) => {
    const url = new URL(address)
    if (url.protocol !== 'https:')
      throw new Error('Expected an HTTPS source URL')
    await openUrl(url.href)
  },
  clients: async () => unwrapResult(await commands.inspectControlClients()),
  save: async (request: SaveMcp, scope: string | null) =>
    unwrapResult(await commands.saveControlMcp(request, scope)),
  edit: async (id: string) => unwrapResult(await commands.editControlMcp(id)),
  targets: async (
    id: string,
    revision: number,
    targets: Cli[],
    scope: string | null
  ) =>
    unwrapResult(
      await commands.setControlTargets(id, revision, targets, scope)
    ),
  remove: async (id: string, revision: number) =>
    unwrapResult(await commands.deleteControlResource(id, revision)),
  importExisting: async (
    cli: Cli,
    kind: ResourceKind,
    name: string,
    scope: string | null
  ) =>
    unwrapResult(await commands.importControlExisting(cli, kind, name, scope)),
  importSkill: async (
    id: string | null,
    revision: number | null,
    targets: Cli[],
    scope: string | null
  ) =>
    unwrapResult(
      await commands.importControlSkill(id, revision, targets, scope)
    ),
  review: async (scope: string | null) =>
    unwrapResult(await commands.planControlSync(scope)),
  restore: async (scope: string | null) =>
    unwrapResult(await commands.planControlRestore(scope)),
  apply: async (id: number, scope: string | null) =>
    unwrapResult(await commands.applyControlPlan(id, scope)),
}
