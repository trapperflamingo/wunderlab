# Contributing to WunderLab

Thank you for helping. You don't need to be a programmer: clear bug reports and
ideas from the grow room are just as useful.

## Bugs and ideas

Open an issue and say what you did, what happened and what you expected. A
screenshot helps. **Don't attach a backup file:** it holds your whole lab.

## Code

1. For anything big, open an issue first so we can agree on the approach.
2. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), at least "Rules worth
   knowing".
3. Run the checks before you open a pull request:

```sh
npx prettier --check .
npm run typecheck
npm test
npx playwright install chromium   # once
npm run test:e2e
cd src-tauri && cargo test
```

To find the place in the code from a problem report, save it to a file and run
`node tools/find-in-source.mjs report.txt` on the version it names.

Add a test for a bug you fix. Screen text is in plain words and sentence case.

## License of contributions

You keep the copyright to what you contribute, and license it under the
project's license, AGPL-3.0-or-later. You also allow the project's maintainer to
distribute it, as part of WunderLab, through app stores whose terms conflict
with that license (such as Apple's). The source stays available under the AGPL.
Only contribute work you have the right to share this way.
