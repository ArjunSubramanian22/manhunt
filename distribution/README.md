# Distribution

This directory is the internal-distribution setup for tomorrow's game. It does not change the Next.js app, `package.json`, or game logic.

| Path | Role |
| --- | --- |
| `proposed/` | Config for the integration agent to review and merge into the Expo app. Inactive until copied. |
| `landing/` | Static install page. Download buttons read URLs from config and stay off while those URLs are empty. |
| `env.example` | Variable names. Values stay in the shell. |
| `install-urls.example.json` | Empty URL record. Fill nothing in git. |
| `out/` | Local export and build output. Gitignored. |

Operator commands: [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md).

Player steps: [docs/INSTALLATION.md](../docs/INSTALLATION.md).

Timed list: [docs/RELEASE_CHECKLIST.md](../docs/RELEASE_CHECKLIST.md).
