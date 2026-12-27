# Credit Cards — Delta

## ADDED Requirements

### Requirement: Register a card without sensitive data
A tenant MUST be able to create, list, read, edit and delete credit cards. A card MUST hold a name, network, last four digits, credit limit, annual interest rate, statement day, payment due day and latest statement, and MAY hold issuer, cardholder name, expiry, colour, minimum-payment share, late fee and over-limit fee. Every operation MUST be scoped to the caller's tenant, and members of a shared wallet MUST have read-only access.

#### Scenario: Another tenant's card
- **Given** a card owned by tenant A
- **When** tenant B reads, edits, or deletes it
- **Then** the response is HTTP 404 and the card is unchanged

### Requirement: Sensitive card data is never accepted
The system MUST reject, with HTTP 400 and without storing anything, a request that carries a full card number, a verification code or a PIN, including a full card number typed into a text field.

#### Scenario: Full number typed as the card name
- **When** a card is created with the name `4111 1111 1111 1111`
- **Then** the response is HTTP 400 and no card is created

### Requirement: Statement cycle dates
Statement and due dates MUST derive from the card's statement day and due day. A day that does not exist in a month MUST fall on that month's last day. The due date MUST be the first due day after the statement closes. A statement MUST be in force from the day after it closes, so a payment made on the closing day counts toward the previous statement.

#### Scenario: Statement day 31 in February
- **Given** a card with statement day 31 and due day 20
- **When** the February 2026 statement closes
- **Then** it closes on 28 February and is due on 20 March

#### Scenario: Payment on the closing day
- **Given** a card whose statement closes on the 10th, with the previous statement unpaid
- **When** a payment is recorded on the 10th
- **Then** it reduces the previous statement and is not ignored

### Requirement: Amount due
For the latest statement the system MUST report the amount that avoids interest, the minimum payment, the due date, what has been paid, and how much of the remaining balance is interest and fees and how much is principal.

#### Scenario: Minimum payment on a first statement
- **Given** a statement with 50,000 of principal, 3,000 of fees and a minimum share of one twelfth
- **When** the amount due is read
- **Then** the full amount is 53,000.00 and the minimum is 7,166.67

### Requirement: Interest only on unpaid principal
Interest MUST be charged only when a statement is not paid in full by its due date. It MUST use the average daily unpaid principal of that statement and MUST NOT include interest, fees or purchases made after the statement closed.

#### Scenario: Partial payment
- **Given** a 30 April statement period that opened with 50,000 of principal and 3,000 of fees at 84% a year
- **When** 25,000 is paid on 15 April and nothing else
- **Then** the interest charged at the close is 2,678.67

#### Scenario: Paid in full on time
- **Given** the same statement
- **When** it is paid in full before the due date
- **Then** no interest is charged

### Requirement: Over-limit cost
When principal exceeds the credit limit the system MUST report the excess, the payment that brings the card back to its limit, and the over-limit fee if the card has one. The fee MUST be based on the excess, never on the whole balance.

#### Scenario: Over by 3,000 for 21 days
- **Given** a 100,000 limit, 103,000 of principal and a 66% yearly over-limit rate
- **When** the card stays over the limit for 21 days
- **Then** the over-limit fee is 115.50

### Requirement: Payment preview
For any amount, the system MUST report how much goes to interest and fees, how much reduces the debt, what remains, whether it covers the minimum, and the charges to expect on the next statement. Interest and fees MUST be paid before principal. A preview MUST NOT change any data.

#### Scenario: Most of a small payment is interest
- **Given** a statement with 9,946.25 of interest and fees and 103,000 of principal
- **When** a payment of 12,000 is previewed
- **Then** 9,946.25 goes to interest and fees and 2,053.75 reduces the debt

### Requirement: Loans on the card
A card MAY carry loans or instalment plans, each with an amount, annual rate, number of payments and payments already billed. Every statement MUST include that month's instalment in full in its minimum payment. A plan's outstanding balance MUST NOT use up the card's credit limit until it is billed.

#### Scenario: Zero-interest plan
- **Given** a 12,000 plan at 0% over 12 payments
- **When** a statement closes
- **Then** 1,000 of principal and no interest is billed

### Requirement: Balance follows linked transactions
After the entered statement, the card's balance MUST follow the tenant's linked transactions. Entering a newer statement MUST replace the previous starting point.

#### Scenario: Purchase after the statement
- **Given** a card with no debt at its last statement
- **When** a 200 purchase is linked to it
- **Then** the current balance is 200 and nothing is due on that last statement
