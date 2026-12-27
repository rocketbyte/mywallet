# Email Ingestion (Gmail) — Delta

## ADDED Requirements

### Requirement: Linking belongs to the user who started it
A mailbox MUST be linked only to the wallet of the signed-in user who started the request, within 10 minutes and once. The result page MUST NOT show any credential.

#### Scenario: Altered or expired request
- **When** the provider returns with a link request that was altered, expired or already used
- **Then** nothing is linked and the page asks the user to start again

### Requirement: Credentials are encrypted at rest
Mailbox credentials MUST be stored with authenticated encryption under a key that is not in the database. Changing the key MUST NOT require users to link again.

#### Scenario: Row stored before this change
- **Given** a linked mailbox stored before encryption existed
- **When** it is next synchronized
- **Then** it keeps working and its credentials are stored encrypted
