import * as Haptics from 'expo-haptics'

export async function playAlert(kind: 'warning' | 'danger' | 'success') {
  if (kind === 'danger') await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
  else if (kind === 'warning') await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
  else await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
}

export async function tapFeedback() {
  await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
}
