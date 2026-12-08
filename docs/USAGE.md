# Using Frogpond

[Back to the README](../README.md)

## Install

Frogpond runs as an unpacked extension in Chrome or Edge.

If you have a [release build](RELEASES.md), extract the chosen extension ZIP into a permanent folder. If you are building from source, follow [development setup](DEVELOPMENT.md), then run `pnpm run build`.

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select the extracted folder containing `manifest.json`, or this project's `dist` folder.
4. Open a new tab and accept the change if the browser asks.

Keep the installed folder in place. After updating its files or rebuilding core, click **Reload** on Frogpond's extension card and open a fresh new tab. Add-on updates require their own build and install; see [local packages](DEVELOPMENT.md#local-packages).

Disabling or removing Frogpond restores the usual new-tab page. Enable only the new-tab extension you want to use. Chrome does not allow extensions to replace its incognito new-tab page.

## Make it yours

Open **Customize → App settings** to change your name, clock, layout, background dimming, and visible controls. **App settings**, **Plugin hotbar**, **Plugins**, **Connections**, and **Configuration** are collapsible sections; expand only the ones you need. Collapsing a section keeps its settings and any entered form values while Customize stays open.

- Choose 12-hour or 24-hour time, seconds, and a greeting.
- Use **To-do** to create multiple lists and add, edit, complete, or remove tasks.
- Under **Your layout**, use **Customize icon only**, **Location icon only**, and **To-do icon only** to hide individual button labels. **All icons only** also hides the Frogpond wordmark text; switching it off restores every label.
- Open **Location** for the photograph's place, photographer, source, and license.

The sixteen bundled photographs rotate by local calendar date and repeat every sixteen days. The baseline clock, photos, and tasks work offline without an API key. See [photo credits](../public/backgrounds/CREDITS.md).

## Enable add-ons

Installed plugins start disabled. In **Customize → Plugins**, expand a plugin's section to enable it, show its optional widgets, and configure connections. Each plugin starts collapsed, with **Enabled**, **Disabled**, or **Needs attention** visible in its header. Their panels appear in the centered footer beside Location and To-do; scroll the bar horizontally when space is limited.

- [Links](../addons/curated-links/README.md): quick links, nested lists, custom names, and a favourites widget.
- [Repositories and Pipelines](../addons/repository-activity/README.md): GitHub, local repository activity, and Azure DevOps, with separate named connections. See that guide for tokens, pipeline permissions, and the local helper.
- [Azure Resources](../addons/azure-resources/README.md): browse subscriptions, resource groups, and resources using your local Azure CLI sign-in.
- [Fuzzy Find](../addons/fuzzy-finder/README.md): search enabled providers together, or scope to one with `/links`, `/repos`, or `/az`. Set a custom shortcut and optionally show a search box below the clock.
- The [development guide](DEVELOPMENT.md#local-packages) covers installing packages and trying the included examples.

Repositories and Pipelines use all configured compatible connections by default. Each plugin's section lets you select specific connections; existing nonempty selections are retained. Add or edit shared connections under **Customize → Connections**.

Use **Customize → Plugin hotbar** to choose which enabled plugins appear in the bottom bar. Removing an icon keeps the plugin enabled, including its widget, connections, and data. Use **Move earlier** and **Move later** to change the order, or drag an icon onto another in the hotbar. The bar scrolls horizontally on narrow screens.

The first ten hotbar items automatically use **1–9**, then **0**. These numbers follow the visible order. Type or record a custom **Keyboard shortcut** to keep a key with its plugin when reordered; clear the field to turn its shortcut off, or choose **Reset to automatic** to restore numbering. Custom shortcuts take priority when they overlap an automatic number, and still work if their icon is removed. Plain keys do not activate while typing or selecting values in controls. Shortcuts open the plugin panel or focus a visible widget that supports shortcut focus, such as the Fuzzy Find search box. Choices, order, and custom shortcuts are saved locally and included in configuration exports.

**Hide plugin** disables a plugin and moves it into **Hidden plugins** while keeping its data, layout, widget choice, and connections. Choose **Restore** to bring it back, then enable it when wanted. Disabling or removing a package retains its saved data for a compatible package with the same ID.

For Fuzzy Find, use **Customize → Plugins → Fuzzy Find → Configure** to choose which plugins are searched. Type `/links frogpond` or `/repos frogpond` to search just one of those plugins, or type `/` to see the available prefixes. In the Fuzzy Find section, click the **record icon** beside its shortcut, press a combination such as **Ctrl+Space**, then press **Enter** to confirm. Press another combination to replace the preview, or **Escape** or the recording icon to cancel. You can also type a shortcut such as `Ctrl+Space` or `Mod+K` and press Enter; clear the field to turn it off. Enable **Always display search box** to keep the box on the page instead; its default placement is under the clock and the shortcut focuses it there. Shortcuts work while the Frogpond page has keyboard focus, and browser shortcuts may take priority. `Mod` accepts Ctrl or Command. Other plugins must expose search entries to appear in the search settings.

## Export and import configuration

Frogpond stores tasks, settings, and add-on data in the current browser profile on this device. There is no Frogpond account, backend, or cloud sync. Settings and tasks update between open tabs of the same origin. Development preview and the installed extension have separate storage. Treat clearing browser data or uninstalling the extension as removing its saved configuration.

To back up or move your configuration:

1. Open **Customize → Configuration → Export manifest**.
2. On the destination browser, install the same compatible packages and reload Frogpond.
3. Choose **Import manifest**, select the exported JSON, and review the summary.
4. Choose **Replace current configuration** to apply it and reload the tab. Export the current setup first if you want to keep it.

The export includes settings, lists and tasks, background choice, plugin preferences (including hidden plugins), plugin data, and named connection setup. Saved data for unavailable packages is included. Tokens, passwords, and query caches are excluded. Imported connections retain their IDs and plugin selections but start disconnected; edit their setup to add credentials and reconnect.

Invalid files leave the configuration unchanged. Package files, browser permission grants, and native helper registration are separate from the export. Back up private package sources and the durable package store separately.

The JSON format is `frogpond-config`, version `1`. `workspace` contains settings and tasks; `addons` contains versioned plugin preferences, data, and connection records under stable IDs. Compatible unknown plugin payloads are preserved. Unsupported manifest versions are rejected; unsupported local records are retained or block a conflicting replacement.

## Browser permissions

The [Manifest V3 configuration](../public/manifest.json) declares access to `api.github.com` and `dev.azure.com` for optional repository and pipeline connections, plus `nativeMessaging` for the separately registered local helpers. The helpers run on demand. The setup guides cover Windows, Linux, and macOS. [Local repositories](../addons/repository-activity/README.md#local-helper-setup) · [Azure Resources](../addons/azure-resources/README.md)

Links can request optional `history` and `favicon` access through **Use browser page details**, to show visited page titles and cached favicons. Without that access, or for unvisited pages, it uses placeholder icons and URLs unless you supply names. The baseline clock, photos, and tasks do not use these permissions.
