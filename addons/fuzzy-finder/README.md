# Fuzzy Find

Search the data offered by other enabled Frogpond plugins from one compact search box. Matching supports partial names and ordered letters, so `frgpd` can find `Frogpond`. Results show which plugin supplied them. Links and remote repositories open their URL; a local repository without a remote opens Repositories.

## Search one plugin

Type `/links frogpond` to search Links, `/repos frogpond` to search Repositories, or `/az storage` to search Azure Resources. Prefixes are case insensitive. Type `/` to see the available prefixes, or find them beside each plugin in Fuzzy Find's settings. Fuzzy Find reserves `/links` and `/repos` and uses package IDs as prefixes for other searchable plugins. A prefix followed by a space and search terms queries only that source, which must be enabled and selected in Fuzzy Find. Omit the prefix to search across your selected plugins. [Azure Resources setup](../azure-resources/README.md)

## Build and install

Install the workspace dependencies with `pnpm install`, then run these commands from the Frogpond checkout.

```sh
pnpm --filter "./addons/fuzzy-finder" run test
pnpm --filter "./addons/fuzzy-finder" run build
pnpm run addons:install "$PWD/addons/fuzzy-finder/dist"
```

Build the host once after updating to the shared-search SDK, reload its extension card, then open a fresh tab. Future compatible add-on updates need only their own build and installation.

## Customize

1. Enable **Fuzzy Find** and the plugins you want to search.
2. Open **Customize → Plugins → Fuzzy Find → Configure** and choose which plugins Fuzzy Find can search. These choices apply to both general and scoped searches.
3. Set the plugin's keyboard shortcut in Customize. Click the **record icon** beside the shortcut, press a combination such as **Ctrl+Space**, then press **Enter** to save. Press **Escape** or click the recording icon again to cancel. You can also type `Ctrl+Space` and press Enter. On the Frogpond page, the shortcut reveals and focuses search in a centered popup. Browser-reserved shortcuts may be unavailable.
4. Enable **Always display search box** to keep search on the page. Its default placement is below the clock; the shortcut focuses the existing box when visible.

The magnifying-glass button opens search. The search bar stands on its own; matches appear in a separate compact list underneath. The surrounding page dims while the popup is open or the always-visible box has focus. Use the arrow keys to choose a match, Enter to open it, and Escape or a click on the dimmed page to dismiss search. Escape also leaves the always-visible search box unfocused.

No provider request runs until you enter a search; typing then ranks the loaded items locally. Results appear as each provider responds, so a slow connection does not hold up the others. Saved links and cached repositories are searchable while browser titles and expired repository data refresh. The first repository read without a cache still needs its source scan. Clearing the query and starting again rereads the selected providers through their existing cache. Ordinary provider failures appear beside results from the other providers.

Only installed, enabled plugins that expose search entries appear in the settings. Install updated Links and Repositories packages to search them. New providers can implement the optional [shared-search SDK](../../docs/PLUGIN_AUTHORING.md). Search stays in the current browser profile and uses each provider's existing selected connections. It does not access another plugin's private storage or credentials.
