// A monthly budget on the resource group that emails the operator at 80 % and 100 % of actual
// cost, and at a forecast of 100 % (HO-06, feature 8). The amount is in the subscription's billing currency.

@description('Budget name.')
param budgetName string

@description('Monthly amount, in the billing currency.')
@minValue(1)
param amount int

@description('First day of a month, yyyy-MM-01. Cannot be changed after the budget is created.')
param startDate string

@description('Who gets the alerts.')
param contactEmails array

resource budget 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: budgetName
  properties: {
    category: 'Cost'
    amount: amount
    timeGrain: 'Monthly'
    timePeriod: {
      startDate: startDate
    }
    notifications: {
      actual80: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 80
        thresholdType: 'Actual'
        contactEmails: contactEmails
      }
      actual100: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 100
        thresholdType: 'Actual'
        contactEmails: contactEmails
      }
      // Azure gives `forecastSpend` only when the budget has a forecast notification (feature 8
      // research R10). It also warns before the money is spent.
      forecast100: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 100
        thresholdType: 'Forecasted'
        contactEmails: contactEmails
      }
    }
  }
}

output id string = budget.id
