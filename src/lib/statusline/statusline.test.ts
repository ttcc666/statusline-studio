/// <reference types="node" />

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultDraft, generateOutput, moveItem } from './model'
import { preview } from './preview'

describe('statusline artifacts', () => {
  it.runIf(process.platform === 'win32').each([
    {
      name: 'reported amount replaces stale estimate',
      cost: { total_cost_usd: 1.23, total_usd: 99 },
      expectedCost: '$1.23',
      expectedSessions: { fixture: 1.23, other: 2 },
      expectedToday: '$3.23 today',
    },
    {
      name: 'reported zero replaces stale estimate',
      cost: { total_cost_usd: 0, total_usd: 99 },
      expectedCost: '$0.00',
      expectedSessions: { fixture: 0, other: 2 },
      expectedToday: '$2.00 today',
    },
    {
      name: 'missing cost preserves recorded amount',
      cost: undefined,
      expectedCost: '--',
      expectedSessions: { fixture: 9, other: 2 },
      expectedToday: '$11.00 today',
    },
    {
      name: 'null cost ignores the agy field',
      cost: { total_cost_usd: null, total_usd: 99 },
      expectedCost: '--',
      expectedSessions: { fixture: 9, other: 2 },
      expectedToday: '$11.00 today',
    },
    {
      name: 'missing cost leaves an empty ledger unknown',
      cost: undefined,
      initialSessions: {},
      expectedCost: '--',
      expectedSessions: {},
      expectedToday: '-- today',
    },
  ])(
    'renders Claude cost: $name',
    ({
      cost,
      initialSessions = { fixture: 9, other: 2 },
      expectedCost,
      expectedSessions,
      expectedToday,
    }) => {
      const directory = mkdtempSync(join(tmpdir(), 'statusline-claude-cost-'))
      try {
        const draft = defaultDraft('claude')
        draft.oscTitleSync = false
        draft.claudeTitleMode = 'unmanaged'
        draft.autoTruncate = false
        draft.modules = draft.modules.map(module => ({
          ...module,
          row: ['sessCost', 'todayCost'].includes(module.id) ? 1 : 0,
          showIcon: false,
        }))
        const { request } = generateOutput('claude', draft)
        const scriptPath = join(directory, 'statusline-studio.ps1')
        const ledgerPath = join(directory, 'daily_cost.json')
        writeFileSync(scriptPath, '\ufeff' + request.script)
        const now = new Date()
        const date = [
          now.getFullYear(),
          String(now.getMonth() + 1).padStart(2, '0'),
          String(now.getDate()).padStart(2, '0'),
        ].join('-')
        for (const executable of ['powershell.exe', 'pwsh.exe']) {
          writeFileSync(
            ledgerPath,
            JSON.stringify({ date, sessions: initialSessions })
          )
          const result = spawnSync(
            executable,
            [
              '-NoProfile',
              '-NonInteractive',
              '-ExecutionPolicy',
              'Bypass',
              '-File',
              scriptPath,
            ],
            {
              windowsHide: true,
              input: JSON.stringify({
                session_id: 'fixture',
                cost,
                context_window: {
                  total_input_tokens: 100000,
                  total_output_tokens: 50000,
                },
                worktree: { branch: 'fixture-branch' },
              }),
              encoding: 'utf8',
              timeout: 10000,
            }
          )
          expect(result.error).toBeUndefined()
          expect(result.status, result.stderr).toBe(0)
          expect(result.stderr).toBe('')
          const plain = result.stdout.replace(
            new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'),
            ''
          )
          expect(plain.trim()).toBe(`${expectedCost} | ${expectedToday}`)
          const ledger = JSON.parse(
            readFileSync(ledgerPath, 'utf8').replace(/^\uFEFF/, '')
          )
          expect(ledger).toEqual({
            date,
            sessions: expectedSessions,
            baseline: {},
          })
        }
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    },
    30000
  )

  it.runIf(process.platform === 'win32')(
    'executes the exported agy command from another working directory',
    () => {
      for (const prefix of [
        'statusline-plain-',
        'statusline 中文 & (test) ^ ',
      ]) {
        const directory = mkdtempSync(join(tmpdir(), prefix))
        try {
          const { request, sources } = generateOutput(
            'agy',
            defaultDraft('agy'),
            join(directory, 'settings.json')
          )
          writeFileSync(
            join(directory, 'statusline-studio.ps1'),
            '\ufeff' + request.script
          )
          const wrapper = sources.find(
            source => source.name === 'statusline-studio.cmd'
          )
          const settings = sources.find(
            source => source.name === 'settings.statusline.json'
          )
          if (!wrapper || !settings)
            throw new Error('Missing generated artifact')
          writeFileSync(join(directory, wrapper.name), wrapper.text)
          const command = JSON.parse(settings.text).statusLine.command
          // Match agy's Windows cmd /c argument serialization (not shell: true).
          const result = spawnSync('cmd.exe', ['/c', command], {
            windowsHide: true,
            cwd: tmpdir(),
            input: JSON.stringify({
              model: { display_name: 'Agy Command Fixture' },
            }),
            encoding: 'utf8',
            timeout: 10000,
          })
          expect(result.error).toBeUndefined()
          expect(result.status, result.stderr).toBe(0)
          expect(result.stderr).toBe('')
          expect(result.stdout).toContain('Agy Command Fixture')
        } finally {
          rmSync(directory, { recursive: true, force: true })
        }
      }
    },
    30000
  )

  it('keeps native Codex ordering, independent title, and explicitly hides an empty statusline', () => {
    const draft = defaultDraft('codex')
    draft.native = moveItem(draft.native, 0, 2)
    const result = generateOutput('codex', draft)
    expect(result.sources[0]?.text).toContain(
      'status_line = ["context-remaining","five-hour-limit","model-with-reasoning"'
    )
    expect(result.request.titleFields).toContain('project-name')
    draft.native = []
    expect(generateOutput('codex', draft).sources[0]?.text).toContain(
      'status_line = []'
    )
    expect(preview('codex', draft).rows).toHaveLength(0)
  })

  it.runIf(process.platform === 'win32')(
    'renders generated agy and Claude scripts with native PowerShell stdin',
    () => {
      const directory = mkdtempSync(join(tmpdir(), 'statusline 中文 '))
      try {
        for (const cli of ['agy', 'claude'] as const) {
          const draft = defaultDraft(cli)
          draft.oscTitleSync = false
          draft.claudeTitleMode = 'unmanaged'
          draft.sepChar = "'"
          const branchId = cli === 'agy' ? 'vcsBranch' : 'gitBranch'
          draft.modules = draft.modules.map(module => ({
            ...module,
            row: ['modelName', branchId].includes(module.id) ? 1 : 0,
            hex: 'F0AA1',
            showIcon: module.id === 'modelName',
          }))
          const { request, sources } = generateOutput(cli, draft)
          writeFileSync(
            join(directory, 'statusline-studio.ps1'),
            '\ufeff' + request.script
          )
          const wrapperSource = sources.find(
            source => source.name === 'statusline-studio.cmd'
          )
          if (!wrapperSource) throw new Error('Missing Windows wrapper')
          writeFileSync(
            join(directory, 'statusline-studio.cmd'),
            wrapperSource.text
          )
          const input = JSON.stringify({
            model: { display_name: 'Fixture Model' },
            context_window: { used_percentage: 42 },
            terminal_width: 82,
            vcs: { type: 'fixture-vcs' },
            worktree: { branch: 'fixture-branch' },
          })
          for (const executable of ['pwsh.exe', 'powershell.exe']) {
            const output = spawnSync(
              executable,
              [
                '-NoProfile',
                '-NonInteractive',
                '-ExecutionPolicy',
                'Bypass',
                '-File',
                join(directory, 'statusline-studio.ps1'),
              ],
              { windowsHide: true, input, encoding: 'utf8', timeout: 10000 }
            )
            expect(output.error).toBeUndefined()
            expect(output.stderr).toBe('')
            expect(output.status).toBe(0)
            expect(output.stdout).toContain('Fixture Model')
            expect(output.stdout).toContain(
              cli === 'agy' ? 'fixture-vcs' : 'fixture-branch'
            )
            expect(output.stdout).toContain("'")
            expect(output.stdout).toContain(String.fromCodePoint(0xf0aa1))
          }
          const wrapper = spawnSync(
            'cmd.exe',
            ['/d', '/s', '/c', 'statusline-studio.cmd'],
            {
              windowsHide: true,
              cwd: directory,
              input,
              encoding: 'utf8',
              timeout: 10000,
            }
          )
          expect(wrapper.status, wrapper.stderr).toBe(0)
          expect(wrapper.stdout).toContain('Fixture Model')
          const wideModel = '模型'.repeat(9)
          const narrow = spawnSync(
            'cmd.exe',
            ['/d', '/s', '/c', 'statusline-studio.cmd'],
            {
              windowsHide: true,
              cwd: directory,
              input: JSON.stringify({
                model: { display_name: wideModel },
                terminal_width: 24,
                vcs: { type: 'fixture-vcs' },
              }),
              env: { ...process.env, COLUMNS: '24' },
              encoding: 'utf8',
              timeout: 12000,
            }
          )
          expect(narrow.status, narrow.stderr).toBe(0)
          expect(narrow.stdout).toContain('…')
          expect(narrow.stdout).not.toContain(wideModel)
          const narrowPreview = preview(cli, {
            ...draft,
            sim: { ...draft.sim, model: wideModel, columns: 24 },
          })
          expect(
            narrowPreview.rows[0]?.map(token => token.text).join('')
          ).toContain('…')
        }
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    },
    75000
  )

  it('answers Codex MCP initialize, tool discovery and resource reads with a styled row', () => {
    const directory = mkdtempSync(join(tmpdir(), 'statusline-mcp-'))
    try {
      const draft = {
        ...defaultDraft('codex'),
        mode: 'mcp' as const,
        sepChar: '"\\\t',
      }
      const { request } = generateOutput('codex', draft)
      const file = join(directory, 'statusline_studio_mcp.py')
      if (request.script === null) throw new Error('Missing Python script')
      writeFileSync(file, request.script)
      const requests = [
        {
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2024-11-05' },
        },
        { method: 'notifications/initialized' },
        { id: 2, method: 'tools/list' },
        { id: 5, method: 'tools/call', params: { name: 'codex_statusline' } },
        {
          id: 3,
          method: 'resources/read',
          params: {
            uri: 'ui://codex/statusline',
            _meta: {
              'com.openai/codex-statusline-state': {
                thread: {
                  model: {
                    display_name: 'Fixture Model',
                    reasoning_level: 'high',
                  },
                },
              },
            },
          },
        },
        {
          id: 4,
          method: 'resources/read',
          params: { uri: 'ui://codex/missing' },
        },
      ]
      const run = spawnSync(
        process.platform === 'win32' ? 'python.exe' : 'python3',
        [file],
        {
          windowsHide: true,
          input:
            requests
              .map(message => JSON.stringify({ jsonrpc: '2.0', ...message }))
              .join('\n') + '\n',
          encoding: 'utf8',
          timeout: 4000,
        }
      )
      expect(run.error).toBeUndefined()
      expect(run.stderr).toBe('')
      expect(run.status).toBe(0)
      const [initialize, tools, call, resources, invalid] = run.stdout
        .trim()
        .split('\n')
        .map(line => JSON.parse(line))
      expect(initialize.result.protocolVersion).toBe('2024-11-05')
      expect(tools.result.tools[0].name).toBe('codex_statusline')
      expect(call.result.content[0].text).toContain('ui://codex/statusline')
      expect(JSON.parse(resources.result.contents[0].text)).toMatchObject({
        type: 'row',
        children: [
          {
            type: 'text',
            props: { color: '#748ffc' },
            children: [expect.stringContaining('Fixture Model · High')],
          },
        ],
      })
      expect(invalid.error.code).toBe(-32602)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
