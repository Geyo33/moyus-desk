import { describe, expect, test } from 'vitest';
import { SizeKeeper } from '../src/lib/companion/sizeKeeper';

function setup() {
  const calls: Array<{ w: number; h: number }> = [];
  const keeper = new SizeKeeper((w, h) => calls.push({ w, h }));
  return { keeper, calls };
}

describe('SizeKeeper', () => {
  test('applies a new wanted size', () => {
    const { keeper, calls } = setup();
    keeper.want(400, 232);
    expect(calls).toEqual([{ w: 400, h: 232 }]);
  });

  test('Windows resizing the window afterwards (scaling change) is undone', () => {
    const { keeper, calls } = setup();
    keeper.want(400, 232);
    keeper.resized(426, 247); // OS applies its own size after ours
    expect(calls.at(-1)).toEqual({ w: 400, h: 232 });
  });

  test('a resize to the wanted size does nothing more', () => {
    const { keeper, calls } = setup();
    keeper.want(400, 232);
    keeper.resized(400, 232);
    expect(calls).toHaveLength(1);
  });

  test('nothing is set before a size is wanted', () => {
    const { keeper, calls } = setup();
    keeper.resized(426, 247);
    expect(calls).toHaveLength(0);
  });

  test('wanting the same size again does not re-set it', () => {
    const { keeper, calls } = setup();
    keeper.want(400, 232);
    keeper.want(400, 232);
    expect(calls).toHaveLength(1);
  });
});
