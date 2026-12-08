# Azure Resources

Browse your Azure subscriptions, resource groups, and resources in an expandable drawer. Open a resource in Azure Portal or type `/az <term>` in Fuzzy Find. Search matches names, types, locations, subscription and resource group names, and ARM IDs across the selected Azure connections.

## Install

Use the Azure CLI installed on the same system as the helper and sign in with the account you use to view Azure. The add-on uses public Azure (`AzureCloud`). Keep the checkout and Node installation in place after registering the helper. [Install the Azure CLI](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli) · [Sign in to Azure CLI](https://learn.microsoft.com/en-us/cli/azure/authenticate-azure-cli-interactively)

Install the workspace dependencies with `pnpm install` from the Frogpond checkout, then run these commands.

```sh
az login
pnpm --filter "./addons/azure-resources" run build
pnpm --filter "./addons/fuzzy-finder" run build
pnpm run addons:install addons/azure-resources/dist/source addons/azure-resources/dist/plugin addons/fuzzy-finder/dist
```

If Frogpond is already installed with Fuzzy Find, you can reuse it and skip rebuilding and reinstalling that package. If `dist` has no Frogpond build yet, run `pnpm run build` and [load it unpacked](../../docs/USAGE.md#install).

Get Frogpond's extension ID from `chrome://extensions` or `edge://extensions`. Then choose the registration for the browser you use to open Frogpond.

### Flatpak Chrome on Linux

If you launch Chrome with `flatpak run com.google.Chrome`, or Chrome is installed through Flatpak on your desktop, register with `--flatpak com.google.Chrome` so Chrome can find the helper in its own configuration directory. Run both commands from a terminal on the host.

```sh
node addons/azure-resources/helper/install.mjs --browser chrome --flatpak com.google.Chrome --extension-id YOUR_EXTENSION_ID
flatpak override --user --talk-name=com.frogpond.AzureResources com.google.Chrome
```

Fully quit and reopen Chrome after applying the permission. The bridge uses the host's Azure CLI, Node, and `/usr/bin/python3` with PyGObject (`gi.repository.Gio`).

### Native Chrome, Edge, or Chromium

```sh
node addons/azure-resources/helper/install.mjs --browser chrome --extension-id YOUR_EXTENSION_ID
```

Use `--browser edge` for Edge or `--browser chromium` for Chromium. On Windows, use the Azure CLI installed on Windows so the helper and your CLI sign-in share the same user session. If you just installed the CLI, fully quit and reopen the browser so it can find `az` on its `PATH`.

## Connect and search

1. Reload Frogpond on the browser's extensions page and open a fresh new tab.
2. Under **Customize → Connections**, add an **Azure Resource Manager** connection, give it a name, and choose **Connect**. Leave **Azure tenant ID** blank to see subscriptions across all public Azure tenants available to your current CLI account. Enter a tenant ID to give that directory a separate named connection.
3. Enable **Azure Resources** under **Customize → Plugins**. Expand a subscription or resource group to browse it. The resource's link opens the corresponding Azure Portal page.
4. Enable **Fuzzy Find**. Keep **Azure Resources** selected under **Fuzzy Find → Configure**, then type a query such as `/az storage` in the search box. Choose a result to open it in Azure Portal.

## Troubleshoot the helper connection

Re-run the registration command for your browser with `--check` to inspect its helper manifest and executable. For Flatpak Chrome, the check also looks for the bridge activation files and the browser's permission to contact it.

- **The browser could not find the helper.** Use the registration command for the Chrome installation you actually launch. A standard Chrome registration writes to `~/.config/google-chrome/NativeMessagingHosts` on Linux. Flatpak Chrome looks in `~/.var/app/com.google.Chrome/config/google-chrome/NativeMessagingHosts`.
- **The extension ID is forbidden.** Copy the current Frogpond ID from the extensions page in the browser you use. Register again with that ID and reconnect in **Customize → Connections**.
- **The helper could not start or exited.** Check that the Node installation used to register still exists. For Flatpak Chrome, apply the bridge permission from the setup steps and fully quit and reopen Chrome. Follow any desktop-session D-Bus command printed during registration.
- **Azure CLI needs a sign-in.** Run `az login` as the same host user who runs the browser, then reconnect the **Azure Resource Manager** connection.

Use `--output /absolute/path` when you only want to generate registration files for inspection.

## What appears

The helper lists subscriptions from the signed-in Azure CLI's public-cloud context and reads the inventory through Azure Resource Graph. Resource Graph applies the account's Azure read permissions and indexes supported Azure resource types. Nested resources appear when Resource Graph returns them as separate records. The drawer and search report partial inventory if a request times out or the inventory exceeds the local cache budget. [Resource Graph permissions](https://learn.microsoft.com/en-us/azure/governance/resource-graph/overview#permissions-in-azure-resource-graph) · [Supported resource types](https://learn.microsoft.com/en-us/azure/governance/resource-graph/reference/supported-tables-resources)

Frogpond reads inventory when you open the drawer or search, and shares its existing connection cache between them. Use **Refresh** to update the inventory. If newly assigned subscriptions are missing, refresh the CLI's subscription list with `az account list --all --refresh`, then refresh the drawer. If you switch CLI accounts, disconnect and reconnect the Frogpond connection to clear the previous account's cached inventory. If sign-in has expired, run `az login` again and refresh.

The helper sends names, identifiers, types, and locations to Frogpond. Azure tokens stay with the local helper and CLI. The drawer only reads inventory and its Portal links open in the browser under your Portal session. Frogpond's browser connection cache stays in the current profile.

## Check the add-on

```sh
pnpm --filter "./addons/azure-resources" run test
pnpm --filter "./addons/azure-resources" run build
node scripts/verify-extension.mjs
```
