import { unsuppliedDates, unsuppliedFigures } from '../../../../temporal-workflows/src/shared/figures';

/** What an answer may say. The arrays grow as lookups return. */
export interface AnswerFacts {
  /** Results of the lookups, and the assistant's earlier answers, checked in their turn. */
  results: unknown[];
  /** What the user wrote: a question may repeat its figures, an answer may not confirm them. */
  asked: unknown[];
  /** Today, its month, and the days the lookups were asked for. */
  days: unknown[];
}

const withJoinedThousands = (text: string) => text.replace(/(?<![\d.,])\d{1,3}(?: \d{3})+(?!\d)/g, (number) => number.replace(/ /g, ''));

/**
 * Lets the answer through one sentence at a time, without the sentences that have a
 * figure or a date the data does not. The user may act on these, so none is left to trust.
 */
export class CheckedText {
  private held = '';
  private hasShown = false;
  /** Sentences held back. */
  dropped = 0;

  constructor(private readonly facts: AnswerFacts) {}

  get isEmpty(): boolean {
    return !this.hasShown;
  }

  push(text: string): string {
    this.held += text;
    // A dot inside 1,250.50 has no space after it.
    const end = /^[\s\S]*(?:[.!?:](?=\s)|\n)/.exec(this.held)?.[0].length ?? 0;
    return this.release(end);
  }

  end(): string {
    return this.release(this.held.length);
  }

  private isSound(sentence: string): boolean {
    const { results, asked, days } = this.facts;
    const isQuestion = sentence.includes('?');
    const facts = isQuestion ? [...results, ...asked] : results;
    // `43 900` can be one number or two. Here it is enough that one of the readings is all true.
    const areFiguresSupplied = [sentence, withJoinedThousands(sentence)].some((text) => unsuppliedFigures(text, facts).length === 0);
    return areFiguresSupplied && unsuppliedDates(sentence, [...facts, ...days]).length === 0;
  }

  private release(end: number): string {
    const ready = this.held.slice(0, end);
    this.held = this.held.slice(end);
    const sentences = ready.match(/[\s\S]+?(?:[.!?:](?=\s)|\n|$)/g) ?? [];
    const sound = sentences.filter((sentence) => this.isSound(sentence));
    this.dropped += sentences.length - sound.length;
    const text = sound.join('');
    this.hasShown ||= text.trim() !== '';
    return text;
  }
}
