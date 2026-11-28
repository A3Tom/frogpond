# Curated links

An independently compiled, local Frogpond plugin (`curated.links`). **Links** opens the same sliding glass drawer used by Repositories, with a small chain icon in the launcher. It needs no data-source connections.

## Build and install

From the Frogpond checkout, with its existing dependencies installed and a supported Node version:

```sh
npm --prefix addons/curated-links run test
npm --prefix addons/curated-links run build
npm run build
npm run addons:install -- addons/curated-links/dist
node scripts/verify-extension.mjs
```

The first core build supplies the launcher icon and optional browser permission declarations. Later plugin updates need only the plugin build and install commands. The compiled package lives in `addons/curated-links/dist`; the installer retains its durable copy and restores it on future core builds. This package uses the repository's existing toolchain, with no extra installation required.

Reload Frogpond at `chrome://extensions` or `edge://extensions`, open a fresh new tab, and enable **Links** in **Customize**. Choose its side and regular/wide size there. Existing tabs need reloading to use updated code.

## Curate links

- Hover over a list name and click **+**, then choose **New link** or **New list** to add an entry directly underneath it. Collapsed lists expand automatically. Type the address or list name, then press **Enter** to save or **Escape** to cancel. Invalid entries stay in the input so you can correct them. The button also appears on keyboard focus and remains visible on touch screens.
- **+ Add** offers the same choices for a quick link or a top-level list. **+** beside **Quick links** also offers both; new lists created there go at the top level. Compact rows, disclosure arrows, and subtle hover highlighting give the hierarchy an Explorer feel. Click a list name to collapse or expand it; this choice is saved.
- Drag a link or list name onto another list's heading to make that list its parent. Valid destinations highlight as you drag over them, and collapsed destinations expand after a drop. Moving a list keeps all its links and nested lists together. Drop on **Move to Quick links** or **Move to top level**, shown while dragging, to remove its parent; links can also be dropped on the **Quick links** heading. Dropping on the current parent, the list itself, or its descendants leaves the collection unchanged. Press **Escape** or release outside a destination to cancel.
- Addresses default to HTTPS: enter `example.com/docs` to save `https://example.com/docs`. You can still paste a complete HTTP or HTTPS address; existing HTTP links retain their original address. Other URL schemes and embedded credentials are rejected.
- Hover over a link or list, or focus it with the keyboard, to reveal **Edit**. **Manage** keeps all Edit buttons visible. You can also press **F2** on a focused link or list. The selected row becomes an inline editor, with its name selected for replacement. A link's display name is on the first line and its address on the line below; **Tab** moves between them. A list name edits directly in its heading.
- Press **Enter** or click the checkmark to save, or **Escape** or the cross to cancel. Focus returns to the saved or cancelled item. Invalid edits retain both fields for correction. Leave the display name blank to use the visited page title or address. Moving focus between fields does not save or discard the edit.
- Expand **Move or delete** inside the editor to change a link's list or a list's parent using the keyboard or touch, or delete it. Dragging is paused while an inline creation or edit is open, keeping its draft in place. A list cannot be placed inside itself or its descendants. Deleting a list promotes its links and nested lists to its parent, retaining all links.
- Each link is one line: a favicon (or a small folded-page icon) and its custom display name, the visited page's title, or its address, in that order. Long labels truncate visually; the full label and address are available on hover. Links open in a new tab.

## Page titles and favicons

Click **Use browser page details** in the drawer and accept the browser's optional `history` and `favicon` permissions. These apply to the extension and can be revoked in the browser's extension settings. Browser history permission permits history access; this plugin only looks up the addresses you have saved. It never edits history.

For a saved address with an exact visit in the current browser profile, the plugin uses the title in local browser history and the browser's cached favicon. Custom display names always take precedence. Unvisited addresses use a simple placeholder icon and their address unless you supply a name. A visited page without a saved title also uses its address; a missing favicon uses the browser's default icon or the placeholder. No site is fetched to discover its title or icon, and no external favicon service is used.

Details refresh when the drawer opens, when the window regains focus, or when you choose **Refresh page details**. There is no polling. Path, query, and fragment remain part of the address identity, so a different page on the same site cannot lend its title. If a history search cannot return an exact title, the address remains the fallback.

Before permissions are granted, or in a Vite preview without extension APIs, custom names and addresses still work with placeholder icons. Page details are temporary and are not saved in the plugin record. Removing history restores the fallback at the next refresh. The plugin stores its links, list hierarchy, custom names, and collapse choices in Frogpond's scoped local storage, shared across this profile's new tabs. Unsupported saved formats are retained and shown as an error rather than overwritten. The separate `pinned.links` example and its saved data are unchanged.

## Verification

The package tests cover storage validation, HTTPS defaults, inline link/list creation and editing, keyboard cancellation and focus restoration, retained drafts across other-tab changes, drag/drop reparenting and invalid destinations, nested moves and deletion, naming and icon fallbacks, browser permission/error/cancellation behaviour, and drawer interactions. Run its build/typecheck and Frogpond's `npm run check` after host changes.

In an unpacked Chrome or Edge extension, check enabling and opening the drawer, hover **+** on a nested or collapsed list, create both links and lists inline, enter addresses without a scheme, F2 to edit, Tab from display name to address, Enter/Escape in either field, invalid-entry retry, accepting/denying page details, visited/unvisited links, saving and reloading, dragging links and complete list branches into lists and back to the root, self/descendant rejection, cancelled drags, moving and deleting through the inline options, focus restoration, and narrow/short windows. A development server uses the empty baseline catalog; a built preview uses different browser storage and cannot verify extension permissions or CSP.
