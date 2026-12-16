// One Muni installation, deployed at resource group scope by infra/deploy.sh (ADR-021).
// Nothing here names a tenant, subscription or resource group.

targetScope = 'resourceGroup'

@description('Azure region for every resource. An EU/EEA region (HO-05); deploy.sh checks it.')
param location string = resourceGroup().location

@description('Short name of the installation, used in resource names: 3-12 lowercase letters and digits.')
@minLength(3)
@maxLength(12)
param environmentName string

@description('Container image, without tag.')
param image string = 'ghcr.io/pettersh/muniapp'

@description('The version to deploy: a release (muniapp-YYYY-MM-DD_HHmm) or sha-<commit>.')
param appVersion string

@description('Custom domain, or empty for none yet.')
param customDomain string = ''

@description('How far the custom domain is set up: none, certificate or bound (research R7).')
@allowed([
  'none'
  'certificate'
  'bound'
])
param domainStage string = 'none'

@description('Gets the budget and health alerts.')
param alertEmail string

@description('Monthly budget, in the subscription\'s billing currency (HO-06).')
@minValue(1)
param budgetAmount int = 100

@description('Start of the budget, yyyy-MM-01. deploy.sh keeps the existing budget\'s start date.')
param budgetStartDate string

@description('Recover a soft-deleted Key Vault with the same name. deploy.sh sets it when one exists.')
param keyVaultRecover bool = false

@description('Key Vault secrets the app references, such as BETTER-AUTH-SECRET. Empty: sign-in is off. deploy.sh check 7 sets it.')
param signInSecrets array = []

@description('A hash of those secrets\' names and update times, so a changed secret gives a new revision. deploy.sh sets it.')
#disable-next-line secure-secrets-in-params // A hash of names and update times, not a secret
param secretsStamp string = ''

var tags = {
  app: 'muni'
  environment: environmentName
}
var suffix = uniqueString(resourceGroup().id)
var names = {
  workspace: 'log-muni-${environmentName}'
  appInsights: 'appi-muni-${environmentName}'
  identity: 'id-muni-${environmentName}'
  managedEnvironment: 'cae-muni-${environmentName}'
  containerApp: 'ca-muni-${environmentName}'
  budget: 'budget-muni-${environmentName}'
  // Unique across Azure, so that two operators with the same environmentName do not collide.
  storage: 'st${environmentName}${take(suffix, 8)}'
  keyVault: take('kv-muni-${environmentName}${suffix}', 24)
}

module monitoring 'modules/monitoring.bicep' = {
  name: 'monitoring'
  params: {
    location: location
    workspaceName: names.workspace
    appInsightsName: names.appInsights
    tags: tags
  }
}

module storage 'modules/storage.bicep' = {
  name: 'storage'
  params: {
    location: location
    storageAccountName: names.storage
    tags: tags
  }
}

module identity 'modules/identity.bicep' = {
  name: 'identity'
  params: {
    location: location
    identityName: names.identity
    tags: tags
  }
}

module keyVault 'modules/key-vault.bicep' = {
  name: 'key-vault'
  params: {
    location: location
    keyVaultName: names.keyVault
    appPrincipalId: identity.outputs.principalId
    recover: keyVaultRecover
    tags: tags
  }
}

module containerApp 'modules/container-app.bicep' = {
  name: 'container-app'
  params: {
    location: location
    managedEnvironmentName: names.managedEnvironment
    containerAppName: names.containerApp
    workspaceName: names.workspace
    appInsightsName: monitoring.outputs.appInsightsName
    identityId: identity.outputs.id
    identityClientId: identity.outputs.clientId
    identityPrincipalId: identity.outputs.principalId
    storageAccountName: storage.outputs.storageAccountName
    storageContainerName: storage.outputs.containerName
    image: image
    appVersion: appVersion
    customDomain: customDomain
    domainStage: domainStage
    keyVaultUri: keyVault.outputs.keyVaultUri
    signInSecrets: signInSecrets
    secretsStamp: secretsStamp
    costBudgetId: budget.outputs.id
    tags: tags
  }
}

module costReader 'modules/cost-reader.bicep' = {
  name: 'cost-reader'
  params: {
    principalId: identity.outputs.principalId
  }
}

module alerts 'modules/alerts.bicep' = {
  name: 'alerts'
  params: {
    location: location
    environmentName: environmentName
    workspaceId: monitoring.outputs.workspaceId
    alertEmail: alertEmail
    tags: tags
  }
}

module budget 'modules/budget.bicep' = {
  name: 'budget'
  params: {
    budgetName: names.budget
    amount: budgetAmount
    startDate: budgetStartDate
    contactEmails: [
      alertEmail
    ]
  }
}

var domainBound = customDomain != '' && domainStage == 'bound'

output url string = 'https://${domainBound ? customDomain : containerApp.outputs.fqdn}'
output fqdn string = containerApp.outputs.fqdn
output customDomainVerificationId string = containerApp.outputs.customDomainVerificationId
output staticIp string = containerApp.outputs.staticIp
output latestRevision string = containerApp.outputs.latestRevision
output containerAppName string = containerApp.outputs.containerAppName
output managedEnvironmentName string = containerApp.outputs.managedEnvironmentName
output storageAccountName string = storage.outputs.storageAccountName
output storageContainerName string = storage.outputs.containerName
output keyVaultName string = keyVault.outputs.keyVaultName
