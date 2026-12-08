# Curated links

An independently compiled, local Frogpond plugin (`curated.links`). **Links** opens the same sliding glass drawer used by Repositories, with a small chain icon in the launcher. It needs no data-source connections.

## Build and install

Install the workspace dependencies with `pnpm install`, then run these commands from the Frogpond checkout.

```sh
pnpm --filter "./addons/curated-links" run test
pnpm --filter "./addons/curated-links" run build
pnpm run build
pnpm run addons:install addons/curated-links/dist
node scripts/verify-extension.mjs
```

The first core build supplies the launcher icon, optional browser permission declarations, support for widgets under the clock, and panel header actions. If updating an older Frogpond build, rebuild core once to place the refresh icon beside the drawer's close button. Older hosts retain a refresh icon inside the drawer content. Later plugin updates need only the plugin build and install commands. The compiled package lives in `addons/curated-links/dist`; the installer retains its durable copy and restores it on future core builds. This package uses the repository's existing toolchain, with no extra installation required.

Reload Frogpond at `chrome://extensions` or `edge://extensions`, open a fresh new tab, and enable **Links** in **Customize**. Choose its side and regular/wide size there. Existing tabs need reloading to use updated code.

Turn on **Show Links widget** in **Customize → Plugins → Links** to display your favourites under the clock. The widget follows the clock's Center or Upper placement.

## Curate links

- Hover over a list name and click **+**, then choose **New link** or **New list** to add an entry directly underneath it. Collapsed lists expand automatically. Type the address or list name, then press **Enter** to save or **Escape** to cancel. Invalid entries stay in the input so you can correct them. The button also appears on keyboard focus and remains visible on touch screens.
- **+ Add** offers the same choices for a quick link or a top-level list. **+** beside **Quick links** also offers both; new lists created there go at the top level. Compact rows, disclosure arrows, and subtle hover highlighting give the hierarchy an Explorer feel. Click a list name to collapse or expand it; this choice is saved.
- Drag links and lists into any order, including mixing them at the top level or inside a list. Drop in the upper or lower half of a link row, or near a list heading's upper or lower edge, to place the item before or after it; a thin line marks the insertion position. Moving a list keeps all its links and nested lists together. You can also press **Alt+Up** or **Alt+Down** on a focused link or list to move it among its siblings. Your chosen order is saved.
- Drop in the middle of another list's heading to make that list the item's parent. Valid destinations highlight as you drag over them, and collapsed destinations expand after a drop. Drop on **Move to Quick links** or **Move to top level**, shown while dragging, to remove its parent; links can also be dropped on the **Quick links** heading. Dropping inside the current parent, the list itself, or its descendants leaves the collection unchanged. Press **Escape** or release outside a destination to cancel.
- Addresses default to HTTPS: enter `example.com/docs` to save `https://example.com/docs`. You can still paste a complete HTTP or HTTPS address; existing HTTP links retain their original address. Other URL schemes and embedded credentials are rejected.
- Click **Manage** to show **Edit** buttons for links and lists; **Done** hides them again. A link's favourite star sits immediately to the left of its Edit button at the far right of the row. You can also press **F2** on a focused link or list. The selected row becomes an inline editor, with its name selected for replacement. A link's display name is on the first line and its address on the line below; **Tab** moves between them. A list name edits directly in its heading.
- Press **Enter** or click the checkmark to save, or **Escape** or the cross to cancel. Focus returns to the saved or cancelled item. Invalid edits retain both fields for correction. Leave the display name blank to use the visited page title or address. Moving focus between fields does not save or discard the edit.
- Expand **Move or delete** inside the editor to change a link's list or a list's parent using the keyboard or touch, or delete it. Dragging is paused while an inline creation or edit is open, keeping its draft in place. A list cannot be placed inside itself or its descendants. Deleting a list promotes its links and nested lists to its parent, retaining all links.
- Each link is one line: a favicon (or a small folded-page icon) and its custom display name, the visited page's title, or its address, in that order. Long labels truncate visually; the full label and address are available on hover. Links open in a new tab by default. In **Customize → Plugins → Links → Configure**, turn off **Open links in a new tab** to use the current tab instead. The setting applies to links in both the drawer and the favourites widget and updates across open tabs.

## Favourite quick links

Hover over a link or focus its row, then click its star to add it to favourites. **Manage** keeps the stars visible, and they are always available on touch screens. Filled stars identify favourites. Click again to remove a favourite; the original link stays in its list.

The Links widget shows favourites from every list, including collapsed lists, in their own saved order. Each quick link displays a favicon above a single-line name, truncated with an ellipsis when needed. The full name and address are available on hover. Page titles and icons use the same optional browser details as the drawer; otherwise the widget uses custom names or addresses and a placeholder icon.

Drag quick links to rearrange them, or press **Alt+Left** or **Alt+Right** while a quick link has focus. New favourites append at the end. Reordering never changes a link's parent list. Renaming, moving, and collapsing lists retain favourites; deleting a link removes it from the widget. The drawer and widget update together across open tabs.

## Fuzzy search

Enable **Fuzzy finder** and **Links** in Customize, then choose **Links** among the finder's search providers. It searches every saved link, including favourites and links inside collapsed or nested lists, by display name, address, and list path. Saved names and addresses are searchable immediately while permitted browser-history titles load, without fetching sites or requesting additional permissions. Searching only reads the saved collection; it does not migrate or rewrite it. Turn off **Links** in the finder settings to exclude links while keeping other providers searchable.

## Page titles and favicons

Click **Use browser page details** in the drawer and accept the browser's optional `history` and `favicon` permissions. These apply to the extension and can be revoked in the browser's extension settings. Browser history permission permits history access; this plugin only looks up the addresses you have saved. It never edits history.

For a saved address with an exact visit in the current browser profile, the plugin uses the title in local browser history and the browser's cached favicon. Custom display names always take precedence. Unvisited addresses use a simple placeholder icon and their address unless you supply a name. A visited page without a saved title also uses its address; a missing favicon uses the browser's default icon or the placeholder. No site is fetched to discover its title or icon, and no external favicon service is used.

Details refresh when the drawer opens, when the window regains focus, or when you click the refresh icon beside the close button. Its tooltip and accessible name are **Refresh page details**; it appears after browser page details are enabled and is disabled while reading. There is no polling. Path, query, and fragment remain part of the address identity, so a different page on the same site cannot lend its title. If a history search cannot return an exact title, the address remains the fallback.

Before permissions are granted, or in a Vite preview without extension APIs, custom names and addresses still work with placeholder icons. Page details are temporary and are not saved in the plugin record. Removing history restores the fallback at the next refresh. The plugin stores its links, list hierarchy, custom names, collapse choices, item order, independent favourite order, and link-opening preference in Frogpond's scoped local storage, shared across this profile's new tabs. Version 1, 2, and 3 collections migrate to version 4, retaining every existing link, list, and their displayed order; version 2 and 3 favourites keep their order, while version 1 starts with no favourites. Existing collections keep opening links in new tabs until you change the setting. The migrated record is written only when you make a change. Unsupported saved formats are retained and shown as an error rather than overwritten. The separate `pinned.links` example and its saved data are unchanged.

## Verification

The package tests cover storage migration and validation, mixed link/list order, favourites and their independent order, HTTPS defaults, inline link/list creation and editing, keyboard reordering, cancellation and focus restoration, retained drafts across other-tab changes, drag/drop reparenting and invalid destinations, nested moves and deletion, naming and icon fallbacks, the saved link-opening preference in both views, settings updates and cleanup, browser permission/error/cancellation behaviour, and drawer/widget interactions. Run its build/typecheck and Frogpond's `pnpm run check` after host changes.

In an unpacked Chrome or Edge extension, check enabling and opening the drawer, hover **+** on a nested or collapsed list, create both links and lists inline, enter addresses without a scheme, F2 to edit, Tab from display name to address, Enter/Escape in either field, invalid-entry retry, accepting/denying page details, visited/unvisited links, saving and reloading, mixing links and lists in either order at the root and in nested lists, placing an item after an expanded list's whole branch, Alt+Up/Down reordering, dragging complete list branches into lists and back to the root, self/descendant rejection, cancelled drags, moving and deleting through the inline options, and focus restoration. Enable the widget, favourite links from different lists, reorder with dragging and the keyboard, check updates between the drawer, widget, and another tab, toggle **Open links in a new tab** in Configure and check navigation from both views, verify the favourite star is left of Edit in Manage, and check Center/Upper clock placement in narrow/short windows. With many favourites, scroll to the last tile. A development server uses the empty baseline catalog; a built preview uses different browser storage and cannot verify extension permissions or CSP.
