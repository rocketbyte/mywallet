# Financial Insights — Delta

## ADDED Requirements

### Requirement: Projected interest of a month's bills
The month MUST include what its card bills will add in interest and fees if nothing more is paid from today, apart from what is already certain. For each card it MUST count until the statement that charges for the bill closing in that month, even when that is in the next month, and give the date of each charge and by when to pay. An amount MUST NOT be both certain and projected.

#### Scenario: Interest that falls in the next month
- **Given** a card at 60% a year that closes on December 31, with 5,000 bought in December and nothing owed from before
- **When** December is requested on the 30th
- **Then** its calculated interest is 0, and 250.00 is projected for January 31

#### Scenario: Cards with different days
- **Given** one card with 18,000 of principal due on January 12 that closes on the 20th, and another with 4,000 due on December 30 and 6,000 bought in December that closes on the 31st, both at 60%
- **When** December is requested on the 30th
- **Then** the first projects 900.00 for January 20, and the second 200.00 for December 31 and 500.00 for January 31

#### Scenario: Overdue card
- **Given** a card with 4,000 whose due date of December 20 passed without payment, and 6,000 bought in December, that closes on the 31st at 60%
- **When** December is requested on the 30th
- **Then** 200.00 is calculated, and only the 500.00 of January 31 is projected

#### Scenario: Everything is paid
- **Given** a card with a projected amount
- **When** all it owes is paid before its due date
- **Then** its projected amount is 0

#### Scenario: Month whose bills were already charged
- **Given** every card has closed the statement that follows the one of that month
- **When** the month is requested
- **Then** the projected amount is null, not 0

### Requirement: The projection is not part of the month
Projected amounts that fall in a later month MUST NOT change the expenses of the month, nor its total with interest. Loan interest, which is charged whether the bill is paid or not, MUST be reported apart from the projected amount.

#### Scenario: Total with interest
- **Given** expenses of 96,480.25, 420 of interest already charged, 200 that a statement closing on December 31 adds if it is not paid, and 1,650 projected for January
- **When** December is requested
- **Then** the month with interest is 97,100.25, and 1,850 is projected

#### Scenario: Loan on the card
- **Given** a card whose next statement adds 900.00 of interest and 500 of late fee if it is not paid, and 185.24 of loan interest in any case
- **When** its month is requested
- **Then** 1,400.00 is projected, and the 185.24 are apart

#### Scenario: What paying no longer avoids
- **Given** an overdue card
- **When** its month is requested
- **Then** the answer says how much of the projected amount is charged even if everything is paid today
