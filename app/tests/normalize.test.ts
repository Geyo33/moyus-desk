import { describe, expect, test } from 'vitest';
import { normalizeText } from '../src/lib/topics/normalize';

describe('normalizeText', () => {
  test('trims, collapses spaces, drops final punctuation, lowercases', () => {
    expect(normalizeText('  Hola   mundo. ')).toBe('hola mundo');
  });
  test('drops repeated final punctuation', () => {
    expect(normalizeText('¿Qué?!')).toBe('¿qué');
  });
  test('treats curly and straight apostrophes alike', () => {
    expect(normalizeText('l’ami')).toBe("l'ami");
  });
  test('drops full-width final punctuation', () => {
    expect(normalizeText('你好。')).toBe('你好');
  });
  test('strips accents only when accents is false', () => {
    expect(normalizeText('Été', { accents: false })).toBe('ete');
    expect(normalizeText('Été')).toBe('été');
  });
  test('keeps case when caseSensitive', () => {
    expect(normalizeText('Paris', { caseSensitive: true })).toBe('Paris');
  });
});
