# Tenancy — Delta

## ADDED Requirements

### Requirement: Tenant timezone
A tenant MUST have an IANA timezone, which its owner can change through `PATCH /api/tenants/me`. Until one is set, the server default applies and `GET /api/tenants/me` reports `timezoneIsDefault: true`.

#### Scenario: Invalid timezone
- **Given** a tenant owner
- **When** they set the timezone to `Santo Domingo`
- **Then** the API answers 400 and the stored value does not change

### Requirement: Days and months follow the tenant
Every day, month and period the system calculates for a tenant MUST start and end in that tenant's timezone, including totals, budgets, alerts, card cycles, analyses and schedules.

#### Scenario: Late purchase on the last day
- **Given** a tenant in `America/Santo_Domingo`
- **When** a purchase is made on November 30 at 21:00 local time
- **Then** it counts in November everywhere

#### Scenario: Month with a clock change
- **Given** a tenant in `America/New_York`
- **When** March totals are calculated
- **Then** every transaction of March 1 to 31, local time, is counted exactly once

### Requirement: Access is declared for every endpoint
Every endpoint MUST declare who may use it: public, signed-in user, wallet owner, or administrator. Data MUST always be scoped to the caller's wallet, whatever identifiers the request contains, and a resource of another tenant MUST look like one that does not exist.

#### Scenario: Another tenant's resource
- **Given** a signed-in user and the id of a resource owned by another tenant
- **When** they call any operation on it
- **Then** the API answers 404 and nothing changes

#### Scenario: New endpoint without a rule
- **Given** a developer adds an endpoint and declares no access rule
- **When** the tests run
- **Then** they fail and name the endpoint
