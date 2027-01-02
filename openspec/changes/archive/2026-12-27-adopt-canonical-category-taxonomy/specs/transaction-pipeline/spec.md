# Transaction Pipeline — Delta

## ADDED Requirements

### Requirement: Canonical category taxonomy
Transaction categories MUST use a single canonical taxonomy of stable lowercase machine keys: `food`, `groceries`, `transport`, `travel`, `shopping`, `bills`, `housing`, `health`, `entertainment`, `subscriptions`, `education`, `personal`, `income`, `transfer`, `other`. These keys are the stored and contract value; human-readable labels and icons are presentation concerns owned by clients. The extraction step MUST classify each transaction's `category` as exactly one of these keys, choosing the closest fit and defaulting to `other` when unsure. The `extract_transaction` prompt's category enum MUST be these keys (not capitalized display labels).

#### Scenario: Extractor emits a canonical key
- **Given** an email for a restaurant charge
- **When** the extraction step classifies it
- **Then** the stored `category` is `food` (a canonical key), not `Food` or a free-form label

#### Scenario: Unsure classification defaults to other
- **Given** an email whose category cannot be confidently determined
- **When** extraction runs
- **Then** the stored `category` is `other`
