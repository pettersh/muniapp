// Key Vault for the installation's secrets (ADR-021). Feature 1 has no secrets, so it is created
// empty, with read access for the app's identity (research R8).

@description('Azure region.')
param location string

@description('Key Vault name: 3-24 characters, unique in Azure.')
@minLength(3)
@maxLength(24)
param keyVaultName string

@description('Principal ID of the app\'s managed identity.')
param appPrincipalId string

@description('Set to recover a soft-deleted vault with the same name, instead of creating one.')
param recover bool = false

param tags object = {}

// Built-in role: Key Vault Secrets User.
var keyVaultSecretsUser = '4633458b-17de-408a-b874-0445c86b69e6'

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: keyVaultName
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    publicNetworkAccess: 'Enabled'
    createMode: recover ? 'recover' : 'default'
  }
}

resource secretsUser 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(vault.id, appPrincipalId, keyVaultSecretsUser)
  scope: vault
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsUser)
    principalId: appPrincipalId
    principalType: 'ServicePrincipal'
  }
}

output keyVaultName string = vault.name
output keyVaultUri string = vault.properties.vaultUri
