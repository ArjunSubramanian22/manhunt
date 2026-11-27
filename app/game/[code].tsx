import { Text } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { GameScreen } from '@/screens/GameScreen'
import { Screen } from '@/components/ui'
import { body } from '@/theme'

export default function GameRoute() {
  const params = useLocalSearchParams<{ code?: string }>()
  const code = typeof params.code === 'string' ? params.code : ''
  if (!code) {
    return (
      <Screen>
        <Text style={[body, { padding: 22 }]}>Missing game code.</Text>
      </Screen>
    )
  }
  return <GameScreen code={code.toUpperCase()} />
}
