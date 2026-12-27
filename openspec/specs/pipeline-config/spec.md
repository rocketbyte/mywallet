# Pipeline Configuration

## Purpose
Allow operators to inspect and edit the prompts, models, and parameters that drive the AI pipeline at runtime — no redeploy required.

## Requirements

### Requirement: List configured steps
`GET /api/pipeline/steps` MUST return all `PipelineStep` documents sorted by `order` ascending. Response includes `stepKey`, `name`, `order`, `model`, `temperature`, `maxTokens`, `isActive`, and `version`. The full `systemPrompt` and `userPromptTemplate` MUST be included so operators can audit them.

### Requirement: Read a single step
`GET /api/pipeline/steps/:stepKey` MUST return the full document or HTTP 404 if the step does not exist.

### Requirement: Upsert a step
`PUT /api/pipeline/steps/:stepKey` MUST accept `{ name?, description?, order?, systemPrompt?, userPromptTemplate?, model?, temperature?, maxTokens?, isActive? }` and MUST upsert. On every successful upsert the `version` field MUST increment by one and `updatedBy` MUST be set from the caller's `authUid`.

#### Scenario: Operator tunes the extract prompt
- **Given** the current `extract` step is at version 3
- **When** the operator PUTs a new `userPromptTemplate`
- **Then** the step is at version 4 with `updatedBy` set to the operator and `updatedAt` advanced

### Requirement: Active steps drive the pipeline
Only steps with `isActive: true` MUST be loaded by pipeline activities. Setting a step inactive is the safe rollback path; the prior version is preserved in the document's update history (if maintained) but not used live.

### Requirement: Admin-only access
All `/api/pipeline/*` routes MUST be restricted to tenant roles `owner` or `admin`. A `member` or `guest` calling these routes MUST receive HTTP 403.

#### Scenario: Member tries to read pipeline steps
- **Given** an authenticated `member`
- **When** they call `GET /api/pipeline/steps`
- **Then** the response is HTTP 403

### Requirement: Manual rerun against an existing email
`POST /api/pipeline/run/:emailId` MUST start a `transactionPipelineWorkflow` for the named email under the caller's `userId`. The endpoint MUST return the workflow id so the caller can poll status. See `transaction-pipeline` capability for the run contract.

### Requirement: Validation of model parameters
The upsert endpoint MUST validate: `temperature ∈ [0, 2]`, `maxTokens ∈ [1, 8192]`, `order ≥ 0`. Invalid values MUST return HTTP 400 with `details` listing the failing fields.

### Requirement: Analyzer prompts are language- and tool-aware
The seeded `analyze_day` and `analyze_month` steps MUST accept a `language`
template variable and instruct the model to write every user-facing field in
that language. Their instructions MUST encode the daily check-in and monthly
review methodologies respectively (anomalies/category tally/budget pace for
daily; net cash flow/budget variance/savings rate/trend/recommendations for
monthly). Prompts remain runtime-editable through the existing pipeline-config
API; edits take effect on the next run without redeploy.

#### Scenario: Re-seeded prompts carry the methodology and language directive
- **Given** a fresh seed of the pipeline steps
- **When** `analyze_day` and `analyze_month` are read back
- **Then** each contains the language directive and its methodology instructions

#### Scenario: Prompt edits still apply at runtime
- **Given** an admin edits the `analyze_month` step's instructions
- **When** the next monthly note workflow runs
- **Then** the edited prompt is used without a worker redeploy
