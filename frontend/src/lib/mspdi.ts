import { buildRows, normalizeLevels } from './tree'
import { dayOf, DEFAULT_CALENDAR } from './dates'
import type { Link, LinkType, ParsedProject, ProjectInfo, Resource, Task, WorkCalendar } from './types'

// Reads and writes MSPDI — the XML format of MS Project ("Salvar como > XML").
// Exporting edits the original document in place, so everything this app does
// not understand (baselines, custom fields, calendars…) survives the round trip.

const NS = 'http://schemas.microsoft.com/project'

/** DurationFormat values that represent elapsed (calendar) time. */
const ELAPSED_FORMATS = new Set([4, 6, 8, 10, 12, 20, 36, 38, 40, 42, 44, 52])
const LINK_FROM_XML: Record<number, LinkType> = { 0: 'FF', 1: 'FS', 2: 'SF', 3: 'SS' }
const LINK_TO_XML: Record<LinkType, number> = { FF: 0, FS: 1, SF: 2, SS: 3 }

// ---------- DOM helpers (namespace agnostic) ----------

function kids(el: Element | undefined, name: string): Element[] {
  if (!el) return []
  return Array.from(el.children).filter((c) => c.localName === name)
}

function kid(el: Element | undefined, name: string): Element | undefined {
  if (!el) return undefined
  for (const c of Array.from(el.children)) if (c.localName === name) return c
  return undefined
}

function txt(el: Element | undefined, name: string): string | undefined {
  const v = kid(el, name)?.textContent?.trim()
  return v === undefined || v === '' ? undefined : v
}

function num(el: Element | undefined, name: string, fallback: number): number {
  const v = txt(el, name)
  const n = v === undefined ? NaN : Number(v)
  return Number.isFinite(n) ? n : fallback
}

function flag(el: Element | undefined, name: string): boolean {
  const v = txt(el, name)
  return v === '1' || v === 'true'
}

function normDate(v: string | undefined): string | undefined {
  if (!v || !/^\d{4}-\d{2}-\d{2}/.test(v)) return undefined
  const time = /T\d{2}:\d{2}(:\d{2})?/.test(v) ? v.slice(11, 19).padEnd(8, ':00') : '00:00:00'
  return `${v.slice(0, 10)}T${time}`
}

// ---------- durations ----------

/** Parses an ISO-8601 duration as used by MSPDI (e.g. PT40H0M0S) into minutes. */
export function parseDurationMinutes(value: string | undefined): number {
  if (!value) return 0
  const m = /^(-)?P(?:([\d.]+)Y)?(?:([\d.]+)M)?(?:([\d.]+)W)?(?:([\d.]+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?)?$/.exec(
    value.trim(),
  )
  if (!m) return 0
  const n = (i: number) => (m[i] ? Number(m[i]) : 0)
  const minutes =
    n(2) * 525_600 + n(3) * 43_200 + n(4) * 10_080 + n(5) * 1_440 + n(6) * 60 + n(7) + n(8) / 60
  return m[1] ? -minutes : minutes
}

export function formatDurationXml(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  return `PT${Math.floor(total / 60)}H${total % 60}M0S`
}

const round2 = (n: number) => Math.round(n * 100) / 100

// ---------- parsing ----------

export class NotMspdiError extends Error {}

export function parseMspdi(xml: string): ParsedProject {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new NotMspdiError('O arquivo XML está corrompido ou incompleto.')
  const root = doc.documentElement
  if (root.localName !== 'Project' || !kid(root, 'Tasks')) {
    throw new NotMspdiError('Este XML não é um arquivo do MS Project.')
  }

  const minutesPerDay = num(root, 'MinutesPerDay', 480) || 480
  const info: ProjectInfo = {
    title: txt(root, 'Title') ?? txt(root, 'Name')?.replace(/\.(xml|mpp)$/i, '') ?? '',
    minutesPerDay,
    defaultStartTime: (txt(root, 'DefaultStartTime') ?? '08:00:00').padEnd(8, ':00'),
    defaultFinishTime: (txt(root, 'DefaultFinishTime') ?? '17:00:00').padEnd(8, ':00'),
  }
  const projectStart = normDate(txt(root, 'StartDate')) ?? `${new Date().toISOString().slice(0, 10)}T${info.defaultStartTime}`

  const toDays = (minutes: number, format: number) => round2(minutes / (ELAPSED_FORMATS.has(format) ? 1_440 : minutesPerDay))

  const tasks: Task[] = []
  for (const el of kids(kid(root, 'Tasks'), 'Task')) {
    const uid = num(el, 'UID', NaN)
    const level = num(el, 'OutlineLevel', 1)
    if (!Number.isFinite(uid) || flag(el, 'IsNull') || level < 1) continue
    const start = normDate(txt(el, 'Start')) ?? projectStart
    const predecessors: Link[] = kids(el, 'PredecessorLink')
      .filter((l) => !flag(l, 'CrossProject') && Number.isFinite(num(l, 'PredecessorUID', NaN)))
      .map((l) => ({
        uid: num(l, 'PredecessorUID', 0),
        type: LINK_FROM_XML[num(l, 'Type', 1)] ?? 'FS',
        lagDays: toDays(num(l, 'LinkLag', 0) / 10, num(l, 'LagFormat', 7)),
      }))
    tasks.push({
      uid,
      name: txt(el, 'Name') ?? '',
      level,
      start,
      finish: normDate(txt(el, 'Finish')) ?? start,
      duration: toDays(parseDurationMinutes(txt(el, 'Duration')), num(el, 'DurationFormat', 7)),
      percent: num(el, 'PercentComplete', 0),
      milestone: flag(el, 'Milestone'),
      critical: flag(el, 'Critical'),
      manual: flag(el, 'Manual'),
      wbs: txt(el, 'WBS') ?? '',
      notes: kid(el, 'Notes')?.textContent ?? '',
      resources: [],
      predecessors,
    })
  }

  const resources: Resource[] = []
  for (const el of kids(kid(root, 'Resources'), 'Resource')) {
    const uid = num(el, 'UID', NaN)
    const name = txt(el, 'Name')
    if (!Number.isFinite(uid) || !name || flag(el, 'IsNull')) continue
    resources.push({ uid, name })
  }

  const resourceUids = new Set(resources.map((r) => r.uid))
  const byUid = new Map(tasks.map((t) => [t.uid, t]))
  for (const el of kids(kid(root, 'Assignments'), 'Assignment')) {
    const task = byUid.get(num(el, 'TaskUID', NaN))
    const resUid = num(el, 'ResourceUID', -1)
    if (task && resourceUids.has(resUid) && !task.resources.includes(resUid)) task.resources.push(resUid)
  }

  return { info, calendar: parseCalendar(root), tasks: normalizeLevels(tasks), resources }
}

function addRange(cal: WorkCalendar, from: string | undefined, to: string | undefined, working: boolean) {
  const f = normDate(from)
  const t = normDate(to) ?? f
  if (!f || !t) return
  const a = dayOf(f)
  const b = dayOf(t)
  for (let d = a; d <= b && d - a < 3660; d++) cal.exceptions.set(d, working)
}

function parseCalendar(root: Element): WorkCalendar {
  const calendars = kids(kid(root, 'Calendars'), 'Calendar')
  const wanted = num(root, 'CalendarUID', 1)
  const el = calendars.find((c) => num(c, 'UID', NaN) === wanted) ?? calendars.find((c) => flag(c, 'IsBaseCalendar'))
  if (!el) return { workWeek: [...DEFAULT_CALENDAR.workWeek], exceptions: new Map() }

  const cal: WorkCalendar = { workWeek: [...DEFAULT_CALENDAR.workWeek], exceptions: new Map() }
  for (const wd of kids(kid(el, 'WeekDays'), 'WeekDay')) {
    const type = num(wd, 'DayType', -1)
    const working = flag(wd, 'DayWorking')
    if (type >= 1 && type <= 7 && txt(wd, 'DayWorking') !== undefined) cal.workWeek[type - 1] = working
    if (type === 0) {
      const period = kid(wd, 'TimePeriod')
      addRange(cal, txt(period, 'FromDate'), txt(period, 'ToDate'), working)
    }
  }
  // Newer files (Project 2007+) list exceptions separately. Only plain date
  // ranges are supported; recurring patterns are ignored.
  for (const ex of kids(kid(el, 'Exceptions'), 'Exception')) {
    const type = num(ex, 'Type', 1)
    const period = num(ex, 'Period', 1)
    if (type !== 1 || period > 1) continue
    const tp = kid(ex, 'TimePeriod')
    addRange(cal, txt(tp, 'FromDate'), txt(tp, 'ToDate'), flag(ex, 'DayWorking'))
  }
  if (!cal.workWeek.some(Boolean)) cal.workWeek = [...DEFAULT_CALENDAR.workWeek]
  return cal
}

// ---------- exporting ----------

// Element order of <Task> in the MSPDI schema; new elements must respect it.
const TASK_ORDER = order(
  'UID ID Name Type IsNull CreateDate Contact WBS WBSLevel OutlineNumber OutlineLevel Priority Start Finish Duration ' +
    'ManualStart ManualFinish ManualDuration DurationFormat FreeformDurationFormat Work Stop Resume ResumeValid EffortDriven ' +
    'Recurring OverAllocated Estimated Milestone Summary DisplayAsSummary Critical IsSubproject IsSubprojectReadOnly ' +
    'SubprojectName ExternalTask ExternalTaskProject EarlyStart EarlyFinish LateStart LateFinish StartVariance ' +
    'FinishVariance WorkVariance FreeSlack TotalSlack StartSlack FinishSlack FixedCost FixedCostAccrual PercentComplete ' +
    'PercentWorkComplete Cost OvertimeCost OvertimeWork ActualStart ActualFinish ActualDuration ActualCost ' +
    'ActualOvertimeCost ActualWork ActualOvertimeWork RegularWork RemainingDuration RemainingCost RemainingWork ' +
    'RemainingOvertimeCost RemainingOvertimeWork ACWP CV ConstraintType CalendarUID ConstraintDate Deadline ' +
    'LevelAssignments LevelingCanSplit LevelingDelay LevelingDelayFormat PreLeveledStart PreLeveledFinish Hyperlink ' +
    'HyperlinkAddress HyperlinkSubAddress IgnoreResourceCalendar Notes HideBar Rollup BCWS BCWP PhysicalPercentComplete ' +
    'EarnedValueMethod PredecessorLink ActualWorkProtected ActualOvertimeWorkProtected ExtendedAttribute Baseline ' +
    'OutlineCode IsPublished StatusManager CommitmentStart CommitmentFinish CommitmentType Active Manual TimephasedData',
)
const LINK_ORDER = order('PredecessorUID Type CrossProject CrossProjectName LinkLag LagFormat')
const RESOURCE_ORDER = order('UID ID Name Type IsNull Initials')
const ASSIGNMENT_ORDER = order(
  'UID TaskUID ResourceUID PercentWorkComplete ActualCost ActualFinish ActualOvertimeCost ActualOvertimeWork ' +
    'ActualStart ActualWork ACWP Confirmed Cost CostRateTable RemainingCost CostVariance CV Delay Finish FinishVariance ' +
    'Hyperlink HyperlinkAddress HyperlinkSubAddress WorkVariance HasFixedRateUnits FixedMaterial LevelingDelay ' +
    'LevelingDelayFormat LinkedFields Milestone Notes Overallocated OvertimeCost OvertimeWork PeakUnits RegularWork ' +
    'RemainingOvertimeCost RemainingOvertimeWork RemainingWork ResponsePending Start Stop Resume StartVariance Summary SV ' +
    'Units UpdateNeeded VAC Work WorkContour',
)
const ROOT_ORDER = order('Calendars Tasks Resources Assignments')

function order(names: string): Map<string, number> {
  return new Map(names.split(/\s+/).map((n, i) => [n, i]))
}

class XmlEditor {
  private doc: Document
  private ns: string | null

  constructor(doc: Document) {
    this.doc = doc
    this.ns = doc.documentElement.namespaceURI ?? NS
  }

  create(name: string, value?: string | number): Element {
    const el = this.ns ? this.doc.createElementNS(this.ns, name) : this.doc.createElement(name)
    if (value !== undefined) el.textContent = String(value)
    return el
  }

  insert(parent: Element, child: Element, ord: Map<string, number>) {
    const pos = ord.get(child.localName) ?? Number.POSITIVE_INFINITY
    for (const c of Array.from(parent.children)) {
      const i = ord.get(c.localName)
      if (i !== undefined && i > pos) {
        parent.insertBefore(child, c)
        return
      }
    }
    parent.appendChild(child)
  }

  set(parent: Element, name: string, value: string | number, ord: Map<string, number>) {
    const existing = kid(parent, name)
    if (existing) existing.textContent = String(value)
    else this.insert(parent, this.create(name, value), ord)
  }

  remove(parent: Element, name: string) {
    for (const c of kids(parent, name)) c.remove()
  }

  section(root: Element, name: string): Element {
    const existing = kid(root, name)
    if (existing) return existing
    const el = this.create(name)
    this.insert(root, el, ROOT_ORDER)
    return el
  }
}

const sameLinks = (a: Link[], b: Link[]) =>
  a.length === b.length && a.every((l, i) => l.uid === b[i].uid && l.type === b[i].type && l.lagDays === b[i].lagDays)

export function exportMspdi(
  originalXml: string,
  original: ParsedProject,
  tasks: Task[],
  resources: Resource[],
): string {
  const doc = new DOMParser().parseFromString(originalXml, 'application/xml')
  const root = doc.documentElement
  const x = new XmlEditor(doc)
  const { minutesPerDay } = original.info

  const originalByUid = new Map(original.tasks.map((t) => [t.uid, t]))
  const originalOutline = new Map(buildRows(original.tasks).map((r) => [r.task.uid, r.outline]))
  const rows = buildRows(tasks)

  // ----- tasks -----
  const tasksEl = x.section(root, 'Tasks')
  const elements = new Map<number, Element>()
  const keep: Element[] = []
  for (const el of kids(tasksEl, 'Task')) {
    const uid = num(el, 'UID', NaN)
    if (num(el, 'OutlineLevel', 1) === 0 && !flag(el, 'IsNull')) keep.push(el) // project summary task
    else if (Number.isFinite(uid)) elements.set(uid, el)
    el.remove()
  }
  keep.forEach((el) => tasksEl.appendChild(el))
  const keptUids = new Set(keep.map((el) => num(el, 'UID', NaN)))

  const progressChanged = new Set<number>()
  rows.forEach((row, i) => {
    const t = row.task
    const o = originalByUid.get(t.uid)
    let el = o ? elements.get(t.uid) : undefined
    const isNew = !el
    if (!el) {
      el = x.create('Task')
      el.appendChild(x.create('UID', t.uid))
    }
    tasksEl.appendChild(el)
    const set = (name: string, value: string | number) => x.set(el!, name, value, TASK_ORDER)

    set('ID', i + 1)
    if (isNew || o?.name !== t.name) set('Name', t.name)
    if (isNew || (o && (o.wbs === '' || o.wbs === originalOutline.get(t.uid)))) set('WBS', row.outline)
    set('OutlineNumber', row.outline)
    set('OutlineLevel', t.level)
    set('Summary', row.hasChildren ? 1 : 0)

    const datesChanged = isNew || o!.start !== t.start || o!.finish !== t.finish || o!.duration !== t.duration
    if (datesChanged) {
      set('Start', t.start)
      set('Finish', t.finish)
      set('Duration', formatDurationXml(t.duration * minutesPerDay))
      if (isNew || o!.duration !== t.duration) set('DurationFormat', 7)
      if (t.manual) {
        set('ManualStart', t.start)
        set('ManualFinish', t.finish)
        set('ManualDuration', formatDurationXml(t.duration * minutesPerDay))
      } else if (!row.hasChildren && (isNew || o!.start !== t.start)) {
        // Like dragging a bar in Project: pin the new start with "Não iniciar antes de".
        set('ConstraintType', 4)
        set('ConstraintDate', t.start)
      }
    }
    if (isNew || o!.milestone !== t.milestone) set('Milestone', t.milestone ? 1 : 0)

    if (isNew || o!.percent !== t.percent || (datesChanged && t.percent > 0)) {
      set('PercentComplete', t.percent)
      if (!row.hasChildren) {
        progressChanged.add(t.uid)
        const total = t.duration * minutesPerDay
        set('PercentWorkComplete', t.percent)
        set('ActualDuration', formatDurationXml((total * t.percent) / 100))
        set('RemainingDuration', formatDurationXml((total * (100 - t.percent)) / 100))
        if (t.percent > 0) set('ActualStart', t.start)
        else x.remove(el, 'ActualStart')
        if (t.percent >= 100) set('ActualFinish', t.finish)
        else x.remove(el, 'ActualFinish')
      }
    }

    if (isNew || o!.notes !== t.notes) {
      if (t.notes) set('Notes', t.notes)
      else x.remove(el, 'Notes')
    }

    if (isNew || !sameLinks(o!.predecessors, t.predecessors)) {
      x.remove(el, 'PredecessorLink')
      for (const p of t.predecessors) {
        const link = x.create('PredecessorLink')
        x.insert(link, x.create('PredecessorUID', p.uid), LINK_ORDER)
        x.insert(link, x.create('Type', LINK_TO_XML[p.type]), LINK_ORDER)
        x.insert(link, x.create('CrossProject', 0), LINK_ORDER)
        x.insert(link, x.create('LinkLag', Math.round(p.lagDays * minutesPerDay * 10)), LINK_ORDER)
        x.insert(link, x.create('LagFormat', 7), LINK_ORDER)
        x.insert(el, link, TASK_ORDER)
      }
    }

    if (isNew) {
      set('Type', 0)
      set('IsNull', 0)
      set('Estimated', 0)
      set('Active', 1)
      set('Manual', 0)
      if (!kid(el, 'ConstraintType')) set('ConstraintType', 0)
    }
  })

  // ----- resources -----
  const originalResources = new Set(original.resources.map((r) => r.uid))
  const used = new Set(tasks.flatMap((t) => t.resources))
  const added = resources.filter((r) => !originalResources.has(r.uid) && used.has(r.uid))
  if (added.length) {
    const resEl = x.section(root, 'Resources')
    const firstId = kids(resEl, 'Resource').reduce((m, r) => Math.max(m, num(r, 'ID', 0)), 0) + 1
    for (const [k, r] of added.entries()) {
      const el = x.create('Resource')
      for (const [name, value] of [['UID', r.uid], ['ID', firstId + k], ['Name', r.name], ['Type', 1], ['IsNull', 0]] as const) {
        x.insert(el, x.create(name, value), RESOURCE_ORDER)
      }
      resEl.appendChild(el)
    }
  }

  // ----- assignments -----
  const taskByUid = new Map(tasks.map((t) => [t.uid, t]))
  const asgEl = x.section(root, 'Assignments')
  const existing = new Set<string>()
  let nextAsgUid = 1
  for (const el of kids(asgEl, 'Assignment')) {
    nextAsgUid = Math.max(nextAsgUid, num(el, 'UID', 0) + 1)
    const taskUid = num(el, 'TaskUID', NaN)
    const resUid = num(el, 'ResourceUID', -65535)
    const task = taskByUid.get(taskUid)
    if (keptUids.has(taskUid)) continue
    if (!task || (resUid >= 0 && !task.resources.includes(resUid))) {
      el.remove()
      continue
    }
    existing.add(`${taskUid}:${resUid}`)
    if (progressChanged.has(taskUid)) updateAssignmentProgress(x, el, task)
  }
  for (const t of tasks) {
    for (const resUid of t.resources) {
      if (existing.has(`${t.uid}:${resUid}`)) continue
      const el = x.create('Assignment')
      for (const [name, value] of [['UID', nextAsgUid++], ['TaskUID', t.uid], ['ResourceUID', resUid], ['Units', 1]] as const) {
        x.insert(el, x.create(name, value), ASSIGNMENT_ORDER)
      }
      asgEl.appendChild(el)
    }
  }

  const body = new XMLSerializer().serializeToString(doc).replace(/^<\?xml[^>]*\?>\s*/, '')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`
}

// Project derives task progress from the assignments' actual work, so keep them in sync.
function updateAssignmentProgress(x: XmlEditor, el: Element, task: Task) {
  const set = (name: string, value: string | number) => x.set(el, name, value, ASSIGNMENT_ORDER)
  const work = parseDurationMinutes(txt(el, 'Work'))
  set('PercentWorkComplete', task.percent)
  if (work > 0) {
    set('ActualWork', formatDurationXml((work * task.percent) / 100))
    set('RemainingWork', formatDurationXml((work * (100 - task.percent)) / 100))
  }
  if (task.percent > 0) set('ActualStart', task.start)
  else x.remove(el, 'ActualStart')
  if (task.percent >= 100) set('ActualFinish', task.finish)
  else x.remove(el, 'ActualFinish')
}
