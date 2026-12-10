/**
 * The initials shown for a user (data-model.md "Derived values: Initials"): the first letter of the
 * first and last words of the display name, in upper case. One word gives one letter, and a name
 * without letters gives `?`.
 */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((word) => firstLetter(word))
    .filter((letter): letter is string => letter !== undefined);
  if (words.length === 0) return "?";
  const first = words[0]!;
  const last = words.length > 1 ? words[words.length - 1]! : "";
  return (first + last).toLocaleUpperCase();
}

function firstLetter(word: string): string | undefined {
  return [...word].find((char) => /\p{L}/u.test(char));
}
