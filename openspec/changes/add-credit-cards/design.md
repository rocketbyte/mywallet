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
  closed this month, and, for one still to close this month, its loan interest and the
  over-limit fee so far. Its card interest and late fee join only after the due date
  passed unpaid. Before that, they are avoidable and are shown on the card. (Corrected
  while building: the first version held everything back until the due date, so a card that
  closes on the last day of the month never showed its loan interest in any month.)
- **`cardRole` is stored on the transaction**, so every total excludes payments with
  one shared filter. Deleting a card keeps the role: old payments must not turn back
  into expenses.
- **The entered statement must fall on the statement day.** Every later date derives from
  that day, so an anchor off it would create a cycle of a few days. Changing the statement
  day therefore needs a matching statement in the same request.
- **Refunds pay a card down like payments do**, as the Instructivo treats credits.
- **A due day can fall after the next closing** when February clamps it (closes 28, due 31).
  Interest then stays avoidable until the due date passes, as the spec requires, and the
  minimum is not overdue before it.
- **Plans follow the statement.** `paymentsBilled` counts instalments up to the entered
  statement, so a newer statement sent without `loans` advances it, and a plan that ended
  before that statement is removed.
- **Registration links by the ingestion rule**, over all stored transactions, so past
  transfers to the card also stop counting as expenses.
- **The payment preview is a GET.** It changes nothing, and members of a shared wallet,
  who are limited to reads, can use it.

- **Card numbers in transactions.** Bank account numbers are normal there, so only a text
  that looks like a real card number (length, first digit, check digit) is rejected.

## Known limits
- When a card is due on its closing day and that is the month's last, its interest is known
  only the next day, and belongs to the month that just ended.
- An entered statement's interest and fees count whole in the month it closed. If they
  include charges left unpaid from the month before, that part was already counted there.
- A bank alert for interest or a fee is ingested as a purchase, on top of the estimate,
  until the next statement is entered.

- A late fee by rate counts the days between the due date and the next closing. When the due
  day equals the statement day there are none, so none is estimated.
- Changing a card's last four digits keeps the transactions already linked, because a
  reissued card has the same history. After a typing mistake, clear the card on each wrong
  transaction.

## Security
Only the last four digits are accepted. Requests carrying a full number, CVV or PIN are
rejected, including 12 or more digits, or a code or PIN written with its name
("CVV 123"), typed in a text field. A bare three or four digit code in a name cannot be
told from the last four digits, so it is not caught. Card verification codes must
never be stored (PCI DSS requirement 3).
Unknown fields are rejected too, so a code or PIN under any name fails, and the request
logger never writes a card request. Logs and error messages also hide card numbers
sent anywhere else.
