# Contributing to ServeTime

Start with a meal someone is trying to cook. A useful bug report gives the dishes, serving time, kitchen settings, steps to reproduce, expected result and actual result. For a timer problem, include when you started cooking and any adjustments you made.

[GitHub issues](https://github.com/IoannisZempe/servetime-app/issues) and pull requests are public. Use sample meals and remove personal information from screenshots and logs. For a private note to the hosted app’s owner, use **Feedback** in the planner. Keep sensitive details and credentials out of both channels.

## Run a local copy

1. Install Node.js 22.13 or newer. The test workflow uses Node.js 22.13.1 on Linux and Windows.
2. [Fork ServeTime](https://github.com/IoannisZempe/servetime-app/fork) and replace `YOUR-USERNAME` below with your GitHub username.
3. Clone your fork and create a branch for one change.

```sh
git clone https://github.com/YOUR-USERNAME/servetime-app.git
cd servetime-app
git switch -c improve-timer-labels
npm start
```

Open [the local planner](http://127.0.0.1:43127/). The server uses built-in Node modules. You can start without installing packages, creating an account or configuring secrets.

The local server builds the browser files on startup. Restart it after editing files. Close all open ServeTime tabs and reopen the planner so the offline cache can switch versions. If you clear site data, you also clear your local meals and privacy preference.

[Local insights](http://127.0.0.1:43127/insights) shows usage and feedback for your copy. Anyone who can access that local address can see the reports. Keep the development server on loopback and use synthetic feedback. The SQLite database lives under `.local-data/`.

## Find the relevant code

| Area                                           | Start here                                                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------- |
| Scheduling, recipe matching and saved state    | `public/planner.js`, `public/dishes.js`, `public/session.js`                     |
| Planner UI, device features and voice commands | `public/app.js`, `public/device.js`, `public/voice.js`                           |
| Menu photo recognition and text cleanup        | `public/menu-reader.js`, `public/menu-text.js`, `scripts/ocr-assets.mjs`         |
| Recipe import and server requests              | `worker/index.mjs`, `worker/recipe.mjs`, `scripts/recipe-fetch.mjs`              |
| Usage counts, feedback and reports             | `public/beta.js`, `worker/insights.mjs`, `public/insights.js`                    |
| App bundle, offline files and server modes     | `scripts/build.mjs`, `public/sw.js`, `scripts/dev.mjs`, `scripts/production.mjs` |

Edit the source files. The build regenerates `dist/`.

## Keep cooking data private

- Keep meals, timers and photo recognition on the device. Use synthetic photos in tests. Download reader files only when requested, from the same origin. Keep manual entry available when recognition fails or the files are unavailable.
- The optional OCR runtime, models and character table live in `ocr/v1/`. The Node server streams an explicit list of assets, and the service worker caches them separately. When changing a file, use a new versioned path and update the worker, server allowlist, cache and tests together. Preserve the [ONNX Runtime license](ocr/ONNX-LICENSE.txt), [third-party notices](ocr/ONNX-NOTICES.txt) and [Paddle license](ocr/Paddle-LICENSE.txt).
- Keep activity events free of recipe links, dish names, photos, speech and persistent visitor identifiers. Respect browser privacy signals and the in-app preference. Keep feedback independent of usage sharing and update the [privacy page](public/privacy.html) if behavior changes.
- Keep personal mode free of analytics, feedback and owner reports. Production uses HTTPS, one server instance and a persistent SQLite volume. Test with temporary data and mocked network responses.
- Never commit credentials, environment files, private URLs, databases or real feedback. Check the staged changes before committing.

## Check your change

Add a regression test for a bug or cover the new behavior in `tests/`. Run both commands from the repository root.

```sh
npm test
npm run build
```

For planner changes, try chicken, roast potatoes and vegetables for 7 PM. Add five minutes to an active timer and confirm the remaining schedule updates. Reload the page and check that the active meal survives. For interface changes, check narrow phone and desktop layouts, keyboard navigation and offline behavior.

## Open a pull request

Commit your changes and push the branch to your fork. For the example branch, run `git push -u origin improve-timer-labels`. Open a pull request against `IoannisZempe/servetime-app` on `main`. Describe the problem, what changed and how you tested it. Include phone and desktop screenshots for visual changes when possible.

The protected `main` branch requires a pull request and passing Linux and Windows checks, including for administrators. The checks run the tests and build on both platforms. Merging does not automatically deploy the hosted app. The maintainer releases it separately.
