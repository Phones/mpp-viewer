import { dayOf } from './dates'
import type { Row } from './tree'
import type { Filters, Resource, Status, Task } from './types'

export const STATUS_LABEL: Record<Status, string> = {
  todo: 'Não iniciada',
  progress: 'Em andamento',
  done: 'Concluída',
  late: 'Atrasada',
}

export function taskStatus(t: Task, today: number): Status {
  if (t.percent >= 100) return 'done'
  if (dayOf(t.finish) < today) return 'late'
  if (t.percent > 0) return 'progress'
  return 'todo'
}

export function activeFilterCount(f: Filters): number {
  return (
    (f.text.trim() ? 1 : 0) +
    (f.statuses.length ? 1 : 0) +
    (f.resources.length ? 1 : 0) +
    (f.milestonesOnly ? 1 : 0) +
    (f.criticalOnly ? 1 : 0) +
    (f.from || f.to ? 1 : 0)
  )
}

export function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

export interface FilterResult {
  /** Per row index: 0 hidden, 1 matches, 2 shown only as context (ancestor of a match) */
  shown: Uint8Array
  /** Per row index: has at least one shown child */
  shownChildren: Uint8Array
  matches: number
}

export function applyFilters(rows: Row[], f: Filters, today: number, resources: Resource[]): FilterResult | null {
  if (!activeFilterCount(f)) return null
  const names = new Map(resources.map((r) => [r.uid, normalizeText(r.name)]))
  const query = normalizeText(f.text.trim())
  const from = f.from ? dayOf(f.from) : -Infinity
  const to = f.to ? dayOf(f.to) : Infinity

  const matchesText = (r: Row) => {
    if (!query) return true
    const t = r.task
    return (
      normalizeText(t.name).includes(query) ||
      r.outline.startsWith(query) ||
      (t.wbs !== '' && normalizeText(t.wbs).startsWith(query)) ||
      t.resources.some((uid) => names.get(uid)?.includes(query))
    )
  }
  const matchesRest = (t: Task) => {
    if (f.statuses.length && !f.statuses.includes(taskStatus(t, today))) return false
    if (f.resources.length) {
      const none = f.resources.includes(-1) && t.resources.length === 0
      if (!none && !t.resources.some((uid) => f.resources.includes(uid))) return false
    }
    if (f.milestonesOnly && !t.milestone) return false
    if (f.criticalOnly && !t.critical) return false
    if (dayOf(t.start) > to || dayOf(t.finish) < from) return false
    return true
  }

  const shown = new Uint8Array(rows.length)
  let matches = 0
  for (const r of rows) {
    if (!matchesRest(r.task) || !matchesText(r)) continue
    if (shown[r.index] !== 1) matches++
    shown[r.index] = 1
    for (let p = r.parent; p >= 0 && shown[p] === 0; p = rows[p].parent) shown[p] = 2
    // Searching for a phase shows its content too (still honoring the other filters).
    if (query && r.hasChildren) {
      for (let j = r.index + 1; j < r.end; j++) {
        if (shown[j] !== 1 && matchesRest(rows[j].task)) {
          shown[j] = 1
          matches++
        }
      }
    }
  }
  const shownChildren = new Uint8Array(rows.length)
  for (const r of rows) if (shown[r.index] && r.parent >= 0) shownChildren[r.parent] = 1
  return { shown, shownChildren, matches }
}

/** Rows to display, honoring filters and collapsed summaries. */
export function visibleRows(rows: Row[], filter: FilterResult | null, collapsed: Set<number>): Row[] {
  const out: Row[] = []
  let skipDeeperThan = Infinity
  for (const r of rows) {
    if (r.task.level > skipDeeperThan) continue
    skipDeeperThan = Infinity
    if (filter && !filter.shown[r.index]) continue
    out.push(r)
    if (r.hasChildren && collapsed.has(r.task.uid)) skipDeeperThan = r.task.level
  }
  return out
}
