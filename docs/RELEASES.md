# Release builds

[Back to the README](../README.md) · [Install and use](USAGE.md)

## Download a build

In GitHub, open **Actions → Build release artifacts**, select a successful run, and download its **frogpond-release** artifact. Extract the artifact, then choose an extension ZIP:

| File | Contents |
| --- | --- |
| `frogpond-<version>-core.zip` | Clock, photos, tasks, and the plugin host with an empty package catalog |
| `frogpond-<version>-bundled.zip` | Core plus Links, Repositories, Pipelines, Fuzzy Find, and the GitHub/local/Azure DevOps sources |
| `SHA256SUMS` | SHA-256 checksums for both ZIPs |

Extract the chosen extension ZIP into a permanent folder, then [load that folder unpacked](USAGE.md#install). `manifest.json` is at the ZIP's root. Keep the extracted folder in place; to update, replace its files, click **Reload** on the extension card, and open a fresh new tab.

Bundled packages start disabled; enable them in **Customize**. The native local repository helper requires separate machine-specific [registration](../addons/repository-activity/README.md#local-helper-setup). Transfer browser configuration separately with [export/import](USAGE.md#export-and-import-configuration).

## Build in GitHub Actions

The [release workflow](../.github/workflows/release.yml) runs from a fresh checkout. Open **Actions → Build release artifacts → Run workflow**, or push a version tag such as `v0.1.0`. Tags must exactly match the version in both [package.json](../package.json) and [public/manifest.json](../public/manifest.json).

The workflow runs core checks, add-on tests, and release packaging tests, builds both ZIPs, and uploads the **frogpond-release** artifact. It does not publish to browser stores. The ZIPs can be used as store-submission packages, but no store accounts, credentials, or publishing steps are configured.

## Build locally

Use the supported Node and pnpm versions and put `python3` on your PATH. [Development setup](DEVELOPMENT.md)

Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm run release:test
pnpm run release
```

Outputs go into the gitignored `releases/` directory. The [release script](../scripts/release.mjs) builds core in temporary staging and explicitly compiles the seven bundled packages from their current source. It rebuilds the three add-on projects in their usual build directories. It does not read or change `.frogpond-addons/`, restore private packages, or replace your installed `dist/`.

Both variants are verified before packaging. ZIP entries use fixed timestamps and permissions, and `SHA256SUMS` identifies the resulting archives.

Demo packages, private installed packages, browser settings/tasks/links, credentials, and native helper registrations are excluded. Both variants retain the permissions in the shared extension manifest, including `nativeMessaging` and GitHub/Azure DevOps API access; see [browser permissions](USAGE.md#browser-permissions).
