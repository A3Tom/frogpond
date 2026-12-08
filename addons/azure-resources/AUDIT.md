# Azure Resources audit

**Azure Resources is read-only against Azure.** It lists subscriptions, obtains an Azure Resource Manager (ARM) access token, and queries resource inventory. Frogpond writes connection settings and inventory to the local browser profile. Azure CLI manages its own sign-in cache. Cached inventory persists across sessions and is accessible through shared search and to trusted code running in the extension.

## Commands and permissions

| Access | Operation | When it runs |
| --- | --- | --- |
| Read subscriptions | `az account list --all` | Connect and inventory reads use the CLI’s existing subscription list. |
| Obtain a credential | `az account get-access-token --subscription <GUID> --resource https://management.azure.com/` | Connect checks authentication. Inventory reads obtain a token to authorize the query. Azure CLI can refresh its own authentication cache. |
| Read resource inventory | `POST https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=2024-04-01` | The drawer and shared search read on demand. Refresh requests updated data. Azure Resource Graph uses `POST` for this read operation and the helper submits a fixed query for resources and resource groups. |
| Write to Azure | **None** | The native helper accepts only `check` and `inventory`, with an optional tenant GUID. It accepts no arbitrary CLI commands or query text and exposes no resource mutations. |

Both CLI commands append `--only-show-errors --output json`. The `az login` and `az account list --all --refresh` commands in the setup guide are manual. Azure RBAC determines which resources the query can see. Reader access at the relevant scope is sufficient. The helper obtains a general ARM token under the CLI identity’s existing permissions and uses it for inventory reads. [CLI commands and Graph request](helper/inventory.mjs#L53) · [Native request validation](helper/host.mjs#L38) · [Setup guide](README.md#what-appears) · [Azure Resource Graph permissions](https://learn.microsoft.com/en-us/azure/governance/resource-graph/overview#permissions-in-azure-resource-graph) · [Resource Graph API](https://learn.microsoft.com/en-us/rest/api/azureresourcegraph/resourcegraph/resources/resources?view=rest-azureresourcegraph-resourcegraph-2024-04-01)

## What Frogpond stores

| Record | Fields |
| --- | --- |
| Resource or resource group | Full ARM ID, name, resource type, and location when available. The ARM ID can reveal the subscription ID, resource group name, provider, and parent resource names. |
| Subscription | Subscription ID, tenant ID, display name, and status when available. |
| Inventory cache | The inventory above, partial-read messages and affected subscription IDs, fetch and attempt timestamps, connection and source revisions, and any query error. |
| Connection settings | Frogpond connection ID, label, source, status, revision, and optional tenant filter. Configuration exports include these settings and plugin preferences. They exclude inventory caches and credentials. |

The inventory excludes tags, resource configuration, logs, metrics, resource contents, and secret values. The broker saves the inventory as plain JSON in the extension origin’s `localStorage`, under `frogpond.addons.v1.cache.*` in the current browser profile. [Inventory schema](shared/inventory.ts#L66) · [Cache contents](../../src/plugins/connections.ts#L232) · [Browser storage](../../src/plugins/records.ts#L17) · [Export allowlist](../../src/services/configManifest.ts#L24)

## Where the data goes

1. The native helper obtains a token from Azure CLI and sends the bearer token, subscription IDs, and fixed query to Microsoft’s Resource Graph endpoint over HTTPS. Azure CLI handles its own authentication and token storage. [Token acquisition and Graph request](helper/inventory.mjs#L108) · [Azure CLI authentication](https://learn.microsoft.com/en-us/cli/azure/authenticate-azure-cli#refresh-tokens)
2. The helper returns inventory and issue messages to Frogpond over native messaging. The source validates the shape before returning data to the connection broker. Frogpond receives no Azure token or CLI account username. The audited path has no Frogpond upload or sync. [Native response](helper/host.mjs#L63) · [Source validation](source/index.ts#L65)
3. Fuzzy Find ranks results locally. Search terms stay in the browser. Clicking a result opens a URL containing the tenant ID and ARM ID in Azure Portal, where the browser’s Portal session applies. [Local search ranking](../fuzzy-finder/model.ts#L66) · [Portal URL generation](shared/inventory.ts#L183)

## Access within Frogpond

- **Frogpond’s connection broker and the Azure drawer** can read the full inventory for the selected connections. Azure Resources defaults to all compatible connections. A different add-on would need to declare the same source and capability and have a compatible connection selected to get the full inventory through the SDK. Azure Resources was the only such add-on in the inspected build. [Package metadata](plugin/frogpond.json#L9) · [SDK query checks](../../src/plugins/runtime.ts#L212)
- **Fuzzy Find and any other running add-on using shared search** can request entries from the enabled, visible Azure search provider without a direct Azure connection binding. The provider can return up to 10,000 entries with names, descriptions, ARM IDs, search keywords, and Portal URLs. Fuzzy Find includes Azure by default when available and filters in memory. A general search can load Azure inventory even if the Azure drawer has never opened. [Azure search provider](plugin/search.ts#L11) · [Shared search API](../../src/plugins/runtime.ts#L115) · [Fuzzy Find provider selection](../fuzzy-finder/SearchView.vue#L13)
- **Trusted add-on code shares the extension page.** The SDK checks govern normal API access. Running add-on code can also read the extension’s `localStorage` directly. The native messaging registration authorizes the Frogpond extension ID as a whole. The helper still enforces its two permitted operations. [Plugin trust model](../../docs/PLUGIN_AUTHORING.md#L7) · [Native host registration](../repository-activity/helper/install.mjs#L145)

## Retention and clearing the cache

The 60-second cache window controls freshness. Inventory survives tab and browser restarts, and a failed refresh can retain the previous snapshot. Disabling or uninstalling the add-on leaves the cache on disk. Editing, disconnecting, reconnecting, or deleting a Frogpond connection clears its cache. Switching Azure CLI accounts alone leaves the Frogpond connection and its cache in place, so the previous account’s inventory can still appear. [Freshness](../../src/plugins/connections.ts#L4) · [Connection changes](../../src/plugins/connections.ts#L156) · [Cache reuse](../../src/plugins/connections.ts#L232) · [Package removal](../../scripts/addons.mjs#L179)

## Verification scope

The audit covered the repository code and the existing extension build. The extension verifier, 23 Azure add-on tests, and 46 relevant host tests passed. Live Azure permissions, browser registration, and browser-profile contents were outside the audit.
