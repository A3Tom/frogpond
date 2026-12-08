# Frogpond

**A calmer new tab for Chrome and Edge.**

Daily landscapes. A big clock. Your to-do lists, a click away. Optional add-ons for links, repositories, and pipelines.

![Frogpond new tab with a central clock over Lago di Braies in the Dolomites](docs/screenshots/new-tab.jpg)

## Get started

You'll need **Node.js 22.18+ (22.x) or 24.12+**, pnpm, and Chrome or Edge. Use the pnpm version pinned in [package.json](package.json).

```sh
git clone https://github.com/A3Tom/frogpond.git
cd frogpond
pnpm install --frozen-lockfile
pnpm run build
```

1. Open `chrome://extensions` or `edge://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this repo's **`dist`** folder.
4. Open a new tab. Accept the new-tab change if prompted.

Prefer a packaged ZIP? See [release builds and installation](docs/RELEASES.md).

## Make it yours

Open **Customize** to set your name, clock, layout, and background dimming. Open **To-do** to keep separate lists for work, home, or today.

![Frogpond with the to-do panel open, showing a Today list with example tasks](docs/screenshots/todos.jpg)

Your settings and tasks stay in this browser profile. No account or cloud sync. The bundled landscapes, clock, and tasks work offline.

Want more? Add [Links](addons/curated-links/README.md), [Repositories and Pipelines](addons/repository-activity/README.md), [Azure Resources](addons/azure-resources/README.md), or [Fuzzy Find](addons/fuzzy-finder/README.md), then enable them in **Customize**.

## Working on Frogpond?

Run `pnpm run dev` for a local preview and `pnpm run check` to validate changes. Preview and extension storage are separate. After core changes, run `pnpm run build`, click **Reload** on the extension card, and open a fresh tab.

- [Using Frogpond, settings, and backups](docs/USAGE.md)
- [Development and installing add-ons](docs/DEVELOPMENT.md)
- [Build and distribute release ZIPs](docs/RELEASES.md)
- [Write a plugin](docs/PLUGIN_AUTHORING.md) · [Guide for coding agents](docs/PLUGIN_AGENT_GUIDE.md)
- [Photo credits](public/backgrounds/CREDITS.md)
