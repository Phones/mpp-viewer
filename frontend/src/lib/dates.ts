import type { WorkCalendar } from './types'

// Dates are handled as "epoch days" (days since 1970-01-01) so that working-day
// arithmetic never trips over timezones or daylight saving time.
const MS_DAY = 86_400_000
const MAX_SCAN = 3660

export function dayOf(dt: string): number {
  const y = Number(dt.slice(0, 4))
  const m = Number(dt.slice(5, 7))
  const d = Number(dt.slice(8, 10))
  return Math.round(Date.UTC(y, m - 1, d) / MS_DAY)
}

export function isoDay(day: number): string {
  return new Date(day * MS_DAY).toISOString().slice(0, 10)
}

export function combine(day: number, time: string): string {
  return `${isoDay(day)}T${time}`
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(day: number): number {
  return (((day + 4) % 7) + 7) % 7
}

export function todayDay(): number {
  const now = new Date()
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / MS_DAY)
}

export function dayToUtcDate(day: number): Date {
  return new Date(day * MS_DAY)
}

export const DEFAULT_CALENDAR: WorkCalendar = {
  workWeek: [false, true, true, true, true, true, false],
  exceptions: new Map(),
}

export function isWorkDay(cal: WorkCalendar, day: number): boolean {
  const ex = cal.exceptions.get(day)
  if (ex !== undefined) return ex
  return cal.workWeek[weekday(day)]
}

export function nextWorkDay(cal: WorkCalendar, day: number): number {
  for (let d = day, i = 0; i < MAX_SCAN; d++, i++) if (isWorkDay(cal, d)) return d
  return day
}

export function prevWorkDay(cal: WorkCalendar, day: number): number {
  for (let d = day, i = 0; i < MAX_SCAN; d--, i++) if (isWorkDay(cal, d)) return d
  return day
}

/** The working day that ends a task of `days` working days starting on `start`. */
export function finishDay(cal: WorkCalendar, start: number, days: number): number {
  let remaining = Math.max(1, Math.ceil(days)) - 1
  let d = start
  for (let i = 0; remaining > 0 && i < MAX_SCAN * 10; i++) {
    d++
    if (isWorkDay(cal, d)) remaining--
  }
  return d
}

/** Inclusive count of working days between two days. */
export function workDaysBetween(cal: WorkCalendar, from: number, to: number): number {
  let count = 0
  for (let d = from; d <= to && d - from < MAX_SCAN * 10; d++) if (isWorkDay(cal, d)) count++
  return count
}

// ---------- formatting (pt-BR) ----------

export function formatDate(dt: string): string {
  if (!dt) return ''
  return `${dt.slice(8, 10)}/${dt.slice(5, 7)}/${dt.slice(0, 4)}`
}

const numberFmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

export function formatNumber(n: number): string {
  return numberFmt.format(n)
}

export function formatDuration(days: number): string {
  return `${numberFmt.format(days)} ${Math.abs(days) === 1 ? 'dia' : 'dias'}`
}

const monthLong = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })
const monthShort = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
const weekdayShort = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' })

export function monthName(day: number, long = false): string {
  const s = (long ? monthLong : monthShort).format(dayToUtcDate(day)).replace('.', '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function weekdayName(day: number): string {
  const s = weekdayShort.format(dayToUtcDate(day)).replace('.', '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function utcParts(day: number): { y: number; m: number; d: number } {
  const date = dayToUtcDate(day)
  return { y: date.getUTCFullYear(), m: date.getUTCMonth(), d: date.getUTCDate() }
}

export function dayFromParts(y: number, m: number, d: number): number {
  return Math.round(Date.UTC(y, m, d) / MS_DAY)
}
