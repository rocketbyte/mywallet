# Transaction Pipeline — Delta

## MODIFIED Requirements

### Requirement: Extraction produces a typed payload
Extraction MUST return a typed record with: `transactionDate`, `merchant`, `amount`, `currency`, `category`, `transactionType ∈ {debit, credit}`, `accountNumber` (last digits, if available), optional `subcategory`, `confidence`, and the raw model response. The activity MUST coerce string outputs from the model into typed fields and reject malformed payloads.

Before returning, the activity MUST normalise `merchant` deterministically by applying, in this exact order:

1. Unicode NFC normalisation.
2. Collapse runs of internal whitespace to a single space, then trim leading and trailing whitespace.
3. Strip leading and trailing punctuation, preserving mid-token punctuation such as apostrophes (`McDonald's`) and ampersands (`AT&T`).
4. Convert to Title Case while preserving tokens that match the configured acronym list (e.g. `USA`, `NYC`, `ATM`, `POS`, `USD`).

Normalisation MUST be idempotent: feeding a normalised string back through the function MUST return the same string. Raw model output MUST still be retained in the activity's raw-response field for auditing.

#### Scenario: All-caps merchant from a bank email
- **Given** the AI extracts `"AMAZON MARKETPLACE"` as the merchant
- **When** the extraction activity returns
- **Then** the payload's `merchant` is `"Amazon Marketplace"` and the raw response still contains `"AMAZON MARKETPLACE"`

#### Scenario: Noisy whitespace and punctuation
- **Given** the AI extracts `"  -amazon   marketplace.  "`
- **When** the extraction activity returns
- **Then** the payload's `merchant` is `"Amazon Marketplace"`

#### Scenario: Acronym preservation
- **Given** the AI extracts `"NYC TAXI & LIMOUSINE"`
- **When** the extraction activity returns
- **Then** the payload's `merchant` is `"NYC Taxi & Limousine"` (not `"Nyc Taxi & Limousine"`)

#### Scenario: Unicode accents
- **Given** the AI extracts `"CAFÉ BUSTELO"` (combining acute accent, not pre-composed)
- **When** the extraction activity returns
- **Then** the payload's `merchant` is `"Café Bustelo"` in NFC form

#### Scenario: Idempotency
- **Given** a merchant string that has already been normalised
- **When** it passes through the normaliser a second time
- **Then** the output equals the input character-for-character
