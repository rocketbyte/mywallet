/**
 * Which alerts are a bank's own charge on a card.
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/shared/__tests__/bank-charge.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bankChargeKind } from '../bank-charge';

const CASES: Record<string, string[]> = {
  interest: ['Intereses', 'Cargo por interés', 'Interest charge', 'Purchase interest', 'Finance charge', 'Cargos por financiamiento'],
  fee: ['Mora', 'Cargo por mora', 'Comisión por mora', 'Late fee', 'Late payment fee', 'Over-limit fee', 'Comisión por sobregiro', 'Cargo por pago tardío'],
  null: ['Pinterest', 'Moral Bakery', 'Zamora', 'Casa Mora', 'La Mora Restaurant', 'Supermercado Bravo', 'Annual fee', 'Cargo anual'],
};

for (const [kind, merchants] of Object.entries(CASES)) {
  test(`${kind}: ${merchants.join(', ')}`, () => {
    for (const merchant of merchants) assert.equal(String(bankChargeKind(merchant)), kind, merchant);
  });
}
