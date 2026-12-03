# ADR-016: Own domain: muniapp.no

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

Sign-in with Microsoft and Google needs fixed redirect URLs, and the app is called Muni.

## Decision

The app uses the domain muniapp.no, with a free HTTPS certificate from Container Apps. All sign-in redirect URLs use this domain.

## Consequences

- The address does not change if hosting moves to another service or provider.
- The domain must be registered and renewed every year.
- Sign in with Apple, which comes later, requires a domain you control.

## Alternatives considered

The address Azure provides (`*.azurecontainerapps.io`) is free, but changes if the resource is recreated. muniapp.com was already taken.
