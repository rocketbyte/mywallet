# Agent Access — Delta

## ADDED Requirements

### Requirement: Agents can ask for the calculations
The system MUST offer its figures to AI agents through the Model Context Protocol: the cost of a month, card interest, card debts, projections, payment previews, summaries, budget and transactions. Each answer MUST be equal to the one the app gets for the same question, and MUST come with structured data whose shape is declared.

#### Scenario: Same figure as the app
- **Given** a wallet where the app shows 1,850 of projected interest for December
- **When** an agent asks for the card interest of December
- **Then** it gets 1,850, with the same cards and dates

#### Scenario: What would happen if I pay
- **Given** a card that owes 18,420
- **When** an agent asks what paying 5,000 today would do
- **Then** it gets the same result as the payment preview of the app, and no payment is recorded

### Requirement: Answers say what they rest on
Every calculated answer MUST include its date, currency, timezone and assumptions. What is not known MUST be null. When the input is wrong, the answer MUST say in one sentence how to correct it.

#### Scenario: Estimate
- **When** an agent asks for a projection
- **Then** the answer says that it assumes no new purchases and the same rates

#### Scenario: Card that does not exist
- **When** an agent asks about a card with an identifier that is not in the wallet
- **Then** the answer is an error that names the cards of the wallet

### Requirement: Agents only read
Agents MUST NOT be able to create, change or delete anything, and an agent key MUST NOT open any other part of the API.

#### Scenario: Key used elsewhere
- **Given** a valid agent key
- **When** it is sent to the address that creates transactions
- **Then** the response is HTTP 401 and nothing is stored

### Requirement: The user controls the keys
A signed-in user MUST be able to create, list and remove agent keys. A key MUST have a name and an expiry date, be shown only once, and stop working at once when it is removed or expires. The system MUST store only what is needed to recognise it, never the key.

#### Scenario: Created once
- **When** a user creates a key and lists the keys later
- **Then** the list shows its name, its last four characters, when it was last used and when it expires, and not the key

#### Scenario: Removed
- **Given** an agent that is using a key
- **When** the user removes it
- **Then** the next call of the agent gets HTTP 401

#### Scenario: Sixth key
- **Given** a user with five active keys
- **When** they create another
- **Then** it is rejected, and the message says to remove one first

### Requirement: A key opens one wallet
A key MUST read only the wallet it was created for, with the access its user has at that moment.

#### Scenario: Left the shared wallet
- **Given** a key that a member created for a shared wallet
- **When** the owner removes that member
- **Then** the key gets nothing more from it

#### Scenario: Hidden budget
- **Given** a wallet that hides its budget from members, and a member's key
- **When** an agent asks for the budget
- **Then** the amounts that are hidden in the app are hidden here too

### Requirement: Agent access is protected
Calls MUST be limited for each key, and a key sent in an address MUST be refused. Logs MUST NOT contain keys, amounts, or names of cards and merchants.

#### Scenario: Too many calls
- **When** an agent makes more than 60 calls in a minute with one key
- **Then** the rest get HTTP 429, and the app of the same user keeps working

#### Scenario: Log of a call
- **When** an agent asks for the transactions of a month
- **Then** the log says which tool was used, how long it took and whether it worked, and nothing of what it answered
