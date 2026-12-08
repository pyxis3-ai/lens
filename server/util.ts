export const bump = (map: Record<string, number>, key: string) => (map[key] = (map[key] || 0) + 1);
export const topN = (map: Record<string, number>, n: number): [string, number][] =>
  Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
