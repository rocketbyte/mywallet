import 'reflect-metadata';
import type { DependencyContainer } from 'tsyringe';
import { MongoTransactionQueries } from './mongo-transaction-queries';
import { TRANSACTION_QUERIES, type TransactionQueries } from './transaction-queries';

/** Another database is another class on this line. */
export function registerQueries(container: DependencyContainer): void {
  container.registerSingleton<TransactionQueries>(TRANSACTION_QUERIES, MongoTransactionQueries);
}
