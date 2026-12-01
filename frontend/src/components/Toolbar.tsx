import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CalendarRange,
  ChartGantt,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns3,
  Crosshair,
  Diamond,
  IndentDecrease,
  IndentIncrease,
  ListTree,
  PanelRight,
  Plus,
  Search,
  Spline,
  Table2,
  Trash2,
  User,
  X,
  Zap,
  CircleDot,
  Layers,
  ScanSearch,
} from 'lucide-react'
import { dayFromParts, isoDay, utcParts } from '../lib/dates'
import { activeFilterCount, STATUS_LABEL, taskStatus } from '../lib/filters'
import { canIndent, canMoveDown, canMoveUp, canOutdent } from '../lib/tree'
import type { Status } from '../lib/types'
import { TODAY, useStore, type ColKey, type Zoom } from '../state/store'
import { useView } from '../state/useView'
import { COLUMNS } from './columns'
import { cx, inputClass, STATUS_DOT } from './styles'
import { Button, Divider, FilterTrigger, IconButton, MenuItem, Popover, Segmented } from './ui'

const STATUS_ORDER: Status[] = ['late', 'progress', 'todo', 'done']

export function Toolbar() {
  return (
    <div className="shrink-0 border-b border-line bg-surface">
      <ActionsRow />
      <FiltersRow />
    </div>
  )
}

function ActionsRow() {
  const tasks = useStore((s) => s.tasks)
  const selectedUid = useStore((s) => s.selectedUid)
  const panelUid = useStore((s) => s.panelUid)
  const view = useStore((s) => s.view)
  const zoom = useStore((s) => s.zoom)
  const showLinks = useStore((s) => s.showLinks)
  const showCritical = useStore((s) => s.showCritical)
  const s = useStore.getState()

  const index = selectedUid === null ? -1 : tasks.findIndex((t) => t.uid === selectedUid)
  const has = index >= 0

  return (
    <div className="flex h-12 items-center gap-1 overflow-x-auto px-3 [scrollbar-width:none]">
      <Button variant="ghost" onClick={() => s.addTask(false)} title="Nova tarefa abaixo da selecionada (Insert)">
        <Plus className="size-4" />
        Tarefa
      </Button>
      <Button variant="ghost" onClick={() => s.addTask(true)} disabled={!has} title="Nova subtarefa da selecionada">
        <ListTree className="size-4" />
        Subtarefa
      </Button>
      <Divider />
      <IconButton label="Recuar nível (Alt+Shift+←)" disabled={!canOutdent(tasks, index)} onClick={() => s.outdentTask(selectedUid!)}>
        <IndentDecrease className="size-4" />
      </IconButton>
      <IconButton label="Avançar nível (Alt+Shift+→)" disabled={!canIndent(tasks, index)} onClick={() => s.indentTask(selectedUid!)}>
        <IndentIncrease className="size-4" />
      </IconButton>
      <IconButton label="Mover para cima (Alt+Shift+↑)" disabled={!canMoveUp(tasks, index)} onClick={() => s.moveTask(selectedUid!, -1)}>
        <ArrowUp className="size-4" />
      </IconButton>
      <IconButton label="Mover para baixo (Alt+Shift+↓)" disabled={!canMoveDown(tasks, index)} onClick={() => s.moveTask(selectedUid!, 1)}>
        <ArrowDown className="size-4" />
      </IconButton>
      <IconButton label="Excluir tarefa (Delete)" disabled={!has} onClick={() => s.deleteTask(selectedUid!)}>
        <Trash2 className="size-4" />
      </IconButton>
      <Divider />
      <IconButton label="Detalhes da tarefa (Enter)" disabled={!has} active={panelUid !== null} onClick={() => s.openPanel(panelUid === null ? selectedUid : null)}>
        <PanelRight className="size-4" />
      </IconButton>

      <div className="flex-1" />

      {view === 'gantt' && (
        <>
          <Segmented<Zoom>
            value={zoom}
            onChange={(z) => s.setZoom(z)}
            options={[
              { value: 'day', label: 'Dia' },
              { value: 'week', label: 'Semana' },
              { value: 'month', label: 'Mês' },
              { value: 'quarter', label: 'Trimestre' },
            ]}
          />
          <IconButton label="Ajustar o projeto inteiro à tela" active={zoom === 'fit'} onClick={() => s.ganttDo('fit')}>
            <ScanSearch className="size-4" />
          </IconButton>
          <IconButton label="Ir para hoje" onClick={() => s.ganttDo('today')}>
            <Crosshair className="size-4" />
          </IconButton>
          <IconButton label="Mostrar dependências" active={showLinks} onClick={s.toggleLinks}>
            <Spline className="size-4" />
          </IconButton>
          <IconButton label="Destacar caminho crítico" active={showCritical} onClick={s.toggleCritical}>
            <Zap className="size-4" />
          </IconButton>
          <Divider />
        </>
      )}
      <Segmented
        value={view}
        onChange={s.setView}
        options={[
          { value: 'gantt', label: <><ChartGantt className="size-3.5" />Gantt</>, title: 'Tabela + gráfico de Gantt' },
          { value: 'table', label: <><Table2 className="size-3.5" />Tabela</>, title: 'Somente a tabela' },
        ]}
      />
    </div>
  )
}

function FiltersRow() {
  const filters = useStore((s) => s.filters)
  const tasks = useStore((s) => s.tasks)
  const resources = useStore((s) => s.resources)
  const hiddenCols = useStore((s) => s.hiddenCols)
  const collapsed = useStore((s) => s.collapsed)
  const { setFilters, clearFilters, showLevel, toggleCol } = useStore.getState()
  const { rows, filter, maxLevel } = useView()
  const search = useRef<HTMLInputElement>(null)
  const count = activeFilterCount(filters)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        search.current?.focus()
        search.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const statusCounts = useMemo(() => {
    const c: Record<Status, number> = { todo: 0, progress: 0, done: 0, late: 0 }
    for (const r of rows) if (!r.hasChildren) c[taskStatus(r.task, TODAY)]++
    return c
  }, [rows])

  const resourceCounts = useMemo(() => {
    const c = new Map<number, number>()
    for (const t of tasks) {
      if (!t.resources.length) c.set(-1, (c.get(-1) ?? 0) + 1)
      for (const uid of t.resources) c.set(uid, (c.get(uid) ?? 0) + 1)
    }
    return c
  }, [tasks])

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const anyCollapsed = collapsed.size > 0

  return (
    <div className="flex h-12 items-center gap-1.5 overflow-x-auto border-t border-line/60 px-3 [scrollbar-width:none]">
      <div className="relative w-64 shrink-0">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
        <input
          ref={search}
          value={filters.text}
          onChange={(e) => setFilters({ text: e.target.value })}
          onKeyDown={(e) => e.key === 'Escape' && setFilters({ text: '' })}
          placeholder="Buscar tarefa, EDT ou responsável"
          className={cx(inputClass, 'pr-14 pl-8')}
        />
        {filters.text ? (
          <button type="button" onClick={() => setFilters({ text: '' })} className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-fg-subtle hover:text-fg" aria-label="Limpar busca">
            <X className="size-3.5" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-line px-1 font-sans text-[10.5px] text-fg-subtle">Ctrl F</kbd>
        )}
      </div>

      <Popover
        trigger={({ open, toggle: t }) => <FilterTrigger label="Status" icon={<CircleDot className="size-3.5" />} count={filters.statuses.length} open={open} onClick={t} />}
      >
        {STATUS_ORDER.map((st) => (
          <MenuItem key={st} checked={filters.statuses.includes(st)} onClick={() => setFilters({ statuses: toggle(filters.statuses, st) })} hint={statusCounts[st]}>
            <span className="flex items-center gap-2">
              <span className={cx('size-2 rounded-full', STATUS_DOT[st])} />
              {STATUS_LABEL[st]}
            </span>
          </MenuItem>
        ))}
      </Popover>

      <Popover
        width={260}
        trigger={({ open, toggle: t }) => <FilterTrigger label="Responsável" icon={<User className="size-3.5" />} count={filters.resources.length} open={open} onClick={t} />}
      >
        <div className="max-h-72 overflow-y-auto">
          {resources.length === 0 && <p className="px-2.5 py-2 text-fg-subtle">Nenhum recurso no projeto.</p>}
          {[...resources]
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
            .map((r) => (
              <MenuItem key={r.uid} checked={filters.resources.includes(r.uid)} onClick={() => setFilters({ resources: toggle(filters.resources, r.uid) })} hint={resourceCounts.get(r.uid) ?? 0}>
                {r.name}
              </MenuItem>
            ))}
          <div className="my-1 h-px bg-line" />
          <MenuItem checked={filters.resources.includes(-1)} onClick={() => setFilters({ resources: toggle(filters.resources, -1) })} hint={resourceCounts.get(-1) ?? 0}>
            <span className="text-fg-muted">Sem responsável</span>
          </MenuItem>
        </div>
      </Popover>

      <Popover
        width={280}
        trigger={({ open, toggle: t }) => <FilterTrigger label="Período" icon={<CalendarRange className="size-3.5" />} count={filters.from || filters.to ? 1 : 0} open={open} onClick={t} />}
      >
        <PeriodFilter />
      </Popover>

      <ToggleChip active={filters.milestonesOnly} onClick={() => setFilters({ milestonesOnly: !filters.milestonesOnly })} icon={<Diamond className="size-3.5" />}>
        Marcos
      </ToggleChip>
      <ToggleChip active={filters.criticalOnly} onClick={() => setFilters({ criticalOnly: !filters.criticalOnly })} icon={<Zap className="size-3.5" />}>
        Críticas
      </ToggleChip>

      {count > 0 && (
        <Button variant="ghost" onClick={clearFilters} className="text-accent!">
          Limpar filtros
        </Button>
      )}

      <div className="flex-1" />

      {filter && (
        <span className="shrink-0 px-2 text-[12.5px] whitespace-nowrap text-fg-muted">
          <strong className="font-semibold text-fg">{filter.matches}</strong> de {rows.length} tarefas
        </span>
      )}

      <Popover
        align="right"
        width={220}
        trigger={({ open, toggle: t }) => <FilterTrigger label="Níveis" icon={<Layers className="size-3.5" />} open={open} onClick={t} />}
      >
        {(close) => (
          <>
            <MenuItem
              onClick={() => {
                showLevel(null)
                close()
              }}
            >
              Todos os níveis
            </MenuItem>
            {Array.from({ length: Math.max(0, maxLevel - 1) }, (_, i) => i + 1).map((level) => (
              <MenuItem
                key={level}
                onClick={() => {
                  showLevel(level)
                  close()
                }}
              >
                Até o nível {level}
              </MenuItem>
            ))}
          </>
        )}
      </Popover>
      <IconButton label={anyCollapsed ? 'Expandir tudo' : 'Recolher tudo'} onClick={() => showLevel(anyCollapsed ? null : 1)}>
        {anyCollapsed ? <ChevronsUpDown className="size-4" /> : <ChevronsDownUp className="size-4" />}
      </IconButton>

      <Popover
        align="right"
        width={210}
        trigger={({ open, toggle: t }) => (
          <IconButton label="Colunas visíveis" active={open} onClick={t}>
            <Columns3 className="size-4" />
          </IconButton>
        )}
      >
        <p className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-medium tracking-wide text-fg-subtle uppercase">Colunas</p>
        {COLUMNS.filter((c) => c.key !== 'name').map((c) => (
          <MenuItem key={c.key} checked={!hiddenCols.includes(c.key)} onClick={() => toggleCol(c.key as ColKey)}>
            {c.title}
          </MenuItem>
        ))}
      </Popover>
    </div>
  )
}

function ToggleChip({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium transition-colors',
        active ? 'border-transparent bg-accent-soft text-accent' : 'border-line bg-surface text-fg-muted hover:bg-hover hover:text-fg',
      )}
    >
      {icon}
      {children}
    </button>
  )
}

function PeriodFilter() {
  const filters = useStore((s) => s.filters)
  const setFilters = useStore((s) => s.setFilters)
  const { y, m } = utcParts(TODAY)
  const monday = TODAY - ((((TODAY + 4) % 7) + 6) % 7)
  const presets = [
    { label: 'Esta semana', from: monday, to: monday + 6 },
    { label: 'Este mês', from: dayFromParts(y, m, 1), to: dayFromParts(y, m + 1, 0) },
    { label: 'Próximos 30 dias', from: TODAY, to: TODAY + 30 },
    { label: 'Próximo mês', from: dayFromParts(y, m + 1, 1), to: dayFromParts(y, m + 2, 0) },
  ]
  return (
    <div className="p-1.5">
      <p className="mb-2 text-[12px] text-fg-subtle">Tarefas que acontecem dentro do período.</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[12px] text-fg-muted">
          De
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilters({ from: e.target.value })} className={cx(inputClass, 'mt-1 px-2')} />
        </label>
        <label className="text-[12px] text-fg-muted">
          Até
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilters({ to: e.target.value })} className={cx(inputClass, 'mt-1 px-2')} />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {presets.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => setFilters({ from: isoDay(p.from), to: isoDay(p.to) })}
            className="rounded-md border border-line px-2 py-1 text-[12px] text-fg-muted hover:bg-hover hover:text-fg"
          >
            {p.label}
          </button>
        ))}
      </div>
      {(filters.from || filters.to) && (
        <button type="button" onClick={() => setFilters({ from: '', to: '' })} className="mt-3 text-[12px] font-medium text-accent hover:underline">
          Limpar período
        </button>
      )}
    </div>
  )
}
