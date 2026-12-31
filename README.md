# ServeTime

Plan several dishes around a single serving time. Set the time, choose dishes, and follow the cooking timeline. Extra minutes on one timer move the remaining steps as needed.

## Run locally

Use Node.js 22.13 or newer. From the project folder run

    npm start

Open [ServeTime](http://127.0.0.1:43127/). The server uses built-in Node modules. You can also run `node scripts/dev.mjs` directly. No package installation, credentials or cloud account are required.

Try “Chicken, roast potatoes and vegetables at 7 PM.” Adjust the kitchen settings and times to suit your equipment. Keep the page open for timer sounds and check food for doneness before serving.

## Data on this computer

Recipes and timers stay in the current browser. The app caches its files for offline cooking. Close all tabs and reopen after restarting the server to pick up a new version. Importing a recipe fetches its public HTTPS page. Optional voice input uses your browser’s speech service.

[Local insights](http://127.0.0.1:43127/insights) shows usage estimates and feedback for this copy. The first run creates a SQLite database under `.local-data/`. Usage counts can be turned off in **Feedback → Usage & privacy**. Feedback and usage never go to an external ServeTime instance.

This single-user development server listens on the loopback interface. Anyone on the same machine who can open the local address can see local insights. Keep it local. A hosted deployment needs its own database and a trusted identity provider that replaces incoming identity headers and restricts report access.

## License

ServeTime is released under the [MIT License](LICENSE). The bundled [gifenc](public/assets/gifenc-LICENSE.md) library retains its MIT notice. [DM Sans](public/assets/dmsans-OFL.txt) and [Fraunces](public/assets/fraunces-OFL.txt) retain their SIL Open Font Licenses. The food images were generated for ServeTime.
