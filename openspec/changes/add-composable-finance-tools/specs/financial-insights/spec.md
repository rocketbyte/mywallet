# Financial Insights — Delta

## ADDED Requirements

### Requirement: One merchant, however it is written
Totals by merchant MUST add together the known ways in which a bank writes the same merchant, and MUST be the same in the summary and in the assistant. Merchants that are only similar MUST stay apart.

#### Scenario: Two spellings
- **Given** expenses of 300 at "Uber *Trip" and 200 at "Uber"
- **When** the totals by merchant are requested
- **Then** there is one merchant with 500

#### Scenario: Similar merchants
- **Given** expenses at "Uber" and at "Uber Eats"
- **When** the totals by merchant are requested
- **Then** they are two merchants
