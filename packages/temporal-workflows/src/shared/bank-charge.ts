/**
 * Recognizes a bank's own charge on a card in the name an alert gives as the merchant.
 * Only charges the card calculator estimates count: a yearly fee is an ordinary expense.
 */
export type BankCharge = 'interest' | 'fee';

const INTEREST = /\binter[eé]s(es)?\b|\binterest (charge|fee|on)|\bfinance charge|\bpurchase interest|\bcargos? (por|de) financiamiento\b/i;
const FEE =
  /^mora$|\b(cargos?|recargo|comisi[oó]n|penalidad)\b.{0,12}\b(mora|morosidad|sobregiro)\b|\blate (payment )?(fee|charge)|\bover[- ]?limit\b|\boverdraft\b|\b(cargos?|recargo|comisi[oó]n|penalidad) por (atraso|pago tard[ií]o|pago atrasado|exceso)/i;

export function bankChargeKind(merchant: string): BankCharge | null {
  if (INTEREST.test(merchant)) return 'interest';
  return FEE.test(merchant) ? 'fee' : null;
}
