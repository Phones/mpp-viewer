import type { ColKey, Editable } from '../state/store'

export type { Editable }

export const ROW_H = 34
export const HEADER_H = 44

export const COLUMNS: { key: ColKey; title: string; label: string; width: number; align?: 'right' | 'center'; edit?: Editable }[] = [
  { key: 'id', title: 'ID', label: 'ID', width: 46, align: 'center' },
  { key: 'wbs', title: 'EDT', label: 'EDT', width: 64 },
  { key: 'name', title: 'Nome da tarefa', label: 'Nome da tarefa', width: 300, edit: 'name' },
  { key: 'duration', title: 'Duração', label: 'Duração', width: 84, edit: 'duration' },
  { key: 'start', title: 'Início', label: 'Início', width: 98, edit: 'start' },
  { key: 'finish', title: 'Término', label: 'Término', width: 98, edit: 'finish' },
  { key: 'percent', title: '% Concluída', label: '% Concl.', width: 104, edit: 'percent' },
  { key: 'status', title: 'Status', label: 'Status', width: 128 },
  { key: 'resources', title: 'Responsáveis', label: 'Responsáveis', width: 170 },
  { key: 'predecessors', title: 'Predecessoras', label: 'Predecessoras', width: 110 },
]
