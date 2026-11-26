# FROG-001 — Local plugin and data-source framework — Implementation Plan

> **Status:** MVP implemented on 2026-11-26. Unpacked Chromium verification passed; branded Chrome and Edge checks remain unverified in this environment.
> **Authoritative docs:** [PRD](PRD.md) · [Project standards and setup](../../../README.md).
> **Delivery:** One plan, three runnable milestones. Implement directly from this document; no tickets or additional phase plans are needed.

## Feature Description

Add independently built local plugins and data sources to unpacked Frogpond. Plugins supply panels and optional widgets using Frogpond's visual treatment. Multiple named connections to each data source can be shared between plugins. Deliver a useful pinned-links plugin and a deterministic sample integration that proves connection sharing without needing GitHub or Azure DevOps credentials.

## Implementation result

All three milestones are implemented. The [authoring guide](../../PLUGIN_AUTHORING.md) covers the version-1 SDK, independent builds, local installation, removal, and automatic restoration after a core build. The four separately built examples are pinned links, a demo source, an item panel, and a summary widget. Each plugin starts disabled and has one configured instance per profile.

Validation on 2026-11-26:

- `npm run check`: 22 tests passed, including the original 16; TypeScript, production build, and extension verification passed.
- `npm run examples:build`: all four independent packages passed strict type checking and compilation.
- Unpacked Chromium **156.0.8078.4** loaded a precompiled private Vue root and a separately built source under the extension CSP. Extension-origin local storage and Web Locks worked. Updating/reinstalling a package changed its loaded export while core JS/CSS hashes remained unchanged.
- The browser smoke sequence verified enabling, panel/widget rendering, pinned-link create/edit/delete and shared widget updates, disable retention, two named connections, two plugins sharing one connection, and a real concurrent cache miss across two tabs producing one source read. Rename preserved bindings; a failed Platform connection left Engineering usable.
- Removing/reinstalling pinned links retained its data without changing core bundles. A normal core build restored all installed packages and retained the saved links. Narrow and short windows were checked; the smoke sequence produced no browser console errors.

Chrome and Edge binaries are unavailable here, so their branded-browser checks have **not** been claimed as passed. Reload the unpacked extension in those browsers for the remaining smoke check. Live GitHub/DevOps integrations and provider-specific authentication remain outside this MVP. No tickets, backend, service worker, polling system, or new test platform were added.

## Scope

**In scope:** local installation and reload, plugin controls in Customize, plugin-owned Vue interfaces, plugin-specific persistence, a simple pinned-links plugin, independently installed data sources, multiple named connections, shared on-demand requests, and a short authoring/install guide.

**Out of scope:** live GitHub/DevOps adapters, OAuth setup, browser-store distribution, automatic updates, remote code loading, multiple instances of one plugin, freeform dragging, background polling, a backend, conversion of existing built-in features into plugins, and a new browser-test platform.

The user approved an MVP approach after the PRD was written: minimise plans and testing, use three runnable milestones, and implement from the plan alone. This plan narrows verification to a few behavioural tests and a manual browser smoke check. A basic pinned-links example is now included; the detailed production integrations remain follow-on work. Preserve the PRD's central outcomes rather than treating every illustrative story as a separate work item.

## Decisions & constraints honoured

- Use the existing Vue 3/TypeScript/Vite stack, strict TypeScript settings, relative production assets, and the current build and extension verifier. Keep the installed Vite version; no framework or build-tool migration is needed.
- No project glossary, context map, ADRs, or additional architecture standards were found. Use the PRD's terms consistently: **plugin**, **data source**, **connection**, **widget**, and **panel**.
- Keep existing photographs, clock, tasks, saved workspace data, and keyboard behaviour functional. Extend the page host and Customize; leave built-in features in place.
- One configured instance exists per plugin ID per profile. Each open tab naturally has its own rendering instance. Connections are separate records and can be numerous for the same source.
- Work and personal packages/configuration stay local to their browser profiles and machines. Treat private additions as trusted code; the API boundary around credentials is not hostile-code isolation.
- After the initial framework build, installing/updating compatible additions must not recompile or edit the core application bundle. Copying local compiled resources, updating the catalog, and reloading the extension are allowed.
- Use the concrete MVP defaults below. They are implementation recommendations within the approved scope, not claims that the feasibility proof has already passed.

## Plan

### Milestone 1 — Load an independently built plugin and source

**Runnable result:** an unpacked Frogpond installation loads a small Vue view and a value from a separately built sample source after installation and reload. Core bundle hashes remain unchanged.

1. Introduce a small version-1 authoring contract, catalog loader, and local installer. Start with one demo plugin and one demo source; retain them for milestone 3 rather than creating a throwaway prototype.
2. Build additions as ordinary local ES-module packages with Vite library builds. Compile Vue templates ahead of time and bundle each plugin's own Vue runtime. Avoid bare runtime imports, runtime template compilation, shared import maps, or injecting host Vue objects into plugin apps. The small duplication is acceptable for this MVP.
3. Give every package JSON metadata with a stable ID, kind (`plugin` or `data-source`), display name, informational package version, `apiVersion: 1`, relative entry module, and optional local styles. Plugin metadata declares available views and required source capabilities; source metadata declares capabilities and setup fields. Reject duplicate IDs, unsupported API versions, and entries that escape their local package or name remote executable resources.
4. Keep installed package copies in a gitignored, durable local store outside disposable build output. Authors may keep source projects anywhere, including outside Frogpond's repository. Copy packages from that store into the unpacked installation and generate a simple catalog. Record a content hash as each installed package's revision, independently of its informational version, so replacing a source invalidates old results. Preserve an empty-catalog baseline.
5. Provide installer, removal, and restore commands. Installing an existing ID replaces that package; removal excludes it from the catalog while retaining browser-saved configuration. Restoration copies the durable packages back after a normal core build and regenerates the catalog. Run restoration before final artifact verification. Stop and report malformed packages without overwriting an already working installation.
6. Read the catalog after the baseline page can render. Load entries with runtime imports resolved against the installation URL, leaving Vite's static import analysis out of that import. Load code only when its plugin is enabled or its source is needed. Read package CSS through local stylesheet resources, and scope selectors to the plugin container.
7. Run adapters in the new-tab page using the same local-module loader. Probe `navigator.locks` and shared extension-origin storage now, because milestone 3 uses them. No extension service worker is required for this design.
8. Build Frogpond once, record the application bundle hashes, install both sample packages, reload, and verify the view and source result. Change/rebuild only the sample plugin, reinstall, reload, and see the change with the original core hashes. Check this in unpacked Chrome and Edge and record versions and results in the implementation report.

The proposed local-import arrangement must be proven here. Chrome documents local packaged scripts under extension CSP, but this specific authoring/install flow is Frogpond's own design. If it fails, record the exact cause and revisit the loader before starting milestone 2. Do not silently replace it with compiling each plugin into the core.

### Milestone 2 — Make plugins useful on the page

**Runnable result:** install a pinned-links plugin, enable its panel, optionally show its widget, save links, and reopen Frogpond with its data and layout intact.

1. Add plugin management within Customize: installed name, enabled state, widget visibility where supported, supported placement/size, connection setup status, and a Configure action for enabled plugins. Newly installed plugins and persistent widgets start off. Missing or incompatible packages show a local status; saved configuration remains intact.
2. Generalise the existing panel selector to accept stable plugin IDs alongside built-in panels. Reuse the existing shell, Escape handling, close controls, outside click, and focus restoration. Keep one panel open at a time, including settings and photo details. Add a compact, ordered launcher for enabled plugin panels without displacing photo attribution or the existing To-do control.
3. Introduce a host view wrapper. Each plugin receives an allocated content element and mounts its own precompiled Vue application inside it. The host owns the outer panel/widget chrome. Supply shared CSS variables and reusable style classes for text, inputs, buttons, spacing, and quiet status messages. Plugin content inherits them and must not restyle the page globally.
4. Start with left/right widget columns and left/right panels. Widgets stack vertically in catalog order. Offer compact/regular widget sizes and regular/wide panel sizes only where the package supports them. Fit panels to the viewport; stack or scroll widgets at narrow widths so launchers and the centre clock remain reachable. Preserve the existing clock placement preference.
5. Create one activated plugin object per enabled plugin per tab. Mount/unmount panel, widget, and configuration views as needed. Closing a panel disposes that view; disabling a plugin disposes all its views and its activation context. A widget can request opening its plugin's panel. Opening settings must release the view it replaces.
6. Make storage and subscriptions part of the plain host SDK described below. A plugin's panel and widget use the same plugin-scoped data, and updates notify both. Keep host reactive objects out of the API because the plugin bundles its own Vue runtime.
7. Catch import, factory, and mount errors in the host. The author helper sets the plugin Vue app's error handler to report through the SDK, since the host's Vue error boundary does not cover a separate application root. Dispose the affected view and present a quiet local error without removing other features.
8. Build the pinned-links plugin separately against this contract. Provide add, edit, delete, and open for named HTTP(S) links in a simple ordered list. Its panel holds the full list; its optional compact widget shows the first few links and an open-panel action. Save changes locally through the SDK. Grouping, favicons, browser-bookmark access, and drag reordering are unnecessary for this first example.
9. Document how to build, install, update, remove, and restore this example. Verify its saved links survive disable/re-enable, extension reload, compatible package replacement, and the documented core rebuild/restore workflow.

### Milestone 3 — Share multiple connections between plugins

**Runnable result:** configure Engineering and Platform connections to the sample source. Two demo plugins share Engineering; one plugin also displays Platform. Renaming or failing a connection leaves the other results usable.

1. Add Connections management within Customize. Select an installed source, provide a name and its declared fields, then explicitly Connect. Support rename, configuration edit, reconnect, and disconnect. Render a minimal field list supplied by each source: text, URL, and secret inputs with labels and required flags. A missing source leaves its records recognisable and unavailable.
2. Persist each connection independently with a stable ID, source ID, name, non-secret configuration, connected state, and revision. Keep credentials under separate connection-scoped keys accessible through the host/source boundary. The sample source uses no credentials. Retaining a local secret is not encryption or a secure vault; provider-specific authentication and storage changes belong to the eventual live adapter.
3. Load source adapters on demand and expose their declared capabilities through a connection broker. Source setup and queries receive only that connection's configuration, credential material, and cancellation signal. Plugin code sees selected connection IDs, safe labels/status, and capability results through the SDK.
4. Let each plugin select several compatible connections and save its own filters. Rename uses the stable ID. Results include connection identity so a plugin can group or label them. Keep the source capability's response type specific; a universal model for GitHub and DevOps is unnecessary.
5. Implement the shared request/cache flow below. Fetch on opening a data view or displaying its widget and on manual Refresh. Use a fixed 60-second freshness window initially. There are no polling intervals or refresh-setting screens. Expired cached data can be shown as stale while a read is pending or failing; disconnect must remove private cached responses.
6. Complete the existing demo source with two configurations returning different items, including overlapping item IDs. Include a configurable failure/delay and an observable request counter for checking sharing. Use two independently installed demo plugins: an item-list panel and a small summary widget. Both request the same capability/parameters for Engineering; the list also requests Platform.
7. Stop new requests and detach view listeners when a view closes or plugin is disabled. Cancel that consumer's waiting work without cancelling another consumer's read. In this MVP an already-issued, bounded shared read may finish and populate cache after its initiating consumer closes; disconnected or changed connections must never accept that late result. Avoid a distributed subscription-counting system.
8. On disconnect or endpoint/authentication changes, use the connection mutation lock, increment its revision, remove affected credentials/cache as appropriate, and notify other tabs through the storage update. Before publishing a query response, recheck connected state and the captured revision under the same short connection lock. Async connect/reconnect also captures a revision and commits credentials/status only if that revision remains current; a late setup result cannot reverse Disconnect. Discard results from the old context. Renaming alone does not invalidate data.
9. Finish the author guide with the source/connection distinction, capabilities, connection setup, query/cache behaviour, and cleanup expectations. Document that new hosts/browser APIs may need a deliberate manifest update and reload when a real adapter is added. The demo and pinned links need no additional browser permissions.

### Small public contracts

Define these in one exported TypeScript SDK contract. The names below make responsibilities clear; keep the API small rather than adding a general plugin platform.

| Boundary | Version-1 behaviour |
| --- | --- |
| Plugin factory | `createPlugin(context)` returns optional panel, widget, and settings mount functions plus optional activation cleanup. Metadata and actual supported views must agree. |
| View mount | Receives its content element and view context; returns an idempotent disposer. It mounts precompiled Vue, forwards errors, and unmounts Vue/releases listeners on disposal. |
| Plugin context | Exposes scoped storage reads/writes/subscriptions, safe selected-connection information, capability queries, open-panel action, error reporting, and an activation abort signal. View contexts add their own disposal signal. |
| Source factory | `createSource()` provides connect, query, and optional disconnect hooks. Connect handles source-specific validation/authentication and returns connection credential material if any. Query receives configuration, credentials, capability, JSON parameters, and a signal; returns JSON-compatible results or a classified error. |
| Connection changes | Safe metadata subscriptions notify plugin views of selection, status, and revision changes. No host Vue refs or credential fields cross the normal plugin API. |
| Query result | Contains connection ID, result, fetched time, and fresh/stale/error status. Failures are per connection so a multi-connection panel can retain successful results. |
| Cancellation | A view signal cancels its queued work and result delivery. An already-started shared source read uses a separate timeout/connection-invalidation signal, initially bounded to 10 seconds. Sources honour that signal; view disposal must not abort another consumer's read. |

Plain snapshots, callbacks, and functions are enough. Plugin roots can use their own Vue reactivity around those values. Keep live-service-specific response types in the relevant source/consumer package.

### Persistence and shared request flow

- Keep the existing version-1 workspace readable without rewriting its to-do data. Add separate version-1 records for host plugin preferences, each plugin's data, each connection, each connection's credentials, and each query-cache entry. Use the existing browser-local storage approach for these small MVP values.
- Persist records under separate keys rather than a new whole-application snapshot. Subscribe to storage events between tabs and notify same-tab subscribers directly after writes. For simultaneous edits to the same plugin-data record, the last completed save wins; unrelated records do not overwrite one another.
- Use a single supported host API/storage contract version. Preserve compatible records across package replacements. An unknown saved schema reports an incompatibility and retains its data; do not invent a general migration engine. A plugin that changes its own data shape owns that migration or explicit reset flow.
- A cache key includes installed source revision, connection ID/revision, capability, and deterministically serialised JSON parameters. Preserve array order and sort object keys. Never put credential material in cache keys or ordinary plugin configuration.
- For a cache miss, acquire a Web Lock for that query key, then reread the shared cache **inside** the lock. If another tab already supplied a fresh result, reuse it. Otherwise perform one bounded source read and publish the result. This coordinates equivalent requests without a background worker.
- Manual Refresh bypasses the result already seen by that consumer, but reuses an equivalent read completed while waiting for the lock. Changing a query or connection uses a different key. Errors release the lock and remain scoped to that query/connection.
- Use a separate short connection lock for revision changes and the final response check/cache write. Never hold that connection lock over the source request. Both disconnect and result publication use it so a late response cannot recreate private cache after disconnect.
- If shared storage or Web Locks is unavailable, show that limitation. Do not claim cross-tab sharing works through an uncoordinated in-memory fallback. Verify the chosen primitives during milestone 1.

## Dependencies & implementation order

Execute milestone 1, then 2, then 3 in this single plan. Each milestone ends with an observable result and depends on no later work. Start milestone 3's UI only after the loader, host context, and scoped storage are usable. Source metadata/types may be sketched during milestone 1 without implementing the full connection manager.

No new state-management library, backend, service worker, browser automation framework, or provider SDK is required. Use the installed toolchain for the examples. Add a dependency only if a demonstrated need appears during implementation.

The implementation report should record milestone completion and the browser proof. It does not need another planning artifact.

## Open decisions for sign-off

No further product decisions block starting this approved MVP. Use the following recommended defaults while implementing; alternatives are recorded so the feasibility check has a clear fallback boundary.

| Question | Recommended MVP default | Alternative / when to revisit |
| --- | --- | --- |
| How do separately built Vue plugins integrate? | Private Vue roots mounted through plain host functions. | Shared Vue runtime packaging later if measured size or interoperation needs justify it. |
| Where do source modules execute? | New-tab page, on demand. | A background design later if real scheduled work is required. It would need a different module-loading arrangement. |
| How are equivalent reads shared across tabs? | Shared local cache plus Web Locks, verified in milestone 1. | Revisit only if the actual extension contexts cannot support this. Do not silently drop sharing. |
| How are additions installed? | Durable local package copies, generated catalog, explicit install/restore and reload. | Companion extensions or recompilation are fallbacks only if the loading proof requires a product decision. |
| Which live service and authentication flow come first? | None in this delivery; the demo source verifies the contract. | Choose GitHub or DevOps and its auth requirements when building that adapter. |

The user explicitly approved the single-plan approach and requested direct implementation without tickets. Routine implementation choices use these defaults. Only an actual feasibility failure or a change to the agreed product outcome needs to be raised again.

## Definition of done

- [ ] Milestone 1 proves installing and updating independently built plugin/source packages with unchanged core bundle hashes.
- [ ] Pinned links work as a panel and optional widget, inherit Frogpond's style, and retain saved links and preferences across disable/re-enable, reload, and compatible reinstall.
- [ ] One configured instance exists per plugin; multiple named connections exist per source; one plugin consumes several and two plugins share one.
- [ ] Equivalent requests share results across plugin views and two open tabs, while distinct queries/connections remain isolated.
- [ ] Rename preserves bindings; disconnect/change invalidates old responses; one failed connection leaves another usable.
- [ ] The install/update/restore workflow preserves private package copies outside generated output and is documented for another local plugin author.
- [ ] The existing clock, photo details, tasks, preferences, focus behaviour, and responsive layout remain usable, including offline baseline use.
- [ ] Run the existing `npm run check`. Add only a few focused behavioural checks: plugin enable/disable and persistence; panel/widget disposal; shared-query isolation and revision invalidation. Extend existing interaction tests where possible. No coverage quota or new testing platform is required.
- [ ] Perform one short smoke sequence in Chrome and Edge: install/reload, add a link, toggle panel/widget, configure two demo connections, open two consumers/tabs, refresh, rename/fail/disconnect one connection, and reopen. Check a narrow viewport during that sequence. Record browser versions and any unverified browser explicitly.

Stop after these checks pass and the runnable outcomes above are met. Broader testing needs a concrete failure or unresolved risk to justify it.

## Technical references

- [Vue mount and unmount](https://vuejs.org/api/application.html#app-mount) supports the separate application-root approach; [Vue tooling](https://vuejs.org/guide/scaling-up/tooling.html#note-on-in-browser-template-compilation) explains precompiled templates. The local package/SDK combination is our design and remains subject to milestone 1.
- [Chrome extension CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy) requires packaged executable resources. Keep the existing local-script policy.
- [Chrome service worker imports](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/basics#import-scripts) explicitly exclude dynamic imports there, supporting the choice to start with page-local source modules.
- [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) coordinates same-origin work, and [local storage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) persists origin-scoped values. Their use together in Frogpond's actual extension contexts must be demonstrated.
