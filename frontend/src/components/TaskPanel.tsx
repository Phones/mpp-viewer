import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Plus, Trash2, X, Zap } from 'lucide-react'
import { formatDate, formatDuration } from '../lib/dates'
import { normalizeText, STATUS_LABEL, taskStatus } from '../lib/filters'
import { LINK_NAMES } from '../lib/schedule'
import type { Link, LinkType } from '../lib/types'
import { TODAY, useStore } from '../state/store'
import { useView } from '../state/useView'
import { cx, inputClass, STATUS_DOT } from './styles'
import { Button, IconButton, Switch } from './ui'

const DATE_RE = /^(\d{4})-\d{2}-\d{2}$/
const plausibleDate = (v: string) => {
  const m = DATE_RE.exec(v)
  return !!m && Number(m[1]) >= 1900 && Number(m[1]) <= 2200
}
const toNumber = (v: string) => Number(v.replace(',', '.').replace(/[^\d.-]/g, ''))

export function TaskPanel({ uid }: { uid: number }) {
  const task = useStore((s) => s.tasks.find((t) => t.uid === uid))
  const { update, openPanel, deleteTask } = useStore.getState()
  const { rows } = useView()

  useEffect(() => {
    if (!task) openPanel(null)
  }, [task, openPanel])

  const row = useMemo(() => rows.find((r) => r.task.uid === uid), [rows, uid])
  if (!task || !row) return null

  const summary = row.hasChildren
  const status = taskStatus(task, TODAY)

  return (
    <aside className="animate-panel flex w-[380px] shrink-0 flex-col border-l border-line bg-surface">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-2 pl-4">
        <span className="text-[12px] text-fg-subtle tabular-nums">
          Tarefa {row.index + 1} · EDT {row.outline}
        </span>
        <div className="flex-1" />
        <IconButton label="Fechar (Esc)" onClick={() => openPanel(null)}>
          <X className="size-4" />
        </IconButton>
      </div>

      <div className="thin-scroll flex-1 space-y-6 overflow-y-auto px-4 py-4">
        <div>
          <Field
            key={`name-${uid}`}
            value={task.name}
            rows={2}
            onCommit={(name) => update(uid, { name })}
            className="w-full resize-none rounded-lg border border-transparent bg-transparent px-2 py-1 -mx-2 text-[16px] leading-snug font-semibold outline-none hover:border-line focus:border-accent focus:ring-2 focus:ring-accent/20"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip>
              <span className={cx('size-1.5 rounded-full', STATUS_DOT[status])} />
              {STATUS_LABEL[status]}
            </Chip>
            <Chip>{summary ? 'Tarefa resumo' : task.milestone ? 'Marco' : 'Tarefa'}</Chip>
            {task.critical && (
              <Chip className="text-rose-600 dark:text-rose-400">
                <Zap className="size-3" />
                Crítica
              </Chip>
            )}
            {task.manual && <Chip>Agendada manualmente</Chip>}
          </div>
        </div>

        <Section title="Datas" hint={summary ? 'Calculadas a partir das subtarefas' : undefined}>
          {summary ? (
            <dl className="grid grid-cols-3 gap-3">
              <ReadOnly label="Início" value={formatDate(task.start)} />
              <ReadOnly label="Término" value={formatDate(task.finish)} />
              <ReadOnly label="Duração" value={formatDuration(task.duration)} />
            </dl>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Label text="Início">
                <Field key={`s-${uid}`} type="date" value={task.start.slice(0, 10)} onCommit={(v) => plausibleDate(v) && update(uid, { start: v })} commitOnChange={plausibleDate} />
              </Label>
              <Label text="Término">
                <Field key={`f-${uid}`} type="date" value={task.finish.slice(0, 10)} onCommit={(v) => plausibleDate(v) && update(uid, { finish: v })} commitOnChange={plausibleDate} />
              </Label>
              <Label text="Duração (dias úteis)">
                <Field
                  key={`d-${uid}`}
                  value={String(task.duration).replace('.', ',')}
                  inputMode="decimal"
                  onCommit={(v) => Number.isFinite(toNumber(v)) && v.trim() !== '' && update(uid, { duration: toNumber(v) })}
                />
              </Label>
              <div className="flex items-end pb-1.5">
                <Switch checked={task.milestone} onChange={(milestone) => update(uid, { milestone })} label="Marco" />
              </div>
            </div>
          )}
        </Section>

        <Section title="Progresso">
          {summary ? (
            <div className="flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-accent" style={{ width: `${task.percent}%` }} />
              </div>
              <span className="w-10 text-right font-medium tabular-nums">{task.percent}%</span>
            </div>
          ) : (
            <PercentEditor key={`p-${uid}`} value={task.percent} onCommit={(percent) => update(uid, { percent })} />
          )}
        </Section>

        <Section title="Responsáveis">
          <ResourceEditor uid={uid} assigned={task.resources} />
        </Section>

        <Section title="Predecessoras">
          <PredecessorEditor uid={uid} links={task.predecessors} />
        </Section>

        <Section title="Notas">
          <Field
            key={`n-${uid}`}
            value={task.notes}
            rows={4}
            submitOnEnter={false}
            placeholder="Observações sobre a tarefa…"
            onCommit={(notes) => update(uid, { notes })}
            className={cx(inputClass, 'h-auto min-h-24 resize-y py-2 leading-relaxed')}
          />
        </Section>
      </div>

      <div className="flex shrink-0 items-center border-t border-line px-3 py-2.5">
        <Button variant="ghost" className="text-st-late! hover:bg-st-late/10!" onClick={() => deleteTask(uid)}>
          <Trash2 className="size-4" />
          Excluir tarefa{summary ? ' e subtarefas' : ''}
        </Button>
      </div>
    </aside>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-[11.5px] font-semibold tracking-wide text-fg-subtle uppercase">{title}</h3>
        {hint && <span className="text-[11.5px] text-fg-subtle">{hint}</span>}
      </div>
      {children}
    </section>
  )
}

function Label({ text, children }: { text: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] text-fg-muted">{text}</span>
      {children}
    </label>
  )
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[12px] text-fg-muted">{label}</dt>
      <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
    </div>
  )
}

function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1.5 rounded-full bg-hover px-2 py-0.5 text-[12px] text-fg-muted', className)}>{children}</span>
}

/** Text/date field with a local draft that is committed on blur or Enter (Esc reverts). */
function Field({
  value,
  onCommit,
  type = 'text',
  rows,
  submitOnEnter = true,
  className,
  placeholder,
  inputMode,
  commitOnChange,
}: {
  value: string
  onCommit: (v: string) => void
  type?: 'text' | 'date'
  /** Renders a textarea with this many rows */
  rows?: number
  submitOnEnter?: boolean
  className?: string
  placeholder?: string
  inputMode?: 'decimal'
  commitOnChange?: (v: string) => boolean
}) {
  const [draft, setDraft] = useState(value)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setDraft(value)
  }, [value])

  const commit = (v = draft) => {
    if (v !== value) onCommit(v)
  }
  const props = {
    value: draft,
    placeholder,
    className: className ?? inputClass,
    onFocus: () => (focused.current = true),
    onBlur: () => {
      focused.current = false
      commit()
    },
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(e.target.value)
      if (commitOnChange?.(e.target.value)) commit(e.target.value)
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === 'Escape') {
        setDraft(value)
        e.currentTarget.blur()
      } else if (e.key === 'Enter' && submitOnEnter) {
        e.preventDefault()
        e.currentTarget.blur()
      }
    },
  }
  return rows ? <textarea {...props} rows={rows} /> : <input {...props} type={type} inputMode={inputMode} />
}

function PercentEditor({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(value)
  const [prev, setPrev] = useState(value)
  if (prev !== value) {
    setPrev(value)
    setDraft(value)
  }
  const commit = (v = draft) => v !== value && onCommit(v)
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={draft}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={() => commit()}
        onKeyUp={() => commit()}
        onBlur={() => commit()}
        className="h-1.5 flex-1 cursor-pointer accent-(--accent)"
        aria-label="Porcentagem concluída"
      />
      <div className="relative w-20">
        <input
          value={draft}
          inputMode="numeric"
          onChange={(e) => setDraft(Math.min(100, Math.max(0, Math.round(toNumber(e.target.value) || 0))))}
          onBlur={() => commit()}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          className={cx(inputClass, 'pr-6 text-right tabular-nums')}
        />
        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-fg-subtle">%</span>
      </div>
    </div>
  )
}

function ResourceEditor({ uid, assigned }: { uid: number; assigned: number[] }) {
  const resources = useStore((s) => s.resources)
  const { update, addResource } = useStore.getState()
  const { resByUid } = useView()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const q = normalizeText(query.trim())
  const options = resources
    .filter((r) => !assigned.includes(r.uid) && (!q || normalizeText(r.name).includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, 8)
  const exact = resources.some((r) => normalizeText(r.name) === q)
  const items: { label: ReactNode; pick: () => void }[] = [
    ...options.map((r) => ({ label: r.name, pick: () => assign(r.uid) })),
    ...(q && !exact ? [{ label: <span>Adicionar “<strong className="font-medium">{query.trim()}</strong>”</span>, pick: () => assign(addResource(query)) }] : []),
  ]

  function assign(resUid: number) {
    update(uid, { resources: [...assigned, resUid] })
    setQuery('')
    setActive(0)
  }

  return (
    <div>
      {assigned.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {assigned.map((r) => (
            <span key={r} className="inline-flex items-center gap-1 rounded-full border border-line bg-muted py-0.5 pr-1 pl-2.5 text-[12.5px]">
              {resByUid.get(r)?.name ?? `Recurso ${r}`}
              <button
                type="button"
                aria-label="Remover"
                onClick={() => update(uid, { resources: assigned.filter((x) => x !== r) })}
                className="rounded-full p-0.5 text-fg-subtle hover:bg-line hover:text-fg"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="relative">
        <input
          value={query}
          placeholder="Adicionar responsável…"
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setActive((a) => Math.min(items.length - 1, a + 1))
            else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1))
            else if (e.key === 'Enter' && items[active]) {
              e.preventDefault()
              items[active].pick()
            } else if (e.key === 'Escape') setOpen(false)
          }}
          className={inputClass}
        />
        {open && items.length > 0 && (
          <div className="absolute inset-x-0 top-full z-30 mt-1 rounded-xl border border-line bg-surface p-1 shadow-lg shadow-black/5">
            {items.map((item, k) => (
              <button
                key={k}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(k)}
                onClick={item.pick}
                className={cx('flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[13px]', k === active && 'bg-hover')}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function PredecessorEditor({ uid, links }: { uid: number; links: Link[] }) {
  const tasks = useStore((s) => s.tasks)
  const update = useStore((s) => s.update)
  const { rows, idByUid } = useView()

  // Tasks that cannot become predecessors: itself, its ancestors and descendants,
  // current predecessors and anything that already depends on it (would create a loop).
  const candidates = useMemo(() => {
    const row = rows.find((r) => r.task.uid === uid)!
    const blocked = new Set<number>([uid, ...links.map((l) => l.uid)])
    for (let j = row.index + 1; j < row.end; j++) blocked.add(rows[j].task.uid)
    for (let p = row.parent; p >= 0; p = rows[p].parent) blocked.add(rows[p].task.uid)
    const successors = new Map<number, number[]>()
    for (const t of tasks) for (const l of t.predecessors) successors.set(l.uid, [...(successors.get(l.uid) ?? []), t.uid])
    const queue = [uid]
    while (queue.length) {
      for (const s of successors.get(queue.pop()!) ?? []) {
        if (!blocked.has(s)) {
          blocked.add(s)
          queue.push(s)
        }
      }
    }
    return rows.filter((r) => !blocked.has(r.task.uid))
  }, [rows, tasks, uid, links])

  const successorsOf = rows.filter((r) => r.task.predecessors.some((l) => l.uid === uid))
  const nameOf = (u: number) => tasks.find((t) => t.uid === u)?.name ?? '?'
  const set = (next: Link[]) => update(uid, { predecessors: next })

  return (
    <div>
      {links.length > 0 && (
        <div className="mb-2 divide-y divide-line rounded-lg border border-line">
          {links.map((l, k) => (
            <div key={l.uid} className="flex items-center gap-2 px-2.5 py-1.5">
              <span className="w-7 shrink-0 text-fg-subtle tabular-nums">{idByUid.get(l.uid)}</span>
              <span className="min-w-0 flex-1 truncate" title={nameOf(l.uid)}>
                {nameOf(l.uid)}
              </span>
              <select
                value={l.type}
                title={LINK_NAMES[l.type]}
                onChange={(e) => set(links.map((x, j) => (j === k ? { ...x, type: e.target.value as LinkType } : x)))}
                className="h-7 rounded-md border border-line bg-surface px-1 text-[12px] text-fg outline-none focus:border-accent"
              >
                {(Object.keys(LINK_NAMES) as LinkType[]).map((t) => (
                  <option key={t} value={t}>
                    {LINK_NAMES[t].match(/\((.+)\)/)![1]}
                  </option>
                ))}
              </select>
              <LagInput value={l.lagDays} onCommit={(lagDays) => set(links.map((x, j) => (j === k ? { ...x, lagDays } : x)))} />
              <button
                type="button"
                aria-label="Remover dependência"
                onClick={() => set(links.filter((_, j) => j !== k))}
                className="rounded p-1 text-fg-subtle hover:bg-hover hover:text-fg"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="relative">
        <Plus className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
        <select
          value=""
          onChange={(e) => {
            const v = Number(e.target.value)
            if (v) set([...links, { uid: v, type: 'FS', lagDays: 0 }])
          }}
          className={cx(inputClass, 'appearance-none pl-8 text-fg-muted')}
        >
          <option value="">Adicionar predecessora…</option>
          {candidates.map((r) => (
            <option key={r.task.uid} value={r.task.uid}>
              {r.index + 1} · {' '.repeat((r.task.level - 1) * 2)}
              {r.task.name}
            </option>
          ))}
        </select>
      </div>
      {links.length > 0 && <p className="mt-1.5 text-[11.5px] text-fg-subtle">TI = término-início · II = início-início · TT = término-término · IT = início-término. Latência em dias úteis.</p>}
      {successorsOf.length > 0 && (
        <p className="mt-3 text-[12px] text-fg-muted">
          <span className="text-fg-subtle">Sucessoras: </span>
          {successorsOf.map((r) => `${r.index + 1} ${r.task.name}`).join(' · ')}
        </p>
      )}
    </div>
  )
}

function LagInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value).replace('.', ','))
  const [prev, setPrev] = useState(value)
  if (prev !== value) {
    setPrev(value)
    setDraft(String(value).replace('.', ','))
  }
  const commit = () => {
    const n = toNumber(draft)
    if (draft.trim() === '' || !Number.isFinite(n)) setDraft(String(value).replace('.', ','))
    else if (n !== value) onCommit(n)
  }
  return (
    <div className="relative w-14 shrink-0" title="Latência (dias)">
      <input
        value={draft}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        className="h-7 w-full rounded-md border border-line bg-surface pr-4 pl-1.5 text-right text-[12px] tabular-nums outline-none focus:border-accent"
      />
      <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[11px] text-fg-subtle">d</span>
    </div>
  )
}

