import { useMemo, useRef, type ReactNode } from 'react'
import { ChevronDown, Download, FileCode2, FileSpreadsheet, FolderOpen, Monitor, Moon, Redo2, Sun, Undo2, X } from 'lucide-react'
import { dayOf, formatDate } from '../lib/dates'
import { buildExcel, downloadBlob } from '../lib/excel'
import { exportMspdi } from '../lib/mspdi'
import { clearSession } from '../lib/storage'
import { TODAY, useStore } from '../state/store'
import { useTheme, type ThemeMode } from '../state/theme'
import { ACCEPTED_FILES, useOpenFile } from '../state/useOpenFile'
import { useView } from '../state/useView'
import { Logo } from './Logo'
import { Button, Divider, IconButton, Popover } from './ui'

const THEME_NEXT: Record<ThemeMode, ThemeMode> = { system: 'light', light: 'dark', dark: 'system' }
const THEME_LABEL: Record<ThemeMode, string> = { system: 'Tema: automático', light: 'Tema: claro', dark: 'Tema: escuro' }

export function Header() {
  const doc = useStore((s) => s.doc)!
  const tasks = useStore((s) => s.tasks)
  const resources = useStore((s) => s.resources)
  const dirty = useStore((s) => s.dirty)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const { undo, redo, close, markExported, showToast } = useStore.getState()
  const { rows, filter } = useView()
  const { mode, setMode } = useTheme()
  const fileInput = useRef<HTMLInputElement>(null)
  const { openFile, busy } = useOpenFile((message) => showToast(message, 'error'))

  const stats = useMemo(() => {
    const top = tasks.filter((t) => t.level === 1)
    if (!top.length) return null
    const start = top.reduce((m, t) => (t.start < m ? t.start : m), top[0].start)
    const finish = top.reduce((m, t) => (t.finish > m ? t.finish : m), top[0].finish)
    const weight = top.reduce((s, t) => s + t.duration, 0)
    const percent = Math.round(weight ? top.reduce((s, t) => s + t.duration * t.percent, 0) / weight : 0)
    return { start, finish, percent }
  }, [tasks])

  const baseName = doc.fileName.replace(/\.[^.]+$/, '')
  const title = doc.original.info.title

  const confirmDiscard = () =>
    !dirty || window.confirm('Existem alterações que ainda não foram exportadas para o MS Project. Deseja continuar mesmo assim?')

  const exportExcel = async () => {
    const shown = filter ? rows.filter((r) => filter.shown[r.index]) : rows
    try {
      downloadBlob(await buildExcel(shown, rows, resources, TODAY), `${baseName}.xlsx`)
      showToast(filter ? `Excel gerado com as ${shown.length} linhas da visão filtrada.` : 'Excel gerado com a hierarquia completa.')
    } catch (e) {
      showToast(`Não foi possível gerar o Excel: ${e instanceof Error ? e.message : e}`, 'error')
    }
  }

  const exportXml = () => {
    try {
      const xml = exportMspdi(doc.originalXml, doc.original, tasks, resources)
      const name = /\.xml$/i.test(doc.fileName) ? `${baseName} (editado).xml` : `${baseName}.xml`
      downloadBlob(new Blob([xml], { type: 'application/xml' }), name)
      markExported()
      showToast('XML gerado. No MS Project, use Arquivo › Abrir e selecione o arquivo .xml.')
    } catch (e) {
      showToast(`Não foi possível gerar o XML: ${e instanceof Error ? e.message : e}`, 'error')
    }
  }

  const ThemeIcon = mode === 'dark' ? Moon : mode === 'light' ? Sun : Monitor

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
      <Logo size={26} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h1 className="truncate text-[14px] font-semibold tracking-tight" title={doc.fileName}>
            {title || baseName}
          </h1>
          {dirty && (
            <span
              className="shrink-0 rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400"
              title="Exporte o XML para levar as alterações de volta ao MS Project"
            >
              Alterações não exportadas
            </span>
          )}
        </div>
        <p className="truncate text-[12px] text-fg-subtle">
          {title && title !== baseName ? `${doc.fileName} · ` : ''}
          {stats ? (
            <>
              {formatDate(stats.start)} → {formatDate(stats.finish)} · {rows.length} tarefas · {stats.percent}% concluído
              {dayOf(stats.finish) < TODAY && stats.percent < 100 && ' · prazo vencido'}
            </>
          ) : (
            'Projeto vazio'
          )}
        </p>
      </div>

      <IconButton label="Desfazer (Ctrl+Z)" onClick={undo} disabled={!canUndo}>
        <Undo2 className="size-4" />
      </IconButton>
      <IconButton label="Refazer (Ctrl+Y)" onClick={redo} disabled={!canRedo}>
        <Redo2 className="size-4" />
      </IconButton>
      <IconButton label={THEME_LABEL[mode]} onClick={() => setMode(THEME_NEXT[mode])}>
        <ThemeIcon className="size-4" />
      </IconButton>
      <Divider />

      <Button onClick={() => confirmDiscard() && fileInput.current?.click()} disabled={!!busy}>
        <FolderOpen className="size-4" />
        <span className="hidden sm:inline">{busy ? 'Abrindo…' : 'Abrir'}</span>
      </Button>
      <input
        ref={fileInput}
        type="file"
        accept={ACCEPTED_FILES}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) openFile(file)
          e.target.value = ''
        }}
      />

      <Popover
        align="right"
        width={300}
        trigger={({ toggle }) => (
          <Button variant="primary" onClick={toggle}>
            <Download className="size-4" />
            <span className="hidden sm:inline">Exportar</span>
            <ChevronDown className="size-3.5 opacity-70" />
          </Button>
        )}
      >
        {(closeMenu) => (
          <>
            <ExportOption
              icon={<FileSpreadsheet className="size-4 text-emerald-600" />}
              title="Excel com hierarquia"
              text={filter ? 'Somente as tarefas da visão filtrada, agrupadas por nível.' : 'Linhas agrupadas por nível (+/−), resumos em negrito.'}
              onClick={() => {
                closeMenu()
                exportExcel()
              }}
            />
            <ExportOption
              icon={<FileCode2 className="size-4 text-accent" />}
              title="XML para o MS Project"
              text="Todas as alterações; abre direto no Project."
              onClick={() => {
                closeMenu()
                exportXml()
              }}
            />
          </>
        )}
      </Popover>

      <IconButton
        label="Fechar arquivo"
        onClick={() => {
          if (!confirmDiscard()) return
          clearSession()
          close()
        }}
      >
        <X className="size-4" />
      </IconButton>
    </header>
  )
}

function ExportOption({ icon, title, text, onClick }: { icon: ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-hover">
      <span className="mt-0.5">{icon}</span>
      <span>
        <span className="block font-medium">{title}</span>
        <span className="block text-[12px] leading-snug text-fg-subtle">{text}</span>
      </span>
    </button>
  )
}
