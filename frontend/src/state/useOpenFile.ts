import { useState } from 'react'
import { convertOnServer } from '../lib/api'
import { NotMspdiError, parseMspdi } from '../lib/mspdi'
import { useStore } from './store'

export const ACCEPTED_FILES = '.mpp,.mpt,.xml,.mpx,.xer,.pmxml,.pp,.planner,.gan,.pod'

/** Opens a project file: MS Project XML is read in the browser, anything else goes through the backend. */
export function useOpenFile(onError?: (message: string) => void) {
  const open = useStore((s) => s.open)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const fail = (e: unknown) => {
    const message = e instanceof Error ? e.message : String(e)
    setError(message)
    onError?.(message)
  }

  const openFile = async (file: File) => {
    setError(null)
    setBusy(file.name)
    try {
      if (/\.xml$/i.test(file.name)) {
        const text = await file.text()
        try {
          open(file.name, text, parseMspdi(text))
          return
        } catch (e) {
          // Other XML formats (e.g. Primavera P6) can still be converted by the backend.
          if (!(e instanceof NotMspdiError)) throw e
        }
      }
      const xml = await convertOnServer(file)
      open(file.name, xml, parseMspdi(xml))
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const openSample = async () => {
    setError(null)
    setBusy('exemplo')
    try {
      const xml = await (await fetch(`${import.meta.env.BASE_URL}exemplo.xml`)).text()
      open('Implantação ERP (exemplo).xml', xml, parseMspdi(xml))
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  return { openFile, openSample, busy, error, setError }
}
