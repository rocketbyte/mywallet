# Transaction Pipeline — Delta

## ADDED Requirements

### Requirement: Link ingested transactions to a card
When an ingested transaction's account digits match exactly one of the tenant's cards, the system MUST link it. A linked `transfer` MUST be treated as a card payment. With no match, or more than one, the transaction MUST be stored without a link.

#### Scenario: Purchase alert from the bank
- **Given** a tenant card ending in 4242
- **When** a purchase notification for an account ending in 4242 is ingested
- **Then** the stored transaction is linked to that card as a purchase
