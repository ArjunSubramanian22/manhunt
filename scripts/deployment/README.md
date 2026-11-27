# Deployment scripts

Each build, device, and deploy script prints its command and exits `2` until the matching `HUNT_AUTHORIZE_*` variable is `1`. `print-commands.sh` only prints. `render-landing-config.sh` and `export-web.sh` write local files. `export-web.sh` reads the EAS preview environment when `HUNT_WEB_EXPORT_FROM=eas`.

| Script | Gate | Result |
| --- | --- | --- |
| `print-commands.sh` | none | Prints the command list |
| `register-apple-devices.sh` | `HUNT_AUTHORIZE_APPLE=1` | `eas device:create` |
| `build-ios-adhoc.sh` | `HUNT_AUTHORIZE_BUILD=1` and, for cloud, `HUNT_AUTHORIZE_CLOUD_BUILD=1` | Ad Hoc iOS build |
| `resign-ios.sh` | both build gates | Re-signs an Expo-hosted IPA for new UDIDs |
| `build-android-apk.sh` | same as the iOS build | Signed APK |
| `create-android-keystore.sh` | `HUNT_AUTHORIZE_KEYSTORE=1` | Optional keystore in `$HOME/.hunt` |
| `export-web.sh` | Expo app must exist | `distribution/out/web` |
| `deploy-web.sh` | `HUNT_AUTHORIZE_DEPLOY=1` | Vercel project named `HUNT_WEB_PROJECT_NAME` |
| `render-landing-config.sh` | none | `distribution/landing/config.local.js` |
| `deploy-landing.sh` | `HUNT_AUTHORIZE_DEPLOY=1` | Vercel project named `HUNT_LANDING_PROJECT_NAME` |

The exact commands and the order to run them are in [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md).
