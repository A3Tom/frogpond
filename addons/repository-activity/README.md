# Repository activity

One repository icon opens a sliding drawer with **Favourites** above **Latest updated**, using the same glass surface as To-do and Customize. Star a repository to move it into favourites; favourites are excluded from the latest list. Drag favourite rows directly into your preferred order. **Arrange** reveals keyboard- and touch-accessible **Move up / Move down** buttons; choose **Done** to hide them. Click either section heading to collapse or expand it. Favourites, their order, and each section's collapsed state are saved in this browser profile and shared between tabs.

Compact rows show the parent directory (including relative subdirectories) above the repository name, with the activity time at the top right. Local absolute paths are not displayed. The repository name and folder icon both open the local project in VS Code, focusing its existing window if the directory is already open or opening a new window otherwise. A separate icon underneath opens its web remote when available. GitHub and Azure DevOps names link to their web remote because there is no local directory to open. Branch and uncommitted changes remain visible; the separate file-activity and last-commit sections are removed. Times under a day read “2 minutes” or “16 hours”; older activity uses a date such as “23 Aug 2026”.

Remote buttons show the GitHub logo for `github.com` and the Azure DevOps logo for `dev.azure.com` or legacy `*.visualstudio.com` remotes. Other hosts keep a generic external-link icon. Logos are bundled locally; displaying them makes no network requests. Controls and row text inherit Frogpond's panel theme.

The [GitHub](https://github.com/simple-icons/simple-icons/blob/13.0.0/icons/github.svg) and [Azure DevOps](https://github.com/simple-icons/simple-icons/blob/12.0.0/icons/azuredevops.svg) glyphs come from Simple Icons under [CC0-1.0](https://github.com/simple-icons/simple-icons/blob/13.0.0/LICENSE.md).

Opening a local folder uses VS Code's [documented `vscode://file/` URL handler](https://code.visualstudio.com/docs/configure/command-line#_opening-vs-code-with-urls), with the project path encoded in the link and its [new-window option](https://code.visualstudio.com/updates/v1_67#_handle-uri-in-new-window), `?windowId=_blank`. VS Code [checks for an already-open folder before creating a window](https://github.com/microsoft/vscode/blob/1.126.0/src/vs/platform/windows/electron-main/windowsMainService.ts#L612-L636). This matches windows opened directly on the project directory; a folder included only in a multi-root workspace may open separately. VS Code must be installed and registered to handle these URLs; Chrome may ask permission to open the application. This works through the browser's external application handler, including Flatpak Chrome, without adding scanner or Flatpak permissions. Cloud-only entries have no local folder action.

Filter both lists by Local, GitHub, or Azure DevOps, search by repository/relative directory/connection name, and refresh explicitly. Repositories uses all configured compatible connections by default. In Customize, **Use all compatible connections** includes later additions; individual connection checkboxes let you choose specific connections or none. Existing nonempty selections remain selected; older empty setups adopt the automatic default. The top source selector includes only types in use. Disconnected or unavailable selected connections retain their type so you can see their status; removing the final connection in use of a type removes its filter and resets that filter to **All**. Local clones retain their own identities, including multiple clones of one remote. A missing or failed connection does not hide another connection's results. A favourite retains a saved snapshot if it falls outside a source's recent results, marked **Saved activity**. Snapshots are hidden when their connection is removed, disconnected, or reconfigured; the saved favourite order is retained if the same repository returns.

The add-on builds five independent API-v1 packages:

| Package ID | Purpose |
| --- | --- |
| `repository.activity` | Repositories icon and drawer; no always-visible widget |
| `pipeline.activity` | Pipelines drawer with active/latest runs, stage/job progress, and favourites |
| `github.repositories` | Recent authored GitHub commits and GitHub Actions workflows/runs |
| `local.repositories` | Read-only snapshots from an on-demand local Git helper |
| `azure.devops` | Azure DevOps Services repositories, default-branch commits, and build pipelines |

Each source works alone. Multiple named connections are supported, including separate GitHub accounts, local repository roots, and Azure DevOps organizations/projects. Credentials remain in the source connection; the view receives only normalized repository data. The source code lives here, and the installer keeps compiled copies in Frogpond's gitignored durable package store. The cloud sources each expose `repository-activity` and `pipelines`, so both drawers can share the same named connections and credentials. Local repositories provide repository activity only.

## Fuzzy search

Enable **Fuzzy finder** and **Repositories** in Customize, then choose **Repositories** among the finder's search providers. Search includes recent repositories from the Repositories plugin's selected connections and valid saved favourites, even before opening its drawer. Repository names, relative directory names, branches, and connection names are searchable. Results retain the connection identity, so matching repositories in separate accounts or local clones remain distinct.

Search shares the connection broker's cache and requests with the drawer. Cached repositories and valid saved favourites are searchable immediately while expired data refreshes; connections contribute results independently. The first read without a cache still needs a source scan. There is no polling. A failed connection retains usable stale repositories and reports a recoverable warning while other connections remain searchable. Reconfiguring, removing, or disconnecting a connection hides its old results. Web results open their remote; a local-only repository without a web remote opens the Repositories drawer. Disable this provider independently of Links in the finder settings.

## Build and install

Run these commands from the Frogpond checkout, using its supported Node version and existing npm lockfile. `npm install` at the checkout root supplies the build/test dependencies; there is no additional add-on dependency installation.

```sh
npm install
npm run build
npm --prefix addons/repository-activity run build
npm run addons:install -- addons/repository-activity/dist/github-source addons/repository-activity/dist/local-source addons/repository-activity/dist/azure-source addons/repository-activity/dist/plugin addons/repository-activity/dist/pipelines-plugin
node scripts/verify-extension.mjs
```

After the first host build, ordinary add-on updates require only the add-on build and install commands. Each output directory is independently installable. For one package, use `npm --prefix addons/repository-activity run build -- github-source` (or `local-source`, `azure-source`, `plugin`, or `pipelines-plugin`). The normal Frogpond example build script does not build these packages.

Reload the unpacked extension's card at `chrome://extensions` or `edge://extensions`, then open a fresh new tab. In **Customize**, enable **Repositories**, create connections below, and select them for the plugin. Its single icon toggles the drawer. Escape, the close button, and clicking outside close it. Side and size remain host settings in Customize.

The host declares `nativeMessaging` and the narrowly scoped `https://api.github.com/*` and `https://dev.azure.com/*` host permissions. Rebuild and reload the host once when adding Azure DevOps support so the browser applies its new API permission; compatible package updates do not rebuild core. No broader host access or CSP change is needed.

## Local helper setup

The helper needs Git and Node installed locally. Registration supports Chrome, Chromium, and Edge on **Windows, Linux, and macOS**. No listening port, daemon, watcher, polling, remote service, or GitHub authentication is needed for local scans.

1. Find Frogpond's 32-character extension ID on its browser extension card. Each browser can have a different ID.
2. Run the registration command below from this checkout, replacing `YOUR_EXTENSION_ID`. Use `edge` or `chromium` instead of `chrome` for those browsers.
3. In **Customize**, create a **Local repositories** connection with an absolute directory such as `/data/repositories` or `C:\Users\you\source`. Connect validates access by scanning it. Select that connection for **Repositories**.

```sh
node addons/repository-activity/helper/install.mjs --browser chrome --extension-id YOUR_EXTENSION_ID
```

On Linux and macOS, the command writes a native-host manifest into the selected browser's user-level `NativeMessagingHosts` directory and a launcher under `helper/dist/`. On Windows, it writes a manifest at `helper/dist/<browser>/com.frogpond.repositories.json`, creates a `.cmd` launcher under `helper/dist/`, and registers the manifest in the current user's browser registry key. Only the specified extension ID may invoke the helper. The launcher records the exact Node executable and helper path; keep this checkout and Node installation in place, or register again after moving/upgrading them. Custom Linux/macOS browser configuration directories may need registration in their own native-host location. Flatpak browsers require the bridge below.

### Windows

Use Windows Node and Git for Windows, with `git.exe` available on `PATH`. Run the same registration command from PowerShell or Command Prompt in this checkout; administrator access is not required. For Edge:

```powershell
node addons/repository-activity/helper/install.mjs --browser edge --extension-id YOUR_EXTENSION_ID
```

Keep the helper checkout and generated launcher path free of percent signs (`%`), which the browser's batch launcher would expand. Spaces and non-ASCII characters are supported.

Use the ID from `edge://extensions` for Edge or `chrome://extensions` for Chrome. Each browser gets its own registration. Windows registration writes the default `REG_SZ` value under `HKEY_CURRENT_USER\Software\Microsoft\Edge\NativeMessagingHosts\com.frogpond.repositories`, `HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\com.frogpond.repositories`, or `HKEY_CURRENT_USER\Software\Chromium\NativeMessagingHosts\com.frogpond.repositories`. This follows the [Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging#native-messaging-host-location) and [Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging#step-3-copy-the-native-messaging-host-manifest-file-to-your-system) registration requirements.

Enter a Windows absolute path in Customize, such as `C:\Users\you\source`; paste the path without surrounding quotes. UNC paths such as `\\server\share\repos` are also accepted if accessible to your Windows user. This helper scans the Windows filesystem; WSL-only repositories need a helper running in their own environment. After installing Git or changing `PATH`, fully quit and reopen the browser so its helper inherits the updated environment. Then reload Frogpond and reconnect the local source.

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

On Windows, `--check` also checks that the selected browser's current-user registry entry points to the generated manifest. Register again if it points to an old checkout. On Linux, native Chrome looks in `~/.config/google-chrome/NativeMessagingHosts`; Flatpak Chrome looks in `~/.var/app/com.google.Chrome/config/google-chrome/NativeMessagingHosts`. Copying a native registration into Flatpak's directory alone does not provide host Node/Git access. The [Chrome native messaging guide](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) explains the browser's error categories and registration lookup.

The Flatpak installer refreshes the session D-Bus service registry when available. If registration ran outside the desktop session or the service reports that its name is not activatable, run this from a desktop terminal:

```sh
gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.ReloadConfig
```

To inspect registration artifacts without changing a browser profile:

```sh
node addons/repository-activity/helper/install.mjs --browser chrome --extension-id YOUR_EXTENSION_ID --output /tmp/frogpond-native-preview
```

On Windows, use an absolute Windows output directory instead, for example `--output "C:\Temp\frogpond-native-preview"`. It also generates a `.reg` file showing the registration. `--output` only generates files; it does not change the registry or register the helper with a browser.

The browser starts the helper for each connection validation or uncached read, and the helper exits after one response. It recurses through the chosen root, recognizes ordinary repositories and `.git` worktree pointers, and uses Git to enumerate tracked and nonignored untracked files. It reads metadata and file timestamps, never file contents, and does not fetch, push, change branches, or modify repositories. Common dependency/build directories are skipped during discovery. Symlinked directories and symlink targets are skipped. Embedded repositories reported by Git are also inspected; ignored embedded repositories may require their own root connection.

Common HTTP(S), SSH, and Git remotes become web links, preferring `origin`, with credentials/query strings removed. Repositories without a supported web remote remain visible. SSH aliases and custom provider URL layouts may require manual navigation.

Scans are bounded to 7.5 seconds, 200 repositories, 5,000 discovery directories, and 200,000 candidate files per repository. Partial results include a notice. Choose a narrower root or create additional root connections if limits are reached. An unreadable repository is skipped with a notice rather than discarding other projects.

## GitHub setup

Create a **GitHub repositories** connection in Customize and enter a personal access token in its secret field. The account is identified by GitHub; no username is needed. Prefer a fine-grained token limited to the repositories you want to show. Private and organization repositories are visible only where the token has access; organization approval/SSO policies can further restrict results. Never put the token in source, a package file, a URL, or the plugin's settings.

This source uses public GitHub's `api.github.com`; GitHub Enterprise Server/custom API hosts are not configured. It validates the token with `/user`, then searches `author:LOGIN`, newest author date first, and retains the newest matching commit for each repository. The [GitHub commit search API](https://docs.github.com/en/rest/search/search#search-commits) searches **default branches only**. Unmerged feature-branch commits and unpushed work are absent. This implementation examines at most the latest 300 matching commits and reports truncation/incomplete searches; it is a recent-project list, not a complete repository inventory.

Saved secrets use Frogpond's browser-local storage, which is not an encrypted vault. Disconnect clears the host's credentials and cached responses. **Delete** in Customize removes the saved connection, its credentials/cache, and its plugin selections, including failed or unavailable connections. Neither action revokes the token at GitHub.

## Azure DevOps setup

Create an **Azure DevOps** connection in Customize. Enter your organization name, such as `my-team`, or its canonical URL, `https://dev.azure.com/my-team`. Optionally enter a project name or ID to limit the list; leaving it empty lists repositories across accessible projects. Enter an organization-scoped [personal access token](https://learn.microsoft.com/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate?view=azure-devops) with **Code → Read** (`vso.code`) permission in the secret field. Select the connection for **Repositories**. The repository capability needs only Code Read; Pipelines additionally needs Build Read as described below.

This adapter supports Azure DevOps Services through `dev.azure.com`. Azure DevOps Server/custom hosts and legacy `visualstudio.com` connection URLs are not configured; use your organization's canonical `dev.azure.com` URL. Local Git remotes can still display the Azure DevOps logo for legacy web URLs. Never put the token in an organization URL, plugin settings, source, or package files. Host connection export excludes the secret; disconnect/delete clears stored credentials and cached responses but does not revoke the token at Azure DevOps.

Connect validates access using the [repositories list API](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/repositories/list?view=azure-devops-rest-7.1), falling back to pipeline discovery if Code access is denied so Build-only connections can be used by Pipelines. Repository reads list up to 200 accessible, enabled repositories and request the [latest commit](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/commits/get-commits?view=azure-devops-rest-7.1) on each default branch, with four concurrent requests within an 8.5-second budget. Activity uses the head commit's **committer timestamp from any author**, rather than your personal authored history. Empty repositories remain visible without an activity date. Repositories whose commit lookup fails or exceeds the budget remain listed without dates, with a notice explaining partial results. Large organizations can use separate project connections to narrow each read.

## Pipelines setup

The **Pipelines** plugin is a separate drawer (`pipeline.activity`). It reads GitHub Actions workflows and Azure DevOps YAML/classic **build** pipelines through the existing cloud sources. Classic Azure Release pipelines, GitHub Enterprise Server, and Azure DevOps Server are not supported. It does not start, cancel, or edit runs, and never requests pipeline logs.

To add it to an existing installation, rebuild and install these three packages; existing connection IDs, repository preferences, and credentials stay in place:

```sh
npm --prefix addons/repository-activity run build -- github-source azure-source pipelines-plugin
npm run addons:install -- addons/repository-activity/dist/github-source addons/repository-activity/dist/azure-source addons/repository-activity/dist/pipelines-plugin
node scripts/verify-extension.mjs
```

Reload the extension card, open a fresh new tab, and enable **Pipelines** in **Customize**. Its icon-only launcher retains the Pipelines tooltip and accessible label. Existing GitHub/Azure DevOps connections are available automatically by default, including connections added later. Each drawer has its own **Use all compatible connections** option and individual connection checkboxes; existing nonempty selections are retained. No additional browser host permissions are needed.

- **GitHub:** A fine-grained token needs **Actions → Read** for the repositories you want to view. Keep **Contents → Read** if the same connection also feeds Repositories. Classic PATs need access to the relevant repositories (including `repo` for private repositories); the `workflow` write scope is not needed. Organization approval/SSO restrictions still apply. See GitHub's [workflow runs](https://docs.github.com/en/rest/actions/workflow-runs) and [workflow jobs](https://docs.github.com/en/rest/actions/workflow-jobs) permissions.
- **Azure DevOps:** Use an organization-scoped PAT with **Build → Read** (`vso.build`). Keep **Code → Read** for Repositories. If the connection has no project configured, also allow **Project and Team → Read** (`vso.project`) to discover accessible projects. Setting a project name/ID avoids organization-wide project discovery. See Microsoft's [build definitions](https://learn.microsoft.com/en-us/rest/api/azure/devops/build/definitions/list?view=azure-devops-rest-7.1) and [build timeline](https://learn.microsoft.com/en-us/rest/api/azure/devops/build/timeline/get?view=azure-devops-rest-7.1) APIs.

Edit/reconnect existing connections in Customize if their tokens lack these read permissions. A working repository connection can still report a pipeline access error until its token has the additional access. Tokens stay in the host-managed connection; Pipelines receives only normalized results.

### Viewing runs and progress

The drawer groups pipelines by Azure DevOps project or GitHub repository, with projects and their pipelines ordered by latest run activity. Pipelines without runs come last. Collapse individual projects or the whole Favourites/Pipelines sections; these choices are remembered between visits. Indented groups keep pipelines visually beneath their headings. Favourites stay in a separate, individually ordered list; starring a pipeline saves only that pipeline. Search by pipeline, repository/project, or connection, and filter by configured GitHub/Azure DevOps sources. A pipeline can show several simultaneous runs, with active runs before completed runs inside its card. Favourites belong to the connection and stable pipeline ID, and survive closing, reloading, disabling, and updating the plugin.

Compact cards show branch badges beside the repository/project name and a relative activity time at the top right, matching repository cards. Each run keeps its name, status, and **Details** control together on one row. Open **Details** on a run to see its full timestamp and load stage and job progress on demand. Azure shows timeline stages, jobs, and tasks; GitHub exposes jobs and steps without a separate stage model. Completion counts and percentages describe reported jobs/steps, rather than an estimate of remaining time. Queued and provider-reported waiting states stay distinct from running; Azure timeline records that remain pending are labelled queued. Unknown provider states remain **Unknown**.

Reads happen on opening the drawer, changing selected connections, or pressing **Refresh**. Refresh updates the list and expanded run progress. There is no automatic polling; use the displayed checked time and Refresh while watching a run. Equivalent requests use Frogpond's shared cache. A failed refresh retains usable previous data with a stale/error indication. Unselected, disconnected, and reconfigured connections drop their visible results. Saved favourites can retain a snapshot for an unchanged connection when discovery no longer includes the pipeline; snapshots are labelled and do not imply a live run status.

Discovery and detail reads use an 8.5-second budget. GitHub discovers up to 20 recently pushed accessible repositories, 100 workflows in total, up to 200 active runs per status/repository, and up to 300 jobs per expanded run. The optional **Pipeline repositories** connection field accepts up to 20 comma-separated names such as `my-team/frontend,my-team/service`, including quiet repositories outside automatic discovery. Azure discovers up to 20 projects, 100 definitions and 200 active runs per project; returned active runs can add definitions beyond that initial definition limit. Narrow Azure discovery with a project connection when needed. Partial results and denied access have notices; an empty run list means no runs were returned by this read. A missing or forbidden repository/project does not hide accessible results from another connection. Unsupported saved preference formats are retained and cannot be overwritten by favouriting.

The version-1 pipeline contract is defined in [shared/pipelines.ts](shared/pipelines.ts), independently of the repository contract. It uses the `pipelines` capability with a catalog query and a run-detail query; stages, jobs, and steps contain status/progress only.

## Activity and refresh

- **Local file activity** is the newest modification time among existing tracked and nonignored untracked regular files. It includes uncommitted/unpushed work, but pulls, clones, and branch checkouts can also rewrite file timestamps. Deletions cannot supply a timestamp after the file is gone. Empty repositories can have no activity timestamp. The branch and uncommitted-change indicator are shown below the name. The last local commit is no longer displayed.
- **Authored commit** is the GitHub commit's author timestamp, not the repository's `pushed_at`, another contributor's latest activity, or the time a commit reached GitHub. Backdated commits and rebases can affect this interpretation.
- **Azure DevOps activity** is the default branch head commit's committer timestamp, including other contributors' commits. Other branches and unpushed work are absent; empty repositories or failed commit reads can have no timestamp.
- Reads happen when the drawer opens or selected connections change. Frogpond shares equivalent reads for 60 seconds, including across tabs. **Refresh** requests a fresh result using the host's existing request sharing. There is no polling.
- Usable previous results remain visible when refresh fails, with the connection error and saved-activity label. Disconnecting, changing credentials/configuration, or removing a connection drops its results. Search/filter and Arrange mode are temporary. They do not overwrite the saved favourites, their order, or collapsed sections. Existing favourite records start with both sections expanded. Unsupported preference formats are retained and cannot be overwritten by the view.

## Verify

```sh
npm --prefix addons/repository-activity test
npm --prefix addons/repository-activity run build
npm run check
```

The focused checks cover source validation/authentication, pagination and independent accounts, Azure DevOps organization/project encoding and partial results, workflow/build status normalization, stage/job/step progress, concurrent runs, native cancellation, safe remote URLs, ignored/untracked files, worktrees, symlinks, framing, Windows and Unix registration artifacts, drawer consumer errors/stale results, configured-source filtering, compact row formatting, favourite persistence, and manual ordering. Core checks cover host compatibility and icon toggling/focus. Keep browser checks separate: Vite preview cannot use native messaging and is not proof of extension permissions or CSP.

After installation, load/reload `dist` unpacked in the browser and check: each source alone and all three selected; two local roots/two account connections/two Azure DevOps connections; adding or removing the final connection of a filter type; manual refresh; a missing helper and invalid token; empty Azure DevOps repositories and partial commit failures; close/reopen and disconnect while loading; open a local folder in VS Code (including a path containing spaces); open the separate remote icon; star/unstar and reload; reorder favourites directly by dragging and with Arrange's move buttons; filter while arranging; collapse each section and reload; narrow and short viewports. On Windows, run registration and `--check` separately for Chrome and Edge, scan a drive-rooted path, and test an accessible UNC share if used. Inspect the console for CSP errors. Browser registration and live-token authentication require your actual browser ID and token and are not performed by the build.

For Pipelines, check two named connections per provider, several simultaneous runs, one workflow with no runs, queued/running/waiting/failed/completed states, expanded stage/job progress, refresh with stale data and a denied token, star/unstar and reload, close/disconnect during a detail read, and narrow/short viewports. Confirm no log requests or recurring polling in the network panel.

The repository source/consumer JSON contract is defined in [shared/activity.ts](shared/activity.ts). The helper uses version-1 framed native messaging with host name `com.frogpond.repositories`; see [Chrome's native messaging documentation](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) for registration details.
