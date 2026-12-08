# Writing Frogpond plugins with an AI coding agent

Use this document as instructions for an agent building a local Frogpond plugin. It describes the implemented **API version 1**, rather than proposed features. The [SDK types](../src/plugins/sdk.ts) are authoritative; the [authoring guide](PLUGIN_AUTHORING.md) explains installation and runtime behaviour in more detail.

Give an agent this document, `src/plugins/sdk.ts`, and your feature request. If it has access to the Frogpond checkout, it can also inspect the linked examples. If it only has access to your private project, copy the SDK file into that project first. There is no published SDK package to install.

## A prompt to give your agent

Replace the placeholders before using this prompt:

```text
Implement a local Frogpond API-v1 plugin using docs/PLUGIN_AGENT_GUIDE.md.

Feature: <what the user should be able to do>
Stable package ID: <for example work.review-queue>
Display name: <name in Customize>
Views: <panel, widget, or both; add settings only if useful>
Project directory: <absolute path; may be outside the Frogpond repository>
Frogpond checkout: <absolute path, used for SDK types and installation>
Data source: <none, an existing source ID/capability, or a separate new adapter>
Acceptance: <a few concrete user-visible outcomes>

Create a separately compiled package. Keep its source and private data local.
Do not import it into Frogpond core or change the core build to register it.
Use the existing host shell, styles, scoped storage, and connection APIs.
Build the package and give me the exact installation command.
Use a short smoke check and focused checks for risky behaviour; no tickets,
new test platform, backend, or broad framework work.
Report what was verified and anything that needs an unpacked-browser check.
```

Follow the user's requested project directory and installation scope. A private plugin can live entirely outside the Frogpond repository. Installing a compiled package is separate from writing it; do not claim it has been installed or browser-tested unless those actions were performed.

## Choose the package boundary

| Requirement | Build |
| --- | --- |
| Local links, notes, or other plugin-owned data | One `kind: "plugin"` package using scoped storage |
| A new view of an existing service connection | One plugin declaring the exact source ID and capability in `requires` |
| A new external service integration | A separate `kind: "data-source"` adapter, plus a plugin that consumes it |
| Two views that should share credentials and fetched data | Separate plugins bound to the same named connection |
| Work and personal accounts for one service | Multiple host-managed connections to the same source; never duplicate the adapter just to add an account |

A plugin can expose a panel, a widget, or both. It must expose at least one of those display views; a settings-only plugin is invalid. Settings are optional configuration content. Frogpond provides enabling, visibility, placement, size selection, the panel shell, and connection selection. The plugin provides only the content inside its allocated element.

For shared search, use the optional API-v1 search contract rather than reading another plugin's storage. A provider adds `"searchable": true` to its metadata and returns `search({ signal, refresh, onUpdate })` from its factory. It returns plain `SearchItem[]` or `{ items, error? }` for partial failures. Optionally call `onUpdate?.(response)` with complete intermediate snapshots, such as broker-cached items or results from connections that finish first, while still returning the final response. Each snapshot replaces this provider's previous items; do not send incremental additions. Items contain `id`, `title`, optional `description`, optional `keywords: string[]`, and optional HTTP(S) `url`; omit the URL to open the provider's panel. Namespace connection-backed IDs by connection ID, validate provider-owned payloads, and use its selected connections and existing broker queries. Retain only usable stale data for still-selected, connected connections at the same revision. Do not add polling or a persisted shared index.

A consumer feature-detects `context.search`, calls `list()` for `{ id, name }` providers, and saves its selected IDs in its own versioned record. Call `query(selectedIds, { signal, refresh?, onUpdate? })` to receive `{ providerId, items, error? }[]`, subscribe to `context.search.subscribe` for changes, and dispose the subscription. `onUpdate(result)` receives each provider's intermediate and final snapshots as they arrive, so fast providers appear while others are loading; replace items for that `providerId`. The promise still returns all final results in requested-provider order. Only enabled, visible providers are available; the host activates them lazily without opening their panel. Keep unavailable selections saved, display per-provider errors, and cancel superseded requests. Open URL-less items with `context.search.open(providerId)`. The host validates and detaches snapshots, rejects invalid updates as a per-provider error, and ignores late updates after completion or cancellation; see the [search response limits](PLUGIN_AUTHORING.md#share-searchable-items).

For a keyboard-driven view, register `view.setFocusHandler?.(() => input.focus())` after its input mounts. The host owns shortcuts configured in Customize and uses the handler after revealing the view; it also guards callbacks after disposal. Do not add global shortcut listeners inside the plugin. A panel can declare `"presentation": "dialog"` for a centered surface without a visible host header or outer container; style separate search-bar and results surfaces inside the supplied element. An always-visible search input can use the existing `clock` widget placement, also without a visible host header. The host dims the surrounding page while the dialog is open or its widget has focus, and handles outside-click/Escape dismissal. Keep widget results out of normal flow so showing them does not shift the clock or footer, and constrain their scroll area to the remaining viewport height. These additions stay within the supplied view element and preserve the host's focus and closing behaviour.

The host also owns **Customize → Plugin hotbar**: users choose panel icons, reorder them, and assign shortcuts. Optional API-v1 preferences `showInHotbar` and `hotbarPosition` control only the launcher; removing it does not disable the plugin or widget. Omitted `hotkey` assigns the visible hotbar position's digit (`1`–`9`, then `0`); an empty string disables the shortcut. Custom shortcuts follow their plugin and override automatic numbers. Plain keys are ignored while editing. Plugins should keep using the focus handler and avoid global keyboard listeners.

There is one configured plugin per ID in a browser profile. Each new tab has its own activation and Vue instances. A panel and widget can be mounted at the same time and share the plugin's saved record. Do not store a single global Vue app or assume only one mount at a time.

## Read before implementing

Read the relevant files, rather than inventing a host API:

| Reference | Use |
| --- | --- |
| [SDK](../src/plugins/sdk.ts) | Exact types for factories, mounts, storage, queries, and sources |
| [Pinned links](../examples/pinned-links) | Useful local-data panel, widget, and settings implementation |
| [Vue mount helper](../examples/shared/mount.ts) | Private Vue root, error forwarding, and idempotent cleanup |
| [Demo items metadata](../examples/demo-items/frogpond.json) | Exact source/capability dependency declaration |
| [Demo consumer](../examples/shared/DemoView.vue) | Selected connections, refresh, stale data, and cleanup |
| [Demo source](../examples/demo-source) | Separate adapter and declarative setup fields |
| [Installer](../scripts/addons.mjs) | Accepted package format and installation rules |

The repository's `examples:build` script accepts only its four named examples. A new directory under `examples/` is not automatically discovered. Give a new private package its own build, as below; do not add it to the core application imports.

## Standalone Vue starter

This complete starter saves one short note. The panel edits it, the widget shows a preview, and the optional settings view edits the same record. Replace its behaviour with the requested feature. It uses the same toolchain versions declared in Frogpond's `package.json`; no new host dependency is required.

Create this tree in the chosen plugin project directory:

```text
my-note/
  package.json
  frogpond.json
  tsconfig.json
  build.mjs
  src/
    sdk.ts           # copy Frogpond's src/plugins/sdk.ts unchanged
    index.ts
    NoteView.vue
```

Keep `node_modules/` and `dist/` out of source control. Never put tokens or personal content in package metadata or source files.

### `package.json`

```json
{
  "name": "frogpond-my-note",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "typecheck": "vue-tsc --noEmit",
    "build": "npm run typecheck && node build.mjs"
  },
  "dependencies": {
    "vue": "^3.5.0"
  },
  "devDependencies": {
    "@vitejs/plugin-vue": "^6.0.0",
    "typescript": "~5.9.0",
    "vite": "^7.0.0",
    "vue-tsc": "^3.1.0"
  },
  "engines": {
    "node": "^22.18.0 || >=24.12.0"
  }
}
```

### `frogpond.json`

```json
{
  "id": "my.note",
  "kind": "plugin",
  "name": "My note",
  "version": "1.0.0",
  "apiVersion": 1,
  "entry": "index.js",
  "views": {
    "panel": { "sizes": ["regular", "wide"], "positions": ["left", "right"] },
    "widget": { "sizes": ["compact", "regular"], "positions": ["left", "right"] },
    "settings": true
  }
}
```

Use your chosen stable ID everywhere, including CSS scopes. IDs contain 1–80 lowercase letters, digits, dots, underscores, or hyphens and start with a letter or digit. `catalog.json` is reserved. Changing an ID creates a different package and storage scope. Keep it unchanged for compatible updates.

Panel sizes are `regular` and `wide`; widget sizes are `compact` and `regular`. Panel positions are `left` and `right`; widgets also support `clock`, which places their content below the clock and greeting. For example, `"widget": { "sizes": ["compact"], "positions": ["clock"] }` declares a widget under the clock. This is an optional API-v1 addition; side widgets keep their existing glass shells, while clock widgets use a quiet, unframed surface without a host heading. Keep their content compact and provide a panel-opening button when useful. Declare only supported choices. The first value in each list is the initial default. Users enable widgets separately with **Show widget** and select the actual layout in Customize; the mount API does not supply the selected size or position, so make content responsive to its container.

For an icon launcher, API v1 accepts top-level `"icon": "repository"`, `"icon": "links"`, `"icon": "pipelines"`, or `"icon": "search"`. The host keeps the package name as the button's accessible label and tooltip. A panel may add `"presentation": "drawer"` alongside `sizes` and `positions` for a sliding glass drawer. These are compatible API-v1 additions. Omit these optional fields to retain the existing text launcher and floating panel. Do not implement a competing launcher or drawer outside the supplied element: Frogpond owns the outer surface, animation, focus, and closing behaviour.

### `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["vite/client"],
    "strict": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,
    "noEmit": true
  },
  "include": ["src/**/*.ts", "src/**/*.vue"]
}
```

### `build.mjs`

```js
import { copyFile, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'

const root = fileURLToPath(new URL('.', import.meta.url))
const metadata = JSON.parse(await readFile(path.join(root, 'frogpond.json'), 'utf8'))

await build({
  configFile: false,
  root,
  base: './',
  plugins: [vue()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    target: 'es2022',
    outDir: path.join(root, 'dist'),
    emptyOutDir: true,
    lib: {
      entry: path.join(root, 'src/index.ts'),
      formats: ['es'],
      fileName: () => metadata.entry,
      cssFileName: 'style',
    },
    rollupOptions: { external: [] },
  },
})

await copyFile(path.join(root, 'frogpond.json'), path.join(root, 'dist/frogpond.json'))
```

This precompiles Vue templates and bundles a private Vue runtime. Do not externalize Vue, import host Vue components, use runtime template strings, or ship bare imports such as `from 'vue'`. Executable dependencies must be bundled or included as local relative modules. The package exports ES modules, not a separate HTML page or Chrome extension.

If you add `<style>` or import CSS, this build emits `style.css`; add `"styles": ["style.css"]` to `frogpond.json`. Otherwise the host will not load it. Omit `styles` when no CSS file is emitted. Metadata paths must be local relative paths with letters, digits, dots, underscores, hyphens, and `/` separators; no spaces, traversal, URL schemes, query strings, or symlinks. Include every imported chunk and asset in `dist`.

Resolve package assets with Vite asset imports or `new URL('./asset.png', import.meta.url)`. Root-relative or document-relative asset URLs resolve from Frogpond's page, not the installed package directory.

### `src/index.ts`

```ts
import { createApp } from 'vue'
import NoteView from './NoteView.vue'
import type { MountView, PluginContext, PluginInstance } from './sdk'

export function createPlugin(context: PluginContext): PluginInstance {
  const mount: MountView = (element, view) => {
    if (view.signal.aborted) return () => {}
    const app = createApp(NoteView, { context, view })
    let disposed = false

    const dispose = () => {
      if (disposed) return
      disposed = true
      view.signal.removeEventListener('abort', dispose)
      app.unmount()
    }

    app.config.errorHandler = error => view.reportError(error)
    try {
      app.mount(element)
    } catch (error) {
      dispose()
      throw error
    }
    view.signal.addEventListener('abort', dispose, { once: true })
    if (view.signal.aborted) dispose()
    return dispose
  }

  return { panel: mount, widget: mount, settings: mount }
}
```

The named export must be `createPlugin`. Every declared view must have a matching mount function, and undeclared views must be omitted from the returned instance. For example, a panel-only package returns `{ panel: mount }` and declares only `views.panel`.

### `src/NoteView.vue`

```vue
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { Json, PluginContext, ViewContext } from './sdk'

const props = defineProps<{ context: PluginContext; view: ViewContext }>()
type SavedNote = { version: 1; text: string }

function read(): SavedNote {
  const saved = props.context.storage.read<Json>({ version: 1, text: '' })
  if (!saved || typeof saved !== 'object' || Array.isArray(saved) ||
      saved.version !== 1 || typeof saved.text !== 'string') {
    throw new Error('Unsupported note data format. Your saved data has been retained.')
  }
  return { version: 1, text: saved.text }
}

const text = ref(read().text)
const preview = computed(() => text.value.trim().slice(0, 120) || 'Add a note in the panel.')
const unsubscribe = props.context.storage.subscribe(() => { text.value = read().text })
onBeforeUnmount(unsubscribe)

function save() {
  props.context.storage.write({ version: 1, text: text.value })
}
</script>

<template>
  <div class="fp-stack">
    <template v-if="view.kind === 'widget'">
      <p>{{ preview }}</p>
      <button class="fp-button" type="button" data-panel-trigger @click="context.openPanel()">
        Edit note
      </button>
    </template>
    <form v-else class="fp-stack" @submit.prevent="save">
      <label class="fp-label">
        Your note
        <textarea v-model="text" class="fp-input" rows="4" maxlength="2000" />
      </label>
      <button class="fp-button" type="submit">Save note</button>
      <p class="fp-muted">Saved in this browser profile.</p>
    </form>
  </div>
</template>
```

This standalone starter uses npm in its own project directory. Set `FROGPOND_ROOT` to the actual checkout, then copy the SDK, install dependencies, and build.

```sh
FROGPOND_ROOT=/absolute/path/to/frogpond
cp "$FROGPOND_ROOT/src/plugins/sdk.ts" src/sdk.ts
npm install
npm run build
```

The output is a compiled package directory containing at least `dist/frogpond.json` and `dist/index.js`. The SDK is imported with `import type`; it supplies no host runtime or registration side effect.

## Lifecycle and storage rules

| API | Agent implementation rule |
| --- | --- |
| `createPlugin(context)` | Runs lazily when a view is first needed. Return quickly; load data in a view. One activation can serve several mounts in one tab. Avoid work at module import time. |
| `mount(element, view)` | Mount only inside `element`. A fresh private Vue app per mount is safe. Return an idempotent disposer, optionally through a promise. |
| `view.kind` | Distinguishes `panel`, `widget`, and `settings`; it does not carry host layout preferences. |
| Optional `view.setPanelActions(actions)` | Panel-only header icons beside Close. Pass fresh plain `PanelAction` descriptors (`id`, `label`, `icon: 'refresh'`, optional `disabled`, `onClick`) when state changes. Feature-detect for older hosts; keep an in-content fallback. The host clears actions on close/failure and ignores late updates after disposal. |
| `view.signal` | Aborts when that view closes or its plugin is disabled. Stop view requests and deliveries; unsubscribe and unmount. Ignore late async results. |
| `context.signal` / optional instance `dispose()` | Activation lifetime. Release any activation-wide resources when disabled or the host runtime is disposed. Closing a panel alone does not end activation. |
| `view.reportError(error)` | Reports a fatal view failure to the host. Wire Vue's `app.config.errorHandler` to it. Render normal validation, empty states, and recoverable source errors inside the view. |
| `context.reportError(error)` | Records a plugin-level issue. Use it for activation-wide failures; it is not a replacement for Vue's view error handler. |
| `context.openPanel()` | Opens this plugin's declared panel. Add `data-panel-trigger` to the triggering button so outside-click handling does not immediately close it. It does nothing for a widget-only plugin. |
| `context.storage.read(fallback)` | Returns the one plugin-scoped JSON payload or a fallback if absent. Type parameters do not validate saved data; validate the runtime shape yourself. |
| `context.storage.write(value)` | Replaces the entire payload. Save JSON only; use your own schema version. Do not write on mount merely to initialize defaults. |
| `context.storage.subscribe(listener)` | Notifies changes, including another view/tab. Read a fresh snapshot; return/call the unsubscribe callback during cleanup. |

Use plain JSON and callbacks across the SDK boundary. No Vue refs, component instances, DOM nodes, functions, `Date`, `Map`, `undefined`, circular values, or credentials in persisted payloads or query results. Convert dates to strings or timestamps.

Use the SDK for persistence and connections; do not read or write Frogpond's internal `localStorage` keys, import its runtime/broker, or inspect other packages' records.

Plugin storage is one shared record, not a key/value store or an atomic transaction API. When editing one field of a larger record, read the latest compatible payload and retain its other fields before saving. Simultaneous writes use the last completed save. A subscription can update a view while a user is editing; choose an explicit save/draft policy if losing an unsaved draft would be harmful.

The host versions its storage envelope; your payload still needs its own version and validation. Migrate known older schemas deliberately. For malformed or unknown future schemas, retain the record and show an explanation; never silently reset it. Disabling/hiding/removing a package retains data. Hidden plugins stay disabled until restored and enabled in Customize. Reinstalling a compatible ID restores access. Browser data is separate from package files and local to the profile.

The host's **Customize → Configuration** manifest backs up workspace settings/tasks, plugin preferences and payloads, and connection setup, including unavailable packages. It excludes credentials and cached results. Import keeps connection IDs and bindings but leaves connections disconnected; users supply credentials through connection setup. Keep payloads portable JSON with stable identifiers, and validate restored payloads as usual. Package code, browser permissions, and native helper registration need separate installation.

## Consume a shared data source

Add exact requirements to the plugin metadata, for example:

```json
"requires": [{ "sourceId": "demo.source", "capability": "items" }]
```

This is a property inside `frogpond.json`, not a complete metadata file. Replace the IDs with the installed adapter's actual contract. Requirements do not discover all providers with a similar capability name or install missing packages.

`context.connections.list()` returns **only this plugin's effective connections**, including disconnected or unavailable selected states. Optional metadata `"defaultConnections": "all"` uses all configured compatible connections, including later additions. Omitting it keeps manual selection as the default. Customize lets users choose all compatible connections or specific connections, including none; existing nonempty bindings remain selected after a package adopts the all-connections default. Its `SafeConnection` fields are `id`, `sourceId`, `name`, `revision`, and `status`. It excludes setup config and credentials. Connection creation, editing, selection, reconnect, and disconnect belong to Customize; there is no SDK method for a plugin to create them.

Subscribe to connection changes, reread the list, drop results for removed/disconnected connections, and reload current selections. Dispose the subscription with the view. Use `connection.id` as identity, never its editable name. Group results by connection ID and then item ID; IDs returned from different accounts may overlap. One failed connection must not hide results from the others.

A query looks like this inside a view's loading function:

```ts
const result = await context.query(connection.id, 'items', {}, {
  signal: view.signal,
  refresh: manualRefresh,
  seenAt: previousResult?.fetchedAt,
  onStale: stale => {
    if (!view.signal.aborted) showResult(connection.id, stale)
  },
})
if (!view.signal.aborted) showResult(connection.id, result)
```

Here `connection`, `manualRefresh`, `previousResult`, and `showResult` represent the view's state/renderer, not extra SDK APIs. For overlapping reloads, also use a generation counter or a per-load `AbortController` combined with `view.signal`, so an old load cannot overwrite a newer selection. Handle cancellation without displaying it as a source failure. See the [complete demo consumer](../examples/shared/DemoView.vue).

Query results have `connectionId`, `status: "fresh" | "stale" | "error"`, optional JSON `data`, optional `fetchedAt` timestamp, and optional `error` message. Normal source failures are returned as results; cancellation can reject. Inspect `error` and whether `data !== undefined`, rather than relying on a promise rejection or the truthiness of data. A stale result may contain both usable data and an error.

Validate the capability's result shape before rendering it. A TypeScript cast does not validate JSON returned by a separately built adapter.

The host shares equivalent reads for 60 seconds, including across tabs, using browser storage and Web Locks. Identity includes source content revision, connection ID/revision, capability, and canonical JSON parameters. Object key order does not matter; array order does. Pass only parameters that affect the adapter response. Apply presentation filters locally when possible, so plugins can reuse the same read. Do not add random values or timestamps to defeat sharing, or implement a second credential/query cache in the plugin.

Load on view mount and relevant connection changes, and provide explicit Refresh when useful. For Refresh, pass `refresh: true` and the last delivered `fetchedAt` as `seenAt` to coalesce concurrent consumers. There is no host polling or push stream. Consumer cancellation stops its delivery without cancelling a read needed by another consumer. Display storage/Web Locks limitations as returned errors.

## Add an adapter only when needed

Build the adapter into its own directory with its own `frogpond.json` and entry module. A source has no panel/widget; its setup UI is generated by Frogpond from metadata:

```json
{
  "id": "work.review-source",
  "kind": "data-source",
  "name": "Work review service",
  "version": "1.0.0",
  "apiVersion": 1,
  "entry": "index.js",
  "capabilities": ["pull-requests"],
  "fields": [
    { "key": "baseUrl", "label": "Service URL", "type": "url", "required": true },
    { "key": "token", "label": "Access token", "type": "secret", "required": true }
  ]
}
```

This metadata is an illustration, not an implemented GitHub/DevOps adapter. Define capability parameters and response shapes explicitly in your adapter project so multiple plugins can consume them. The host validates JSON compatibility, not your service-specific response schema.

Export `createSource(): SourceInstance | Promise<SourceInstance>`. Its returned object supplies:

| Method | Contract |
| --- | --- |
| `async connect({ config, credentials, signal })` | Validate setup/authentication. Return nothing to keep supplied credentials, or `{ credentials: Record<string, string> }` to replace the credential record. Merge existing entries yourself if returning a partial update. |
| `async query({ config, credentials, signal, connectionId, capability, params })` | Validate the capability/params, honour cancellation, fetch and normalize a JSON result. Use `fetch(url, { signal, ... })`; check HTTP errors. Throw useful sanitized errors. |
| Optional `async disconnect({ config, credentials, signal })` | Best-effort provider cleanup. Local credentials/cache are already cleared; a hook failure cannot reverse local disconnect. |

All setup field values are strings. Types are `text`, `url`, or `secret`; optional `required` and non-secret `default` are supported. Keys start with an ASCII letter and then use letters, digits, underscores, or hyphens; `__proto__`, `constructor`, and `prototype` are invalid. Secret fields have no default. Blank secret fields while editing preserve the existing credential; Disconnect clears it.

`connect` does not receive a connection ID. Do not keep a singleton "current account" after connecting. Source instances are reused per source revision within a tab and can receive queries for different connections concurrently. Use request-local config/credentials; key unavoidable per-connection state by `connectionId`. There is no source activation-dispose hook or background worker, and the query API is for reads, not provider mutations.

The host bounds source setup/query work to 10 seconds and rejects late results after connection config/auth changes or disconnect. Honour the signal throughout adapter work. Renaming a connection preserves its ID, bindings, and revision. Changing configuration or reconnecting increments its revision and invalidates its prior cache.

Keep credentials inside the adapter request path. Never return them as query data or include them in URLs, logs, errors, plugin settings, or cache parameters. Host secret storage is local browser storage, not an encrypted vault. Packages execute as trusted local code in the same page; this SDK boundary is not isolation from malicious packages.

Live GitHub/DevOps authentication and host access are not implemented by the demos. Inspect the actual Frogpond manifest and provider requirements before implementing an integration. A plugin's metadata cannot grant Chrome/Edge permissions; additional API hosts or browser APIs may require an explicit manifest change and reload. Frogpond declares optional `history` and `favicon` permissions for the curated links add-on; its **Use browser page details** action requests them in a user gesture. Do not silently broaden permissions, add a backend, or promise arbitrary provider access without addressing that concrete requirement.

## Preserve Frogpond's appearance

- Render within the allocated element. Let Frogpond manage panel titles, closing, focus, placement, and sizing; do not create full-page overlays or move the central clock.
- Keep widgets brief. Put long lists, editing, and detailed results in a panel; allow content to wrap and scroll inside the host container.
- Reuse `fp-stack`, `fp-row`, `fp-muted`, `fp-button`, `fp-input`, `fp-list`, `fp-card`, `fp-link`, `fp-error`, and `fp-label`. Theme tokens include `--accent`, `--muted`, and `--line`.
- Scope custom CSS beneath `[data-plugin="your.package-id"]`, preferably with Vue scoped styles as well. No `body`, `html`, `:root`, universal resets, or unscoped host overrides. Imported CSS libraries must obey the same rule.
- Use labelled inputs, real buttons, keyboard-accessible links, and visible loading/empty/error states. Avoid alerts, excessive animation, and continuous background requests.
- Treat fetched text as text; avoid raw `v-html`. Validate user-supplied link protocols, and use `rel="noopener noreferrer"` for external links opened with `target="_blank"`.

The extension's executable code must be local and precompiled: no CDN imports, remote scripts, `eval`, `new Function`, or runtime template compilation. A dependency requiring these mechanisms does not fit the current extension build.

## Build, install, and verify

Build only the package during iteration. In the Frogpond checkout, install its compiled output:

```sh
pnpm run addons:install /absolute/path/to/my-note/dist
pnpm run addons:list
node scripts/verify-extension.mjs
```

These commands assume Frogpond already has a built `dist/index.html`. If it has never been built, run `pnpm run build` once in the Frogpond checkout; ordinary package updates do not require that rebuild. The installer validates metadata/assets, saves a durable gitignored copy under `.frogpond-addons/packages/`, and generates `dist/addons/`. Do not hand-edit the catalog, durable store, or core imports. Reinstall the same stable ID to update it; the content hash changes even without a version bump. A later core build restores installed packages automatically.

Reload Frogpond at `chrome://extensions` or `edge://extensions`, open a fresh new tab, and enable the plugin in **Customize**. Widgets have a separate **Show widget** switch. Configure and select connections there for source-backed plugins. Existing open tabs can retain old code until reloaded. `pnpm run dev` uses the empty public catalog; use the built unpacked extension for final checks. `pnpm run preview` after build/install is useful for layout but has different storage and is not proof of extension CSP/permissions.

Keep verification proportional to the change:

1. Run the package's type check/build. Inspect output for the declared metadata/entry/styles and unresolved runtime dependencies. Run Frogpond's extension verifier after installation.
2. In an unpacked extension, enable the package and exercise its main action. Check every declared view, widget-to-panel opening, Escape/close/reopen, and a narrow viewport. Check for console/CSP errors.
3. Save something, reload a tab, and disable/re-enable the plugin. Confirm data survives and subscriptions/requests do not multiply. Where panel and widget share data, check they update together.
4. For a new shared adapter, use two connections to the same source and two consumer views/plugins sharing one connection. Confirm independent results/errors and equivalent-read sharing. Check a useful failure, manual refresh, and disconnect or close while loading. Do not require live credentials in automated tests.

Reuse existing checks or add a small focused test for nontrivial migrations, normalization, or request behaviour. Do not create tests that only mirror markup, duplicate the host's broker/lifecycle suite for every plugin, or add a new end-to-end framework for a simple panel. Run the core suite when core code changes; a package-only change does not need a core rebuild on every iteration. If a browser is unavailable, report the unverified smoke steps plainly.

Finish by reporting the package IDs, view(s), source requirements, project/build-output paths, exact install/reload instructions, checks performed, and any actual permission/authentication dependency. Leave the result ready to use, without tickets or speculative infrastructure.
