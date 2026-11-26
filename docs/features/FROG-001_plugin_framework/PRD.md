---
feature: FROG-001
title: Local plugin and data-source framework
status: draft
labels:
  - ready-for-agent
created: 2026-11-26
---

# Local plugin and data-source framework

## Problem Statement

Frogpond currently provides a calm new-tab page with landscape photography, a central clock, multiple to-do lists, and local preferences. Adding a feature means changing the application composition and rebuilding Frogpond. There is no consistent way to discover, enable, configure, or remove independently authored additions.

The user wants to extend Frogpond on individual machines. A work-only addition must be able to remain on the work machine, with its source and configuration independent of the personal installation. Building an addition separately and reloading an unpacked browser extension are acceptable; recompiling Frogpond's core for every addition should be unnecessary.

Future features include pinned links, GitHub repositories and Actions, and Azure DevOps pull requests filtered by author. These examples need different interfaces but must preserve the clear background and restrained appearance of the current page. They also need reusable service access: several display plugins should share a configured connection, and one plugin should be able to use multiple connections to the same service.

## Solution

Introduce a local extension framework with three distinct concepts:

| Concept | Responsibility | Example |
| --- | --- | --- |
| Plugin | Supplies page content, interactions, and its own configuration interface | A pull-request panel or build-status widget |
| Data source | Supplies service-specific authentication and data-access capabilities | A GitHub or Azure DevOps adapter |
| Connection | Configures access to an account, organisation, or endpoint using an installed data source | Engineering and Platform connections to Azure DevOps |

Plugins and data sources are separately built local additions. After the framework has been installed, compatible additions can be installed or updated in the unpacked Frogpond installation and discovered after the documented reload process, without recompiling the core application. Private source and package copies remain outside generated build output.

Each plugin has one instance per browser profile. It may provide a panel, a persistent widget, or both. Enabling a plugin makes its supported interface available; showing its persistent widget is a separate preference. Plugins own their content while Frogpond supplies common presentation, placement, sizing, and panel behaviour. Panels are the primary experience, and widgets are optional compact summaries.

Each data source supports multiple named connections. Plugins select compatible connections rather than owning service logins. Multiple plugins can reuse a connection, and a single plugin can select several connections. Connection identity, authentication state, request coordination, caches, and failures remain distinct for each connection.

Frogpond's saved configuration and local data remain within each browser profile. Data-source adapters communicate with their configured services; there is no automatic transfer of Frogpond configuration or local data between personal and work machines.

The initial delivery establishes the framework and demonstrates it with independently built sample additions. The first production plugin and live service adapter are not selected by this PRD. Pinned links, GitHub, and Azure DevOps remain motivating examples.

Delivery is complete when:

1. A separately built Vue plugin and a separately built data source can be added to a loaded unpacked installation and used after reload without recompiling Frogpond's core.
2. Plugin panels and widgets can be enabled, configured, displayed, and disabled while maintaining Frogpond's appearance and keyboard behaviour.
3. Two plugins can share one connection without redundant equivalent source requests, and one plugin can consume two connections to the same data source without mixing their data.
4. Settings and bindings survive reopening and supported package updates, while disabling a consumer cleans up its activity without interrupting other consumers.
5. Unavailable additions, connection failures, and offline operation leave the baseline page and unaffected plugins usable.
6. The existing clock, photographs, to-do lists, and saved preferences continue to work.

## User Stories

1. As a Frogpond user, I want to add an independently built local plugin, so that I can extend my new-tab page without recompiling Frogpond's core.
2. As a plugin author, I want to keep a plugin's source and build separate from Frogpond, so that a work-only feature can remain on my work machine.
3. As a Frogpond user, I want to load additions through a documented unpacked-extension workflow, so that I do not need a browser-store release or public hosting.
4. As a Frogpond user, I want to install a data source separately from display plugins, so that service integrations can be reused by different interfaces.
5. As a Frogpond user, I want to see installed plugins and their availability, so that I can understand which features I can enable.
6. As a Frogpond user, I want to enable and disable individual plugins, so that my page contains only the features I currently need.
7. As a Frogpond user, I want disabling a plugin to preserve its settings and saved data, so that I can restore it without repeating setup.
8. As a Frogpond user, I want a disabled plugin to stop its subscriptions and scheduled activity, so that unused features do not continue doing work.
9. As a Frogpond user, I want one instance of each plugin per browser profile, so that setup remains simple and predictable.
10. As a Frogpond user, I want supported plugin updates to preserve configuration, so that maintaining a private addition does not mean starting again.
11. As a Frogpond user, I want private additions to survive the documented Frogpond rebuild and reinstall workflow, so that generated output is not their only copy.
12. As a Frogpond user, I want missing or incompatible additions to show a useful status, so that I can fix them while continuing to use the page.
13. As a Frogpond user, I want panel-based plugins to open on demand, so that the landscape remains clear during normal use.
14. As a Frogpond user, I want to show an optional compact widget for a compatible plugin, so that useful summaries can remain visible.
15. As a Frogpond user, I want to use a plugin's panel without displaying its widget, so that enabling an integration does not add permanent content to the page.
16. As a Frogpond user, I want a plugin's widget to be able to open its panel, so that a summary can lead naturally to more detail.
17. As a Frogpond user, I want plugin panels and widgets to share Frogpond's typography, colours, spacing, and transparency, so that additions feel consistent with the page.
18. As a Frogpond user, I want to choose from supported placements and sizes, so that plugins fit my layout without covering essential page controls.
19. As a Frogpond user, I want to open, navigate, and close plugin panels with the keyboard, so that additions remain accessible.
20. As a Frogpond user, I want focus to return to the control that opened a panel, so that closing it does not lose my place.
21. As a Frogpond user, I want loading, refreshing, and error states to stay within the affected interface, so that integrations do not disrupt the whole page.
22. As a Frogpond user, I want to configure an enabled plugin through Frogpond, so that feature setup is easy to find.
23. As a Frogpond user, I want a local-only plugin to work without a service connection, so that features such as pinned links need no unnecessary account setup.
24. As a Frogpond user, I want plugin configuration and data to remain independent between browser profiles and machines, so that personal and work installations stay separate.
25. As a Frogpond user, I want to create multiple connections using the same data source, so that I can access more than one organisation, account, or endpoint.
26. As a Frogpond user, I want to give connections recognisable names, so that I can select the right service context in each plugin.
27. As a Frogpond user, I want to rename a connection without breaking plugin bindings, so that labels can change without repeating setup.
28. As a Frogpond user, I want several plugins to share one connection, so that I configure and authenticate service access once.
29. As a Frogpond user, I want one plugin to select multiple compatible connections, so that a single panel can cover several organisations.
30. As a Frogpond user, I want each plugin to save its chosen connections and filters independently, so that different interfaces can use the same service differently.
31. As a Frogpond user, I want to see each connection's availability and authentication status, so that I can identify which service context needs attention.
32. As a Frogpond user, I want to connect and reauthenticate through an explicit action, so that opening a new tab does not unexpectedly start a login flow.
33. As a Frogpond user, I want a connection failure to leave other connections usable, so that one unavailable organisation does not hide all my results.
34. As a Frogpond user, I want to disconnect a connection independently of disabling plugins, so that I can remove service access without losing plugin layout and preferences.
35. As a Frogpond user, I want plugins to explain when a required source or connection is unavailable, so that I know how to complete their setup.
36. As a Frogpond user, I want disabling one plugin to leave a shared connection available to other consumers, so that unrelated features keep working.
37. As a Frogpond user, I want cached data to remain associated with its connection and query, so that different organisations or filters never show one another's results.
38. As a Frogpond user, I want equivalent requests to be coordinated across plugins and open new tabs, so that shared integrations avoid unnecessary service traffic.
39. As a Frogpond user, I want remote-data interfaces to distinguish unavailable or stale data from current results, so that I understand what I am seeing.
40. As a Frogpond user, I want the clock, bundled photographs, local tasks, and local-only plugins to remain usable offline, so that service failures do not prevent opening a useful new tab.
41. As a plugin author, I want to provide my own Vue interface, so that I can build the interactions my feature needs.
42. As a plugin author, I want to declare whether I provide a panel, a widget, or both, so that Frogpond can present the appropriate controls.
43. As a plugin author, I want shared presentation components and theme values, so that my plugin fits the page without rebuilding Frogpond's styling.
44. As a plugin author, I want a defined plugin-specific persistence API, so that my data does not require changes to the core workspace schema for every new feature.
45. As a plugin author, I want to declare required data-source capabilities, so that Frogpond can identify compatible connections and missing dependencies.
46. As a plugin author, I want to request data through selected connections without handling raw credentials, so that presentation code is independent of authentication.
47. As a plugin author, I want explicit activation, subscription, and cleanup behaviour, so that my plugin participates correctly in enabling, disabling, and panel closure.
48. As a data-source author, I want to implement service-specific queries and authentication behind a defined adapter contract, so that several plugins can reuse my integration.
49. As a data-source author, I want each request to have an explicit connection context, so that credentials, endpoint configuration, results, and failures are correctly scoped.
50. As an addition author, I want documented package metadata and host compatibility requirements, so that I can build additions independently and understand installation failures.
51. As an addition author, I want documented update and saved-data migration behaviour, so that compatible releases can preserve user configuration.
52. As a Frogpond user, I want recoverable plugin errors to stay within the affected plugin, so that other features and core page controls remain usable.
53. As an existing Frogpond user, I want my to-do lists, settings, clock, and daily photo behaviour preserved when the framework is introduced, so that extensibility does not cost existing functionality.
54. As a Frogpond user, I want the baseline page to appear while optional additions initialise, so that integrations do not make each new tab feel slow.

## Implementation Decisions

### Confirmed foundations

- Continue using Vue 3, TypeScript, Vite, and the existing unpacked Chrome/Edge extension installation. Browser-store distribution is outside this feature.
- Distinguish display plugins, data-source adapters, and configured connections in the domain model and public authoring contracts.
- Support independently authored and built local plugin and data-source packages. Initial framework installation requires a normal Frogpond build; later compatible additions target installation and reload without recompiling the core application.
- Allow one instance per plugin ID per browser profile. Allow multiple connection records for every data-source type. These cardinalities are independent.
- Treat all additions as trusted local code. Keeping credentials behind a connection API is a responsibility boundary, not a security sandbox for code sharing Frogpond's execution context.

### Installation, discovery, and compatibility

- Add runtime discovery and registration in place of requiring a manually edited application import for every addition. Each addition needs stable identity, kind, display metadata, package version, host compatibility information, and entry-point information. Plugins also declare supported presentation modes and source dependencies.
- Keep independently maintained source and compiled packages outside disposable build output. Provide an explicit local installation or restoration workflow that places compatible resources in the unpacked installation and records them for discovery.
- The no-core-rebuild target permits building the addition, copying compiled local resources, updating installation metadata, and reloading the extension. It does not imply importing arbitrary executable files from outside the installed extension directory.
- New browser API or host-access requirements may still require a documented manifest change and extension reload. Permission changes must be distinguished from recompilation of the core application.
- Validate addition identity, metadata, compatibility, and dependencies before activation. Duplicate IDs, missing entries, malformed metadata, or incompatible contracts must produce an understandable unavailable state without replacing working configuration silently.
- Updates use stable addition identities. Saved data must be preserved or explicitly reported as incompatible; an unsupported migration must not silently reset it.
- The exact package format, installation command, registry format, host SDK packaging, Vue-runtime sharing mechanism, and compatibility policy are implementation-plan decisions. They must satisfy the independently built loading proof before being treated as established.

### Page host and plugin presentation

- The page host owns placement, size constraints, common containers, panel controls, focus handling, and integration with Customize. The plugin owns the content and interactions within its supplied components, including its configuration interface and loading, empty, and error presentations.
- Support panel-only, widget-only, and combined plugins. Persistent widget visibility is independent of plugin enablement. Disabling removes all of the plugin's presentation and activity while retaining saved configuration.
- Make shared typography, colour, spacing, transparency, and controls available through the authoring SDK. Plugin content should inherit the restrained visual system and avoid unexpected page-level style changes.
- Use defined placement regions and supported sizes as the initial layout approach. Retain the existing one-open-panel behaviour as a working default. These defaults preserve the current interaction model; freeform layout is not required.
- Generalise existing panel opening, closing, Escape handling, and focus restoration for dynamically registered panels. A plugin's widget may request opening its own panel through the host.
- Load optional additions without blocking the baseline page. Contain ordinary loading, activation, rendering, and request errors at the affected boundary. A same-context plugin that blocks the main thread is not isolated by this design.

### Data-source and connection model

- A data-source adapter owns service-specific authentication behaviour, query capabilities, response handling, and translation of provider failures into usable status. The host supplies connection management and access to the selected adapter capabilities.
- Each adapter describes its required connection configuration and supported capabilities, so an independently installed source can participate in setup without hardcoded provider forms in the core. The exact configuration-form contract is an implementation-plan decision.
- A connection has a stable ID independent of its editable name, an owning data-source ID, endpoint/account configuration, connection-specific authentication state, and associated cache context. Renaming a connection must not change bindings.
- Centralise connection setup, status, reconnect, and disconnect independently of plugin configuration. A plugin stores selected connection IDs and its own query or display preferences.
- Permit multiple plugins to select the same connection and one plugin to select multiple compatible connections to the same source. A plugin decides whether to combine, group, or switch between their results; the framework supplies connection identity with data and status.
- Keep provider-specific query capabilities explicit. This PRD does not require a universal repository, workflow, or pull-request model shared by all providers.
- Keep credential acquisition and use behind the adapter/connection boundary. Do not pass raw credentials through the normal display-plugin API or place them in the general workspace snapshot. The concrete credential-storage mechanism and provider authentication flow remain to be designed.
- Connecting or reauthenticating requires an explicit user action. An unavailable dependency or connection presents a recoverable setup state rather than triggering repeated login prompts during new-tab startup.
- Disconnecting stops requests for that connection and removes retained credentials and private cached responses for it, while preserving plugin configuration and explicit connection references for recovery. Unaffected connections continue working. Remote credential revocation, where relevant, depends on the eventual provider integration.
- Missing or removed data-source packages leave dependent connection/plugin records identifiable but unavailable. They must not erase unrelated configuration.

### Shared requests, lifecycle, and persistence

- Coordinate equivalent in-flight requests and cached results by connection identity, capability, and normalised query parameters. Include authentication changes in invalidation so results cannot leak across account changes or reconnects.
- Coordinate equivalent demand across consumers, including open Frogpond tabs. Multiple consumers of the same request should share service work; different connections or different queries must remain independent.
- Model refresh demand and subscription ownership explicitly. Disabling a plugin releases its subscriptions, timers, and pending consumer work. Shared work continues only when other consumers still require it.
- Closing a panel is distinct from disabling its plugin or disconnecting a source. Rendering and data-demand lifetimes must be explicit, including the case where a widget remains visible after its panel closes. Exact refresh intervals and hidden-panel policies are implementation-plan decisions.
- Keep plugin-owned data, host preferences, connection configuration, credentials, and response caches as distinct persistence concerns. Version stored records where needed and provide a defined migration boundary without adding every plugin's schema to the core workspace.
- Preserve machine/profile-local storage and the existing ability to reflect settings changes between open tabs. Define conflict and invalidation behaviour for the new records; do not let a whole-workspace write overwrite independent connection or plugin updates.
- Keep the current saved to-do data and preferences readable when introducing the framework. Converting existing built-in features into independently packaged plugins is not a prerequisite.

### Initial proof and delivery boundary

- Begin with a feasibility proof using separately built local Vue plugin and data-source packages in real unpacked browser installations. Verify discovery, rendering, source execution, Vue compatibility, extension policy compliance, and the chosen cross-tab coordination approach.
- Use deterministic sample additions to prove shared connections and multiple connections without requiring real GitHub or Azure DevOps credentials. Two sample consumers and two connection records to one sample source are sufficient to exercise the framework contract.
- A live service adapter or polished pinned-links plugin may follow, but neither has been selected as a mandatory production integration for this delivery.
- If the loading proof fails under the selected browser/runtime arrangement, record the evidence and revisit the packaging decision before building the full framework. Requiring core recompilation is an acknowledged fallback from the discussion, not a silently acceptable substitute for the preferred installation outcome.

## Testing Decisions

The user confirmed the primary testing approach: verify installation, enabling, rendering, and disabling in a loaded unpacked extension; prove that two plugins share one connection; and reuse existing Vue interaction tests for regression coverage.

- **Primary acceptance seam:** exercise the installed, production-built extension through the documented user and author workflows. This is the highest useful seam because runtime discovery, separately compiled packages, browser policy, and extension reloads cannot be established by a component-only test.
- **No-core-rebuild proof:** build Frogpond once, record the core application bundle identities, then independently build/install a sample plugin and source. Reload and demonstrate their use without recompiling or editing core application code. Updating the sample addition must also preserve compatible saved configuration. Installation metadata and documented manifest changes are recorded separately from core bundle changes.
- **Shared-source proof:** connect two plugins to one connection and observe the source's externally visible request count. Equivalent concurrent requests share work. Disabling one consumer leaves the other working; disabling the final consumer releases its demand.
- **Multiple-connection proof:** create two named connections to the same sample source and bind one plugin to both. Use overlapping item IDs and different results to demonstrate that caches and errors remain scoped. Rename one connection, fail or disconnect the other, and verify bindings and unaffected results remain correct.
- **Cross-tab proof:** open multiple Frogpond tabs using the same connection and query. Verify equivalent demand is coordinated, configuration changes propagate, and closing a tab or disabling a plugin does not prematurely terminate another consumer's work. Different connection/query combinations must not share the wrong response.
- **Lifecycle and recovery:** verify disabled additions do no scheduled or subscription work, re-enabling restores configuration, opening/closing panels behaves correctly with widgets present, missing dependencies have a recoverable status, and failed or incompatible packages do not take down the baseline page. Test storage failure and unsupported saved-data versions through their visible outcomes.
- **Presentation and accessibility:** test panel-only, widget-only, and combined plugins; independent widget visibility; placement constraints; shared visual treatment; Escape and close actions; trigger focus restoration; and narrow or short viewports. Inspect actual browser rendering for theme and overflow issues.
- **Persistence and privacy boundaries:** use separate browser profiles to verify independent installation and data. Verify the normal plugin data API does not return raw credentials and general saved workspace/configuration records do not contain fixture credentials. Verify disconnect removes the affected retained credentials/private response cache. This does not attempt to prove hostile-code isolation.
- **Existing seams and prior art:** extend the current application-level Vue Test Utils/Vitest interactions for panel exclusivity, focus, preferences, and persistence after reopening. Reuse the workspace suite's public-behaviour patterns for malformed storage, unavailable storage, and multi-tab updates. Preserve the daily-photo suite's offline and date-boundary coverage.
- **Artifact verification:** extend the current production-extension verifier as necessary for the chosen installation model. Continue checking local executable resources and extension policy; update the baseline zero-permission assumptions only when justified by the planned runtime or a specific source capability.
- **Browser coverage:** demonstrate the loading and lifecycle proof in both unpacked Chrome and Edge. Record exact browser versions and any limits; do not infer successful Edge behaviour solely from a Chromium-only test.
- **Test quality:** assert rendered behaviour, saved outcomes, source-visible requests, and cleanup observable at public boundaries. Avoid tests tied to internal registries, private function calls, or a predetermined loader implementation. Add lower-level contract tests only where the installed-extension or existing app seam cannot diagnose a meaningful failure efficiently.

## Out of Scope

- Browser-store submission, a public marketplace, remote executable-code installation, automatic public discovery, and store-compatible third-party distribution.
- Security isolation or permission sandboxes for hostile or untrusted plugins. Initial additions are trusted local code.
- Multiple instances of the same display plugin within one browser profile.
- Cloud accounts for Frogpond, cloud synchronisation, or automatic sharing of personal/work settings, credentials, packages, or data.
- Arbitrary drag-and-drop placement, unrestricted resizing, or a general dashboard/page builder.
- Mandatory conversion of the existing clock, photographs, or to-do feature into separately distributed plugins.
- A production GitHub, Azure DevOps, or pinned-links implementation as part of the framework acceptance requirement. Their detailed functionality and authentication remain follow-on scope.
- A universal schema for all providers' repositories, actions, pull requests, builds, and work items.
- A commitment to remote mutation features such as approving PRs or triggering builds. The read/write scope of production integrations has not been decided.
- A backend service, secret-hosting proxy, companion native application, or separate browser extension per addition.
- Additional baseline-product features such as live daily-photo fetching, recurring tasks, or unrelated changes to the new-tab experience.

## Further Notes

### Current codebase and integration seams

Frogpond already separates Vue components, clock/date behaviour, photo selection, and workspace persistence. Page composition still imports each feature directly, uses a fixed set of panel names, and exposes a to-do-specific visibility setting. The shared panel shell and existing accessibility interactions are useful foundations for the dynamic host.

The current persistence layer stores one versioned workspace snapshot and synchronises it through storage events. New independent plugin and connection records need defined ownership so future additions do not require extending that snapshot for every feature. Current builds verify a permission-free Manifest V3 artifact with local scripts; source integration and any background coordination must explicitly account for changes to those assumptions.

No existing project glossary, architectural decision records, or numbered feature documents were present when this PRD was created. The user selected the `FROG` feature prefix and confirmed the proposed testing approach. `ready-for-agent` is recorded in this document's metadata; no connected issue tracker was supplied and no external issue was created.

### Feasibility and decisions for the implementation plan

The local plugin-folder approach is a proposed design based on unpacked-extension behaviour, not an implemented plugin API. The feasibility proof must establish it before the framework is described as working. Relevant primary documentation includes [Chrome unpacked extensions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-an-unpacked-extension), [extension content security policy](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy), and [Edge sideloading and reload](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading).

The implementation plan must settle:

1. Local package layout, metadata, discovery, installation, update, removal, and restoration after core builds.
2. The author SDK and how independently built Vue components share or interoperate with the host runtime.
3. Version compatibility, stored-data migrations, and recovery when a package cannot load its saved version.
4. Where data-source code executes, how its independent loading works in that context, and how shared request demand is coordinated across tabs within browser lifecycle constraints.
5. Credential storage and authentication suitable for each eventual live adapter; no provider-specific login mechanism is selected here.
6. The permission-declaration and permission-request workflow, including additions needing previously undeclared hosts or browser APIs.
7. Refresh policy, cache freshness/expiry, cancellation, and behaviour when only hidden consumers remain.
8. Exact placement regions and sizes, plus the initial manager/configuration interface within Customize.

These are build-time choices constrained by the product outcomes above. They are not additional requirements to interview the user about before this PRD can be used for planning.

### Scope interpretation

The confirmed objective is the extensible framework and reusable connections. The user explicitly accepted local unpacked installation, both panels and widgets, one plugin instance, and multiple connections to the same service. Examples of specific panels, author filters, and provider resources explain the intended flexibility; they do not silently commit this feature to shipping every example integration.

### MVP delivery clarification

After this PRD was drafted, the user requested a minimal MVP, accepted a single implementation plan with three runnable milestones, and chose to implement directly from that plan without tickets. The [implementation plan](IMPLEMENTATION_PLAN.md) records the concrete build defaults and proportionate verification: retain the existing checks, add a few targeted behavioural tests, and use a short manual browser smoke sequence.

The plan includes a basic pinned-links example and deterministic sample consumers/source. Live GitHub/DevOps integrations remain follow-on work. Its MVP lifecycle policy permits a bounded shared read already in progress to settle after a view closes, while preventing new consumer work and rejecting responses from disconnected or changed connection contexts. There is no background polling or general migration platform in this first delivery.
