# Transaction Analysis — Delta

## ADDED Requirements

### Requirement: Anomalies are found in code
New merchants, possible duplicates (same merchant and amount within 10 minutes) and amounts over 3 times a merchant's median MUST be found before the model is called, and passed to it as facts.

#### Scenario: Possible duplicate
- **Given** two charges of 950 from the same merchant 4 minutes apart
- **When** the daily analysis runs
- **Then** the report flags a possible duplicate even if the model does not mention it

### Requirement: Figures in the text are checked
Every amount and percentage in a generated text MUST match a figure supplied to the model, allowing for rounding to whole units. A text that fails MUST be generated once more and then replaced by a text built from the figures.

#### Scenario: Invented amount
- **Given** the model writes an amount that was not supplied, twice
- **When** the note is stored
- **Then** it contains only supplied figures

### Requirement: At most two model calls
A daily or monthly analysis MUST use at most two model calls, and none when nothing changed since the last ready result.

#### Scenario: Unchanged day
- **Given** a ready analysis and no change in its inputs
- **When** it is scheduled again
- **Then** the model is not called

### Requirement: AI usage is measured
Input and output tokens MUST be recorded separately per tenant, day, feature and model for every call, failed ones included.

#### Scenario: Provider without a report
- **Given** a provider that does not report usage
- **When** a call finishes
- **Then** an estimate is recorded and marked as an estimate
