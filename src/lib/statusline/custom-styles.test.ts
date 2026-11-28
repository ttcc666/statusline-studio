import { describe, expect, it } from 'vitest'
import { defaultDraft, generateOutput, readDraft } from './model'
import {
  defaultCustomBar,
  validBorderGlyphs,
  validCustomBar,
} from './custom-styles'
import { gaugeMetric } from './presentation'
import { preview } from './preview'

describe('custom styles', () => {
  it('migrates old drafts without changing their visible output and round trips personal presets', () => {
    for (const cli of ['agy', 'claude', 'codex'] as const) {
      const original = defaultDraft(cli)
      const saved = JSON.parse(JSON.stringify(original))
      delete saved.customStyles
      const loaded = readDraft(cli, JSON.stringify(saved))
      expect(preview(cli, loaded)).toEqual(preview(cli, original))
      loaded.customStyles.bar = {
        full: '=',
        empty: '.',
        length: 10,
        prefix: '<',
        suffix: '>',
        showPercentage: false,
      }
      loaded.customStyles.barPresets = [
        { name: '我的样式', value: { ...loaded.customStyles.bar } },
      ]
      loaded.customStyles.borderPresets = [
        { name: '细框', value: ['a', 'b', 'c', 'd', '-', '|'] },
      ]
      expect(readDraft(cli, JSON.stringify(loaded))).toEqual(loaded)
      expect(defaultDraft(cli).customStyles.bar.length).toBe(8)
    }
  })

  it('renders custom length decorations rounding and percentage visibility at gauge boundaries', () => {
    const bar = {
      ...defaultCustomBar,
      full: '=',
      empty: '.',
      length: 5,
      prefix: '<',
      suffix: '>',
    }
    for (const [value, expected] of [
      [0, '<.....> 0%'],
      [9, '<.....> 9%'],
      [10, '<=....> 10%'],
      [50, '<===..> 50%'],
      [100, '<=====> 100%'],
    ] as const)
      expect(gaugeMetric(value, 'custom', bar)).toBe(expected)
    expect(gaugeMetric(-1, 'custom', bar)).toBe('<.....> -1%')
    expect(gaugeMetric(101, 'custom', bar)).toBe('<=====> 101%')
    expect(gaugeMetric(50, 'custom', { ...bar, showPercentage: false })).toBe(
      '<===..>'
    )
    expect(
      gaugeMetric(0, 'custom', {
        ...bar,
        empty: ' ',
        prefix: '',
        suffix: ' ',
        showPercentage: false,
      })
    ).toBe('      ')
    expect(gaugeMetric(50, 'ascii', { ...bar, showPercentage: false })).toBe(
      '####---- 50%'
    )
    expect(gaugeMetric(50, 'none', { ...bar, showPercentage: false })).toBe(
      '50%'
    )
    expect(
      gaugeMetric(100, 'custom', { ...bar, length: 64, prefix: '', suffix: '' })
    ).toBe('='.repeat(64) + ' 100%')
  })

  it('rejects unsafe glyphs controls invalid lengths and malformed or duplicate presets at import and export', () => {
    const draft = defaultDraft('claude')
    for (const char of [
      '',
      'ab',
      '中',
      '🙂',
      '🇨',
      '\u0301',
      'e\u0301',
      '\x1b',
      '\n',
      '\u202e',
      '\ud800',
      '\u2028',
      ' ',
    ])
      expect(
        validBorderGlyphs([char, '+', '+', '+', '-', '|']),
        JSON.stringify(char)
      ).toBe(false)
    expect(validBorderGlyphs(['╭', '╮', '╰', '╯', '─', '│'])).toBe(true)
    expect(validCustomBar({ ...defaultCustomBar, empty: ' ', length: 1 })).toBe(
      true
    )
    for (const patch of [
      { length: 0 },
      { length: 65 },
      { length: 1.5 },
      { full: '中' },
      { empty: '' },
      { prefix: '123456789' },
      { suffix: '\x1b[31m' },
      { showPercentage: 'yes' },
    ])
      expect(validCustomBar({ ...defaultCustomBar, ...patch })).toBe(false)
    for (const customStyles of [
      null,
      {},
      { ...draft.customStyles, border: null },
      {
        ...draft.customStyles,
        barPresets: [
          { name: 'same', value: defaultCustomBar },
          { name: 'same', value: defaultCustomBar },
        ],
      },
      {
        ...draft.customStyles,
        borderPresets: [{ name: ' bad ', value: draft.customStyles.border }],
      },
      {
        ...draft.customStyles,
        barPresets: Array.from({ length: 33 }, (_, i) => ({
          name: String(i),
          value: defaultCustomBar,
        })),
      },
    ]) {
      const invalid = { ...draft, customStyles }
      expect(() => readDraft('claude', JSON.stringify(invalid))).toThrow(
        'Invalid statusline draft'
      )
      expect(() => generateOutput('claude', invalid as typeof draft)).toThrow(
        'Invalid statusline draft'
      )
    }
  })

  it('keeps Codex native percentages and excludes custom scripts', () => {
    const draft = defaultDraft('codex')
    draft.presentation.barStyle = 'custom'
    draft.customStyles.bar = {
      ...defaultCustomBar,
      prefix: 'CUSTOM',
      showPercentage: false,
    }
    draft.native = ['context-used', 'five-hour-limit']
    const output = preview('codex', draft)
      .rows.flat()
      .map(token => token.text)
      .join('')
    expect(output).toContain('42%')
    expect(output).toContain('74%')
    expect(output).not.toContain('CUSTOM')
    expect(generateOutput('codex', draft).request.script).toBeNull()
  })
})
