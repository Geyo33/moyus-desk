// Accented letters shown under text fields for language topics (many keyboards can't type them).
// No row for languages that don't use Latin accents (zh, ja, ko…).

export const ACCENTS: Record<string, string[]> = {
  es: ['á', 'é', 'í', 'ó', 'ú', 'ü', 'ñ', '¿', '¡'],
  fr: ['à', 'â', 'ç', 'é', 'è', 'ê', 'ë', 'î', 'ï', 'ô', 'ù', 'û', 'ü', 'œ'],
  de: ['ä', 'ö', 'ü', 'ß'],
  it: ['à', 'è', 'é', 'ì', 'ò', 'ù'],
  pt: ['á', 'à', 'â', 'ã', 'ç', 'é', 'ê', 'í', 'ó', 'ô', 'õ', 'ú'],
};

export function accentsFor(lang: string | null | undefined): string[] {
  return (lang && ACCENTS[lang.toLowerCase()]) || [];
}
