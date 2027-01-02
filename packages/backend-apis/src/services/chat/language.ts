export type Language = 'en' | 'es';

const SPANISH = new Set(
  'cual cuales cuando cuanta cuantas cuanto cuantos como de debo del donde el en es este esta gaste gastado gasto hice hoy ayer la las llevo los mes mi mis mas pasado por puedo que recibi tengo ultima ultimas ultimo ultimos un una y'.split(' '),
);
const ENGLISH = new Set(
  'a and any at did do from have how i in is last latest many month much my of on owe per spend spent the this to today was were what when where which why with yesterday'.split(' '),
);

/** The language of a message, or the one of the user's profile when the message does not show it. */
export function languageOf(message: string, profile: Language): Language {
  if (/[¿¡ñ]/i.test(message)) return 'es';
  const words = message.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[a-z]+/g) ?? [];
  const count = (known: Set<string>) => words.filter((word) => known.has(word)).length;
  const [spanish, english] = [count(SPANISH), count(ENGLISH)];
  if (spanish === english) return profile;
  return spanish > english ? 'es' : 'en';
}
