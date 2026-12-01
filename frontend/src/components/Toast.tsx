import { useEffect } from 'react'
import { AlertCircle, X } from 'lucide-react'
import { useStore } from '../state/store'

export function Toast() {
  const toast = useStore((s) => s.toast)
  const dismiss = useStore((s) => s.dismissToast)
  const undo = useStore((s) => s.undo)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(dismiss, toast.tone === 'error' ? 9000 : 5000)
    return () => clearTimeout(timer)
  }, [toast, dismiss])

  if (!toast) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
      <div
        key={toast.id}
        role="status"
        className="animate-toast pointer-events-auto flex max-w-xl items-center gap-3 rounded-xl bg-[#111827] py-2.5 pr-2 pl-4 text-[13px] text-white shadow-xl dark:bg-[#e6e8ec] dark:text-[#111827]"
      >
        {toast.tone === 'error' && <AlertCircle className="size-4 shrink-0 text-red-400 dark:text-red-600" />}
        <span className="leading-snug">{toast.message}</span>
        {toast.undo && (
          <button
            type="button"
            onClick={() => {
              undo()
              dismiss()
            }}
            className="rounded-md px-2 py-1 font-semibold text-indigo-300 hover:bg-white/10 dark:text-indigo-600 dark:hover:bg-black/5"
          >
            Desfazer
          </button>
        )}
        <button type="button" onClick={dismiss} aria-label="Fechar" className="rounded-md p-1 opacity-60 hover:opacity-100">
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  )
}
