import {
  NewTransaction,
  RecentDuplicateCriteria,
  StoredTransaction,
  TransactionRepositoryInterface,
} from '../../../../application/interfaces/repositories/transaction-repository.interface';
import { Transaction, TransactionInterface } from '../../../../models/transaction.model';
import { buildRecentDuplicateMongoFilter } from '../../../../shared/recent-duplicate';

export class MongoDBTransactionRepository implements TransactionRepositoryInterface {
  async save(transaction: NewTransaction): Promise<StoredTransaction> {
    return toStored(await Transaction.create({ ...transaction, processedAt: new Date() }));
  }

  async findByEmailId(userId: string, emailId: string): Promise<StoredTransaction | null> {
    const doc = await Transaction.findOne({ userId, emailId });
    return doc && toStored(doc);
  }

  async findRecentDuplicate(criteria: RecentDuplicateCriteria): Promise<StoredTransaction | null> {
    const doc = await Transaction.findOne(buildRecentDuplicateMongoFilter(criteria)).sort({ transactionDate: -1 });
    return doc && toStored(doc);
  }
}

function toStored(doc: TransactionInterface): StoredTransaction {
  return { id: doc._id.toString(), merchant: doc.merchant, amount: doc.amount, currency: doc.currency };
}
