import { useEffect } from 'react'
import { create } from 'zustand'
import { readPref, writePref } from '../lib/storage'

export type ThemeMode = 'light' | 'dark' | 'system'

export const useTheme = create<{ mode: ThemeMode; setMode: (m: ThemeMode) => void }>((set) => ({
  mode: readPref<ThemeMode>('theme', 'system'),
  setMode: (mode) => {
    writePref('theme', mode)
    set({ mode })
  },
}))

export function useApplyTheme() {
  const mode = useTheme((s) => s.mode)
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = mode === 'dark' || (mode === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [mode])
}
