# Frogpond

A Vue 3, TypeScript, and Vite proof of concept for a calmer Chrome or Edge new tab, inspired by Momentum. Landscape photography fills the screen, the clock stays central, and multiple to-do lists keep everyday tasks close by.

## Run locally

Use Node.js 22.18+ in the Node 22 release line, or Node.js 24.12+.

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. This previews the same interface used by the extension. Local preview and the installed extension have separate browser storage.

## Install as your new tab

```sh
npm run build
```

1. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select this project's **`dist`** directory.
4. Open a new tab. If the browser asks whether to keep the change, accept it.

After changing the source, build again and click **Reload** on the extension's card. Open a fresh new tab to see the update. Removing or disabling Frogpond restores the browser's usual new-tab behavior. Another new-tab extension can compete with this one, so enable only the one you want to use. Chrome does not allow extensions to replace the incognito new-tab page.

The extension uses Manifest V3 and requests no browser permissions. See the official [Chrome page override documentation](https://developer.chrome.com/docs/extensions/develop/ui/override-chrome-pages) and [Edge sideloading instructions](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading).

## Baseline features

- High-resolution landscape backgrounds change with your local calendar date. Photo details show the place, photographer, source, and license.
- A local-time clock supports 12-hour and 24-hour display, optional seconds, and a greeting.
- Create, rename, and delete multiple to-do lists. Add, edit, complete, and remove tasks.
- Settings control clock placement, to-do placement, background dimming, and optional interface elements.
- Tasks and settings persist in `localStorage` and update between open tabs of the same origin.

The initial photo provider cycles through eight curated, bundled photographs, repeating every eight days. It does not fetch a new photograph from a live service every day. Bundling keeps the baseline usable offline and requires no API key. Photo provenance is recorded in [background credits](public/backgrounds/CREDITS.md).

Data is stored in this browser profile on this device. There is no account, server, or cloud sync. Treat clearing site data or uninstalling the extension as removing its saved tasks and settings.

## Validate

```sh
npm run check
```

`npm run check` runs the tests and production build. The build also checks TypeScript and verifies the extension artifact. You can run `npm test` or `npm run typecheck` individually during development.

Tests cover saved state, daily photo selection, list and task interactions, clock and layout preferences, photo details, and panel focus behavior. The extension verifier inspects the production manifest, entry point, bundled scripts and styles, icon dimensions, and background assets. Loading the built `dist` folder in Chrome and Edge is the final check for browser-specific extension behavior.

## Extend the project

The interface is split into Vue components, reusable composables, and a photo service:

| Location | Responsibility |
| --- | --- |
| `src/App.vue` | Page composition and placement of the clock, lists, photo details, and settings |
| `src/components/` | Individual interface elements |
| `src/composables/useWorkspace.ts` | Versioned settings, list/task actions, and persistence |
| `src/composables/useClock.ts` | Local time, date, and greeting |
| `src/services/photos.ts` | Photo metadata and deterministic daily selection |
| `src/types.ts` | Shared state types |
| `public/manifest.json` | Chrome/Edge extension configuration |

To add a widget, create a Vue component in `src/components`, add it to `App.vue`, and add typed persisted preferences only if it needs them. Existing placement settings are presets; arbitrary drag-and-drop layout is a future enhancement.

To expand photography, add verified photos and attribution to the catalog. A future live provider can replace the selection service with a fetched daily photo plus a bundled fallback. Keep provider credentials out of shipped browser code; services requiring a secret need a server-side proxy.

Other possible next steps include import/export, keyboard shortcuts, recurring tasks, and additional widgets. Keep each feature isolated so the new tab stays fast and quiet.
