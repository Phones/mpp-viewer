import { create } from 'zustand'
import { todayDay } from '../lib/dates'
import { applyEdit, newTask, type TaskPatch } from '../lib/schedule'
import type { SavedSession } from '../lib/storage'
import { readPref, writePref } from '../lib/storage'
import {
  buildRows,
  canIndent,
  canMoveDown,
  canMoveUp,
  canOutdent,
  indent,
  insertAfter,
  moveDown,
  moveUp,
  outdent,
  removeTask,
  rollup,
} from '../lib/tree'
import { EMPTY_FILTERS, type Filters, type ParsedProject, type Resource, type Task } from '../lib/types'

export const TODAY = todayDay()

export type Zoom = 'day' | 'week' | 'month' | 'quarter' | 'fit'
export const ZOOM_PX: Record<Exclude<Zoom, 'fit'>, number> = { day: 32, week: 11, month: 3.4, quarter: 1.2 }

export type Editable = 'name' | 'duration' | 'start' | 'finish' | 'percent'
export type ColKey = 'id' | 'wbs' | 'name' | 'duration' | 'start' | 'finish' | 'percent' | 'status' | 'resources' | 'predecessors'

export interface Doc {
  fileName: string
  originalXml: string
  original: ParsedProject
}

interface Snapshot {
  tasks: Task[]
  resources: Resource[]
}

interface Toast {
  id: number
  message: string
  tone: 'info' | 'error'
  undo?: boolean
}

interface State {
  doc: Doc | null
  tasks: Task[]
  resources: Resource[]
  nextUid: number
  past: Snapshot[]
  future: Snapshot[]
  dirty: boolean

  selectedUid: number | null
  panelUid: number | null
  /** Grid cell being edited inline */
  editing: { uid: number; col: Editable } | null
  collapsed: Set<number>
  filters: Filters

  view: 'gantt' | 'table'
  zoom: Zoom
  pxPerDay: number
  showLinks: boolean
  showCritical: boolean
  ganttCommand: { type: 'today' | 'fit'; seq: number } | null
  hiddenCols: ColKey[]
  gridWidth: number
  toast: Toast | null

  open: (fileName: string, xml: string, parsed: ParsedProject, saved?: SavedSession) => void
  close: () => void
  markExported: () => void

  update: (uid: number, patch: TaskPatch) => void
  addTask: (asChild: boolean) => void
  deleteTask: (uid: number) => void
  indentTask: (uid: number) => void
  outdentTask: (uid: number) => void
  moveTask: (uid: number, dir: -1 | 1) => void
  addResource: (name: string) => number
  undo: () => void
  redo: () => void

  select: (uid: number | null) => void
  openPanel: (uid: number | null) => void
  setEditing: (e: { uid: number; col: Editable } | null) => void
  toggleCollapse: (uid: number) => void
  showLevel: (level: number | null) => void
  setFilters: (f: Partial<Filters>) => void
  clearFilters: () => void

  setView: (v: 'gantt' | 'table') => void
  setZoom: (z: Zoom, px?: number) => void
  toggleLinks: () => void
  toggleCritical: () => void
  ganttDo: (type: 'today' | 'fit') => void
  toggleCol: (c: ColKey) => void
  setGridWidth: (w: number) => void
  showToast: (message: string, tone?: Toast['tone'], undo?: boolean) => void
  dismissToast: () => void
}

const HISTORY_LIMIT = 100
let toastSeq = 0

export const useStore = create<State>((set, get) => {
  /** Records the current state in the undo history and applies the new one. */
  const commit = (tasks: Task[], resources = get().resources, extra: Partial<State> = {}) => {
    const { tasks: prevTasks, resources: prevResources, past } = get()
    set({
      tasks,
      resources,
      past: [...past.slice(-HISTORY_LIMIT + 1), { tasks: prevTasks, resources: prevResources }],
      future: [],
      dirty: true,
      ...extra,
    })
  }
  const indexOf = (uid: number) => get().tasks.findIndex((t) => t.uid === uid)
  const ctx = () => {
    const doc = get().doc!
    return { cal: doc.original.calendar, info: doc.original.info }
  }

  return {
    doc: null,
    tasks: [],
    resources: [],
    nextUid: 1,
    past: [],
    future: [],
    dirty: false,
    selectedUid: null,
    panelUid: null,
    editing: null,
    collapsed: new Set(),
    filters: EMPTY_FILTERS,
    view: readPref('view', 'gantt'),
    zoom: readPref('zoom', 'week'),
    pxPerDay: readPref('pxPerDay', ZOOM_PX.week),
    showLinks: readPref('showLinks', true),
    showCritical: readPref('showCritical', false),
    ganttCommand: null,
    hiddenCols: readPref('hiddenCols', ['predecessors']),
    gridWidth: readPref('gridWidth', 640),
    toast: null,

    open: (fileName, xml, parsed, saved) => {
      const maxUid = Math.max(0, ...parsed.tasks.map((t) => t.uid), ...parsed.resources.map((r) => r.uid))
      set({
        doc: { fileName, originalXml: xml, original: parsed },
        tasks: saved?.tasks ?? parsed.tasks,
        resources: saved?.resources ?? parsed.resources,
        nextUid: Math.max(saved?.nextUid ?? 0, maxUid + 1),
        dirty: saved?.dirty ?? false,
        past: [],
        future: [],
        selectedUid: null,
        panelUid: null,
        editing: null,
        collapsed: new Set(),
        filters: EMPTY_FILTERS,
      })
    },
    close: () => set({ doc: null, tasks: [], resources: [], past: [], future: [], dirty: false, selectedUid: null, panelUid: null }),
    markExported: () => set({ dirty: false }),

    update: (uid, patch) => {
      const i = indexOf(uid)
      if (i < 0) return
      const { cal, info } = ctx()
      const tasks = get().tasks.slice()
      const edited = applyEdit(tasks[i], patch, cal, info)
      if (JSON.stringify(edited) === JSON.stringify(tasks[i])) return
      tasks[i] = edited
      commit(rollup(tasks, [i], cal))
    },

    addTask: (asChild) => {
      const { tasks, selectedUid, nextUid, collapsed } = get()
      const { cal, info } = ctx()
      const i = selectedUid === null ? -1 : indexOf(selectedUid)
      const ref = i >= 0 ? tasks[i] : tasks[tasks.length - 1]
      const { tasks: next, index } = insertAfter(tasks, i, newTask(nextUid, ref, cal, info), asChild && i >= 0)
      const expanded = new Set(collapsed)
      if (asChild && ref) expanded.delete(ref.uid)
      commit(rollup(next, [index], cal), undefined, {
        nextUid: nextUid + 1,
        selectedUid: nextUid,
        editing: { uid: nextUid, col: 'name' },
        collapsed: expanded,
      })
    },

    deleteTask: (uid) => {
      const i = indexOf(uid)
      if (i < 0) return
      const { cal } = ctx()
      const parent = buildRows(get().tasks)[i].parent
      const { tasks, removed } = removeTask(get().tasks, i)
      const next = tasks[i] ?? tasks[i - 1]
      commit(parent >= 0 ? rollup(tasks, [parent], cal) : tasks, undefined, {
        selectedUid: next?.uid ?? null,
        panelUid: null,
      })
      get().showToast(
        removed.length > 1 ? `"${removed[0].name}" e ${removed.length - 1} subtarefa(s) excluídas` : `"${removed[0].name}" excluída`,
        'info',
        true,
      )
    },

    indentTask: (uid) => {
      const i = indexOf(uid)
      const tasks = get().tasks
      if (!canIndent(tasks, i)) return
      const oldParent = buildRows(tasks)[i].parent
      const next = indent(tasks, i)
      const newParent = buildRows(next)[i].parent
      const collapsed = new Set(get().collapsed)
      collapsed.delete(next[newParent].uid)
      commit(rollup(next, [i, ...(oldParent >= 0 ? [oldParent] : [])], ctx().cal), undefined, { collapsed })
    },

    outdentTask: (uid) => {
      const i = indexOf(uid)
      const tasks = get().tasks
      if (!canOutdent(tasks, i)) return
      const oldParent = buildRows(tasks)[i].parent
      commit(rollup(outdent(tasks, i), [i, oldParent], ctx().cal))
    },

    moveTask: (uid, dir) => {
      const i = indexOf(uid)
      const tasks = get().tasks
      if (dir < 0 ? !canMoveUp(tasks, i) : !canMoveDown(tasks, i)) return
      commit(dir < 0 ? moveUp(tasks, i) : moveDown(tasks, i))
    },

    addResource: (name) => {
      const existing = get().resources.find((r) => r.name.toLowerCase() === name.trim().toLowerCase())
      if (existing) return existing.uid
      const uid = get().nextUid
      set({ resources: [...get().resources, { uid, name: name.trim() }], nextUid: uid + 1 })
      return uid
    },

    undo: () => {
      const { past, future, tasks, resources } = get()
      const prev = past[past.length - 1]
      if (!prev) return
      set({ ...prev, past: past.slice(0, -1), future: [...future, { tasks, resources }], dirty: true })
    },
    redo: () => {
      const { past, future, tasks, resources } = get()
      const next = future[future.length - 1]
      if (!next) return
      set({ ...next, future: future.slice(0, -1), past: [...past, { tasks, resources }], dirty: true })
    },

    select: (uid) => set({ selectedUid: uid, panelUid: get().panelUid === null ? null : uid }),
    openPanel: (uid) => set({ panelUid: uid, ...(uid !== null ? { selectedUid: uid } : {}) }),
    setEditing: (editing) => set({ editing }),
    toggleCollapse: (uid) => {
      const collapsed = new Set(get().collapsed)
      if (!collapsed.delete(uid)) collapsed.add(uid)
      set({ collapsed })
    },
    showLevel: (level) => {
      if (level === null) return set({ collapsed: new Set() })
      const rows = buildRows(get().tasks)
      set({ collapsed: new Set(rows.filter((r) => r.hasChildren && r.task.level >= level).map((r) => r.task.uid)) })
    },
    setFilters: (f) => set({ filters: { ...get().filters, ...f } }),
    clearFilters: () => set({ filters: EMPTY_FILTERS }),

    setView: (view) => {
      writePref('view', view)
      set({ view })
    },
    setZoom: (zoom, px) => {
      const pxPerDay = px ?? (zoom === 'fit' ? get().pxPerDay : ZOOM_PX[zoom])
      writePref('zoom', zoom)
      writePref('pxPerDay', pxPerDay)
      set({ zoom, pxPerDay })
    },
    toggleLinks: () => {
      writePref('showLinks', !get().showLinks)
      set({ showLinks: !get().showLinks })
    },
    toggleCritical: () => {
      writePref('showCritical', !get().showCritical)
      set({ showCritical: !get().showCritical })
    },
    ganttDo: (type) => set({ ganttCommand: { type, seq: (get().ganttCommand?.seq ?? 0) + 1 } }),
    toggleCol: (c) => {
      const hidden = get().hiddenCols
      const hiddenCols = hidden.includes(c) ? hidden.filter((x) => x !== c) : [...hidden, c]
      writePref('hiddenCols', hiddenCols)
      set({ hiddenCols })
    },
    setGridWidth: (gridWidth) => {
      writePref('gridWidth', gridWidth)
      set({ gridWidth })
    },
    showToast: (message, tone = 'info', undo = false) => set({ toast: { id: ++toastSeq, message, tone, undo } }),
    dismissToast: () => set({ toast: null }),
  }
})
