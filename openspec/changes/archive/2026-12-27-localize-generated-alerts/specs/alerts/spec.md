# Alerts — Delta

## MODIFIED Requirements

### Requirement: Over-budget alert generation
The system MUST create exactly one `over` alert for a `(tenant, category, year, month)` when
a stored `debit` transaction brings that category's month-to-date debit total to or past its
effective budget limit for the transaction's calendar month — unless the data owner's
`overBudget` alert preference is disabled, in which case no `over` alert is created. The
alert `title` and `body` MUST be rendered in the data owner's preferred language (`en` |
`es`, defaulting to English when unset), including a localized category name; the `body` MUST
show the spent amount, the limit, and the percentage.

Generation MUST be idempotent per `(tenant, category, year, month)`: retries of the storing
activity, replays of the same email, and every subsequent transaction in the same category
and month MUST NOT create a second `over` alert for that period. Generation MUST use the
effective (carry-forward-aware) budget limit, and MUST NOT fire when the category is not
budgeted or its limit is `0`. Credit transactions MUST NOT trigger over-budget alerts. The
language of an already-created alert MUST NOT change when the user later switches languages.

#### Scenario: English by default
- **Given** an account whose language is unset or `en`, with a Shopping budget of $500 and
  $480 of Shopping debits this month
- **When** a $50 Shopping debit is stored
- **Then** one `over` alert is created with English copy naming Shopping and reporting $530
  spent of $500 (106%)

#### Scenario: Spanish for a Spanish account
- **Given** an account whose language is `es`, with the same budget and spend
- **When** the $50 Shopping debit is stored
- **Then** the `over` alert `title` and `body` are in Spanish and name the category as
  "Compras"

#### Scenario: Existing alerts keep their language on switch
- **Given** an `over` alert was generated in English
- **When** the user switches their language to `es`
- **Then** the existing alert's stored copy stays English; only newly generated alerts use
  Spanish

#### Scenario: Category has no budget limit
- **Given** the user has no budget entry for the transaction's category (or its limit is $0)
- **When** a debit in that category is stored
- **Then** no `over` alert is created
