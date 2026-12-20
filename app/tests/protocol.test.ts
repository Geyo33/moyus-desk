import { describe, expect, test } from 'vitest';
import { acceptsData, type PanelData } from '../src/lib/panel/protocol';

const library: PanelData = { view: 'library', entries: [], draft: null };
const empty: PanelData = { view: 'empty', message: 'x' };
const exercise = { view: 'exercise', payload: {} } as PanelData;

describe('acceptsData', () => {
  test('a wardrobe panel takes wardrobe data only', () => {
    expect(acceptsData('wardrobe', { view: 'wardrobe', payload: {} } as PanelData)).toBe(true);
    expect(acceptsData('wardrobe', empty)).toBe(false);
    expect(acceptsData('wardrobe', library)).toBe(false);
  });
  test('a late library payload is ignored by an exercise panel', () => {
    expect(acceptsData('exercise', library)).toBe(false);
  });
  test('an exercise panel takes exercise and empty data', () => {
    expect(acceptsData('exercise', exercise)).toBe(true);
    expect(acceptsData('exercise', empty)).toBe(true);
  });
  test('a results panel takes results and empty data', () => {
    expect(acceptsData('results', { view: 'results', payload: {} } as PanelData)).toBe(true);
    expect(acceptsData('results', empty)).toBe(true);
    expect(acceptsData('results', library)).toBe(false);
  });
  test('a library panel takes only library data', () => {
    expect(acceptsData('library', library)).toBe(true);
    expect(acceptsData('library', exercise)).toBe(false);
  });
});
