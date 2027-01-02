# Pipeline Configuration — Delta

## MODIFIED Requirements

### Requirement: List configured steps
`GET /api/pipeline/steps` MUST return all `PipelineStep` documents sorted by `order` ascending. Response includes `stepKey`, `name`, `order`, `model`, `temperature`, `maxTokens`, `isActive`, and `version`. The full `systemPrompt` and `userPromptTemplate` MUST be included so operators can audit them.

The set of recognised `stepKey` values MUST include `classify_email`, `extract_transaction`, `store_transaction`, `analyze_day`, and `analyze_month`. A request to `PUT /api/pipeline/steps/:stepKey` for a `stepKey` outside this set MUST return HTTP 400.

#### Scenario: Operator inspects the monthly-note prompt
- **Given** the `analyze_month` step is seeded
- **When** the operator calls `GET /api/pipeline/steps`
- **Then** the response includes a row with `stepKey: "analyze_month"` and the full prompt body, with a low `maxTokens` reflecting the short single-paragraph output
