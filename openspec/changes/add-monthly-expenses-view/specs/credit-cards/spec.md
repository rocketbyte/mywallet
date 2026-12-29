# Credit Cards — Delta

## ADDED Requirements

### Requirement: Projection of the next months
For up to 12 months, the system MUST project each card and all of them together in three cases: paying every statement in full, paying only the minimum, and paying nothing. Each case MUST report interest, fees, loan interest, what is paid, and what is owed at the end and after each statement. It MUST use the same rules as the card's statements, assume no new purchases, and change no data. Members of a shared wallet MUST be able to read it.

#### Scenario: Nothing paid
- **Given** a statement of 18,000 of principal and 420 of interest at 60% a year, on December 27
- **When** 12 months are projected paying nothing
- **Then** 10,800.00 of interest is added and 29,220.00 is owed at the end

#### Scenario: Only the minimum
- **Given** the same card, with a minimum of one twelfth of its principal
- **When** 12 months are projected paying the minimum
- **Then** 6,825.60 of interest is added, 18,572.73 is paid, and 6,672.87 is still owed

#### Scenario: Paid in full
- **Given** the same card
- **When** 12 months are projected paying in full
- **Then** no interest is added and nothing is owed

#### Scenario: Loan on the card
- **Given** a card with a loan at 24% a year
- **When** the projection pays every statement in full
- **Then** the loan's own interest is still reported, apart from the card's interest

#### Scenario: Already overdue
- **Given** a statement whose due date passed without payment
- **When** the projection pays in full
- **Then** it pays today, and reports the interest of the days until today

#### Scenario: Agrees with the card
- **Given** any card
- **When** its first projected statement with nothing paid is compared with the charges expected on the card's page
- **Then** they are the same amount

#### Scenario: Another tenant
- **Given** cards of tenant A
- **When** tenant B requests the projection
- **Then** they are not in it
