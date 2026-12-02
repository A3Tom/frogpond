# Fuzzy Find

Search the data offered by other enabled Frogpond plugins from one compact search box. Matching supports partial names and ordered letters, so `frgpd` can find `Frogpond`. Results show which plugin supplied them. Links and remote repositories open their URL; a local repository without a remote opens Repositories.

## Build and install

From the Frogpond checkout, using its existing npm dependencies:

```sh
npm --prefix addons/fuzzy-finder run test
npm --prefix addons/fuzzy-finder run build
npm run addons:install -- "$PWD/addons/fuzzy-finder/dist"
```

Build the host once after updating to the shared-search SDK, reload its extension card, then open a fresh tab. Future compatible add-on updates need only their own build and installation.

## Customize

1. Enable **Fuzzy Find** and the plugins you want to search.
2. Open **Customize → Plugins → Fuzzy Find → Configure** and choose the searchable plugins. For example, turn **Search Links** off and keep **Search Repositories** on to see only repository matches for `frogpond`. These choices do not disable the plugins themselves.
3. Set the plugin's keyboard shortcut in Customize. On the Frogpond page, it reveals and focuses search in a centered popup. Browser-reserved shortcuts may be unavailable.
4. Enable **Always display search box** to keep search on the page. Its default placement is below the clock; the shortcut focuses the existing box when visible.

Use the arrow keys to choose a match, Enter to open it, and Escape to dismiss search. **Refresh search data** rereads the selected providers. No provider request runs until you enter a search; typing then ranks the loaded items locally. Ordinary provider failures appear beside results from the other providers.

Only installed, enabled plugins that expose search entries appear in the settings. Install updated Links and Repositories packages to search them. New providers can implement the optional [shared-search SDK](../../docs/PLUGIN_AUTHORING.md). Search stays in the current browser profile and uses each provider's existing selected connections. It does not access another plugin's private storage or credentials.
