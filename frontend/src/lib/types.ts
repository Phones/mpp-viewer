export type LinkType = 'FS' | 'SS' | 'FF' | 'SF'

export interface Link {
  /** UID of the predecessor task */
  uid: number
  type: LinkType
  /** Lag in working days (may be negative) */
  lagDays: number
}

export interface Task {
  uid: number
  name: string
  /** Outline level, 1 = top level */
  level: number
  /** Local date-time without timezone: YYYY-MM-DDTHH:mm:ss */
  start: string
  finish: string
  /** Duration in working days */
  duration: number
  percent: number
  milestone: boolean
  critical: boolean
  manual: boolean
  wbs: string
  notes: string
  resources: number[]
  predecessors: Link[]
}

export interface Resource {
  uid: number
  name: string
}

export interface ProjectInfo {
  title: string
  minutesPerDay: number
  /** HH:mm:ss */
  defaultStartTime: string
  defaultFinishTime: string
}

export interface WorkCalendar {
  /** Index 0 = Sunday */
  workWeek: boolean[]
  /** Epoch day -> is working day (overrides workWeek) */
  exceptions: Map<number, boolean>
}

export interface ParsedProject {
  info: ProjectInfo
  calendar: WorkCalendar
  tasks: Task[]
  resources: Resource[]
}

export type Status = 'todo' | 'progress' | 'done' | 'late'

export interface Filters {
  text: string
  statuses: Status[]
  /** Resource UIDs; -1 means "no resource assigned" */
  resources: number[]
  milestonesOnly: boolean
  criticalOnly: boolean
  /** YYYY-MM-DD */
  from: string
  to: string
}

export const EMPTY_FILTERS: Filters = {
  text: '',
  statuses: [],
  resources: [],
  milestonesOnly: false,
  criticalOnly: false,
  from: '',
  to: '',
}
