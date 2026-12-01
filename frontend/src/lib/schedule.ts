import { combine, dayOf, finishDay, nextWorkDay, prevWorkDay, workDaysBetween } from './dates'
import type { Link, ProjectInfo, Resource, Task, WorkCalendar } from './types'

export interface TaskPatch {
  name?: string
  /** YYYY-MM-DD */
  start?: string
  /** YYYY-MM-DD */
  finish?: string
  duration?: number
  percent?: number
  milestone?: boolean
  notes?: string
  resources?: number[]
  predecessors?: Link[]
}

/**
 * Applies a user edit to a task, keeping start, finish and duration consistent
 * with the working calendar (start moves keep the duration, finish edits change it).
 */
export function applyEdit(t: Task, patch: TaskPatch, cal: WorkCalendar, info: ProjectInfo): Task {
  const n: Task = { ...t }
  const startTime = info.defaultStartTime
  const finishTime = info.defaultFinishTime
  const finishFor = (startDay: number, days: number) =>
    days > 0 ? combine(finishDay(cal, startDay, days), finishTime) : n.start

  if (patch.name !== undefined && patch.name.trim()) n.name = patch.name.trim()
  if (patch.notes !== undefined) n.notes = patch.notes
  if (patch.resources) n.resources = patch.resources
  if (patch.predecessors) n.predecessors = patch.predecessors
  if (patch.percent !== undefined && Number.isFinite(patch.percent)) {
    n.percent = Math.min(100, Math.max(0, Math.round(patch.percent)))
  }

  if (patch.milestone !== undefined && patch.milestone !== t.milestone) {
    n.milestone = patch.milestone
    if (patch.milestone) {
      n.duration = 0
      n.finish = n.start
    } else if (n.duration === 0) {
      n.duration = 1
      n.finish = finishFor(dayOf(n.start), 1)
    }
  }

  if (patch.start) {
    const day = nextWorkDay(cal, dayOf(patch.start))
    n.start = combine(day, startTime)
    n.finish = finishFor(day, n.duration)
  }

  if (patch.duration !== undefined && Number.isFinite(patch.duration)) {
    const days = Math.max(0, Math.round(patch.duration * 100) / 100)
    n.duration = days
    n.milestone = days === 0
    n.finish = finishFor(dayOf(n.start), days)
  }

  if (patch.finish) {
    const startDay = dayOf(n.start)
    const day = Math.max(startDay, prevWorkDay(cal, dayOf(patch.finish)))
    if (t.milestone && day === startDay) {
      n.finish = n.start
    } else {
      n.milestone = false
      n.duration = Math.max(1, workDaysBetween(cal, startDay, day))
      n.finish = combine(day, finishTime)
    }
  }
  return n
}

export function newTask(uid: number, reference: Task | undefined, cal: WorkCalendar, info: ProjectInfo): Task {
  const day = reference ? nextWorkDay(cal, dayOf(reference.start)) : nextWorkDay(cal, dayOf(new Date().toISOString()))
  return {
    uid,
    name: 'Nova tarefa',
    level: 1,
    start: combine(day, info.defaultStartTime),
    finish: combine(day, info.defaultFinishTime),
    duration: 1,
    percent: 0,
    milestone: false,
    critical: false,
    manual: false,
    wbs: '',
    notes: '',
    resources: [],
    predecessors: [],
  }
}

const LINK_LABEL: Record<Link['type'], string> = { FS: 'TI', SS: 'II', FF: 'TT', SF: 'IT' }
export const LINK_NAMES: Record<Link['type'], string> = {
  FS: 'Término-Início (TI)',
  SS: 'Início-Início (II)',
  FF: 'Término-Término (TT)',
  SF: 'Início-Término (IT)',
}

/** Formats predecessors like MS Project in Portuguese: "3;5II;7TI+2 dias". */
export function formatPredecessors(links: Link[], idByUid: Map<number, number>): string {
  return links
    .filter((l) => idByUid.has(l.uid))
    .map((l) => {
      const lag = l.lagDays ? `${l.lagDays > 0 ? '+' : ''}${String(l.lagDays).replace('.', ',')} ${Math.abs(l.lagDays) === 1 ? 'dia' : 'dias'}` : ''
      const type = l.type === 'FS' && !lag ? '' : LINK_LABEL[l.type]
      return `${idByUid.get(l.uid)}${type}${lag}`
    })
    .join(';')
}

export function resourceNames(t: Task, byUid: Map<number, Resource>): string {
  return t.resources
    .map((uid) => byUid.get(uid)?.name)
    .filter(Boolean)
    .join(', ')
}
