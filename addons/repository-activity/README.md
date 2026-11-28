# Repository activity

One repository icon opens a sliding drawer with **Favourites** above **Latest updated**, using the same glass surface as To-do and Customize. Star a repository to move it into favourites; favourites are excluded from the latest list. Drag favourite rows directly into your preferred order. **Arrange** reveals keyboard- and touch-accessible **Move up / Move down** buttons; choose **Done** to hide them. Click either section heading to collapse or expand it. Favourites, their order, and each section's collapsed state are saved in this browser profile and shared between tabs.

Compact rows show the parent directory (including relative subdirectories) above the repository name, with the activity time at the top right. Local absolute paths are not displayed. The repository name and folder icon both open the local project in VS Code, focusing its existing window if the directory is already open or opening a new window otherwise. A separate icon underneath opens its web remote when available. GitHub-only names link to their web remote because there is no local directory to open. Branch and uncommitted changes remain visible; the separate file-activity and last-commit sections are removed. Times under a day read “2 minutes” or “16 hours”; older activity uses a date such as “23 Aug 2026”.

Remote buttons show the GitHub logo for `github.com` and the Azure DevOps logo for `dev.azure.com` or legacy `*.visualstudio.com` remotes. Other hosts keep a generic external-link icon. Logos are bundled locally; displaying them makes no network requests. Controls and row text inherit Frogpond's panel theme.

The [GitHub](https://github.com/simple-icons/simple-icons/blob/13.0.0/icons/github.svg) and [Azure DevOps](https://github.com/simple-icons/simple-icons/blob/12.0.0/icons/azuredevops.svg) glyphs come from Simple Icons under [CC0-1.0](https://github.com/simple-icons/simple-icons/blob/13.0.0/LICENSE.md).

Opening a local folder uses VS Code's [documented `vscode://file/` URL handler](https://code.visualstudio.com/docs/configure/command-line#_opening-vs-code-with-urls), with the project path encoded in the link and its [new-window option](https://code.visualstudio.com/updates/v1_67#_handle-uri-in-new-window), `?windowId=_blank`. VS Code [checks for an already-open folder before creating a window](https://github.com/microsoft/vscode/blob/1.126.0/src/vs/platform/windows/electron-main/windowsMainService.ts#L612-L636). This matches windows opened directly on the project directory; a folder included only in a multi-root workspace may open separately. VS Code must be installed and registered to handle these URLs; Chrome may ask permission to open the application. This works through the browser's external application handler, including Flatpak Chrome, without adding scanner or Flatpak permissions. GitHub-only entries have no local folder action.

Filter both lists by Local or GitHub, search by repository/relative directory/connection name, and refresh explicitly. Local clones retain their own identities, including multiple clones of one remote. A missing or failed connection does not hide another connection's results. A favourite retains a saved snapshot if it falls outside a source's recent results, marked **Saved activity**. Snapshots are hidden when their connection is removed, disconnected, or reconfigured; the saved favourite order is retained if the same repository returns.

The add-on builds three independent API-v1 packages:

| Package ID | Purpose |
| --- | --- |
| `repository.activity` | Repositories icon and drawer; no always-visible widget |
| `github.repositories` | Recent authored GitHub commits |
| `local.repositories` | Read-only snapshots from an on-demand local Git helper |

Either source works alone. Multiple named connections are supported, including separate GitHub accounts and local repository roots. Credentials remain in the source connection; the view receives only normalized repository data. The source code lives here, and the installer keeps compiled copies in Frogpond's gitignored durable package store.

## Build and install

Run these commands from the Frogpond checkout, using its supported Node version and existing npm lockfile. `npm install` at the checkout root supplies the build/test dependencies; there is no additional add-on dependency installation.

```sh
npm install
npm run build
npm --prefix addons/repository-activity run build
npm run addons:install -- addons/repository-activity/dist/github-source addons/repository-activity/dist/local-source addons/repository-activity/dist/plugin
node scripts/verify-extension.mjs
```

After the first host build, ordinary add-on updates require only the add-on build and install commands. Each output directory is independently installable. For one package, use `npm --prefix addons/repository-activity run build -- github-source` (or `local-source` or `plugin`). The normal Frogpond example build script does not build these packages.

Reload the unpacked extension's card at `chrome://extensions` or `edge://extensions`, then open a fresh new tab. In **Customize**, enable **Repositories**, create connections below, and select them for the plugin. Its single icon toggles the drawer. Escape, the close button, and clicking outside close it. Side and size remain host settings in Customize.

The host now declares `nativeMessaging` and the narrowly scoped `https://api.github.com/*` host permission. A host rebuild/reload is necessary the first time to enable these permissions and the optional icon/drawer metadata; compatible package updates do not rebuild core.

## Local helper setup

The helper needs Git and Node installed locally. Registration currently supports Chrome, Chromium, and Edge on **Linux and macOS**. Windows registration is not implemented. No listening port, daemon, watcher, polling, remote service, or GitHub authentication is needed for local scans.

1. Find Frogpond's 32-character extension ID on its browser extension card. Each browser can have a different ID.
2. Run the registration command below from this checkout, replacing `YOUR_EXTENSION_ID`. Use `edge` or `chromium` instead of `chrome` for those browsers.
3. In **Customize**, create a **Local repositories** connection with an absolute directory such as `/data/repositories`. Connect validates access by scanning it. Select that connection for **Repositories**.

```sh
node addons/repository-activity/helper/install.mjs --browser chrome --extension-id YOUR_EXTENSION_ID
```

The command writes a native-host manifest into the selected browser's user-level `NativeMessagingHosts` directory and a launcher under `helper/dist/`. Only the specified extension ID may invoke the helper. The launcher records the exact Node executable and helper path; keep this checkout and Node installation in place, or register again after moving/upgrading them. Custom browser configuration directories may need registration in their own native-host location. Flatpak browsers require the bridge below.

### Flatpak Chrome on Linux

Flatpak Chrome uses a separate configuration directory and cannot launch the host's Node/Git directly. Register its helper with the Flatpak application ID, then allow access to the repository bridge:

```sh
node addons/repository-activity/helper/install.mjs --browser chrome --flatpak com.google.Chrome --extension-id YOUR_EXTENSION_ID
flatpak override --user --talk-name=com.frogpond.Repositories com.google.Chrome
```

Use the extension ID from **this Flatpak browser**. Registration puts the native-host manifest and a small launcher in its application directory, and installs a user D-Bus activation entry. The launcher forwards the native input/output pipes to a fixed, read-only repository scanner running on the host. It needs host `/usr/bin/python3` with PyGObject (`gi.repository.Gio`), Node, and Git; the Flatpak runtime supplies `gdbus`. No compiler or extra npm dependencies are needed.

The only additional Flatpak permission is `com.frogpond.Repositories`. The bridge accepts the registered extension origin and starts the existing bounded scanner; it cannot run a caller-supplied command. Chrome enforces the native-host extension allowlist; D-Bus access trusts the permitted browser application, and the supplied origin is not separate authentication. The bridge starts when requested and exits after outstanding scans finish and a short idle period. Registration does not grant host filesystem access or `org.freedesktop.Flatpak` host-command access to Chrome. See [Flatpak's sandbox permissions](https://docs.flatpak.org/en/latest/sandbox-permissions.html) for the distinction.

After granting the permission, fully quit and reopen Flatpak Chrome, reload Frogpond's extension card, and reconnect in Customize. Reloading a tab alone does not apply changed Flatpak permissions. To remove the additional permission later:

```sh
flatpak override --user --no-talk-name=com.frogpond.Repositories com.google.Chrome
```

### Troubleshooting

The connection distinguishes missing registration, an extension-ID mismatch, failure to start the helper, and a helper that exits before replying. Check the installed registration with the same browser and extension ID (include `--flatpak com.google.Chrome` for Flatpak):

```sh
node addons/repository-activity/helper/install.mjs --browser chrome --extension-id YOUR_EXTENSION_ID --check
```

Native Chrome looks in `~/.config/google-chrome/NativeMessagingHosts`; Flatpak Chrome looks in `~/.var/app/com.google.Chrome/config/google-chrome/NativeMessagingHosts`. Copying a native registration into Flatpak's directory alone does not provide host Node/Git access. The [Chrome native messaging guide](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) explains the browser's error categories and registration lookup.

The Flatpak installer refreshes the session D-Bus service registry when available. If registration ran outside the desktop session or the service reports that its name is not activatable, run this from a desktop terminal:

```sh
gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.ReloadConfig
```

To inspect registration artifacts without changing a browser profile:

```sh
node addons/repository-activity/helper/install.mjs --browser chrome --extension-id YOUR_EXTENSION_ID --output /tmp/frogpond-native-preview
```

The browser starts the helper for each connection validation or uncached read, and the helper exits after one response. It recurses through the chosen root, recognizes ordinary repositories and `.git` worktree pointers, and uses Git to enumerate tracked and nonignored untracked files. It reads metadata and file timestamps, never file contents, and does not fetch, push, change branches, or modify repositories. Common dependency/build directories are skipped during discovery. Symlinked directories and symlink targets are skipped. Embedded repositories reported by Git are also inspected; ignored embedded repositories may require their own root connection.

Common HTTP(S), SSH, and Git remotes become web links, preferring `origin`, with credentials/query strings removed. Repositories without a supported web remote remain visible. SSH aliases and custom provider URL layouts may require manual navigation.

Scans are bounded to 7.5 seconds, 200 repositories, 5,000 discovery directories, and 200,000 candidate files per repository. Partial results include a notice. Choose a narrower root or create additional root connections if limits are reached. An unreadable repository is skipped with a notice rather than discarding other projects.

## GitHub setup

Create a **GitHub repositories** connection in Customize and enter a personal access token in its secret field. The account is identified by GitHub; no username is needed. Prefer a fine-grained token limited to the repositories you want to show. Private and organization repositories are visible only where the token has access; organization approval/SSO policies can further restrict results. Never put the token in source, a package file, a URL, or the plugin's settings.

This source uses public GitHub's `api.github.com`; GitHub Enterprise Server/custom API hosts are not configured. It validates the token with `/user`, then searches `author:LOGIN`, newest author date first, and retains the newest matching commit for each repository. The [GitHub commit search API](https://docs.github.com/en/rest/search/search#search-commits) searches **default branches only**. Unmerged feature-branch commits and unpushed work are absent. This implementation examines at most the latest 300 matching commits and reports truncation/incomplete searches; it is a recent-project list, not a complete repository inventory.

Saved secrets use Frogpond's browser-local storage, which is not an encrypted vault. Disconnect clears the host's credentials and cached responses. **Delete** in Customize removes the saved connection, its credentials/cache, and its plugin selections, including failed or unavailable connections. Neither action revokes the token at GitHub.

## Activity and refresh

- **Local file activity** is the newest modification time among existing tracked and nonignored untracked regular files. It includes uncommitted/unpushed work, but pulls, clones, and branch checkouts can also rewrite file timestamps. Deletions cannot supply a timestamp after the file is gone. Empty repositories can have no activity timestamp. The branch and uncommitted-change indicator are shown below the name. The last local commit is no longer displayed.
- **Authored commit** is the GitHub commit's author timestamp, not the repository's `pushed_at`, another contributor's latest activity, or the time a commit reached GitHub. Backdated commits and rebases can affect this interpretation.
- Reads happen when the drawer opens or selected connections change. Frogpond shares equivalent reads for 60 seconds, including across tabs. **Refresh** requests a fresh result using the host's existing request sharing. There is no polling.
- Usable previous results remain visible when refresh fails, with the connection error and saved-activity label. Disconnecting, changing credentials/configuration, or removing a connection drops its results. Search/filter and Arrange mode are temporary. They do not overwrite the saved favourites, their order, or collapsed sections. Existing favourite records start with both sections expanded. Unsupported preference formats are retained and cannot be overwritten by the view.

## Verify

```sh
npm --prefix addons/repository-activity test
npm --prefix addons/repository-activity run build
npm run check
```

The focused checks cover source validation/authentication, pagination and independent accounts, native cancellation, safe remote URLs, ignored/untracked files, worktrees, symlinks, framing, registration artifacts, drawer consumer errors/stale results, compact row formatting, favourite persistence, and manual ordering. Core checks cover host compatibility and icon toggling/focus. Keep browser checks separate: Vite preview cannot use native messaging and is not proof of extension permissions or CSP.

After installation, load/reload `dist` unpacked in the browser and check: local-only operation; GitHub-only operation; both selected; two local roots/two account connections; manual refresh; a missing helper and invalid token; close/reopen and disconnect while loading; open a local folder in VS Code (including a path containing spaces); open the separate remote icon; star/unstar and reload; reorder favourites directly by dragging and with Arrange's move buttons; filter while arranging; collapse each section and reload; narrow and short viewports. Inspect the console for CSP errors. Browser registration and live-token authentication require your actual browser ID and token and are not performed by the build.

The source/consumer JSON contract is defined in [shared/activity.ts](shared/activity.ts). The helper uses version-1 framed native messaging with host name `com.frogpond.repositories`; see [Chrome's native messaging documentation](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) for registration details.
