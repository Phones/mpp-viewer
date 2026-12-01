import { del, get, set } from 'idb-keyval'
import type { Resource, Task } from './types'

// The current session is kept in IndexedDB so a page refresh never loses edits.

export interface SavedSession {
  fileName: string
  originalXml: string
  tasks: Task[]
  resources: Resource[]
  nextUid: number
  dirty: boolean
  savedAt: number
}

const KEY = 'mpp-viewer:session'

export async function loadSession(): Promise<SavedSession | undefined> {
  try {
    return await get<SavedSession>(KEY)
  } catch {
    return undefined
  }
}

export async function saveSession(session: SavedSession): Promise<void> {
  try {
    await set(KEY, session)
  } catch {
    // Storage unavailable (private mode, quota): the app keeps working without it.
  }
}

export async function clearSession(): Promise<void> {
  try {
    await del(KEY)
  } catch {
    // ignore
  }
}

export function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`mpp-viewer:${key}`)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writePref(key: string, value: unknown) {
  try {
    localStorage.setItem(`mpp-viewer:${key}`, JSON.stringify(value))
  } catch {
    // ignore
  }
}
