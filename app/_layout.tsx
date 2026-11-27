import { useEffect, type ReactNode } from 'react'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useFonts } from 'expo-font'
import * as SplashScreen from 'expo-splash-screen'
import * as SystemUI from 'expo-system-ui'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AuthProvider, useAuth } from '@/auth/AuthProvider'
import { colors } from '@/theme'
import { backgroundLocation, reconcileTracking } from '@/location/install'

SplashScreen.preventAutoHideAsync().catch(() => undefined)

function SplashGate({ fontsReady, children }: { fontsReady: boolean; children: ReactNode }) {
  const auth = useAuth()
  useEffect(() => {
    if (auth.ready && fontsReady) void SplashScreen.hideAsync()
  }, [auth.ready, fontsReady])
  if (!fontsReady) return null
  return children
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    BarlowCondensed: require('../assets/fonts/BarlowCondensed-Bold.ttf'),
    BarlowCondensedMedium: require('../assets/fonts/BarlowCondensed-Medium.ttf'),
    IBMPlexSans: require('../assets/fonts/IBMPlexSans-Regular.ttf'),
    IBMPlexSansMedium: require('../assets/fonts/IBMPlexSans-Medium.ttf'),
    IBMPlexMono: require('../assets/fonts/IBMPlexMono-Medium.ttf'),
  })
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.bg)
    void backgroundLocation
    void reconcileTracking()
  }, [])
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <SplashGate fontsReady={fontsLoaded || Boolean(fontError)}>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }} />
        </SplashGate>
      </AuthProvider>
    </SafeAreaProvider>
  )
}
