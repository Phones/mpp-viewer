import { dayOf, workDaysBetween } from './dates'
import type { Task, WorkCalendar } from './types'

// Tasks are kept as a flat, ordered list with an outline level — the same
// representation MS Project uses. Hierarchy is derived from order + level.

export interface Row {
  task: Task
  index: number
  /** Index of the parent task, -1 for top level */
  parent: number
  hasChildren: boolean
  /** Outline number, e.g. "1.2.3" */
  outline: string
  /** Index right after the last descendant (exclusive) */
  end: number
}

export function buildRows(tasks: Task[]): Row[] {
  const rows: Row[] = new Array(tasks.length)
  const stack: number[] = []
  const counters: number[] = []
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i]
    while (stack.length && tasks[stack[stack.length - 1]].level >= t.level) {
      rows[stack.pop()!].end = i
    }
    const parent = stack.length ? stack[stack.length - 1] : -1
    counters.length = t.level
    counters[t.level - 1] = (counters[t.level - 1] ?? 0) + 1
    rows[i] = {
      task: t,
      index: i,
      parent,
      hasChildren: false,
      outline: counters.join('.'),
      end: i + 1,
    }
    if (parent >= 0) rows[parent].hasChildren = true
    stack.push(i)
  }
  for (const i of stack) rows[i].end = tasks.length
  return rows
}

/** Makes sure levels start at 1 and never jump more than one level deeper. */
export function normalizeLevels(tasks: Task[]): Task[] {
  let prev = 0
  return tasks.map((t) => {
    const level = Math.min(Math.max(1, t.level), prev + 1)
    prev = level
    return level === t.level ? t : { ...t, level }
  })
}

export function subtreeEnd(tasks: Task[], i: number): number {
  let j = i + 1
  while (j < tasks.length && tasks[j].level > tasks[i].level) j++
  return j
}

function shiftLevels(tasks: Task[], from: number, to: number, delta: number): Task[] {
  return tasks.map((t, k) => (k >= from && k < to ? { ...t, level: t.level + delta } : t))
}

export function canIndent(tasks: Task[], i: number): boolean {
  return i > 0 && tasks[i - 1].level >= tasks[i].level
}

export function indent(tasks: Task[], i: number): Task[] {
  if (!canIndent(tasks, i)) return tasks
  return shiftLevels(tasks, i, subtreeEnd(tasks, i), 1)
}

export function canOutdent(tasks: Task[], i: number): boolean {
  return i >= 0 && tasks[i].level > 1
}

/** Like MS Project: following siblings become children of the outdented task. */
export function outdent(tasks: Task[], i: number): Task[] {
  if (!canOutdent(tasks, i)) return tasks
  return shiftLevels(tasks, i, subtreeEnd(tasks, i), -1)
}

function previousSibling(tasks: Task[], i: number): number {
  const level = tasks[i].level
  for (let j = i - 1; j >= 0; j--) {
    if (tasks[j].level === level) return j
    if (tasks[j].level < level) return -1
  }
  return -1
}

export function canMoveUp(tasks: Task[], i: number): boolean {
  return i >= 0 && previousSibling(tasks, i) >= 0
}

export function moveUp(tasks: Task[], i: number): Task[] {
  const prev = previousSibling(tasks, i)
  if (prev < 0) return tasks
  const end = subtreeEnd(tasks, i)
  return [...tasks.slice(0, prev), ...tasks.slice(i, end), ...tasks.slice(prev, i), ...tasks.slice(end)]
}

export function canMoveDown(tasks: Task[], i: number): boolean {
  if (i < 0) return false
  const end = subtreeEnd(tasks, i)
  return end < tasks.length && tasks[end].level === tasks[i].level
}

export function moveDown(tasks: Task[], i: number): Task[] {
  if (!canMoveDown(tasks, i)) return tasks
  const end = subtreeEnd(tasks, i)
  const nextEnd = subtreeEnd(tasks, end)
  return [...tasks.slice(0, i), ...tasks.slice(end, nextEnd), ...tasks.slice(i, end), ...tasks.slice(nextEnd)]
}

/** Removes the task and its subtree, plus every dependency pointing at them. */
export function removeTask(tasks: Task[], i: number): { tasks: Task[]; removed: Task[] } {
  const end = subtreeEnd(tasks, i)
  const removed = tasks.slice(i, end)
  const gone = new Set(removed.map((t) => t.uid))
  const kept = [...tasks.slice(0, i), ...tasks.slice(end)].map((t) =>
    t.predecessors.some((p) => gone.has(p.uid))
      ? { ...t, predecessors: t.predecessors.filter((p) => !gone.has(p.uid)) }
      : t,
  )
  return { tasks: kept, removed }
}

/** Inserts `task` after the subtree of task `i` (at the same level, or as its last child). */
export function insertAfter(tasks: Task[], i: number, task: Task, asChild: boolean): { tasks: Task[]; index: number } {
  if (i < 0) return { tasks: [...tasks, { ...task, level: 1 }], index: tasks.length }
  const pos = subtreeEnd(tasks, i)
  const level = tasks[i].level + (asChild ? 1 : 0)
  return { tasks: [...tasks.slice(0, pos), { ...task, level }, ...tasks.slice(pos)], index: pos }
}

/**
 * Recomputes summary tasks (dates, duration, % complete) for each given index
 * and all of its ancestors. Only touches the affected chains so untouched
 * summaries keep the exact values MS Project calculated.
 */
export function rollup(tasks: Task[], indices: number[], cal: WorkCalendar): Task[] {
  const rows = buildRows(tasks)
  const targets = new Set<number>()
  for (const start of indices) {
    for (let k = start; k >= 0 && k < rows.length; k = rows[k].parent) {
      if (rows[k].hasChildren) targets.add(k)
    }
  }
  if (!targets.size) return tasks
  const out = tasks.slice()
  // Children always come after their parent, so descending order is bottom-up.
  for (const k of [...targets].sort((a, b) => b - a)) {
    let start = ''
    let finish = ''
    let weighted = 0
    let weight = 0
    let pctSum = 0
    let count = 0
    for (let j = k + 1; j < rows[k].end; j = rows[j].end) {
      const c = out[j]
      if (!start || c.start < start) start = c.start
      if (!finish || c.finish > finish) finish = c.finish
      weighted += c.duration * c.percent
      weight += c.duration
      pctSum += c.percent
      count++
    }
    const t = out[k]
    const percent = Math.round(weight > 0 ? weighted / weight : count ? pctSum / count : 0)
    const datesChanged = start !== t.start || finish !== t.finish
    if (!datesChanged && percent === t.percent) continue
    out[k] = {
      ...t,
      start,
      finish,
      percent,
      milestone: false,
      duration: datesChanged ? workDaysBetween(cal, dayOf(start), dayOf(finish)) : t.duration,
    }
  }
  return out
}
