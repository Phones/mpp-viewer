import { dayOf, dayToUtcDate } from './dates'
import { STATUS_LABEL, taskStatus } from './filters'
import { formatPredecessors, resourceNames } from './schedule'
import type { Row } from './tree'
import type { Resource } from './types'

/**
 * Builds an .xlsx that keeps the hierarchy: indented names, bold summary rows
 * and Excel row groups (the +/- buttons) mirroring the outline levels.
 */
export async function buildExcel(rows: Row[], allRows: Row[], resources: Resource[], today: number): Promise<Blob> {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Visualizador de Cronograma'
  wb.created = new Date()

  const maxLevel = rows.reduce((m, r) => Math.max(m, r.task.level), 1)
  const ws = wb.addWorksheet('Cronograma', {
    views: [{ state: 'frozen', ySplit: 1 }],
    properties: {
      outlineLevelRow: Math.min(7, maxLevel - 1),
      outlineProperties: { summaryBelow: false, summaryRight: false },
    } as never,
  })

  ws.columns = [
    { header: 'ID', key: 'id', width: 6 },
    { header: 'EDT', key: 'wbs', width: 10 },
    { header: 'Nome da tarefa', key: 'name', width: 56 },
    { header: 'Tipo', key: 'kind', width: 10 },
    { header: 'Duração (dias)', key: 'duration', width: 14 },
    { header: 'Início', key: 'start', width: 12 },
    { header: 'Término', key: 'finish', width: 12 },
    { header: '% Concluída', key: 'percent', width: 12 },
    { header: 'Status', key: 'status', width: 15 },
    { header: 'Responsáveis', key: 'resources', width: 30 },
    { header: 'Predecessoras', key: 'predecessors', width: 16 },
    { header: 'Nível', key: 'level', width: 7 },
    { header: 'Notas', key: 'notes', width: 40 },
  ]

  const header = ws.getRow(1)
  header.font = { bold: true, color: { argb: 'FF1F2937' } }
  header.alignment = { vertical: 'middle' }
  header.height = 22
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } } }
  })

  const idByUid = new Map(allRows.map((r) => [r.task.uid, r.index + 1]))
  const resByUid = new Map(resources.map((r) => [r.uid, r]))

  for (const r of rows) {
    const t = r.task
    const row = ws.addRow({
      id: r.index + 1,
      wbs: r.outline,
      name: t.name,
      kind: r.hasChildren ? 'Resumo' : t.milestone ? 'Marco' : 'Tarefa',
      duration: t.duration,
      start: dayToUtcDate(dayOf(t.start)),
      finish: dayToUtcDate(dayOf(t.finish)),
      percent: t.percent / 100,
      status: STATUS_LABEL[taskStatus(t, today)],
      resources: resourceNames(t, resByUid),
      predecessors: formatPredecessors(t.predecessors, idByUid),
      level: t.level,
      notes: t.notes,
    })
    row.outlineLevel = Math.min(7, t.level - 1)
    row.getCell('name').alignment = { indent: Math.min(15, (t.level - 1) * 2) }
    row.getCell('start').numFmt = 'dd/mm/yyyy'
    row.getCell('finish').numFmt = 'dd/mm/yyyy'
    row.getCell('percent').numFmt = '0%'
    row.getCell('duration').numFmt = '0.##'
    if (r.hasChildren) {
      row.font = { bold: true }
      if (t.level === 1) {
        row.eachCell({ includeEmpty: true }, (cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2FF' } }
        })
      }
    }
  }

  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } }
  const buffer = await wb.xlsx.writeBuffer()
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
