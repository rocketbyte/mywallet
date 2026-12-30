# Transactions API — Delta

## ADDED Requirements

### Requirement: A proposal is saved once
`POST /api/transactions` MUST accept an optional `proposalId`. For the same user and `proposalId` it MUST create at most one transaction; later requests MUST return the one that exists, unchanged. The proposal MUST then be reported as saved in its conversation.

#### Scenario: Saved on two devices
- **Given** a proposed expense open on the web and on the phone
- **When** the user saves it on both at the same moment
- **Then** there is one transaction, one budget alert at most, and both requests succeed

#### Scenario: Connection lost while saving
- **Given** a save whose answer never arrived
- **When** the user saves again
- **Then** no second transaction is created

#### Scenario: Dismissed on another device
- **Given** a proposal dismissed on the phone
- **When** the user saves it on the web, where it was still open
- **Then** the transaction is created, and the proposal is reported as saved on both

#### Scenario: Without a proposal
- **When** two equal transactions are created without `proposalId`
- **Then** both are stored, as today
