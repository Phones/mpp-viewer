import { useEffect, useLayoutEffect, useRef, useState, type WheelEvent } from 'react'
import { useStore } from '../state/store'
import { useView, type ViewData } from '../state/useView'
import { Gantt } from './Gantt'
import { HEADER_H, ROW_H } from './columns'
import { TaskGrid } from './TaskGrid'
import { TaskPanel } from './TaskPanel'

const OVERSCAN = 8

export function Workspace() {
  const view = useStore((s) => s.view)
  const panelUid = useStore((s) => s.panelUid)
  const gridWidth = useStore((s) => s.gridWidth)
  const selectedUid = useStore((s) => s.selectedUid)
  const { visible } = useView()
  const gridRef = useRef<HTMLDivElement>(null)
  const ganttRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [height, setHeight] = useState(800)

  // In Gantt view the timeline owns the vertical scroll and the grid follows it.
  const master = () => (view === 'gantt' ? ganttRef.current : gridRef.current)

  useLayoutEffect(() => {
    const node = master()
    if (!node) return
    const ro = new ResizeObserver(() => setHeight(node.clientHeight))
    ro.observe(node)
    setScrollTop(node.scrollTop)
    if (gridRef.current) gridRef.current.scrollTop = node.scrollTop
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  const onScrollTop = (top: number) => {
    if (view === 'gantt' && gridRef.current && gridRef.current.scrollTop !== top) gridRef.current.scrollTop = top
    setScrollTop(top)
  }

  const onGridWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (view !== 'gantt' || !ganttRef.current) return
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
    if (dy) ganttRef.current.scrollTop += dy
  }

  // Keep the selected row on screen (keyboard navigation, newly added tasks…).
  useEffect(() => {
    const node = master()
    const i = visible.findIndex((r) => r.task.uid === selectedUid)
    if (!node || i < 0) return
    const top = i * ROW_H
    const room = node.clientHeight - HEADER_H - 12
    if (top < node.scrollTop) node.scrollTop = top
    else if (top + ROW_H > node.scrollTop + room) node.scrollTop = top + ROW_H - room
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUid])

  useKeyboard(visible)

  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN)
  const last = Math.min(visible.length, Math.ceil((scrollTop + height) / ROW_H) + OVERSCAN)

  return (
    <div className="flex min-h-0 flex-1">
      <div ref={containerRef} className="flex min-w-0 flex-1">
        <TaskGrid
          ref={gridRef}
          rows={visible}
          first={first}
          last={last}
          mode={view}
          width={gridWidth}
          onScroll={view === 'table' ? (e) => onScrollTop(e.currentTarget.scrollTop) : undefined}
          onWheel={onGridWheel}
        />
        {view === 'gantt' && (
          <>
            <Splitter containerRef={containerRef} />
            <Gantt ref={ganttRef} rows={visible} first={first} last={last} onScrollTop={onScrollTop} />
          </>
        )}
      </div>
      {panelUid !== null && <TaskPanel uid={panelUid} />}
    </div>
  )
}

function Splitter({ containerRef }: { containerRef: React.RefObject<HTMLDivElement | null> }) {
  const setGridWidth = useStore((s) => s.setGridWidth)
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title="Arraste para redimensionar"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        document.body.style.cursor = 'col-resize'
        const box = containerRef.current!.getBoundingClientRect()
        const move = (ev: PointerEvent) => setGridWidth(Math.round(Math.min(box.width - 160, Math.max(260, ev.clientX - box.left))))
        const up = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
          document.body.style.cursor = ''
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
      }}
      className="relative z-30 w-px shrink-0 cursor-col-resize touch-none bg-line after:absolute after:inset-y-0 after:-right-1 after:-left-1 after:content-[''] hover:bg-accent active:bg-accent"
    />
  )
}

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

function useKeyboard(visible: ViewData['visible']) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState()
      const mod = e.ctrlKey || e.metaKey
      if (isTyping(e.target)) return

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) s.redo()
        else s.undo()
        return
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        s.redo()
        return
      }
      if (e.key === 'Insert' || (mod && e.key === 'Enter')) {
        e.preventDefault()
        s.addTask(false)
        return
      }

      const uid = s.selectedUid
      const i = visible.findIndex((r) => r.task.uid === uid)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (e.altKey && e.shiftKey && uid !== null) s.moveTask(uid, e.key === 'ArrowUp' ? -1 : 1)
        else {
          const next = visible[Math.min(visible.length - 1, Math.max(0, i + (e.key === 'ArrowUp' ? -1 : 1)))]
          if (next) s.select(next.task.uid)
        }
        e.preventDefault()
        return
      }
      if (uid === null || i < 0) return
      const row = visible[i]
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        if (e.altKey && e.shiftKey) {
          if (e.key === 'ArrowRight') s.indentTask(uid)
          else s.outdentTask(uid)
        } else if (row.hasChildren && s.collapsed.has(uid) === (e.key === 'ArrowRight')) {
          s.toggleCollapse(uid)
        } else if (e.key === 'ArrowLeft' && row.parent >= 0) {
          s.select(s.tasks[row.parent].uid)
        }
      } else if (e.key === 'Enter') {
        e.preventDefault()
        s.openPanel(uid)
      } else if (e.key === 'F2') {
        e.preventDefault()
        s.setEditing({ uid, col: 'name' })
      } else if (e.key === 'Delete') {
        e.preventDefault()
        s.deleteTask(uid)
      } else if (e.key === 'Escape') {
        if (s.panelUid !== null) s.openPanel(null)
        else s.select(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible])
}
