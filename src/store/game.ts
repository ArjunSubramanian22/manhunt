import { create } from 'zustand'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { GameError, getGameState } from '@/api/game'
import type { GameState } from '@/domain'
import { serverOffsetMs } from '@/lib/time'
import { getSupabase } from '@/lib/supabase'
import { isConfigured } from '@/env'
import { shouldAcceptState, shouldReplaceScheduledRefresh } from './stateOrder'

type GameStore = {
  code: string | null
  state: GameState | null
  error: string | null
  connected: boolean
  lastSyncAt: number | null
  offsetMs: number
  loading: boolean
  start: (code: string) => () => void
  refresh: () => Promise<void>
  apply: (state: GameState) => void
  clearError: () => void
}

let requestId = 0
let timer: ReturnType<typeof setTimeout> | null = null
let channel: RealtimeChannel | null = null
let activeCode: string | null = null
let lastRefreshAt = 0
let refreshDueAt = 0

function clearTimer() {
  if (timer) clearTimeout(timer)
  timer = null
}

export const useGameStore = create<GameStore>((set, get) => ({
  code: null,
  state: null,
  error: null,
  connected: false,
  lastSyncAt: null,
  offsetMs: 0,
  loading: false,
  clearError: () => set({ error: null }),
  apply: (state) => {
    const current = get().state
    if (
      !shouldAcceptState(
        current ? { code: current.game.code, serverNow: current.serverNow } : null,
        { code: state.game.code, serverNow: state.serverNow },
        activeCode,
      )
    ) {
      return
    }
    set({
      state,
      code: state.game.code,
      error: null,
      loading: false,
      lastSyncAt: Date.now(),
      offsetMs: serverOffsetMs(state.serverNow, Date.now()),
    })
  },
  refresh: async () => {
    const code = activeCode
    if (!code || !isConfigured()) return
    const id = ++requestId
    try {
      let state: GameState
      try {
        state = await getGameState(code)
      } catch (error) {
        const message = error instanceof GameError ? error.message : ''
        if (!/deadlock/i.test(message)) throw error
        state = await getGameState(code)
      }
      if (id !== requestId || activeCode !== code) return
      get().apply(state)
      set({ connected: true })
    } catch (error) {
      if (id !== requestId || activeCode !== code) return
      const message = error instanceof GameError ? error.message : 'Connection problem. Retrying.'
      set({ error: message, connected: false })
    }
  },
  start: (code) => {
    activeCode = code.toUpperCase()
    requestId += 1
    clearTimer()
    if (channel) {
      void getSupabase().removeChannel(channel)
      channel = null
    }
    set({ code: activeCode, loading: true, error: null, state: null })

    const schedule = (delay: number) => {
      const due = Date.now() + delay
      if (!shouldReplaceScheduledRefresh(Boolean(timer), refreshDueAt, due, Date.now())) return
      refreshDueAt = due
      clearTimer()
      timer = setTimeout(async () => {
        timer = null
        const started = Date.now()
        if (started - lastRefreshAt > 700) {
          lastRefreshAt = started
          await get().refresh()
        }
        if (activeCode !== code.toUpperCase()) return
        const state = get().state
        const waitingOnMe = state?.pendingTags.some(
          (tag) => tag.runnerMemberId === state.me.memberId && tag.status === 'pending',
        )
        const playing = state?.game.phase === 'head_start' || state?.game.phase === 'active' || state?.game.phase === 'paused'
        const nextDelay = waitingOnMe ? 1200 : playing ? 3000 + Math.random() * 1500 : 4000
        schedule(nextDelay)
      }, delay)
    }

    schedule(Math.random() * 400)

    if (isConfigured()) {
      channel = getSupabase()
        .channel(`hunt-${activeCode}-${Date.now()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, () => schedule(400))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'game_events' }, () => schedule(250))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tag_requests' }, () => schedule(250))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'join_requests' }, () => schedule(400))
        .subscribe((status) => {
          if (activeCode === code.toUpperCase()) set({ connected: status === 'SUBSCRIBED' })
        })
    }

    return () => {
      if (activeCode === code.toUpperCase()) {
        activeCode = null
        clearTimer()
        if (channel) {
          void getSupabase().removeChannel(channel)
          channel = null
        }
      }
    }
  },
}))
