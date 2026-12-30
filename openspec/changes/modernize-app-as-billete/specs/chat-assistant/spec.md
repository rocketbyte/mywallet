# Chat Assistant — Delta

## ADDED Requirements

### Requirement: The assistant is called Billete
When asked who it is, the assistant MUST call itself Billete, in the language of the user.

#### Scenario: Asked for its name
- **When** the user writes "¿Cómo te llamas?"
- **Then** the reply, in Spanish, says it is Billete

### Requirement: The assistant answers about card interest
The assistant MUST be able to say the calculated and the projected interest of a month, by card and with its dates, from the same calculation as the app, and MUST say that the projected amount is an estimate.

#### Scenario: What if I don't pay
- **Given** 420 calculated and 1,850 projected for December
- **When** the user asks "¿Cuánto pagaré de intereses si no pago las tarjetas?"
- **Then** the reply gives 1,850 as an estimate, with the cards and the dates it is charged on, and does not add it to December's expenses

## REMOVED Requirements

### Requirement: The assistant is called Kualtico
Reason: the app and its assistant are now called Billete.
