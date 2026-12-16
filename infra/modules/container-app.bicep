// The Container Apps environment and the app (ADR-002, plan.md Design notes).
// One container with one replica always running (ADR-023), external HTTPS ingress, and the probes the writer lease needs.

@description('Azure region.')
param location string

@description('Container Apps environment name.')
param managedEnvironmentName string

@description('Container app name.')
param containerAppName string

@description('Log Analytics workspace that receives the logs.')
param workspaceName string

@description('Application Insights that receives the app\'s telemetry.')
param appInsightsName string

@description('Resource ID of the app\'s user-assigned managed identity.')
param identityId string

@description('Client ID of the app\'s user-assigned managed identity.')
param identityClientId string

@description('Principal ID of the app\'s user-assigned managed identity.')
param identityPrincipalId string

@description('Storage account that holds the backup and the writer lease.')
param storageAccountName string

@description('Blob container for the backup.')
param storageContainerName string

@description('Container image, without tag, for example ghcr.io/pettersh/muniapp.')
param image string

@description('The version to run: the image tag, also shown by the app.')
param appVersion string

@description('Custom domain, or empty for none.')
param customDomain string = ''

@description('none: no domain. certificate: add the domain unbound and create its certificate. bound: bind it.')
@allowed([
  'none'
  'certificate'
  'bound'
])
param domainStage string = 'none'

@description('The vault URI, ending in a slash, that the sign-in secrets are read from.')
param keyVaultUri string

@description('Key Vault secret names to reference (specs/002-sign-in-and-access/contracts/runtime-config.md). Each becomes the environment variable of the same name with _ for -.')
param signInSecrets array = []

@description('Hash of the referenced secrets\' names and update times. A change gives a new revision, which reads the new values.')
#disable-next-line secure-secrets-in-params // A hash of names and update times, not a secret
param secretsStamp string = ''

@description('Resource ID of the budget the app reads the cost from (feature 8 research R10).')
param costBudgetId string

param tags object = {}

// Built-in role: Storage Blob Data Contributor.
var storageBlobDataContributor = 'ba92f5b4-2d11-453d-a403-e96b0029c9fe'
var hasDomain = customDomain != '' && domainStage != 'none'
// An apex domain cannot have a CNAME, so its certificate is validated over HTTP.
var isApexDomain = length(split(customDomain, '.')) == 2
var certificateName = 'cert-${replace(customDomain, '.', '-')}'

resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = {
  name: workspaceName
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' existing = {
  name: appInsightsName
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: storageAccountName
}

resource blobDataContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, identityPrincipalId, storageBlobDataContributor)
  scope: storage
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', storageBlobDataContributor)
    principalId: identityPrincipalId
    principalType: 'ServicePrincipal'
  }
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: managedEnvironmentName
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: workspace.properties.customerId
        sharedKey: workspace.listKeys().primarySharedKey
      }
    }
    zoneRedundant: false
  }
}

resource certificate 'Microsoft.App/managedEnvironments/managedCertificates@2024-03-01' = if (hasDomain) {
  parent: environment
  name: certificateName
  location: location
  tags: tags
  properties: {
    subjectName: customDomain
    domainControlValidation: isApexDomain ? 'HTTP' : 'CNAME'
  }
  dependsOn: [
    app
  ]
}

// The app's public address: Better Auth's baseURL and the origin the CSRF check compares with.
var appUrl = customDomain != '' && domainStage == 'bound'
  ? 'https://${customDomain}'
  : 'https://${containerAppName}.${environment.properties.defaultDomain}'

var customDomains = !hasDomain
  ? []
  : domainStage == 'bound'
      ? [
          {
            name: customDomain
            bindingType: 'SniEnabled'
            certificateId: resourceId('Microsoft.App/managedEnvironments/managedCertificates', environment.name, certificateName)
          }
        ]
      : [
          {
            name: customDomain
            bindingType: 'Disabled'
          }
        ]

var probePort = 8080

// Key Vault references without a version, so a new revision always reads the latest value (research R10).
var keyVaultSecrets = [
  for name in signInSecrets: {
    name: toLower(name)
    keyVaultUrl: '${keyVaultUri}secrets/${name}'
    identity: identityId
  }
]
var keyVaultEnv = [
  for name in signInSecrets: {
    name: replace(name, '-', '_')
    secretRef: toLower(name)
  }
]

resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: containerAppName
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${identityId}': {}
    }
  }
  properties: {
    managedEnvironmentId: environment.id
    configuration: {
      activeRevisionsMode: 'Single'
      // Read from the resource, not from Key Vault: it is an identifier, and exists only once the
      // template has run.
      secrets: concat(
        [
          {
            name: 'appinsights-connection-string'
            value: appInsights.properties.ConnectionString
          }
        ],
        keyVaultSecrets
      )
      ingress: {
        external: true
        targetPort: 8080
        transport: 'auto'
        allowInsecure: false
        customDomains: customDomains
      }
    }
    template: {
      terminationGracePeriodSeconds: 60
      containers: [
        {
          name: 'muni'
          image: '${image}:${appVersion}'
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: concat(
            [
              { name: 'APP_VERSION', value: appVersion }
              { name: 'APP_URL', value: appUrl }
              { name: 'BACKUP_MODE', value: 'azure' }
              { name: 'AZURE_STORAGE_ACCOUNT', value: storageAccountName }
              { name: 'AZURE_STORAGE_CONTAINER', value: storageContainerName }
              { name: 'AZURE_CLIENT_ID', value: identityClientId }
              { name: 'COST_BUDGET_ID', value: costBudgetId }
              { name: 'DATABASE_PATH', value: '/data/muni.db' }
              { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', secretRef: 'appinsights-connection-string' }
              { name: 'OTEL_SERVICE_NAME', value: 'muni' }
              { name: 'MUNI_SECRETS_STAMP', value: secretsStamp }
            ],
            keyVaultEnv
          )
          probes: [
            {
              // Every second, so a new replica is served as soon as the app listens; 60 s in all.
              type: 'Startup'
              httpGet: { path: '/health', port: probePort }
              initialDelaySeconds: 0
              periodSeconds: 1
              failureThreshold: 60
              timeoutSeconds: 1
            }
            {
              // Two misses a second apart take a draining instance out of traffic within about 2 s.
              type: 'Readiness'
              httpGet: { path: '/health', port: probePort }
              initialDelaySeconds: 0
              periodSeconds: 1
              failureThreshold: 2
              timeoutSeconds: 1
            }
            {
              type: 'Liveness'
              httpGet: { path: '/health?probe=live', port: probePort }
              periodSeconds: 10
              failureThreshold: 3
              timeoutSeconds: 5
            }
          ]
        }
      ]
      scale: {
        // Always one replica, so no request waits for a cold start (ADR-023).
        minReplicas: 1
        maxReplicas: 1
        rules: [
          {
            name: 'http'
            http: {
              metadata: {
                concurrentRequests: '20'
              }
            }
          }
        ]
      }
    }
  }
  // The app needs Blob Storage access to take the writer lease and restore.
  dependsOn: [
    blobDataContributor
  ]
}

output containerAppName string = app.name
output fqdn string = app.properties.configuration.ingress.fqdn
output latestRevision string = app.properties.latestRevisionName
output customDomainVerificationId string = environment.properties.customDomainConfiguration.customDomainVerificationId
output staticIp string = environment.properties.staticIp
output managedEnvironmentName string = environment.name
