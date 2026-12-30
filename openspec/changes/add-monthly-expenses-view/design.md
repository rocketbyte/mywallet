# Design — add-monthly-expenses-view

## One month, three readings
| Reading | Is | Adds up |
|---|---|---|
| All | every expense of the month | `withoutCards + onCards`, always equal to `cashFlow.expenses` of the summary |
| Without cards | what was paid with cash, an account or a card that is not in Kualtico | `withoutCards` |
| With interest | what the month costs with the cards | `expenses + cardInterest.charged + cardInterest.ifUnpaid` |

- **On cards** means `cardRole: 'purchase'`. It is stored on the transaction and survives deleting the card, so old months do not change.
- **Card payments are in none of the three.** They settle purchases that already counted. They are returned apart, to explain it.
- **Interest the bank announced** is already an expense on the card, so it is inside `onCards`. `onCards.bankCharges` says how much. It is
  never added again: `cardInterest` only has what no transaction shows, as `cardCosts` does today.

## Charged, or only if unpaid
The rule of `add-credit-cards` stays: a cost belongs to the month in which its statement closes, and counts when it is certain.

| Field | Is | From |
|---|---|---|
| `charged` | certain costs of the month | `costsInMonth`, unchanged |
| `ifUnpaid` | what the statements still to close **this month** would add if nothing more is paid | `expected.total` of the open cycle, minus what the bank announced, minus the part already in `charged` |

`ifUnpaid` is 0 in a past month, and 0 when no statement is left to close in this one. Later months are the projection's job.

**What is not known is `null`, not 0.** A card knows nothing before the month of the statement the user entered. When that
is so for every card, `charged` is `null`; when only for some, `isPartial` is `true`. Without cards, `charged` is 0.

## Contract: `GET /api/insights/monthly-expenses?month=2026-12`
```jsonc
{
  "month": "2026-12", "currency": "DOP", "timezone": "America/Santo_Domingo", "isCurrentMonth": true,
  "expenses": 96480.25,
  "withoutCards": { "total": 65239.75, "count": 42 },
  "onCards": { "total": 31240.50, "count": 23, "bankCharges": 0 },
  "cardInterest": {
    "charged": 420, "ifUnpaid": 155, "isPartial": false,
    "items": [
      { "cardId": "", "name": "Visa Gold", "kind": "charged", "amount": 420, "closingDate": "2026-12-20", "dueDate": null },
      { "cardId": "", "name": "Mastercard Blue", "kind": "ifUnpaid", "amount": 155, "closingDate": "2026-12-31", "dueDate": "2026-12-30" }
    ]
  },
  "withInterest": 97055.25,
  "cardPayments": { "total": 15000, "count": 1 },
  "everyMonth": {
    "total": 42583, "posted": 39733, "toCome": 2850,
    "items": [{ "merchant": "Edesur", "category": "bills", "amount": 2850, "day": 5, "isPosted": false }]
  },
  "trend": [{ "month": "2026-07", "withoutCards": 0, "onCards": 0, "charged": null }],
  "otherCurrencies": [{ "currency": "USD", "income": 0, "expenses": 0, "count": 0 }]
}
```
- `month` defaults to the current one in the tenant's timezone. A later month, or a value that is not a month, is a 400.
- `withInterest` treats a `null` in `charged` as 0; the app then says that it is not complete.
- `items` leaves out amounts of 0. `trend` has the month asked for and the five before, oldest first.
- `everyMonth` uses `fixedCharges`. In a past month it has only what was posted, and `toCome` is 0.
- Two aggregations over transactions (one for the six months, grouped by month, type and `cardRole`; one for the fixed charges), plus the two queries the card
  overview already makes.

## Contract: `GET /api/credit-cards/projection?months=12`
```jsonc
{
  "asOf": "2026-12-27", "currency": "DOP", "months": 12,
  "cards": [{
    "cardId": "", "name": "Visa Gold",
    "statement": { "remaining": 18420, "minimum": 1920, "dueDate": "2027-01-12", "isOverdue": false },
    "full":    { "interest": 0,       "fees": 0, "loanInterest": 0, "paid": 18420,    "owedAtEnd": 0,       "byMonth": [] },
    "minimum": { "interest": 6825.60, "fees": 0, "loanInterest": 0, "paid": 18572.73, "owedAtEnd": 6672.87, "byMonth": [] },
    "none":    { "interest": 10800,   "fees": 0, "loanInterest": 0, "paid": 0,        "owedAtEnd": 29220,   "byMonth": [
      { "closingDate": "2027-01-20", "interest": 900, "fees": 0, "loanInterest": 0, "paid": 0, "owed": 19320 }
    ] }
  }],
  "total": { "full": {}, "minimum": {}, "none": {} }
}
```
- `months` is 1 to 12, 12 by default. `total` has the same sums over all cards, without `byMonth`.
- `/projection` is registered before `/:id`.
- A card that owes nothing and has no loans is left out.

## How it is projected
Close one cycle after another with `closeCycle`, which already does it for one. No new formula.

| Choice | Payment in each cycle |
|---|---|
| `full` | everything left of the statement |
| `minimum` | what is left of its minimum |
| `none` | nothing |

- **When:** on the due date; today when that has passed; on the closing day when the due date falls after it, which February does to a card due on the 31st.
- **Assumes:** no new purchases, the same rate and fees, and the loans keep billing. The purchases already made join the next statement.
- **`owed`** is principal, interest and fees after that closing. Instalments not billed yet are not in it.
- **Without compound interest:** `closeCycle` never charges interest on interest, so with nothing paid the interest stays level. It is the rule of
  the regulator, not an error.
- **No date for "free of debt".** The minimum is a share of what is left, so it never reaches zero. The answer is what is still owed after 12 months.
- A cycle still open can already have announced charges; they replace the estimate, as in `closeCycle`.

### Worked examples (test fixtures)
Run against the current calculator on 2026-12-27. All: limit 50,000, 60% a year, minimum of one twelfth, 12 months.

| Card | Choice | Interest | Late fees | Loan interest | Paid | Owed at the end | First closing |
|---|---|---|---|---|---|---|---|
| **A.** Closed Dec 20 with 18,000 + 420 of interest, due on the 12th | full | 0 | 0 | 0 | 18,420.00 | 0 | 0 |
| | minimum | 6,825.60 | 0 | 0 | 18,572.73 | 6,672.87 | 878.23 |
| | none | 10,800.00 | 0 | 0 | 0 | 29,220.00 | 900.00 |
| **B.** As A, with a late fee of 500, a purchase of 6,580 on Dec 23, and a loan of 12,000 at 24% with 3 of 12 billed | full | 0 | 0 | 950.63 | 35,212.43 | 0 | 185.24 |
| | minimum | 9,203.03 | 0 | 950.63 | 35,426.61 | 8,988.85 | 1,051.08 |
| | none | 17,599.54 | 6,000.00 | 950.63 | 0 | 58,811.97 | 1,585.24 |
| **C.** Closed Nov 28 with 10,000, due on the 31st (Nov 30) and not paid | full | 466.67 | 0 | 0 | 10,466.67 | 0 | 466.67 |
| | minimum | 3,647.90 | 0 | 0 | 9,950.92 | 3,696.98 | 497.22 |
| | none | 6,000.00 | 0 | 0 | 0 | 16,000.00 | 500.00 |

In each row, what was owed + everything charged + purchases and instalments that joined − paid = owed at the end. Check it as a property over random cards too.

## Decisions
- **A request of its own, not more fields in the summary.** Home does not show these figures and must stay fast.
- **The projection is a request apart** from the month: it loads only when its block is near.
- **Rejected: adding next month's interest to this month.** It would make "with interest" change for a cost that belongs to January, and count it again there.

## Known limits
- "Without cards" includes purchases on a card that the user has not added to Kualtico, because the app cannot know.
- Card limits, statements and debts are in the wallet's currency, as today. Purchases in another currency on a card are in `otherCurrencies` only.
