export type Gust = { x: number; strength: number; born: number };
export type Point = { x: number; y: number };
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const flowerStops: Point[] = [{ x: .56, y: .48 }, { x: .83, y: .27 }, { x: .84, y: .66 }];
