import { fileURLToPath } from 'node:url'
import { runRegistration } from '../../repository-activity/helper/install.mjs'

const helper = {
  directory: fileURLToPath(new URL('.', import.meta.url)),
  slug: 'azure-resources',
  hostName: 'com.frogpond.azure_resources',
  bridgeName: 'com.frogpond.AzureResources',
  bridgeMethod: 'Read',
  bridgeProfile: 'azure-resources',
  bridgeConfig: 'azure-resources-bridge.json',
  label: 'Azure Resources',
  description: 'Read-only Azure resource inventory for Frogpond',
  connectionName: 'Azure Resource Manager',
}

runRegistration(process.argv.slice(2), helper).catch(error => {
  process.stderr.write(`Azure Resources helper: ${error.message}\n`)
  process.exitCode = 1
})
