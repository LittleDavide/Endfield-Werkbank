import { expect, it } from 'vitest';
import { crossedPanThreshold } from './canvasControls';

it.each([
  { x: 0, y: 0, pans: false },
  { x: 3, y: 2, pans: false },
  { x: 4, y: 0, pans: true },
  { x: 0, y: -4, pans: true },
  { x: -3, y: 3, pans: true },
])('classifies a pointer displacement of ($x, $y)', ({ x, y, pans }) => {
  const start = { x: 12, y: 30 };
  expect(crossedPanThreshold(start, { x: start.x + x, y: start.y + y })).toBe(
    pans,
  );
});
