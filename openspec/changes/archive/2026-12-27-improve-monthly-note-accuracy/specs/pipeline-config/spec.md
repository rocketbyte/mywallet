# Pipeline Configuration — Delta

## ADDED Requirements

### Requirement: Seeded analyze_month prompt is an accurate financial-analyst persona
The default (seeded) `analyze_month` pipeline step MUST define the model as a professional financial analyst producing an accurate monthly financial report, and its prompt MUST encode the following guarantees:

- Use ONLY the figures provided in the inputs (totals, balance, the pre-computed budget verdict). The model MUST NOT compute, estimate, or invent any number, comparison, merchant, or transaction.
- State the budget standing strictly from the provided verdict: it MUST NOT say the budget is exceeded/overspent unless the provided `overBudget` flag is true.
- If the inputs are insufficient or inconsistent to produce an accurate report, the `note` MUST say so plainly rather than guessing.
- Output remains strict JSON `{ "note": string }` within the configured length/token bounds.

Operators MAY still override the prompt via `PUT /api/pipeline/steps/analyze_month`; this requirement governs the shipped default.

#### Scenario: Default prompt forbids unverified budget claims
- **Given** the seeded `analyze_month` step
- **When** its system prompt is inspected
- **Then** it instructs the model to use only provided figures, to rely on the `overBudget` verdict for any "exceeded" claim, and to state when an accurate report cannot be produced
