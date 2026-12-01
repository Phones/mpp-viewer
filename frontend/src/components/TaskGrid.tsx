import { forwardRef, memo, useEffect, useMemo, useRef, useState, type PointerEvent, type UIEventHandler, type WheelEventHandler } from 'react'
import { ChevronRight, Diamond, PanelRightOpen } from 'lucide-react'
import { formatDate, formatDuration } from '../lib/dates'
import { STATUS_LABEL, taskStatus } from '../lib/filters'
import { formatPredecessors, resourceNames, type TaskPatch } from '../lib/schedule'
import { readPref, writePref } from '../lib/storage'
import type { Row } from '../lib/tree'
import { TODAY, useStore, type ColKey } from '../state/store'
import { useView } from '../state/useView'
import { COLUMNS, HEADER_H, ROW_H, type Editable } from './columns'
import { cx, STATUS_DOT } from './styles'


const DEFAULT_WIDTHS = Object.fromEntries(COLUMNS.map((c) => [c.key, c.width])) as Record<ColKey, number>

interface Props {
  rows: Row[]
  first: number
  last: number
  mode: 'gantt' | 'table'
  width?: number
  onScroll?: UIEventHandler<HTMLDivElement>
  onWheel?: WheelEventHandler<HTMLDivElement>
}

export const TaskGrid = forwardRef<HTMLDivElement, Props>(function TaskGrid({ rows, first, last, mode, width, onScroll, onWheel }, ref) {
  const hiddenCols = useStore((s) => s.hiddenCols)
  const selectedUid = useStore((s) => s.selectedUid)
  const collapsed = useStore((s) => s.collapsed)
  const editing = useStore((s) => s.editing)
  const setEditing = useStore((s) => s.setEditing)
  const { filter, idByUid, resByUid } = useView()
  const [widths, setWidths] = useState<Record<ColKey, number>>(() => ({ ...DEFAULT_WIDTHS, ...readPref('colWidths', {}) }))

  const cols = useMemo(() => COLUMNS.filter((c) => !hiddenCols.includes(c.key)), [hiddenCols])
  const total = cols.reduce((s, c) => s + widths[c.key], 0)

  // Drag a header edge to resize. Listeners go on window (not only the handle) so the drag keeps
  // tracking when the pointer leaves the handle or capture is lost mid-drag.
  const startResize = (key: ColKey) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = e.currentTarget.parentElement!.getBoundingClientRect().width
    e.currentTarget.setPointerCapture?.(e.pointerId)
    document.body.style.cursor = 'col-resize'
    const move = (ev: globalThis.PointerEvent) => setWidths((w) => ({ ...w, [key]: Math.round(Math.max(40, startW + ev.clientX - startX)) }))
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.body.style.cursor = ''
      setWidths((w) => {
        writePref('colWidths', w)
        return w
      })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const resetWidth = (key: ColKey) => {
    setWidths((w) => {
      const next = { ...w, [key]: DEFAULT_WIDTHS[key] }
      writePref('colWidths', next)
      return next
    })
  }

  return (
    <div
      ref={ref}
      onScroll={onScroll}
      onWheel={onWheel}
      style={mode === 'gantt' ? { width } : undefined}
      className={cx(
        'thin-scroll relative bg-surface',
        mode === 'gantt' ? 'scroll-y-hidden shrink-0 overflow-x-scroll' : 'min-w-0 flex-1 overflow-scroll',
      )}
    >
      <div className="flex min-h-full flex-col" style={{ minWidth: total }}>
        <div role="row" className="sticky top-0 z-20 flex shrink-0 border-b border-line bg-muted" style={{ height: HEADER_H }}>
          {cols.map((c) => (
            <div
              key={c.key}
              role="columnheader"
              title={c.title}
              style={cellStyle(widths[c.key])}
              className={cx(
                'relative flex items-center px-2.5 text-[12px] font-medium text-fg-muted select-none',
                c.align === 'right' && 'justify-end',
                c.align === 'center' && 'justify-center',
              )}
            >
              <span className="truncate">{c.label}</span>
              <div
                role="separator"
                aria-orientation="vertical"
                title="Arraste para redimensionar (duplo clique restaura)"
                onPointerDown={startResize(c.key)}
                onDoubleClick={() => resetWidth(c.key)}
                className="group/resize absolute inset-y-0 -right-1.5 z-10 flex w-3 cursor-col-resize touch-none justify-center"
              >
                <span className="my-2 w-px bg-line group-hover/resize:w-0.5 group-hover/resize:bg-accent" />
              </div>
            </div>
          ))}
          <div className="flex-1" />
        </div>

        <div role="rowgroup" className="relative flex-1" style={{ height: rows.length * ROW_H }}>
          {rows.slice(first, last).map((r, k) => (
            <GridRow
              key={r.task.uid}
              row={r}
              top={(first + k) * ROW_H}
              cols={cols}
              widths={widths}
              selected={r.task.uid === selectedUid}
              context={filter?.shown[r.index] === 2}
              expandable={r.hasChildren && (!filter || filter.shownChildren[r.index] === 1)}
              collapsed={collapsed.has(r.task.uid)}
              editing={editing?.uid === r.task.uid ? editing.col : null}
              setEditing={setEditing}
              predecessors={r.task.predecessors.length ? formatPredecessors(r.task.predecessors, idByUid) : ''}
              resources={r.task.resources.length ? resourceNames(r.task, resByUid) : ''}
            />
          ))}
          {rows.length === 0 && <EmptyState filtered={!!filter} />}
        </div>
      </div>
    </div>
  )
})

function cellStyle(width: number) {
  return { width, flex: 'none' }
}

function EmptyState({ filtered }: { filtered: boolean }) {
  const clear = useStore((s) => s.clearFilters)
  const add = useStore((s) => s.addTask)
  return (
    <div className="absolute inset-x-0 top-16 flex flex-col items-center px-6 text-center">
      <p className="font-medium">{filtered ? 'Nenhuma tarefa corresponde aos filtros' : 'Este projeto ainda não tem tarefas'}</p>
      <button type="button" onClick={() => (filtered ? clear() : add(false))} className="mt-2 font-medium text-accent hover:underline">
        {filtered ? 'Limpar filtros' : 'Adicionar a primeira tarefa'}
      </button>
    </div>
  )
}

interface RowProps {
  row: Row
  top: number
  cols: typeof COLUMNS
  widths: Record<ColKey, number>
  selected: boolean
  context: boolean
  expandable: boolean
  collapsed: boolean
  editing: Editable | null
  setEditing: (e: { uid: number; col: Editable } | null) => void
  predecessors: string
  resources: string
}

const GridRow = memo(function GridRow({ row, top, cols, widths, selected, context, expandable, collapsed, editing, setEditing, predecessors, resources }: RowProps) {
  const t = row.task
  const summary = row.hasChildren
  const status = taskStatus(t, TODAY)
  const { select, openPanel, toggleCollapse, update } = useStore.getState()

  const canEdit = (col: Editable) => col === 'name' || !summary

  const cell = (key: ColKey) => {
    switch (key) {
      case 'id':
        return <span className="text-fg-subtle tabular-nums">{row.index + 1}</span>
      case 'wbs':
        return <span className="truncate text-fg-muted tabular-nums">{row.outline}</span>
      case 'name':
        return (
          <div className="flex min-w-0 flex-1 items-center gap-1" style={{ paddingLeft: (t.level - 1) * 18 }}>
            {expandable ? (
              <button
                type="button"
                aria-label={collapsed ? 'Expandir' : 'Recolher'}
                onClick={(e) => {
                  e.stopPropagation()
                  toggleCollapse(t.uid)
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                className="-ml-1 flex size-5 shrink-0 items-center justify-center rounded text-fg-subtle hover:bg-line hover:text-fg"
              >
                <ChevronRight className={cx('size-3.5 transition-transform duration-150', !collapsed && 'rotate-90')} />
              </button>
            ) : (
              <span className="-ml-1 w-5 shrink-0" />
            )}
            {t.milestone && !summary && <Diamond className="size-3 shrink-0 fill-current text-fg-muted" />}
            <span
              className={cx('truncate', summary && (t.level === 1 ? 'font-semibold' : 'font-medium'), context && 'text-fg-subtle')}
              title={t.name}
            >
              {t.name}
            </span>
            <button
              type="button"
              aria-label="Abrir detalhes"
              title="Abrir detalhes"
              onClick={(e) => {
                e.stopPropagation()
                openPanel(t.uid)
              }}
              className="ml-auto flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle opacity-0 group-hover:opacity-100 hover:bg-line hover:text-fg"
            >
              <PanelRightOpen className="size-3.5" />
            </button>
          </div>
        )
      case 'duration':
        return <span className="tabular-nums">{formatDuration(t.duration)}</span>
      case 'start':
        return <span className="tabular-nums">{formatDate(t.start)}</span>
      case 'finish':
        return <span className="tabular-nums">{formatDate(t.finish)}</span>
      case 'percent':
        return (
          <div className="flex w-full items-center gap-2">
            <div className="h-1.5 w-12 shrink-0 overflow-hidden rounded-full bg-line">
              <div className={cx('h-full rounded-full', t.percent >= 100 ? 'bg-st-done' : 'bg-accent')} style={{ width: `${t.percent}%` }} />
            </div>
            <span className="text-fg-muted tabular-nums">{t.percent}%</span>
          </div>
        )
      case 'status':
        return (
          <span className="flex items-center gap-1.5 truncate text-fg-muted">
            <span className={cx('size-1.5 shrink-0 rounded-full', STATUS_DOT[status])} />
            {STATUS_LABEL[status]}
          </span>
        )
      case 'resources':
        return (
          <span className="truncate text-fg-muted" title={resources}>
            {resources}
          </span>
        )
      case 'predecessors':
        return <span className="truncate text-fg-muted tabular-nums">{predecessors}</span>
    }
  }

  return (
    <div
      role="row"
      aria-selected={selected}
      onClick={() => select(t.uid)}
      onDoubleClick={() => openPanel(t.uid)}
      style={{ top, height: ROW_H }}
      className={cx(
        'group absolute inset-x-0 flex items-center border-b border-line/70 text-fg',
        selected ? 'bg-(--row-selected)' : 'hover:bg-hover',
        context && 'text-fg-subtle',
      )}
    >
      {cols.map((c) => (
        <div
          key={c.key}
          role="gridcell"
          style={cellStyle(widths[c.key])}
          onDoubleClick={(e) => {
            if (!c.edit || !canEdit(c.edit)) return
            e.stopPropagation()
            select(t.uid)
            setEditing({ uid: t.uid, col: c.edit })
          }}
          className={cx(
            'relative flex h-full min-w-0 items-center px-2.5',
            c.align === 'right' && 'justify-end',
            c.align === 'center' && 'justify-center',
            c.edit && canEdit(c.edit) && 'cursor-text',
          )}
        >
          {cell(c.key)}
          {editing && c.edit === editing && (
            <CellEditor
              col={editing}
              task={row.task}
              onDone={(value) => {
                setEditing(null)
                if (value === null) return
                commitCell(editing, value, (patch) => update(t.uid, patch))
              }}
            />
          )}
        </div>
      ))}
    </div>
  )
})

function commitCell(col: Editable, value: string, update: (patch: TaskPatch) => void) {
  const n = Number(value.replace(',', '.').replace(/[^\d.-]/g, ''))
  switch (col) {
    case 'name':
      if (value.trim()) update({ name: value })
      break
    case 'duration':
      if (value.trim() && Number.isFinite(n)) update({ duration: n })
      break
    case 'percent':
      if (value.trim() && Number.isFinite(n)) update({ percent: n })
      break
    case 'start':
    case 'finish':
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) update({ [col]: value })
      break
  }
}

function CellEditor({ col, task, onDone }: { col: Editable; task: Row['task']; onDone: (value: string | null) => void }) {
  const initial =
    col === 'name' ? task.name : col === 'duration' ? String(task.duration).replace('.', ',') : col === 'percent' ? String(task.percent) : task[col].slice(0, 10)
  const [value, setValue] = useState(initial)
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)

  useEffect(() => {
    input.current?.focus()
    if (col !== 'start' && col !== 'finish') input.current?.select()
  }, [col])

  const finish = (v: string | null) => {
    if (done.current) return
    done.current = true
    onDone(v === initial ? null : v)
  }

  return (
    <input
      ref={input}
      type={col === 'start' || col === 'finish' ? 'date' : 'text'}
      inputMode={col === 'duration' || col === 'percent' ? 'decimal' : undefined}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(value)
        if (e.key === 'Escape') finish(null)
      }}
      style={col === 'name' ? { left: 26 + (task.level - 1) * 18 } : undefined}
      className={cx(
        'absolute inset-y-1 left-1 z-10 rounded-md border border-accent bg-surface px-2 text-[13px] text-fg shadow-sm ring-2 ring-accent/20 outline-none',
        col === 'start' || col === 'finish' ? 'w-[148px]' : 'right-1',
      )}
    />
  )
}
