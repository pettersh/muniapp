# ADR-015: Open source under the MIT license

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The app is built for personal use, but others should be able to run their own installation. Building a commercial service is not a goal.

## Decision

All source code lives in a public GitHub repo under the MIT license. The Azure resources are described as code (Bicep or Terraform) in the repo.

## Consequences

- A short, simple license that everyone knows.
- Others may also use the code in closed or commercial products.
- No secrets may live in the code. All such values are set as environment variables.
- GitHub Actions and GitHub Container Registry are free for public repos.

## Alternatives considered

Apache 2.0 gave an explicit patent license, but little extra for a small project. AGPL-3.0 would have prevented closed services based on the code, but brings more rules to follow and puts off some contributors.
