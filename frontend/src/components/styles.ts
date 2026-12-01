import type { Status } from '../lib/types'

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(' ')
}

export const inputClass =
  'h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[13px] text-fg outline-none transition-colors placeholder:text-fg-subtle hover:border-line-strong focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-60'

export const STATUS_DOT: Record<Status, string> = {
  todo: 'bg-st-todo',
  progress: 'bg-st-progress',
  done: 'bg-st-done',
  late: 'bg-st-late',
}
