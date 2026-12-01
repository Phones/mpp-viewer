import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import App from './App'
import { buildExcel } from './lib/excel'
import { parseMspdi } from './lib/mspdi'
import { buildRows } from './lib/tree'
import { useStore } from './state/store'

const xml = readFileSync(resolve(__dirname, '../public/exemplo.xml'), 'utf8')

beforeAll(() => {
  // jsdom lacks layout APIs used by the grid/Gantt.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  Element.prototype.scrollTo = function () {} as never
  Element.prototype.setPointerCapture = function () {}
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  cleanup()
  act(() => useStore.getState().close())
})

function openSample() {
  render(<App />)
  act(() => useStore.getState().open('exemplo.xml', xml, parseMspdi(xml)))
}

const grid = () => screen.getAllByRole('rowgroup')[0]
const rowOf = (name: string) => within(grid()).getAllByText(name)[0].closest('[role="row"]') as HTMLElement

describe('App', () => {
  it('shows the welcome screen without a file', () => {
    render(<App />)
    expect(screen.getByText(/Arraste o arquivo aqui/)).toBeTruthy()
  })

  it('renders the hierarchy in the grid and the Gantt', () => {
    openSample()
    expect(screen.getByRole('heading', { name: 'Implantação do Sistema ERP' })).toBeTruthy()
    expect(within(grid()).getByText('Levantamento de requisitos')).toBeTruthy()
    expect(within(grid()).getAllByText('Testes integrados')).toHaveLength(3)
    // Bars carry the task name as their label
    expect(screen.getAllByText('Levantamento de requisitos').length).toBeGreaterThan(1)
  })

  it('collapses a phase and filters by text keeping the ancestors', () => {
    openSample()
    fireEvent.click(within(rowOf('Execução')).getByRole('button', { name: 'Recolher' }))
    // 35 tasks minus the 16 inside "Execução" (all fit on screen now)
    expect(within(grid()).getAllByRole('row')).toHaveLength(19)
    act(() => useStore.getState().showLevel(null))

    fireEvent.change(screen.getByPlaceholderText(/Buscar tarefa/), { target: { value: 'migracao' } })
    const names = within(grid())
      .getAllByRole('row')
      .map((r) => r.querySelector('[title]')?.getAttribute('title'))
    expect(names).toEqual(['Execução', 'Módulo Financeiro', 'Migração de dados'])
    expect(screen.getByText(/de 35 tarefas/).textContent).toContain('1 de 35')
  })

  it('filters by resource from the toolbar menu', () => {
    openSample()
    fireEvent.click(screen.getByRole('button', { name: /Responsável/ }))
    // The menu is portaled to <body> so the scrollable toolbar can't clip it.
    const item = screen.getByRole('button', { name: /Ana Souza/ })
    expect(item.closest('.fixed')?.parentElement).toBe(document.body)
    fireEvent.click(item)
    expect(useStore.getState().filters.resources).toEqual([1])
    expect(screen.getByText(/de 35 tarefas/).textContent).toContain('5 de 35')
    // Clicking inside the menu keeps it open; clicking outside closes it.
    fireEvent.mouseDown(item)
    expect(screen.queryByRole('button', { name: /Ana Souza/ })).toBeTruthy()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('button', { name: /Ana Souza/ })).toBeNull()
  })

  it('resizes a column by dragging its header edge', () => {
    openSample()
    const header = screen.getByRole('columnheader', { name: 'Nome da tarefa' })
    const handle = within(header).getByRole('separator')
    header.getBoundingClientRect = () => ({ width: 300 }) as DOMRect
    fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 620, pointerId: 1 })
    fireEvent.pointerUp(window, { pointerId: 1 })
    expect(header.style.width).toBe('420px')
    expect((within(grid()).getAllByRole('gridcell')[2] as HTMLElement).style.width).toBe('420px')
    // Moves after release are ignored; double-click restores the default.
    fireEvent.pointerMove(window, { clientX: 900, pointerId: 1 })
    expect(header.style.width).toBe('420px')
    fireEvent.doubleClick(handle)
    expect(header.style.width).toBe('300px')
  })

  it('edits a name inline and undoes it', () => {
    openSample()
    const cell = within(rowOf('Reunião de kickoff')).getByText('Reunião de kickoff').closest('[role="gridcell"]')!
    fireEvent.doubleClick(cell)
    const input = within(cell as HTMLElement).getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Kickoff com a diretoria' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(within(grid()).getByText('Kickoff com a diretoria')).toBeTruthy()
    expect(screen.getByText('Alterações não exportadas')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(within(grid()).getByText('Reunião de kickoff')).toBeTruthy()
  })

  it('deletes with the keyboard and restores from the toast', () => {
    openSample()
    fireEvent.click(rowOf('Plano de comunicação'))
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(within(grid()).queryByText('Plano de comunicação')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(within(grid()).getByText('Plano de comunicação')).toBeTruthy()
  })

  it('adds and indents tasks from the toolbar', () => {
    openSample()
    fireEvent.click(rowOf('Escopo aprovado'))
    fireEvent.click(screen.getByRole('button', { name: /^Tarefa$/ }))
    const tasks = useStore.getState().tasks
    const i = tasks.findIndex((t) => t.name === 'Nova tarefa')
    expect(tasks[i - 1].name).toBe('Escopo aprovado')
    // the new task opens in inline edit mode
    expect(within(grid()).getByDisplayValue('Nova tarefa')).toBeTruthy()
    fireEvent.keyDown(within(grid()).getByDisplayValue('Nova tarefa'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: /Avançar nível/ }))
    expect(useStore.getState().tasks[i].level).toBe(3)
  })

  it('edits details in the side panel', () => {
    openSample()
    fireEvent.click(rowOf('Migração de dados'))
    fireEvent.keyDown(window, { key: 'Enter' })
    const panel = screen.getByRole('complementary')
    const notes = within(panel).getByPlaceholderText(/Observações/)
    fireEvent.change(notes, { target: { value: 'Validar com a contabilidade' } })
    fireEvent.blur(notes)
    const task = useStore.getState().tasks.find((t) => t.name === 'Migração de dados')!
    expect(task.notes).toBe('Validar com a contabilidade')

    const add = within(panel).getByPlaceholderText(/Adicionar responsável/)
    fireEvent.change(add, { target: { value: 'Pedro Nunes' } })
    fireEvent.keyDown(add, { key: 'Enter' })
    expect(within(panel).getByText('Pedro Nunes')).toBeTruthy()
  })

  it('exports XML for MS Project', () => {
    openSample()
    fireEvent.click(screen.getByRole('button', { name: /Exportar/ }))
    fireEvent.click(screen.getByText('XML para o MS Project'))
    expect(URL.createObjectURL).toHaveBeenCalled()
    expect(screen.getByText(/XML gerado/)).toBeTruthy()
  })
})

describe('Excel export', () => {
  it('keeps the outline as Excel row groups', async () => {
    const project = parseMspdi(xml)
    const rows = buildRows(project.tasks)
    const blob = await buildExcel(rows, rows, project.resources, 0)
    const { default: ExcelJS } = await import('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await blob.arrayBuffer())
    const ws = wb.getWorksheet('Cronograma')!
    expect(ws.rowCount).toBe(36)
    const row = (name: string) => {
      for (let i = 2; i <= ws.rowCount; i++) if (ws.getRow(i).getCell(3).value === name) return ws.getRow(i)
      throw new Error(name)
    }
    expect(row('Execução').outlineLevel).toBe(0)
    expect(row('Execução').font?.bold).toBe(true)
    expect(row('Infraestrutura').outlineLevel).toBe(1)
    expect(row('Provisionar servidores').outlineLevel).toBe(2)
    expect(row('Provisionar servidores').getCell(3).alignment?.indent).toBe(4)
    expect(row('Provisionar servidores').getCell(2).value).toBe('3.1.1')
  })
})

