import * as Notifications from 'expo-notifications'
import { reconcileTracking } from './service.native'

export const backgroundLocation = 'native'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

export { reconcileTracking }
