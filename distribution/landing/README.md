# Install page

Static page with four actions:

- Download for iPhone
- Download for Android
- Play in Browser
- Register this iPhone

`config.js` is the committed empty config. Real URLs go in gitignored `config.local.js`, written by `scripts/deployment/render-landing-config.sh`. A button stays disabled until its URL passes the same checks as that script.

Deploy with `scripts/deployment/deploy-landing.sh` after `HUNT_AUTHORIZE_DEPLOY=1`. The script bakes `config.local.js` into the uploaded `config.js` and stages the files outside the git repo. Reuse one `HUNT_LANDING_PROJECT_NAME` so players keep a single link.

Open the page over HTTP. `file://` will not load the config scripts in every browser.
