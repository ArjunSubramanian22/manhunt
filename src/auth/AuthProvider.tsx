import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { isConfigured } from '@/env'
import { getSupabase } from '@/lib/supabase'
import { usePreferences } from '@/store/preferences'

type AuthValue = { ready: boolean; userId: string | null; error: string | null }

const AuthContext = createContext<AuthValue>({ ready: false, userId: null, error: null })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<AuthValue>({ ready: !isConfigured(), userId: null, error: null })
  const loadPreferences = usePreferences((state) => state.load)

  useEffect(() => {
    void loadPreferences()
    if (!isConfigured()) return
    let live = true
    ;(async () => {
      const supabase = getSupabase()
      const existing = await supabase.auth.getSession()
      if (!existing.data.session) {
        const signed = await supabase.auth.signInAnonymously()
        if (signed.error) throw signed.error
      }
      const session = await supabase.auth.getSession()
      if (live) setValue({ ready: true, userId: session.data.session?.user.id ?? null, error: null })
    })().catch((error: Error) => {
      if (live) setValue({ ready: true, userId: null, error: error.message })
    })
    return () => {
      live = false
    }
  }, [loadPreferences])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
