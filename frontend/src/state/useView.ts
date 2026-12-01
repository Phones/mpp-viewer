import { createContext, useContext } from 'react'
import type { FilterResult } from '../lib/filters'
import type { Row } from '../lib/tree'
import type { Resource } from '../lib/types'

export interface ViewData {
  rows: Row[]
  filter: FilterResult | null
  /** Rows on screen: filtered and with collapsed summaries folded */
  visible: Row[]
  /** Task UID -> row number shown in the ID column */
  idByUid: Map<number, number>
  resByUid: Map<number, Resource>
  maxLevel: number
}

export const ViewContext = createContext<ViewData | null>(null)

export function useView(): ViewData {
  const v = useContext(ViewContext)
  if (!v) throw new Error('useView must be used inside ViewProvider')
  return v
}
