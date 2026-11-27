import { useLocalSearchParams } from 'expo-router'
import { GameScreen } from '@/screens/GameScreen'
import { Screen } from '@/components/ui'
import { Text } from 'react-native'

export default function GameRoute() {
  const params = useLocalSearchParams<{ code?: string }>()
  const code = typeof params.code === 'string' ? params.code : ''
  if (!code) {
    return (
      <Screen>
        <Text style={{ color: '#F5F7FA' }}>Missing game code.</Text>
      </Screen>
    )
  }
  return <GameScreen code={code.toUpperCase()} />
}
