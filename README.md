# WunderLab

A free, open source lab tracker for mushroom growers: strains, cultures,
recipes, batches and their lineage, harvests, stock, reminders, photos and
notes. Log in the lab, review and analyze at your desk.

- **Works offline.** Your lab stays on your own device, and there is no account.
- **Traces problems.** Mark a batch contaminated and see which relatives may be
  at risk.
- **Fits your lab.** Your own stages, batch codes, reminders and fields, in
  metric or imperial units.
- **Your data is yours.** Import from and export to Excel or CSV, with
  automatic backups.

**Status:** early (0.1.0). The desktop app runs on Linux. Mac, Windows and
iPhone versions are planned but not built yet. Keep backups.

## Get it

Download the newest version from
[Releases](https://github.com/trapperflamingo/wunderlab/releases). On Arch,
CachyOS and most others take the `.AppImage`, make it executable and open it; on
Ubuntu, Debian and Mint the `.deb`; on Fedora and openSUSE the `.rpm`. If none is
listed yet, run it from source.

The app can check once a day whether a newer version is out. It asks you first,
and sends nothing from your lab.

## Run it from source

You need Node.js 22 or newer, Rust, and
[Tauri's Linux packages](https://tauri.app/start/prerequisites/). On Arch or
CachyOS:

```sh
sudo pacman -S --needed webkit2gtk-4.1 base-devel curl wget file openssl \
  appmenu-gtk-module libappindicator-gtk3 librsvg nodejs npm rustup
rustup default stable
```

Then:

```sh
npm install
npx tauri dev      # opens the app and reloads as you edit
npx tauri build    # packages in src-tauri/target/release/bundle/
```

Your lab is kept in `~/.local/share/app.wunderlab.desktop/`.

`npm run build` makes a web version in `dist/`. Opened in an ordinary browser,
it keeps data only until the tab closes.

## Improve it

Bug reports, ideas and code are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md); [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
explains how the app is put together. Please report security problems
privately, as described in [SECURITY.md](SECURITY.md).

## License

Copyright (C) 2026 Trapper Flamingo and the WunderLab contributors.

WunderLab is free software: you can redistribute it and/or modify it under the
terms of the GNU Affero General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. It comes without any warranty. See [LICENSE](LICENSE).

In short: use it, change it and share it. If you distribute your version, or let
others use it over a network, give them its source code under the same license.

The libraries it uses keep their own licenses. Many icons come from
[Lucide](https://lucide.dev) (ISC) and [Feather](https://feathericons.com)
(MIT); see [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md).
