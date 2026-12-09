// The app's user-assigned managed identity. Litestream and the server use it for Blob Storage,
// and the Container App uses it for Key Vault references.

@description('Azure region.')
param location string

@description('Managed identity name.')
param identityName string

param tags object = {}

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: identityName
  location: location
  tags: tags
}

output id string = identity.id
output clientId string = identity.properties.clientId
output principalId string = identity.properties.principalId
