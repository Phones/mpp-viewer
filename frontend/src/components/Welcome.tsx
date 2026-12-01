import { useEffect, useRef, useState } from 'react'
import { AlertCircle, FileSpreadsheet, FolderTree, History, Loader2, SlidersHorizontal, Upload, X } from 'lucide-react'
import { parseMspdi } from '../lib/mspdi'
import { clearSession, loadSession, type SavedSession } from '../lib/storage'
import { useStore } from '../state/store'
import { ACCEPTED_FILES, useOpenFile } from '../state/useOpenFile'
import { Logo } from './Logo'
import { cx } from './styles'
import { Button } from './ui'

const relative = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })

function timeAgo(ts: number): string {
  const minutes = Math.round((Date.now() - ts) / 60_000)
  if (minutes < 1) return 'agora há pouco'
  if (minutes < 60) return relative.format(-minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (hours < 24) return relative.format(-hours, 'hour')
  return relative.format(-Math.round(hours / 24), 'day')
}

export function Welcome() {
  const { openFile, openSample, busy, error, setError } = useOpenFile()
  const open = useStore((s) => s.open)
  const [dragging, setDragging] = useState(false)
  const [saved, setSaved] = useState<SavedSession | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    loadSession().then((s) => setSaved(s ?? null))
  }, [])

  const resume = () => {
    if (!saved) return
    try {
      open(saved.fileName, saved.originalXml, parseMspdi(saved.originalXml), saved)
    } catch {
      setError('Não foi possível restaurar a sessão anterior.')
    }
  }

  const discard = () => {
    clearSession()
    setSaved(null)
  }

  return (
    <div className="flex min-h-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl">
        <div className="mb-10 flex items-center gap-2.5">
          <Logo />
          <span className="text-[15px] font-semibold tracking-tight">Cronograma</span>
        </div>

        <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-balance">Seu cronograma do MS Project, com a hierarquia completa.</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-fg-muted text-pretty">
          Abra o arquivo <strong className="font-medium text-fg">.mpp</strong> para ver fases e subtarefas em árvore com gráfico de Gantt, filtrar, fazer ajustes e exportar para Excel sem perder os níveis.
        </p>

        <div
          role="button"
          tabIndex={0}
          onClick={() => !busy && input.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            const file = e.dataTransfer.files[0]
            if (file) openFile(file)
          }}
          className={cx(
            'mt-8 flex h-56 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-surface transition-colors outline-none',
            'focus-visible:border-accent',
            dragging ? 'border-accent bg-accent-soft' : 'border-line-strong hover:border-accent/60',
          )}
        >
          {busy ? (
            <>
              <Loader2 className="size-7 animate-spin text-accent" />
              <p className="mt-4 font-medium">Abrindo {busy === 'exemplo' ? 'exemplo' : `“${busy}”`}…</p>
              <p className="mt-1 text-fg-subtle">Arquivos grandes podem levar alguns segundos.</p>
            </>
          ) : (
            <>
              <div className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent">
                <Upload className="size-5" />
              </div>
              <p className="mt-4 text-[15px] font-medium">Arraste o arquivo aqui ou clique para selecionar</p>
              <p className="mt-1 text-fg-subtle">.mpp · .xml do Project · .mpx · .xer (Primavera)</p>
            </>
          )}
          <input
            ref={input}
            type="file"
            accept={ACCEPTED_FILES}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) openFile(file)
              e.target.value = ''
            }}
          />
        </div>

        {error && (
          <div className="mt-4 flex gap-2.5 rounded-xl border border-st-late/30 bg-st-late/8 px-3.5 py-3 text-[13px] leading-relaxed">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-st-late" />
            <p className="flex-1">{error}</p>
            <button type="button" onClick={() => setError(null)} className="text-fg-subtle hover:text-fg" aria-label="Fechar">
              <X className="size-4" />
            </button>
          </div>
        )}

        {saved && !busy && (
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
            <History className="size-4 shrink-0 text-fg-subtle" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{saved.fileName}</p>
              <p className="text-fg-subtle">
                Sessão anterior · {timeAgo(saved.savedAt)}
                {saved.dirty && ' · com alterações não exportadas'}
              </p>
            </div>
            <Button variant="ghost" onClick={discard}>
              Descartar
            </Button>
            <Button variant="primary" onClick={resume}>
              Continuar
            </Button>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between">
          <button type="button" onClick={openSample} disabled={!!busy} className="font-medium text-accent hover:underline disabled:opacity-50">
            Abrir projeto de exemplo
          </button>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-5 border-t border-line pt-8 sm:grid-cols-3">
          {[
            { icon: FolderTree, title: 'Hierarquia e Gantt', text: 'Fases, subtarefas e dependências como no Project.' },
            { icon: SlidersHorizontal, title: 'Filtros e edição', text: 'Status, responsáveis, período, datas e progresso.' },
            { icon: FileSpreadsheet, title: 'Exporta Excel e XML', text: 'Excel agrupado por nível e XML que reabre no Project.' },
          ].map(({ icon: Icon, title, text }) => (
            <div key={title}>
              <Icon className="size-4 text-accent" />
              <p className="mt-2 font-medium">{title}</p>
              <p className="mt-1 leading-relaxed text-fg-muted">{text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
