# Design — add-credit-cards

## Accounting model
| Event | Budget effect | Card effect |
|---|---|---|
| Purchase | Expense on the purchase date | Principal goes up |
| Refund | Income, as today | Balance goes down |
| Card payment | None: it settles a debt | Interest and fees first, then principal |
| Interest, late fee, over-limit fee | **Cost of the month the statement closes** | Charges go up |
| Loan or instalment plan on the card | Only its interest is a cost | Each instalment joins the statement |

A payment is a transfer between the user's own cash and their own debt. Counting it
as an expense would double-count every purchase.

## Calculation method
Source: Superintendencia de Bancos (Dominican Republic), *Instructivo Operativo para
la Aplicación del Reglamento de Tarjetas de Crédito*, 3rd version, 12 June 2013,
section V and annexes I–IV. The annexes are the test fixtures.

- **Interest** = average daily unpaid *billed principal* over the cycle × annual rate ÷ 12.
  Interest and fees never earn interest. Purchases made during the cycle are excluded
  until the next one. It is zero when the statement is paid in full by the due date.
- **Minimum payment** = interest and fees + overdue principal + a share of current
  principal + this statement's instalment principal. The Instructivo's share is 1/12;
  it is stored per card because issuers' contracts can differ.
- **Late fee**, when a rate: unpaid principal of the minimum × days late × rate ÷ 360.
- **Over-limit fee**, when a rate: principal above the limit × days over × rate ÷ 360.
  Both may instead be a fixed amount per cycle. Default: none, because an invented fee
  would mislead.
- **Payment order**: billed interest and fees, billed principal (overdue first), then
  charges and purchases not billed yet. Any excess is a credit balance.
- **Loans** (*crédito diferido*): equal instalments over the unpaid balance.

Annex III prints `103,000 − 100,000 × 11` for the over-limit fee, but its result
(115.50) is 21 days, which matches the 21 days its own table shows over the limit.
We follow the table.

## Decisions
- **The statement is the anchor.** The user enters the latest statement and the system
  rolls it forward. Re-entering a statement corrects any drift, so there is no
  reconciliation screen.
- **Computed on read.** Balances and charges derive from the statement, the terms and
  linked transactions. Nothing is posted by a job, so nothing goes stale, no external
  side effect exists, and no workflow is needed.
- **Estimated charges are not transactions.** They are reported next to recorded
  spending, never mixed into category totals.
- **A cost enters the budget only when it is certain**: charges on a statement that
  closed this month, and, for one still to close this month, only after its due date
  passed unpaid. Before that, the interest is avoidable and is shown on the card.
- **`cardRole` is stored on the transaction**, so every total excludes payments with
  one shared filter. Deleting a card keeps the role: old payments must not turn back
  into expenses.

## Security
Only the last four digits are accepted. Requests carrying a full number, CVV or PIN are
rejected, including long digit runs typed in a text field. Card verification codes must
never be stored (PCI DSS requirement 3).
