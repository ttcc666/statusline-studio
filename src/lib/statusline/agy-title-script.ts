import type { Draft } from './model'
import { psSafeLiteral, shellPayload } from './powershell'
import { shellGit } from './git-script'
import { withShellRuntime } from './runtime-script'
import { shellModelTitle } from './shell-title'
import { shellFieldExpressions, shellFields } from './shell-fields'

// Background servers do not make the main agent busy. Only running agents do.
export const agyActivity = String.raw`
$agentState = [string]$data.agent_state
$runningAgents = @($data.subagents | Where-Object { $_.status -eq 'running' }).Count
$stateTxt = if ($data.tool_confirmation_pending -eq $true) { 'CONFIRM!' }
elseif ($agentState -eq 'error') { 'ERROR' }
elseif ($agentState -eq 'reviewing') { 'REVIEW' }
elseif ($agentState -eq 'idle' -and $runningAgents -gt 0) { "SUB $runningAgents" }
else {
    switch ($agentState) {
        'idle' { 'READY' }
        'working' { 'WORKING' }
        'tool_use' { 'TOOL' }
        'authenticating' { 'AUTH' }
        'initializing' { 'INIT' }
        default { $agentState.ToUpperInvariant() }
    }
}
`

export function generateAgyTitleScript(draft: Draft) {
  const values: Record<string, string> = {
    ...shellFieldExpressions('agy'),
    appName: "'agy'",
    agentState: '$stateTxt',
    spinner:
      "$(if ($stateTxt -in @('WORKING', 'TOOL') -or $runningAgents -gt 0) { '*' } else { '' })",
    folder: '$folder',
    vcsBranch: '$gitBranch',
    model: '$(Title-Model $data.model.display_name $data.model.effort)',
    agentName: '$data.agent.name',
    convTitle: '$topic',
    taskCount: '$(if ($data.task_count -gt 0) { "$($data.task_count) task" })',
  }
  const items = draft.titleItems.filter(item => item.enabled && values[item.id])
  return withShellRuntime(
    `param([switch]$Diagnostic)
# Statusline Studio native title: pure stdin -> stdout
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
${shellPayload}
${shellFields('agy', draft, true)}
${agyActivity}
${shellModelTitle}
$directory = if ($data.workspace.current_dir) { [string]$data.workspace.current_dir } else { [string]$data.cwd }
$folder = if ($directory) { Split-Path -Leaf $directory.TrimEnd('\\', '/') } else { '' }
${
  items.some(item => item.id === 'vcsBranch')
    ? `$workDir = $directory
$baseDir = $PSScriptRoot
${shellGit(false)}`
    : ''
}
$topic = ${psSafeLiteral(draft.agyCustomTitle)}
if (-not $topic) { $topic = [string]$data.conversation_title }
$parts = @(
${items.map(item => '    ' + values[item.id]).join('\n')}
) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
$title = ($parts -join ' · ') -replace '[\\x00-\\x1f\\x7f-\\x9f]', ' '
[Console]::WriteLine($title)
`,
    'agy-title'
  )
}
