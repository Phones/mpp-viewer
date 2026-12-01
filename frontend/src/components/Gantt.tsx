import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type UIEvent,
} from 'react'
import { dayFromParts, dayOf, formatDate, formatDuration, isoDay, monthName, utcParts, weekday } from '../lib/dates'
import { STATUS_LABEL, taskStatus } from '../lib/filters'
import { applyEdit, resourceNames, type TaskPatch } from '../lib/schedule'
import type { Row } from '../lib/tree'
import type { Link, Resource, Task } from '../lib/types'
import { TODAY, useStore } from '../state/store'
import { useView } from '../state/useView'
import { HEADER_H, ROW_H } from './columns'
import { cx, STATUS_DOT } from './styles'

type Tier = 'day' | 'week' | 'month' | 'quarter' | 'year'

function tiersFor(px: number): { lower: Tier; upper: Tier } {
  if (px >= 20) return { lower: 'day', upper: 'month' }
  if (px >= 5) return { lower: 'week', upper: 'month' }
  if (px >= 1.8) return { lower: 'month', upper: 'year' }
  return { lower: 'quarter', upper: 'year' }
}

/** Tick boundaries of a tier covering [from, to]. Weeks are aligned to `origin` (a Monday). */
function ticks(tier: Tier, from: number, to: number, origin: number): { day: number; end: number }[] {
  const out: { day: number; end: number }[] = []
  if (tier === 'day' || tier === 'week') {
    const step = tier === 'day' ? 1 : 7
    for (let d = origin + Math.floor((from - origin) / step) * step; d <= to; d += step) out.push({ day: d, end: d + step })
    return out
  }
  const months = tier === 'month' ? 1 : tier === 'quarter' ? 3 : 12
  const { y, m } = utcParts(from)
  let mm = Math.floor(m / months) * months
  let yy = y
  for (let d = dayFromParts(yy, mm, 1); d <= to; ) {
    mm += months
    const next = dayFromParts(yy, mm, 1)
    out.push({ day: d, end: next })
    d = next
    if (mm >= 12) {
      yy += Math.floor(mm / 12)
      mm %= 12
    }
  }
  return out
}

function tickLabel(tier: Tier, day: number, upper: boolean): string {
  const { y, m, d } = utcParts(day)
  switch (tier) {
    case 'day':
      return String(d)
    case 'week':
      return `${String(d).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}`
    case 'month':
      return upper ? `${monthName(day, true)} ${y}` : monthName(day)
    case 'quarter':
      return `${Math.floor(m / 3) + 1}º tri`
    case 'year':
      return String(y)
  }
}

interface Drag {
  uid: number
  delta: number
  patch: TaskPatch
  preview: Task
}

interface Props {
  rows: Row[]
  first: number
  last: number
  onScrollTop: (top: number) => void
}

const SCROLL_CHUNK = 200

export const Gantt = forwardRef<HTMLDivElement, Props>(function Gantt({ rows, first, last, onScrollTop }, ref) {
  const el = useRef<HTMLDivElement>(null)
  useImperativeHandle(ref, () => el.current!, [])

  const doc = useStore((s) => s.doc)!
  const tasks = useStore((s) => s.tasks)
  const px = useStore((s) => s.pxPerDay)
  const showLinks = useStore((s) => s.showLinks)
  const showCritical = useStore((s) => s.showCritical)
  const selectedUid = useStore((s) => s.selectedUid)
  const command = useStore((s) => s.ganttCommand)
  const { select, openPanel, update, setZoom } = useStore.getState()
  const { filter, resByUid } = useView()
  const { calendar: cal, info } = doc.original

  const [viewport, setViewport] = useState({ left: 0, width: 0 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragStart = useRef<{ uid: number; mode: 'move' | 'resize'; x: number; task: Task } | null>(null)
  const tooltip = useRef<TooltipHandle>(null)

  const range = useMemo(() => {
    let min = Infinity
    let max = -Infinity
    for (const t of tasks) {
      min = Math.min(min, dayOf(t.start))
      max = Math.max(max, dayOf(t.finish))
    }
    if (!Number.isFinite(min)) min = max = TODAY
    const start = min - 7
    const origin = start - ((weekday(start) + 6) % 7) // Monday on or before
    return { min, max, origin, end: max + 35 }
  }, [tasks])

  const { origin } = range
  const totalDays = Math.max(range.end - origin, Math.ceil(viewport.width / px) + 2)
  const width = Math.ceil(totalDays * px)
  const x = (day: number) => (day - origin) * px

  // Keep the date under the center of the screen when zooming or when the timeline grows to the left.
  const prev = useRef({ px, origin })
  const pendingDay = useRef<number | null>(null)
  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const p = prev.current
    if (pendingDay.current !== null) {
      node.scrollLeft = (pendingDay.current - origin) * px - 40
      pendingDay.current = null
    } else if (p.px !== px || p.origin !== origin) {
      const center = (node.scrollLeft + node.clientWidth / 2) / p.px + p.origin
      node.scrollLeft = (center - origin) * px - node.clientWidth / 2
    }
    prev.current = { px, origin }
    setViewport({ left: Math.floor(node.scrollLeft / SCROLL_CHUNK) * SCROLL_CHUNK, width: node.clientWidth })
  }, [px, origin])

  // Initial position: today if it falls inside the project, otherwise its start.
  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const target = TODAY >= range.min && TODAY <= range.max ? TODAY - (node.clientWidth * 0.3) / px : range.min - 2
    node.scrollLeft = (target - origin) * px
    setViewport({ left: Math.floor(node.scrollLeft / SCROLL_CHUNK) * SCROLL_CHUNK, width: node.clientWidth })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc])

  useEffect(() => {
    const node = el.current!
    const ro = new ResizeObserver(() => setViewport((v) => (v.width === node.clientWidth ? v : { ...v, width: node.clientWidth })))
    ro.observe(node)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const node = el.current
    if (!command || !node) return
    if (command.type === 'today') {
      node.scrollTo({ left: x(TODAY) - node.clientWidth * 0.3, behavior: 'smooth' })
    } else {
      const fit = Math.min(60, Math.max(0.4, (node.clientWidth - 160) / (range.max - range.min + 1)))
      if (Math.abs(fit - px) < 0.001) node.scrollTo({ left: x(range.min) - 40, behavior: 'smooth' })
      else {
        pendingDay.current = range.min
        setZoom('fit', fit)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.seq])

  // Bring the selected task's bar into view when it is off screen.
  useEffect(() => {
    const node = el.current
    const task = tasks.find((t) => t.uid === selectedUid)
    if (!node || !task || dragStart.current) return
    const left = x(dayOf(task.start))
    const right = x(dayOf(task.finish) + 1)
    if (right < node.scrollLeft + 24 || left > node.scrollLeft + node.clientWidth - 24) {
      node.scrollTo({ left: left - node.clientWidth * 0.2, behavior: 'smooth' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUid])

  const handleScroll = (e: UIEvent<HTMLDivElement>) => {
    const node = e.currentTarget
    onScrollTop(node.scrollTop)
    const left = Math.floor(node.scrollLeft / SCROLL_CHUNK) * SCROLL_CHUNK
    if (left !== viewport.left) setViewport((v) => ({ ...v, left }))
  }

  // ----- geometry -----
  const barOf = (t: Task) => {
    const s = dayOf(t.start)
    let f = dayOf(t.finish)
    // A finish at the very beginning of a day means the work ended the day before.
    if (f > s && t.finish.slice(11) <= info.defaultStartTime) f--
    if (t.milestone) {
      const c = x(s) + px / 2
      return { left: c - 7, right: c + 7 }
    }
    return { left: x(s), right: Math.max(x(f + 1), x(s) + 3) }
  }

  const geometry = useMemo(() => {
    const m = new Map<number, { i: number; left: number; right: number }>()
    rows.forEach((r, i) => m.set(r.task.uid, { i, ...barOf(r.task) }))
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, px, origin])

  const { lower, upper } = tiersFor(px)
  const visFrom = origin + Math.floor((viewport.left - 400) / px)
  const visTo = origin + Math.ceil((viewport.left + viewport.width + SCROLL_CHUNK + 400) / px)
  const lowerTicks = ticks(lower, visFrom, visTo, origin)
  const upperTicks = ticks(upper, visFrom, visTo, origin)
  const lineTicks = lower === 'day' ? ticks('week', visFrom, visTo, origin) : lowerTicks
  const holidays = px >= 5 ? [...cal.exceptions].filter(([d, working]) => !working && d >= visFrom && d <= visTo && cal.workWeek[weekday(d)]) : []

  // ----- drag to move / resize -----
  const startDrag = (e: ReactPointerEvent<HTMLElement>, task: Task, mode: 'move' | 'resize') => {
    if (e.button !== 0) return
    e.stopPropagation()
    select(task.uid)
    e.currentTarget.setPointerCapture(e.pointerId)
    dragStart.current = { uid: task.uid, mode, x: e.clientX, task }
  }
  const moveDrag = (e: ReactPointerEvent) => {
    const d = dragStart.current
    if (!d) return
    const delta = Math.round((e.clientX - d.x) / px)
    if (delta === (drag?.delta ?? 0)) return
    const patch: TaskPatch =
      d.mode === 'move' ? { start: isoDay(dayOf(d.task.start) + delta) } : { finish: isoDay(dayOf(d.task.finish) + delta) }
    tooltip.current?.hide()
    setDrag({ uid: d.uid, delta, patch, preview: applyEdit(d.task, patch, cal, info) })
  }
  const endDrag = () => {
    dragStart.current = null
    if (drag && drag.delta !== 0) update(drag.uid, drag.patch)
    setDrag(null)
  }

  const bodyHeight = rows.length * ROW_H
  const weekendBg =
    px >= 5 ? `repeating-linear-gradient(90deg, transparent 0 ${5 * px}px, var(--weekend) ${5 * px}px ${7 * px}px)` : undefined

  return (
    <div ref={el} onScroll={handleScroll} className="thin-scroll relative min-w-0 flex-1 overflow-scroll bg-surface">
      <div className="relative flex min-h-full flex-col" style={{ width }}>
        {/* timeline header */}
        <div className="sticky top-0 z-20 shrink-0 border-b border-line bg-muted select-none" style={{ height: HEADER_H }}>
          {upperTicks.map((t) => (
            <div key={`u${t.day}`} className="absolute top-0 h-5 border-l border-line" style={{ left: x(t.day), width: (t.end - t.day) * px }}>
              <span className="sticky left-0 inline-block truncate px-2 pt-0.5 text-[11.5px] font-medium text-fg-muted">{tickLabel(upper, t.day, true)}</span>
            </div>
          ))}
          {lowerTicks.map((t) => {
            const w = (t.end - t.day) * px
            const today = lower === 'day' && t.day === TODAY
            const weekend = lower === 'day' && !cal.workWeek[weekday(t.day)]
            return (
              <div
                key={`l${t.day}`}
                className={cx('absolute top-5 flex h-6 items-center border-l border-line/70 text-[11px] tabular-nums', lower === 'day' ? 'justify-center' : 'pl-1.5')}
                style={{ left: x(t.day), width: w }}
              >
                {w >= 18 && (
                  <span className={cx(today ? 'rounded bg-(--today) px-1 font-semibold text-white' : weekend ? 'text-fg-subtle' : 'text-fg-muted')}>{tickLabel(lower, t.day, false)}</span>
                )}
              </div>
            )
          })}
          {lower !== 'day' && <div className="absolute bottom-0 size-1.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-(--today)" style={{ left: x(TODAY) + px / 2 }} />}
        </div>

        {/* body */}
        <div className="relative flex-1" style={{ minHeight: bodyHeight, backgroundImage: weekendBg }} onPointerMove={moveDrag}>
          <div
            className="pointer-events-none absolute inset-x-0 top-0"
            style={{
              height: bodyHeight,
              backgroundImage: `repeating-linear-gradient(180deg, transparent 0 ${ROW_H - 1}px, color-mix(in oklab, var(--line) 70%, transparent) ${ROW_H - 1}px ${ROW_H}px)`,
            }}
          />
          {holidays.map(([d]) => (
            <div key={`h${d}`} className="pointer-events-none absolute inset-y-0" style={{ left: x(d), width: px, background: 'var(--weekend)' }} />
          ))}
          {lineTicks.map((t) => (
            <div key={`g${t.day}`} className="pointer-events-none absolute inset-y-0 w-px bg-line/60" style={{ left: x(t.day) }} />
          ))}
          {selectedUid !== null && geometry.has(selectedUid) && (
            <div className="pointer-events-none absolute inset-x-0 bg-(--row-selected)" style={{ top: geometry.get(selectedUid)!.i * ROW_H, height: ROW_H - 1 }} />
          )}
          <div className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-(--today) opacity-70" style={{ left: x(TODAY) + px / 2 }} />

          {showLinks && (
            <Links rows={rows} first={first} last={last} geometry={geometry} selectedUid={selectedUid} width={width} height={bodyHeight} />
          )}

          {rows.slice(first, last).map((r, k) => {
            const i = first + k
            const dragging = drag?.uid === r.task.uid
            const t = dragging ? drag!.preview : r.task
            const { left, right } = barOf(t)
            const top = i * ROW_H
            const selected = t.uid === selectedUid
            const critical = showCritical && t.critical
            const dim = filter?.shown[r.index] === 2
            const hover = {
              onMouseMove: (e: React.MouseEvent) => !dragStart.current && tooltip.current?.show(r.task, e.clientX, e.clientY),
              onMouseLeave: () => tooltip.current?.hide(),
              onDoubleClick: () => openPanel(t.uid),
            }
            const label = dragging ? (
              <span className="font-medium text-accent">
                {formatDate(t.start).slice(0, 5)} – {formatDate(t.finish).slice(0, 5)} · {formatDuration(t.duration)}
              </span>
            ) : (
              <>
                {t.name}
                {t.milestone && !r.hasChildren && <span className="ml-1.5 text-fg-subtle">{formatDate(t.start).slice(0, 5)}</span>}
              </>
            )

            let bar
            if (r.hasChildren) {
              bar = (
                <div
                  {...hover}
                  onClick={() => select(t.uid)}
                  className={cx('absolute cursor-pointer', selected && 'outline-2 outline-offset-2 outline-accent')}
                  style={{ left, width: right - left, top: top + 11, height: 11, clipPath: 'polygon(0 0, 100% 0, 100% 100%, calc(100% - 6px) 50%, 6px 50%, 0 100%)' }}
                >
                  <div className="absolute inset-0 bg-(--bar-summary) opacity-35" />
                  <div className="absolute inset-y-0 left-0 bg-(--bar-summary)" style={{ width: `${t.percent}%` }} />
                </div>
              )
            } else if (t.milestone) {
              bar = (
                <div
                  {...hover}
                  onPointerDown={(e) => startDrag(e, r.task, 'move')}
                  onPointerUp={endDrag}
                  className={cx(
                    'absolute size-3.5 rotate-45 cursor-grab rounded-[2px] active:cursor-grabbing',
                    critical ? 'bg-(--bar-critical-progress)' : 'bg-(--milestone)',
                    selected && 'outline-2 outline-offset-2 outline-accent',
                  )}
                  style={{ left, top: top + ROW_H / 2 - 7 }}
                />
              )
            } else {
              bar = (
                <div
                  {...hover}
                  onPointerDown={(e) => startDrag(e, r.task, 'move')}
                  onPointerUp={endDrag}
                  className={cx(
                    'group/bar absolute cursor-grab overflow-hidden rounded-[5px] active:cursor-grabbing',
                    critical ? 'bg-(--bar-critical-track)' : 'bg-(--bar-track)',
                    selected && 'outline-2 outline-offset-2 outline-accent',
                    dragging && 'opacity-85 shadow-md',
                  )}
                  style={{ left, width: right - left, top: top + 9, height: ROW_H - 18 }}
                >
                  <div className={cx('h-full', critical ? 'bg-(--bar-critical-progress)' : 'bg-(--bar-progress)')} style={{ width: `${t.percent}%` }} />
                  <div
                    onPointerDown={(e) => startDrag(e, r.task, 'resize')}
                    className="absolute inset-y-0 right-0 w-2 cursor-ew-resize opacity-0 group-hover/bar:opacity-100"
                    style={{ background: 'linear-gradient(90deg, transparent, rgba(0,0,0,.18))' }}
                  />
                </div>
              )
            }
            return (
              <div key={r.task.uid} className={cx(dim && 'opacity-45')}>
                {bar}
                <span
                  className="pointer-events-none absolute truncate text-[12px] whitespace-nowrap text-fg-muted"
                  style={{ left: right + 8, top, lineHeight: `${ROW_H}px`, maxWidth: 360 }}
                >
                  {label}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      <GanttTooltip ref={tooltip} resByUid={resByUid} />
    </div>
  )
})

// ----- dependency arrows -----

function Links({
  rows,
  first,
  last,
  geometry,
  selectedUid,
  width,
  height,
}: {
  rows: Row[]
  first: number
  last: number
  geometry: Map<number, { i: number; left: number; right: number }>
  selectedUid: number | null
  width: number
  height: number
}) {
  const paths: { d: string; active: boolean; key: string }[] = []
  for (const r of rows) {
    const b = geometry.get(r.task.uid)!
    for (const l of r.task.predecessors) {
      const a = geometry.get(l.uid)
      if (!a || Math.min(a.i, b.i) > last || Math.max(a.i, b.i) < first) continue
      paths.push({ d: linkPath(l.type, a, b), active: l.uid === selectedUid || r.task.uid === selectedUid, key: `${l.uid}-${r.task.uid}` })
    }
  }
  return (
    <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={width} height={height}>
      <defs>
        {(['link', 'link-active'] as const).map((id) => (
          <marker key={id} id={`arrow-${id}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0.5 L7.5 4 L0 7.5 z" fill={`var(--${id})`} />
          </marker>
        ))}
      </defs>
      {paths
        .sort((p, q) => Number(p.active) - Number(q.active))
        .map((p) => (
          <path
            key={p.key}
            d={p.d}
            fill="none"
            stroke={p.active ? 'var(--link-active)' : 'var(--link)'}
            strokeWidth={p.active ? 1.6 : 1.1}
            markerEnd={`url(#arrow-${p.active ? 'link-active' : 'link'})`}
          />
        ))}
    </svg>
  )
}

function linkPath(type: Link['type'], a: { i: number; left: number; right: number }, b: { i: number; left: number; right: number }): string {
  const y1 = a.i * ROW_H + ROW_H / 2
  const y2 = b.i * ROW_H + ROW_H / 2
  const between = b.i > a.i ? b.i * ROW_H : (b.i + 1) * ROW_H
  const gap = 8
  switch (type) {
    case 'SS': {
      const xm = Math.min(a.left, b.left) - gap
      return `M${a.left} ${y1} H${xm} V${y2} H${b.left - 1}`
    }
    case 'FF': {
      const xm = Math.max(a.right, b.right) + gap
      return `M${a.right} ${y1} H${xm} V${y2} H${b.right + 1}`
    }
    case 'SF':
      return `M${a.left} ${y1} H${a.left - gap} V${between} H${b.right + gap} V${y2} H${b.right + 1}`
    default: {
      if (b.left - a.right >= gap * 2) return `M${a.right} ${y1} H${a.right + gap} V${y2} H${b.left - 1}`
      return `M${a.right} ${y1} H${a.right + gap} V${between} H${b.left - gap} V${y2} H${b.left - 1}`
    }
  }
}

// ----- hover card -----

interface TooltipHandle {
  show: (task: Task, x: number, y: number) => void
  hide: () => void
}

const GanttTooltip = forwardRef<TooltipHandle, { resByUid: Map<number, Resource> }>(function GanttTooltip({ resByUid }, ref) {
  const [state, setState] = useState<{ task: Task; x: number; y: number } | null>(null)
  useImperativeHandle(ref, () => ({ show: (task, x, y) => setState({ task, x, y }), hide: () => setState(null) }), [])
  if (!state) return null
  const { task: t } = state
  const status = taskStatus(t, TODAY)
  const resources = resourceNames(t, resByUid)
  const left = Math.min(state.x + 14, window.innerWidth - 292)
  const top = state.y + 16 + 150 > window.innerHeight ? state.y - 160 : state.y + 16
  return (
    <div className="pointer-events-none fixed z-50 w-[280px] rounded-xl border border-line bg-surface p-3 text-[12.5px] shadow-xl shadow-black/10" style={{ left, top }}>
      <p className="leading-snug font-semibold">{t.name}</p>
      <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-fg-muted">
        <span>Início</span>
        <span className="text-fg tabular-nums">{formatDate(t.start)}</span>
        <span>Término</span>
        <span className="text-fg tabular-nums">{formatDate(t.finish)}</span>
        <span>Duração</span>
        <span className="text-fg">{formatDuration(t.duration)}</span>
        <span>Progresso</span>
        <span className="flex items-center gap-1.5 text-fg">
          {t.percent}%<span className={cx('ml-1 size-1.5 rounded-full', STATUS_DOT[status])} />
          <span className="text-fg-muted">{STATUS_LABEL[status]}</span>
        </span>
        {resources && (
          <>
            <span>Equipe</span>
            <span className="text-fg">{resources}</span>
          </>
        )}
      </div>
    </div>
  )
})
