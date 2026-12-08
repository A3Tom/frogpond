# Frogpond agent instructions

These instructions apply throughout this repository. Follow the user's requested scope and preserve unrelated working-tree and staged changes.

## Project intent

Frogpond is a local Vue 3, TypeScript, and Vite new-tab extension for Chrome and Edge. Keep the landscape and central clock prominent, with quiet optional panels and widgets. This is an MVP for personal use: prefer small, usable changes over speculative architecture. Create plans or tickets only when requested.

The current distribution is an unpacked Manifest V3 extension. Data stays in the current browser profile. There is no backend, account system, cloud sync, or marketplace. Do not introduce these as incidental parts of a feature.

## Start with the relevant references

- Read [README.md](README.md) for setup, commands, and current behaviour.
- For plugin or adapter work, read [docs/PLUGIN_AGENT_GUIDE.md](docs/PLUGIN_AGENT_GUIDE.md) and [docs/PLUGIN_AUTHORING.md](docs/PLUGIN_AUTHORING.md). The agent guide includes a complete standalone Vue/Vite starter.
- Treat [src/plugins/sdk.ts](src/plugins/sdk.ts) as the authoritative plugin API. Inspect existing examples before inventing an integration contract.
- When implementing a named feature plan, read its documents under `docs/features/`. Check the actual code for current behaviour; distinguish planned features from implemented APIs.

## Repository map

| Location | Responsibility |
| --- | --- |
| `src/App.vue` | Page composition, host panels, widgets, and plugin integration |
| `src/components/` | Host UI components |
| `src/composables/useWorkspace.ts` | Existing workspace preferences, to-do lists, and persistence |
| `src/composables/useClock.ts` | Clock and local date |
| `src/services/photos.ts` | Bundled photo selection and metadata |
| `src/plugins/` | SDK, catalog loading, lifecycle, scoped storage, and connection broker |
| `examples/` | Independently compiled plugins and demo data source |
| `addons/` | In-repository add-on projects in the pnpm workspace |
| `scripts/addons.mjs` | Local package validation, installation, removal, and restore |
| `public/manifest.json` | Extension configuration and CSP |
| `tests/` | Vitest and Vue interaction tests using jsdom |

## Implementation conventions

- Use TypeScript and Vue single-file components with `<script setup lang="ts">`, following neighbouring code. Keep components focused and reusable stateful behaviour in composables or the existing service layer.
- Respect strict TypeScript settings. Validate persisted data and external JSON at runtime; a type assertion does not validate a payload. Prefer type-only imports for SDK contracts.
- Reuse existing styles and components. Keep controls accessible, inputs labelled, and loading, empty, and recoverable error states clear. Check narrow and short viewports when changing layout.
- Preserve stored tasks, settings, plugin payloads, and connection identities when changing persistence. Version new formats and migrate known older formats deliberately. Retain unknown formats rather than silently overwriting them.
- Keep existing dependencies and build tools unless a concrete requirement justifies a change. Avoid unrelated refactors and additional infrastructure.

## Plugin and data-source boundaries

- Build new optional panels, widgets, and integrations as independent packages by default. Packages may live outside this checkout. Installing or updating a compatible package must not require importing it into core or rebuilding Frogpond.
- A plugin owns view content and plugin-specific preferences. Frogpond owns shells, enabling, placement, size choices, and connection selection. A plugin needs a panel or widget; settings alone are insufficient.
- Keep reusable service access in a separate `data-source` package. Support multiple named connections to one source, and multiple plugins sharing a connection. Normal plugins use the SDK's safe connection metadata and query API, never raw credentials or internal host storage keys.
- Keep package IDs stable. Metadata must match the exported factory and mount functions exactly. The implemented API is version 1; there is no published SDK package or automatic discovery of new example directories.
- Bundle each plugin's private Vue runtime and precompile templates. Pass plain JSON and callbacks across the SDK boundary, not Vue refs or host components. Mount only inside the supplied element.
- Dispose each view's Vue app, subscriptions, listeners, and consumer requests. Honour abort signals and ignore late results. A panel and widget may coexist, and each open tab has its own activation. Source instances must handle different connections without a singleton current-account state.
- Reuse broker caching and request sharing. Fetch on demand and offer explicit refresh when useful; do not add polling by default. Render ordinary query failures per connection, retain usable stale data, and validate response shapes. Use `view.reportError` for fatal view failures.
- Keep custom CSS within `[data-plugin="your.package-id"]` and use the documented `fp-*` classes. Preserve the host's layout and focus handling.
- These are trusted local packages, not a hostile-code sandbox. Keep credentials out of results, logs, errors, and package files. Browser-local secret storage is not an encrypted vault.

## Commands

Use the supported Node versions and the pnpm version pinned in `package.json`. Install dependencies for core and the add-on workspace packages from the repository root.

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install repository dependencies |
| `pnpm run dev` | Preview core UI on the Vite development server |
| `pnpm run typecheck` | Check core and test TypeScript |
| `pnpm run test` | Run existing Vitest tests |
| `pnpm run build` | Typecheck, build core, restore local packages, and verify extension output |
| `pnpm run check` | Run tests and the complete core build |
| `pnpm run examples:build` | Typecheck and independently build the four included examples |
| `pnpm run examples:build pinned-links` | Build one supported example after the example typecheck |
| `pnpm run addons:build` | Build the examples and add-on workspace packages |
| `pnpm --filter "./addons/curated-links" run build` | Build one workspace add-on |
| `pnpm run addons:install /absolute/path/to/package/dist` | Install or update a compiled local package |
| `pnpm run addons:list` | List durable local packages |
| `pnpm run addons:remove package.id` | Remove a package while retaining browser-saved data |
| `pnpm run addons:restore` | Restore installed packages into an existing core build |
| `node scripts/verify-extension.mjs` | Verify the built extension, including installed packages |
| `pnpm run preview` | Preview the built output with its installed catalog |

The example build script has a fixed list of supported names. Give a new independent plugin its own build as described in the agent guide.

## Verification proportional to the change

- For core changes, run `pnpm run check`. Add focused behavioural coverage for meaningful new logic or regressions; reuse the existing test setup.
- For package-only changes, run that package's typecheck/build and verify the installed artifact. Build affected repository examples with `examples:build`. A plugin iteration does not need a core rebuild or a duplicate broker/lifecycle test suite.
- For documentation-only changes, check links, commands, and examples. Run a documented starter when adding or changing executable instructions; the core test suite is unnecessary for prose changes.
- Check extension-specific behaviour by loading `dist` unpacked, reloading its extension card, and opening a fresh new tab. Enable packages and widgets in **Customize**. Exercise changed views, data retention, cleanup, and relevant failure cases. For shared adapters, check two connections and shared consumers.
- The development server uses an empty catalog. Preview has separate browser storage; neither a Vite preview nor jsdom alone proves extension CSP or browser permissions. State which browsers were actually checked and report unavailable checks plainly.
- Keep checks small and useful. Do not add a new end-to-end platform or exhaustive test matrix for a simple widget. Once relevant checks pass, finish the task.

## Local files and extension constraints

- Preserve private packages under the gitignored `.frogpond-addons/packages/` store. `dist/addons/` and its catalog are generated by the installer. Do not hand-edit them or commit private packages, tokens, generated output, or personal browser data. `public/addons/catalog.json` is the tracked empty baseline.
- A core build recreates `dist` and automatically restores durable packages. Do not delete the durable store to fix a build or clear browser data to resolve a schema issue.
- Keep executable code local and precompiled. No CDN scripts, remote module imports, `eval`, `new Function`, or runtime template compilation. The current manifest requests no browser permissions; a package cannot grant itself permissions through its metadata.
- For a real provider integration, identify its authentication and browser access requirements explicitly. Keep manifest changes narrowly tied to that feature; do not add broad permissions or weaken CSP to make a dependency work.
- Preserve photo attribution and licensing metadata when changing backgrounds.

Finish by describing the user-visible change, relevant files or installation steps, checks performed, and any concrete remaining limitation. Update the authoring documentation when changing the SDK or package format.
