import type { Cli } from '@/lib/tauri-bindings'
import type { StatusModule, TitleItem } from './model'

export type FieldKind =
  'string' | 'private' | 'number' | 'delta' | 'percent' | 'fraction' | 'boolean'
export type PayloadSchema =
  FieldKind | { [key: string]: PayloadSchema } | [PayloadSchema]
type FieldEntry = [path: string, name: string, kind: FieldKind, example: string]
export interface OfficialField {
  id: string
  path: string
  name: string
  kind: FieldKind
  example: string
  category: string
}

const shellCommon: FieldEntry[] = [
  ['model.id', '模型 ID', 'string', 'model-id'],
  ['model.display_name', '模型名称', 'string', 'Model'],
  ['cwd', '启动目录', 'private', 'C:/workspace'],
  ['workspace.current_dir', '当前完整路径', 'private', 'C:/workspace'],
  ['workspace.project_dir', '项目完整路径', 'private', 'C:/workspace'],
  ['session_id', '完整会话 ID', 'private', 'session-example'],
  ['transcript_path', '转录文件路径', 'private', 'C:/sessions/session.jsonl'],
  ['version', 'CLI 版本', 'string', '1.0.0'],
  ['agent.name', '代理名称', 'private', 'architect'],
  ['vim.mode', 'Vim 模式', 'string', 'NORMAL'],
  [
    'context_window.context_window_size',
    '上下文容量（Token）',
    'number',
    '256000',
  ],
  ['context_window.total_input_tokens', '上下文输入 Token', 'number', '56000'],
  ['context_window.total_output_tokens', '上下文输出 Token', 'number', '8200'],
  ['context_window.used_percentage', '上下文已用百分比', 'percent', '42'],
  ['context_window.remaining_percentage', '上下文剩余百分比', 'percent', '58'],
  [
    'context_window.current_usage.input_tokens',
    '本次输入 Token',
    'number',
    '8000',
  ],
  [
    'context_window.current_usage.output_tokens',
    '本次输出 Token',
    'number',
    '1200',
  ],
  [
    'context_window.current_usage.cache_read_input_tokens',
    '本次缓存读取 Token',
    'number',
    '48000',
  ],
  [
    'context_window.current_usage.cache_creation_input_tokens',
    '本次缓存写入 Token',
    'number',
    '8000',
  ],
  ['exceeds_200k_tokens', '超过 200K Token', 'boolean', 'false'],
]

const agy: FieldEntry[] = [
  ...shellCommon,
  ['model.effort', '推理档位', 'string', 'high'],
  ['conversation_id', '完整对话 ID', 'private', 'conversation-example'],
  ['conversation_title', '完整对话标题', 'private', 'Refactor statusline'],
  ['product', '产品名称', 'string', 'antigravity'],
  ['cost.total_usd', '总估算费用（USD）', 'number', '0.42'],
  ['cost.subagent_usd', '子代理费用（USD）', 'number', '0.01'],
  ['cost.estimated', '费用为估算值', 'boolean', 'true'],
  ['agent_state', '代理原始状态', 'string', 'working'],
  ['tool_confirmation_pending', '等待工具确认', 'boolean', 'false'],
  ['subagents.[].name', '子代理名称明细', 'private', '1=explorer'],
  ['subagents.[].role', '子代理角色明细', 'private', '1=research'],
  ['subagents.[].status', '子代理状态明细', 'string', '1=running'],
  ['task_count', '后台任务数', 'number', '1'],
  ['artifact_count', '产物数', 'number', '2'],
  ['pending_input_count', '待处理输入数', 'number', '0'],
  ['terminal_width', '终端宽度（列）', 'number', '120'],
  ['vcs.type', '版本控制类型', 'string', 'git'],
  ['cycle_mode', '执行模式', 'string', 'plan'],
  ['sandbox.enabled', '沙盒已启用', 'boolean', 'true'],
  ['plan_tier', '订阅档位', 'string', 'Pro'],
  ['email', '账户邮箱', 'private', 'user@example.com'],
  [
    'quota.*.remaining_fraction',
    '各配额剩余比例',
    'fraction',
    'gemini-weekly=0.58',
  ],
  ['quota.*.remaining_amount', '各配额剩余数量', 'number', 'gemini-weekly=58'],
  [
    'quota.*.reset_time',
    '各配额重置时间',
    'string',
    'gemini-weekly=2026-11-29T00:00:00Z',
  ],
  [
    'quota.*.reset_in_seconds',
    '各配额重置秒数',
    'number',
    'gemini-weekly=3600',
  ],
  ['quota.*.disabled', '各配额禁用状态', 'boolean', 'gemini-weekly=false'],
]

const claude: FieldEntry[] = [
  ...shellCommon,
  ['workspace.added_dirs.[]', '额外工作目录', 'private', '1=C:/shared'],
  ['workspace.git_worktree', 'Git Worktree 名称', 'private', 'feature'],
  ['workspace.repo.host', '仓库主机', 'private', 'github.com'],
  ['workspace.repo.owner', '仓库所有者', 'private', 'team'],
  ['workspace.repo.name', '仓库名称', 'private', 'project'],
  ['cost.total_cost_usd', '会话估算费用（USD）', 'number', '0.42'],
  ['cost.total_duration_ms', '会话耗时（毫秒）', 'number', '45000'],
  ['cost.total_api_duration_ms', 'API 等待耗时（毫秒）', 'number', '2300'],
  ['cost.total_lines_added', '新增行数', 'number', '156'],
  ['cost.total_lines_removed', '删除行数', 'number', '23'],
  ['fast_mode', 'Fast 模式', 'boolean', 'false'],
  ['effort.level', '推理档位', 'string', 'high'],
  ['thinking.enabled', 'Thinking 模式', 'boolean', 'true'],
  ['session_name', '完整会话名称', 'private', 'Refactor statusline'],
  ['prompt_id', '当前提示 ID', 'private', 'prompt-example'],
  ['output_style.name', '输出风格', 'string', 'default'],
  ['worktree.name', '会话 Worktree 名称', 'private', 'feature'],
  ['worktree.path', 'Worktree 路径', 'private', 'C:/worktrees/feature'],
  ['worktree.branch', 'Worktree 分支', 'private', 'worktree-feature'],
  ['worktree.original_cwd', 'Worktree 原始目录', 'private', 'C:/workspace'],
  ['worktree.original_branch', 'Worktree 原始分支', 'private', 'main'],
  ['pr.number', 'PR / MR 编号', 'number', '42'],
  [
    'pr.url',
    'PR / MR 链接',
    'private',
    'https://github.com/team/project/pull/42',
  ],
  ['pr.kind', 'PR / MR 原始类型', 'string', 'mr'],
  ['pr.review_state', 'PR / MR 审核状态', 'string', 'approved'],
  [
    'rate_limits.five_hour.used_percentage',
    '5 小时配额已用百分比',
    'percent',
    '42',
  ],
  [
    'rate_limits.five_hour.resets_at',
    '5 小时重置时间（Unix 秒）',
    'number',
    '1795910400',
  ],
  [
    'rate_limits.seven_day.used_percentage',
    '每周配额已用百分比',
    'percent',
    '30',
  ],
  [
    'rate_limits.seven_day.resets_at',
    '每周重置时间（Unix 秒）',
    'number',
    '1795910400',
  ],
  [
    'rate_limits.spend_limit.used_percentage',
    '消费限额已用百分比',
    'number',
    '125',
  ],
  [
    'rate_limits.spend_limit.resets_at',
    '消费限额重置（Unix 秒）',
    'number',
    '1795910400',
  ],
  ['rate_limits.spend_limit.used_usd', '已消费估算（USD）', 'number', '12.5'],
  ['rate_limits.spend_limit.limit_usd', '消费限额（USD）', 'number', '10'],
  ['rate_limits.spend_limit.period', '消费限额周期', 'string', 'daily'],
  ['prompt_cache.warm', '缓存为热', 'boolean', 'true'],
  ['prompt_cache.caching_observed', '已观察到缓存', 'boolean', 'true'],
  ['prompt_cache.ttl', '缓存 TTL', 'string', '5m'],
  ['prompt_cache.expires_at', '缓存到期（Unix 秒）', 'number', '1795910400'],
  ['prompt_cache.requests', '缓存请求数', 'number', '12'],
  ['prompt_cache.misses', '缓存未命中次数', 'number', '2'],
  ['prompt_cache.expected_rebuilds', '预期缓存重建次数', 'number', '1'],
  ['prompt_cache.hit_ratio', '缓存命中比例', 'fraction', '0.78'],
  ['prompt_cache.cache_write_tokens', '缓存写入总 Token', 'number', '8000'],
  ['prompt_cache.miss_recache_tokens', '未命中重写 Token', 'number', '2000'],
  [
    'prompt_cache.last_miss_at',
    '最近未命中（Unix 秒）',
    'number',
    '1795900000',
  ],
  [
    'prompt_cache.last_miss_cause.causes.[]',
    '最近未命中原因',
    'string',
    '1=tools_changed',
  ],
  [
    'prompt_cache.last_miss_cause.tools_added',
    '未命中时增加工具数',
    'number',
    '2',
  ],
  [
    'prompt_cache.last_miss_cause.tools_removed',
    '未命中时移除工具数',
    'number',
    '1',
  ],
  [
    'prompt_cache.last_miss_cause.system_char_delta',
    '系统提示字符变化',
    'delta',
    '-120',
  ],
  [
    'prompt_cache.miss_causes.*',
    '各缓存未命中原因次数',
    'number',
    'tools_changed=2',
  ],
  [
    'prompt_cache.recache_tokens_if_cold',
    '缓存变冷后重写 Token',
    'number',
    '56000',
  ],
]

const codex: FieldEntry[] = [
  ['app.cli_version', 'CLI 版本', 'string', '0.174.0'],
  ['app.display_mode', '终端显示模式', 'string', 'standard'],
  ['config.profile', '配置 Profile', 'string', 'default'],
  [
    'config.statusline_items.[]',
    '原生状态栏选项',
    'string',
    '1=model-with-reasoning',
  ],
  ['account.workspace.headline', '工作区通知', 'private', 'Workspace'],
  ['thread.id', '完整线程 ID', 'private', 'thread-example'],
  ['thread.name', '线程名称', 'private', 'Refactor statusline'],
  ['thread.agent.state', '代理原始状态', 'string', 'working'],
  ['thread.model.display_name', '模型名称', 'string', 'GPT-6.2 Sol'],
  ['thread.model.id', '模型 ID', 'string', 'gpt-6.2-sol'],
  ['thread.model.provider', '模型提供商', 'string', 'OpenAI'],
  ['thread.model.reasoning_level', '推理档位', 'string', 'high'],
  ['thread.model.access_program', '访问计划', 'string', 'standard'],
  ['thread.model.service_tier', '服务层级', 'string', 'fast'],
  ['thread.model.service_tier_display_name', '服务层级名称', 'string', 'Fast'],
  ['thread.workspace.cwd', '完整工作目录', 'private', 'C:/workspace'],
  ['thread.approval.policy', '审批策略', 'string', 'on-request'],
  ['thread.approval.reviewer', '审批执行方', 'string', 'user'],
  ['thread.permissions.display_name', '权限名称', 'string', 'workspace'],
  ['thread.permissions.profile_id', '权限 Profile', 'string', 'workspace'],
  ['thread.permissions.type', '权限类型', 'string', 'managed'],
  [
    'thread.permissions.file_system.type',
    '文件系统权限',
    'string',
    'restricted',
  ],
  ['thread.permissions.network', '网络权限', 'string', 'restricted'],
  [
    'thread.usage.context.context_window_size',
    '上下文容量（Token）',
    'number',
    '256000',
  ],
  ['thread.usage.context.used_tokens', '上下文已用 Token', 'number', '56000'],
  ['thread.usage.context.used_percentage', '上下文已用百分比', 'percent', '42'],
  ['thread.usage.total.total_input_tokens', '总输入 Token', 'number', '64000'],
  [
    'thread.usage.total.cache_read_input_tokens',
    '缓存读取 Token',
    'number',
    '48000',
  ],
  [
    'thread.usage.total.cache_write_input_tokens',
    '缓存写入 Token',
    'number',
    '8000',
  ],
  ['thread.usage.total.other_input_tokens', '其他输入 Token', 'number', '8000'],
  ['thread.usage.total.output_tokens', '总输出 Token', 'number', '8200'],
  ['thread.usage.cost.total_cost_usd', '线程估算费用（USD）', 'number', '0.42'],
  ['thread.usage.cost.total_credits', '线程估算 Credits', 'number', '4'],
  ['account.rate_limits.[].limit_id', '配额 ID', 'string', '1=codex'],
  ['account.rate_limits.[].limit_name', '配额名称', 'string', '1=Codex'],
  [
    'account.rate_limits.[].primary_limit.used_percent',
    '主配额已用百分比',
    'number',
    '1=42',
  ],
  [
    'account.rate_limits.[].primary_limit.window_minutes',
    '主配额窗口（分钟）',
    'number',
    '1=300',
  ],
  [
    'account.rate_limits.[].primary_limit.resets_at',
    '主配额重置（Unix 秒）',
    'number',
    '1=1795910400',
  ],
  [
    'account.rate_limits.[].secondary_limit.used_percent',
    '次配额已用百分比',
    'number',
    '1=30',
  ],
  [
    'account.rate_limits.[].secondary_limit.window_minutes',
    '次配额窗口（分钟）',
    'number',
    '1=10080',
  ],
  [
    'account.rate_limits.[].secondary_limit.resets_at',
    '次配额重置（Unix 秒）',
    'number',
    '1=1795910400',
  ],
]

export const officialFields = Object.fromEntries(
  Object.entries({ agy, claude, codex }).map(([cli, entries]) => [
    cli,
    entries.map(([path, name, kind, example]) => ({
      id: `data:${path}`,
      path,
      name,
      kind,
      example:
        path === 'version'
          ? cli === 'claude'
            ? '2.1.336'
            : '1.5.24'
          : example,
      category: path.split('.')[0] as string,
    })),
  ])
) as Record<Cli, OfficialField[]>

export function officialModules(cli: Cli): StatusModule[] {
  return officialFields[cli].map(field => ({
    id: field.id,
    name: field.name,
    field: field.path,
    desc:
      cli === 'claude' && field.path.startsWith('context_window.')
        ? `${field.path} · 当前上下文，非累计消费；input 已含缓存。2.1.336+ 本地会话百分比按自动压缩窗口（关闭自动压缩时按完整窗口），旧版按完整窗口。`
        : field.path,
    cat: `JSON · ${field.category}`,
    row: 0,
    showIcon: false,
    hex: 'F080',
    color: '',
  }))
}

export function officialTitles(cli: 'agy' | 'claude'): TitleItem[] {
  return officialFields[cli].map(field => ({
    id: field.id,
    name: field.name,
    desc: field.path,
    category: field.category,
    enabled: false,
  }))
}

export function officialSchema(cli: Cli): PayloadSchema {
  const root: Record<string, PayloadSchema> = {}
  for (const field of officialFields[cli]) {
    const parts = field.path.split('.')
    let current: PayloadSchema = root
    parts.forEach((part, index) => {
      const key = part === '[]' ? '0' : part
      const object = current as Record<string, PayloadSchema>
      if (index === parts.length - 1) object[key] = field.kind
      else object[key] ??= parts[index + 1] === '[]' ? [{}] : {}
      current = object[key] as PayloadSchema
    })
  }
  return root
}

// Only known, validated scalar leaves are formatted. Wildcards preserve identity.
export function officialValue(payload: unknown, path: string): string {
  const parts = path.split('.')
  function visit(value: unknown, index: number): string[] {
    if (value === null || value === undefined) return []
    if (index === parts.length) return [String(value).replace(/\p{Cc}/gu, ' ')]
    const part = parts[index] as string
    if (part === '[]')
      return (value as unknown[]).flatMap((item, position) =>
        visit(item, index + 1).map(text => `${position + 1}=${text}`)
      )
    if (part === '*')
      return Object.keys(value)
        .sort()
        .flatMap(key =>
          visit((value as Record<string, unknown>)[key], index + 1).map(
            text => `${key.replace(/\p{Cc}/gu, ' ')}=${text}`
          )
        )
    return Object.hasOwn(value as object, part)
      ? visit((value as Record<string, unknown>)[part], index + 1)
      : []
  }
  return visit(payload, 0).join(', ')
}
