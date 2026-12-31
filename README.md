# ServeTime

Plan several dishes around a single serving time. Set the time, choose dishes, and follow the cooking timeline. Extra minutes on one timer move the remaining steps as needed.

## Use or install ServeTime

[Open ServeTime in your browser](https://servetime-kitchen.zempe.chatgpt.site/). No account is needed. The hosted beta accepts optional feedback and records usage estimates. See **Feedback → Usage & privacy** to opt out.

- On [iPhone or iPad](https://support.apple.com/guide/iphone/iphea86e5236/ios), open the link in Safari, tap Share, choose Add to Home Screen, enable Open as Web App if shown, then tap Add.
- On [Android](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid), open the link in Chrome, tap Install app on the dinner screen or use the install option in the browser menu.
- On a computer, use the same link or run your own local copy below.

Open it online once before cooking offline. Recipes and timers stay in the browser profile and site where you created them. Changing hosts does not transfer your meals.

## Run locally

Use Node.js 22.13 or newer. Clone the source or download the ZIP from GitHub and open the extracted folder.

    git clone https://github.com/IoannisZempe/servetime-app.git
    cd servetime-app
    npm start

Open [ServeTime](http://127.0.0.1:43127/). The server uses built-in Node modules. You can also run `node scripts/dev.mjs` directly. No package installation, credentials or cloud account are required.

Try “Chicken, roast potatoes and vegetables at 7 PM.” Times follow your browser locale. Choose °C or °F in Kitchen settings. Serving counts such as “for 4” leave ingredient amounts unchanged. While cooking, you can increase the duration of a running step by voice, for example “Add five minutes to the chicken.” The planner adjusts pending steps around timers in progress. For complex menus, there may be a faster order. Keep the page open for timer sounds and check food for doneness before serving.

## Data on this computer

Recipes and timers stay in the current browser. The app caches its files for offline cooking. Close all tabs and reopen after restarting the server to pick up a new version. Importing a recipe fetches its public HTTPS page. Optional voice input uses your browser’s speech service.

[Local insights](http://127.0.0.1:43127/insights) shows usage estimates and feedback for this copy. The first run creates a SQLite database under `.local-data/`. Usage counts can be turned off in **Feedback → Usage & privacy**. Feedback and usage never go to an external ServeTime instance.

This single-user development server listens on the loopback interface. Anyone on the same machine who can open the local address can see local insights. Keep it local. Recipe downloads use public IPv4 addresses with a new lookup and address check at every redirect. IPv6-only sites require manual entry.

## Test and build

    npm test
    npm run build

The tests use Node’s built-in test runner, an in-memory SQLite database and simulated recipe responses. They also build and check the offline files. A Prettier configuration is included for editors.

## Contribute

[Report a bug or suggest a feature](https://github.com/IoannisZempe/servetime-app/issues). Include the dishes, serving time, kitchen settings, expected result and what happened. Leave out personal data. For code changes, [fork the project](https://github.com/IoannisZempe/servetime-app/fork), clone your fork, create a branch, add a regression test, and run `npm test`. Push the branch to your fork and open a pull request against `main`. For UI changes, include a phone screenshot and desktop screenshot if possible.

## Host an independent copy on Railway

The personal server keeps recipes and timers in each browser and supports recipe links. It disables feedback, analytics and the reports API. It needs no database, account keys or persistent disk. Your hosting provider may charge for running the service.

1. Fork the repository, create a Railway project and connect your fork as a [GitHub service](https://docs.railway.com/deployments/github-autodeploys). Use Node.js 22.13 or newer.
2. Set the [start command](https://docs.railway.com/deployments/start-command) to `npm run serve`. This builds the app at startup and listens on all interfaces using the assigned PORT.
3. [Generate a public domain](https://docs.railway.com/networking/public-networking) and redeploy. The service uses [RAILWAY_PUBLIC_DOMAIN](https://docs.railway.com/variables/reference). For a custom domain, set `SERVETIME_DOMAIN` to the exact lowercase hostname without a scheme, port or path. The server requires a domain before it can start.
4. Open your HTTPS URL, plan a meal and use Install app. Review the hosting account’s usage limits before sharing the link.

On other Node hosts, use the same command with `SERVETIME_DOMAIN` and `PORT` behind an HTTPS proxy that preserves Host and Origin. Keep the service on a dedicated origin, restrict direct access to the application port and apply rate limits at the edge. Imports share a per-process limit of 12 attempts per minute. Do not expose the local preview server.

## Enable feedback and usage estimates on your own Railway service

Use the same GitHub and domain setup as above. Make these changes before enabling the full server.

1. Mount a persistent [Railway volume](https://docs.railway.com/volumes) at `/data`. The server uses the absolute path from `RAILWAY_VOLUME_MOUNT_PATH` for its SQLite database. Run one instance and back up the volume.
2. Generate a unique random password of at least 32 characters with a password manager. Set it in the service’s private variables as `SERVETIME_ADMIN_PASSWORD`. Keep it out of the repository, build scripts and logs. Only run trusted code from a branch you control with access to the production variables.
3. Set the start command to `npm run start:production` and health check path to `/healthz`. Redeploy and open the HTTPS address. Do not expose the unencrypted origin port.
4. Sign in at `/insights` with username `owner` and your password. HTTP Basic authentication requires HTTPS. The browser may remember credentials, so use a separate private browser window on a shared device and close it afterwards. A missing or invalid password disables access to reports.

The full server accepts optional feedback and records usage estimates for your installation. Browser recipes and timers remain on the device. Changing domains starts a separate set of browser data. Share a consistent HTTPS address with users.

## Advanced Worker hosting with a database and owner access

Serve the generated ES module `dist/server/index.js` at the root of a dedicated HTTPS origin using a Worker-compatible runtime. ServeTime handles both the web UI and API routes. Deploy the bundle only. Keep the local database, source and configuration outside the web root.

- For activity and feedback, create a private D1 database and apply the SQL files in `drizzle/` in filename order. Bind it as `DB`. Back up existing data before migrations.
- Reports are denied by default. In a server-side wrapper, call `app.fetch(request, { DB, authorize, clientAddress, getPage })`. The optional `authorize(request)` callback must independently verify owner access. Return `{ status: 200 }` only for the owner. Return status 401 or 403 otherwise, optionally with a same-origin `authPath`. Never accept identity from unverified client headers.
- Supply `clientAddress` from the trusted transport. When missing, requests share a rate limit per route. For multiple instances, configure a shared rate limiter at the edge as well.
- URL imports stay disabled without `getPage(url, options)`. Supply a public-only HTTPS client that checks and pins DNS results or enforces equivalent network restrictions, respects abort signals and leaves redirects manual. Do not pass an unrestricted fetch implementation.
- Forward the original browser Origin on POSTs. Exclude API responses and reports from shared caching. Keep all secrets in your hosting provider’s secret store.

## License

ServeTime is released under the [MIT License](LICENSE). The bundled [gifenc](public/assets/gifenc-LICENSE.md) library retains its MIT notice. [DM Sans](public/assets/dmsans-OFL.txt) and [Fraunces](public/assets/fraunces-OFL.txt) retain their SIL Open Font Licenses. The food images were generated for ServeTime.
