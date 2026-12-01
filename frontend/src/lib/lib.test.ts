import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dayOf, isWorkDay } from './dates'
import { applyFilters, visibleRows } from './filters'
import { exportMspdi, formatDurationXml, parseDurationMinutes, parseMspdi } from './mspdi'
import { applyEdit, formatPredecessors, newTask } from './schedule'
import { buildRows, indent, insertAfter, moveDown, moveUp, outdent, removeTask, rollup } from './tree'
import { EMPTY_FILTERS } from './types'

const xml = readFileSync(resolve(__dirname, '../../public/exemplo.xml'), 'utf8')
const project = parseMspdi(xml)
const { calendar: cal, info } = project
const byName = (name: string) => project.tasks.findIndex((t) => t.name === name)

describe('parseMspdi', () => {
  it('reads tasks, hierarchy, resources and links', () => {
    expect(project.tasks).toHaveLength(35)
    expect(info.title).toBe('Implantação do Sistema ERP')
    expect(project.resources.map((r) => r.name)).toContain('Ana Souza')
    const rows = buildRows(project.tasks)
    // outline numbers rebuilt from the levels match the WBS stored by Project
    expect(rows.every((r) => r.outline === r.task.wbs)).toBe(true)
    const req = project.tasks[byName('Levantamento de requisitos')]
    expect(req.duration).toBe(8)
    expect(req.resources).toEqual([1, 2])
    expect(req.predecessors).toEqual([{ uid: 2, type: 'FS', lagDays: 0 }])
    expect(project.tasks[byName('Go-live')].milestone).toBe(true)
  })

  it('reads the working calendar with holidays', () => {
    expect(isWorkDay(cal, dayOf('2026-11-20'))).toBe(false) // Consciência Negra
    expect(isWorkDay(cal, dayOf('2026-11-21'))).toBe(false) // Saturday
    expect(isWorkDay(cal, dayOf('2026-11-19'))).toBe(true)
  })

  it('rejects XML that is not from MS Project', () => {
    expect(() => parseMspdi('<foo/>')).toThrow()
  })

  it('handles ISO durations', () => {
    expect(parseDurationMinutes('PT40H0M0S')).toBe(2400)
    expect(parseDurationMinutes('PT7H30M0S')).toBe(450)
    expect(formatDurationXml(450)).toBe('PT7H30M0S')
  })
})

describe('applyEdit', () => {
  const task = project.tasks[byName('Migração de dados')] // 6 days, 2026-11-09 → 2026-11-16

  it('moving the start keeps the duration and skips weekends/holidays', () => {
    const moved = applyEdit(task, { start: '2026-11-18' }, cal, info)
    // 18,19, (20 holiday), 23,24,25,26 → six working days
    expect(moved.start).toBe('2026-11-18T08:00:00')
    expect(moved.finish).toBe('2026-11-26T17:00:00')
    expect(moved.duration).toBe(6)
  })

  it('a start on a weekend snaps to the next working day', () => {
    expect(applyEdit(task, { start: '2026-11-21' }, cal, info).start).toBe('2026-11-23T08:00:00')
  })

  it('changing the finish recomputes the duration', () => {
    const t = applyEdit(task, { finish: '2026-11-11' }, cal, info)
    expect(t.duration).toBe(3)
  })

  it('duration 0 turns the task into a milestone', () => {
    const t = applyEdit(task, { duration: 0 }, cal, info)
    expect(t.milestone).toBe(true)
    expect(t.finish).toBe(t.start)
  })
})

describe('tree operations', () => {
  const tasks = project.tasks
  const i = byName('Plano de comunicação') // 2.2

  it('indent / outdent', () => {
    const indented = indent(tasks, i)
    expect(indented[i].level).toBe(3)
    expect(buildRows(indented)[i - 1].hasChildren).toBe(true)
    expect(outdent(indented, i)[i].level).toBe(2)
    expect(indent(tasks, byName('Reunião de kickoff'))).toBe(tasks) // first child cannot be indented
  })

  it('moves a task with its subtree among its siblings', () => {
    const fin = tasks.findIndex((t) => t.name === 'Módulo Financeiro')
    const down = moveDown(tasks, fin)
    expect(down[fin].name).toBe('Módulo Compras')
    expect(down[fin + 4].name).toBe('Módulo Financeiro')
    expect(down[fin + 5].name).toBe('Parametrização')
    expect(moveUp(down, fin + 4)).toEqual(tasks)
  })

  it('removing a subtree drops links pointing at it', () => {
    const infra = tasks.findIndex((t) => t.name === 'Infraestrutura')
    const { tasks: left, removed } = removeTask(tasks, infra)
    expect(removed).toHaveLength(4)
    expect(left).toHaveLength(31)
    const removedUids = new Set(removed.map((t) => t.uid))
    expect(left.every((t) => t.predecessors.every((p) => !removedUids.has(p.uid)))).toBe(true)
  })

  it('rolls dates and progress up to the summaries', () => {
    const j = byName('Operação assistida')
    const edited = tasks.slice()
    edited[j] = applyEdit(tasks[j], { duration: 20, percent: 50 }, cal, info)
    const out = rollup(edited, [j], cal)
    const summary = out[byName('Implantação')]
    expect(summary.finish).toBe(out[byName('Encerramento do projeto')].finish > out[j].finish ? out[byName('Encerramento do projeto')].finish : out[j].finish)
    expect(summary.percent).toBeGreaterThan(0)
  })
})

describe('filters', () => {
  const rows = buildRows(project.tasks)
  const today = dayOf('2026-11-13')

  it('keeps ancestors of matches as context', () => {
    const res = applyFilters(rows, { ...EMPTY_FILTERS, statuses: ['late'] }, today, project.resources)!
    const shown = rows.filter((r) => res.shown[r.index])
    expect(shown.map((r) => r.task.name)).toEqual(['Execução', 'Infraestrutura', 'Configurar rede e VPN'])
    expect(res.shown[byName('Execução')]).toBe(2)
  })

  it('searching for a phase shows its content, ignoring accents', () => {
    const res = applyFilters(rows, { ...EMPTY_FILTERS, text: 'implantacao' }, today, project.resources)!
    expect(rows.filter((r) => res.shown[r.index])).toHaveLength(5)
  })

  it('collapsed summaries hide their descendants', () => {
    const collapsed = new Set([project.tasks[byName('Execução')].uid])
    expect(visibleRows(rows, null, collapsed)).toHaveLength(35 - 16)
  })
})

describe('exportMspdi', () => {
  it('round-trips edits through MS Project XML', () => {
    let tasks = project.tasks.slice()
    const kick = byName('Reunião de kickoff')
    tasks[kick] = { ...tasks[kick], name: 'Kickoff com a diretoria', notes: 'Sala 3' }
    const vpn = byName('Configurar rede e VPN')
    tasks[vpn] = applyEdit(tasks[vpn], { percent: 100 }, cal, info)
    const added = insertAfter(tasks, byName('Go-live'), newTask(999, tasks[0], cal, info), false)
    tasks = added.tasks
    tasks[added.index] = { ...tasks[added.index], name: 'Comunicado de virada', resources: [7] }
    tasks = removeTask(tasks, tasks.findIndex((t) => t.name === 'Plano de comunicação')).tasks
    const resources = [...project.resources, { uid: 7, name: 'Nova Pessoa' }]

    const out = exportMspdi(xml, project, tasks, resources)
    const back = parseMspdi(out)
    expect(back.tasks.map((t) => t.name)).toEqual(tasks.map((t) => t.name))
    expect(back.tasks.map((t) => t.level)).toEqual(tasks.map((t) => t.level))
    expect(back.tasks.find((t) => t.uid === 2)?.notes).toBe('Sala 3')
    expect(back.tasks.find((t) => t.name === 'Configurar rede e VPN')?.percent).toBe(100)
    expect(back.tasks.find((t) => t.uid === 999)?.resources).toEqual([7])
    expect(back.resources.find((r) => r.uid === 7)?.name).toBe('Nova Pessoa')
    // the task depending on the removed one lost that link
    expect(back.tasks.find((t) => t.name === 'Plano do projeto aprovado')?.predecessors.map((p) => p.uid)).toEqual([8])
    // untouched details survive (calendar exceptions, project summary task)
    expect(out).toContain('<Name>Consciência Negra</Name>')
    expect(out).toContain('<OutlineLevel>0</OutlineLevel>')
    expect(isWorkDay(back.calendar, dayOf('2026-12-25'))).toBe(false)
  })

  it('writes new elements in schema order', () => {
    const tasks = insertAfter(project.tasks, 0, newTask(500, undefined, cal, info), false).tasks
    const out = exportMspdi(xml, project, tasks, project.resources)
    const doc = new DOMParser().parseFromString(out, 'application/xml')
    const task = Array.from(doc.getElementsByTagName('Task')).find((t) => t.querySelector('UID')?.textContent === '500')!
    const names = Array.from(task.children).map((c) => c.localName)
    expect(names.indexOf('UID')).toBe(0)
    expect(names.indexOf('Name')).toBeLessThan(names.indexOf('OutlineLevel'))
    expect(names.indexOf('Start')).toBeLessThan(names.indexOf('ConstraintType'))
    expect(names.indexOf('ConstraintType')).toBeLessThan(names.indexOf('ConstraintDate'))
    expect(names.indexOf('Active')).toBeGreaterThan(names.indexOf('ConstraintDate'))
  })

  it('formats predecessors like MS Project', () => {
    const ids = new Map([[1, 3], [2, 5]])
    expect(formatPredecessors([{ uid: 1, type: 'FS', lagDays: 0 }, { uid: 2, type: 'SS', lagDays: 2 }], ids)).toBe('3;5II+2 dias')
  })
})
