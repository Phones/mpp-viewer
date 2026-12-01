import { useEffect } from 'react'
import { Header } from './components/Header'
import { Toast } from './components/Toast'
import { Toolbar } from './components/Toolbar'
import { Welcome } from './components/Welcome'
import { Workspace } from './components/Workspace'
import { saveSession } from './lib/storage'
import { useStore } from './state/store'
import { useApplyTheme } from './state/theme'
import { ViewProvider } from './state/view'

export default function App() {
  useApplyTheme()
  const hasDoc = useStore((s) => s.doc !== null)
  return (
    <>
      {hasDoc ? <Editor /> : <Welcome />}
      <Toast />
    </>
  )
}

function Editor() {
  useAutosave()
  return (
    <ViewProvider>
      <div className="flex h-full flex-col">
        <Header />
        <Toolbar />
        <Workspace />
      </div>
    </ViewProvider>
  )
}

/** Keeps the session in IndexedDB so a refresh or a closed tab never loses edits. */
function useAutosave() {
  const doc = useStore((s) => s.doc)
  const tasks = useStore((s) => s.tasks)
  const resources = useStore((s) => s.resources)
  const nextUid = useStore((s) => s.nextUid)
  const dirty = useStore((s) => s.dirty)
  useEffect(() => {
    if (!doc) return
    const timer = setTimeout(() => {
      saveSession({ fileName: doc.fileName, originalXml: doc.originalXml, tasks, resources, nextUid, dirty, savedAt: Date.now() })
    }, 500)
    return () => clearTimeout(timer)
  }, [doc, tasks, resources, nextUid, dirty])
}
