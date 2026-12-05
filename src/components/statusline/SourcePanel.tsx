import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { basicSetup, EditorView } from 'codemirror'
import { Compartment, EditorState } from '@codemirror/state'
import {
  HighlightStyle,
  StreamLanguage,
  defaultHighlightStyle,
  syntaxHighlighting,
} from '@codemirror/language'
import { json } from '@codemirror/lang-json'
import { python } from '@codemirror/lang-python'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { Copy, Download } from 'lucide-react'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { commands, unwrapResult } from '@/lib/tauri-bindings'
import type { Source } from '@/lib/statusline/model'

const language = {
  json: json(),
  python: python(),
  toml: StreamLanguage.define(toml),
  powershell: StreamLanguage.define(powerShell),
  text: [],
}
const label = new Compartment()
const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--card)',
    color: 'var(--foreground)',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
    lineHeight: '1.7',
  },
  '.cm-content': { padding: '12px 0' },
  '.cm-gutters': {
    backgroundColor: 'var(--muted)',
    borderColor: 'var(--border)',
    color: 'var(--muted-foreground)',
  },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--muted)' },
  '&.cm-focused': { outline: '2px solid var(--ring)', outlineOffset: '-2px' },
})
const darkSyntaxPalette: Record<string, string> = {
  '#404740': '#94a3b8',
  '#708': '#c084fc',
  '#219': '#93c5fd',
  '#164': '#6ee7b7',
  '#a11': '#86efac',
  '#e40': '#fbbf24',
  '#00f': '#60a5fa',
  '#30a': '#a78bfa',
  '#085': '#5eead4',
  '#167': '#7dd3fc',
  '#256': '#38bdf8',
  '#00c': '#93c5fd',
  '#940': '#94a3b8',
  '#f00': '#f87171',
}
const darkHighlightStyle = HighlightStyle.define(
  defaultHighlightStyle.specs.map(spec =>
    typeof spec.color === 'string' && darkSyntaxPalette[spec.color]
      ? { ...spec, color: darkSyntaxPalette[spec.color] }
      : spec
  )
)
const light = EditorView.theme({})
const dark = [
  EditorView.theme(
    {
      '.cm-selectionBackground, ::selection': {
        backgroundColor: 'color-mix(in srgb, var(--primary) 30%, transparent)',
      },
    },
    { dark: true }
  ),
  syntaxHighlighting(darkHighlightStyle),
]
const theme = new Compartment()

function CodeView({ source, darkMode }: { source: Source; darkMode: boolean }) {
  const [parent, setParent] = useState<HTMLDivElement | null>(null)
  const instance = useRef<EditorView | null>(null)
  const syntax = language[source.language]
  const { t } = useTranslation()
  const ariaLabel = t('studio.sourceDocument', { name: source.name })

  useEffect(() => {
    if (!parent) return
    const view = new EditorView({
      parent,
      extensions: [
        basicSetup,
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        syntax,
        editorTheme,
        label.of([]),
        theme.of([]),
      ],
    })
    instance.current = view
    return () => {
      view.destroy()
      instance.current = null
    }
  }, [parent, syntax])

  useEffect(() => {
    const view = instance.current
    if (!view) return
    const text = source.text.replaceAll('\r\n', '\n')
    view.dispatch({
      changes:
        view.state.doc.toString() === text
          ? undefined
          : { from: 0, to: view.state.doc.length, insert: text },
      effects: [
        label.reconfigure(
          EditorView.contentAttributes.of({
            tabindex: '0',
            'aria-label': ariaLabel,
          })
        ),
        theme.reconfigure(darkMode ? dark : light),
      ],
    })
  }, [source.text, ariaLabel, darkMode, parent, syntax])

  return (
    <div ref={setParent} className="h-full min-h-0 overflow-hidden" dir="ltr" />
  )
}

export function SourcePanel({
  sources,
  darkMode,
  disabled = false,
}: {
  sources: [Source, ...Source[]]
  darkMode: boolean
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const copy = (source: Source) =>
    writeText(source.text).then(
      () => toast.success(t('studio.copied')),
      error => toast.error(String(error))
    )
  const save = async (source: Source) => {
    try {
      if (
        unwrapResult(
          await commands.exportStatuslineSource(source.name, source.text)
        )
      ) {
        toast.success(t('studio.exported'))
      }
    } catch (error) {
      toast.error(String(error))
    }
  }

  return (
    <Tabs
      defaultValue={sources[0].name}
      className="min-h-0 min-w-0 flex-1 gap-2"
    >
      <div className="min-w-0 shrink-0 overflow-x-auto overflow-y-hidden pb-1">
        <TabsList
          aria-label={t('studio.source')}
          className="w-max min-w-full justify-start"
        >
          {sources.map(source => (
            <TabsTrigger
              key={source.name}
              value={source.name}
              className="flex-none"
            >
              {source.name}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {sources.map(source => (
        <TabsContent
          key={source.name}
          value={source.name}
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border"
        >
          <div className="flex items-center justify-between gap-1 border-b px-2 py-1">
            <span className="px-1 text-xs text-muted-foreground">
              {t('studio.readOnly')}
            </span>
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => void copy(source)}
              >
                <Copy data-icon="inline-start" />
                {t('studio.copy')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => void save(source)}
              >
                <Download data-icon="inline-start" />
                {t('studio.export')}
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1">
            <CodeView source={source} darkMode={darkMode} />
          </div>
        </TabsContent>
      ))}
    </Tabs>
  )
}
