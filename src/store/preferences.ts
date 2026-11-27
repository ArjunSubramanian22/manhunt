import { create } from 'zustand'
import { kv } from '@/storage/kv'

export type Preferences = {
  nickname: string
  avatar: string
  sound: boolean
  haptics: boolean
}

const KEY = 'hunt.preferences'
const fallback: Preferences = { nickname: '', avatar: 'wolf', sound: true, haptics: true }

type PreferenceStore = Preferences & {
  loaded: boolean
  load: () => Promise<void>
  update: (patch: Partial<Preferences>) => Promise<void>
}

export const usePreferences = create<PreferenceStore>((set, get) => ({
  ...fallback,
  loaded: false,
  load: async () => {
    const raw = await kv.getItem(KEY)
    if (!raw) {
      set({ loaded: true })
      return
    }
    try {
      const parsed = JSON.parse(raw) as Partial<Preferences>
      set({ ...fallback, ...parsed, loaded: true })
    } catch {
      set({ loaded: true })
    }
  },
  update: async (patch) => {
    const next = { nickname: get().nickname, avatar: get().avatar, sound: get().sound, haptics: get().haptics, ...patch }
    set(next)
    await kv.setItem(KEY, JSON.stringify(next))
  },
}))
