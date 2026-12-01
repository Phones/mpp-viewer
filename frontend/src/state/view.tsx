import { useMemo, type ReactNode } from 'react'
import { applyFilters, visibleRows } from '../lib/filters'
import { buildRows } from '../lib/tree'
import { TODAY, useStore } from './store'
import { ViewContext, type ViewData } from './useView'

export function ViewProvider({ children }: { children: ReactNode }) {
  const tasks = useStore((s) => s.tasks)
  const resources = useStore((s) => s.resources)
  const filters = useStore((s) => s.filters)
  const collapsed = useStore((s) => s.collapsed)

  const rows = useMemo(() => buildRows(tasks), [tasks])
  const filter = useMemo(() => applyFilters(rows, filters, TODAY, resources), [rows, filters, resources])
  const visible = useMemo(() => visibleRows(rows, filter, collapsed), [rows, filter, collapsed])
  const value = useMemo<ViewData>(
    () => ({
      rows,
      filter,
      visible,
      idByUid: new Map(rows.map((r) => [r.task.uid, r.index + 1])),
      resByUid: new Map(resources.map((r) => [r.uid, r])),
      maxLevel: rows.reduce((m, r) => Math.max(m, r.task.level), 1),
    }),
    [rows, filter, visible, resources],
  )
  return <ViewContext.Provider value={value}>{children}</ViewContext.Provider>
}
