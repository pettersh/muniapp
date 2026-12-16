// Lets the app read the month's cost and forecast from its own budget (feature 8 research R10).
// Cost Management Reader reads cost data and budgets, and nothing else.

@description('The app\'s user-assigned managed identity.')
param principalId string

// Cost Management Reader.
var costManagementReader = '72fafb9e-0641-4937-9268-a91bfd8191a3'

resource assignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(resourceGroup().id, principalId, costManagementReader)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', costManagementReader)
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}
