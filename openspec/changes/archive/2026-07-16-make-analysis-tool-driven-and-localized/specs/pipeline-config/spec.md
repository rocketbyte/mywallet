# Pipeline Config — Delta

## ADDED Requirements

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
