import { useEffect, type ReactNode } from 'react'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import * as SystemUI from 'expo-system-ui'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AuthProvider, useAuth } from '@/auth/AuthProvider'
import { colors } from '@/theme'
import { backgroundLocation, reconcileTracking } from '@/location/install'

SplashScreen.preventAutoHideAsync().catch(() => undefined)

function SplashGate({ children }: { children: ReactNode }) {
  const auth = useAuth()
  useEffect(() => {
    if (auth.ready) void SplashScreen.hideAsync()
  }, [auth.ready])
  return children
}

export default function RootLayout() {
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.bg)
    void backgroundLocation
    void reconcileTracking()
  }, [])
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <SplashGate>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }} />
        </SplashGate>
      </AuthProvider>
    </SafeAreaProvider>
  )
}
