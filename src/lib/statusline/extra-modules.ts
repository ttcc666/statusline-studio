import type { Cli } from '@/lib/tauri-bindings'
import type { StatusModule } from './model'

const fields: Record<Cli, [string, string, string, string][]> = {
  agy: [
    [
      'gitDiff',
      'Git 工作区变更',
      'git diff / --cached',
      '暂存、未暂存增删行；未跟踪与二进制文件数',
    ],
  ],
  claude: [
    ['limit5h', '5 小时配额', 'rate_limits.five_hour', '剩余配额与重置倒计时'],
    [
      'limitWeekly',
      '每周配额',
      'rate_limits.seven_day',
      '剩余配额与重置倒计时',
    ],
    [
      'cacheState',
      '缓存冷热与 TTL',
      'prompt_cache.warm / ttl / expires_at',
      '官方缓存状态与到期倒计时',
    ],
    [
      'cacheMiss',
      '缓存失效原因',
      'prompt_cache.last_miss_cause.causes',
      '官方诊断原因，未提供时隐藏',
    ],
    ['effort', '推理档位', 'effort.level', '当前会话的推理强度'],
    ['fastMode', 'Fast 模式', 'fast_mode', '显示启用或关闭；缺失时隐藏'],
    [
      'thinking',
      'Thinking 模式',
      'thinking.enabled',
      '显示启用或关闭；缺失时隐藏',
    ],
    [
      'sessionName',
      '会话名称',
      'session_name',
      '已有名称或 /rename；启用自定义标题会停止自动命名',
    ],
    [
      'pullRequest',
      'PR 与审核状态',
      'pr.number / review_state',
      'GitHub PR 或 GitLab MR 及审核状态',
    ],
    [
      'gitDiff',
      'Git 工作区变更',
      'git diff / --cached',
      '暂存、未暂存增删行；独立于本会话修改行数',
    ],
  ],
  codex: [
    [
      'cacheHit',
      '会话缓存读取占比',
      'thread.usage.total.cache_read_input_tokens',
      '缓存读取量 / 输入总量（总量已含缓存）',
    ],
    [
      'cacheTokens',
      '缓存读写与其他输入',
      'thread.usage.total',
      '分别显示缓存读取、写入与其他输入 Token',
    ],
  ],
}

export const extraModules = Object.fromEntries(
  Object.entries(fields).map(([cli, entries]) => [
    cli,
    entries.map(([id, name, field, desc]): StatusModule => ({
      id,
      name,
      field,
      desc,
      cat: '扩展指标',
      row: 0,
      showIcon: false,
      hex: 'F080',
      color: '#15aabf',
    })),
  ])
) as Record<Cli, StatusModule[]>
