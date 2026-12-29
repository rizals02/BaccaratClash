import { BOT_NAMES } from './bots.js';

const plain = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** A name people may use, or null. Names must not pass for a bot, a wallet address or nobody at all. */
export function cleanName(input) {
  if (typeof input !== 'string') return null;
  const name = input.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.-]{1,15}$/u.test(name) || /\p{Default_Ignorable_Code_Point}/u.test(name)) return null;
  // Thai, Hindi and others write vowels and tones as marks on a letter. At most two, so that nobody
  // piles them over other people's text, and not on Latin letters, where an extra dot could copy a name.
  if (/(?:[^\p{L}\p{M}]|[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}])\p{M}|\p{M}{3}|\p{Me}/u.test(name)) return null;
  if (name.includes('..') || name.toLowerCase().split(/[ _.-]+/).includes('bot') || BOT_NAMES.some((b) => plain(b) === plain(name))) return null;
  // Letters from another alphabet that look the same, such as a Cyrillic "o" in a Latin name.
  if (/\p{Script=Latin}/u.test(name) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(name)) return null;
  return name;
}
export const NAME_RULE = 'Use 2 to 16 letters, numbers or spaces. Names that look like a bot or a wallet aren’t allowed.';
