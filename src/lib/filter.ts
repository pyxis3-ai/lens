export type Row = { namespace: string; name: string; labels?: Record<string, string> };

export const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const exactly = (name: string) => `^${literal(name)}$`;

function pattern(text: string) {
  try {
    return new RegExp(text, "i");
  } catch {
    return new RegExp(literal(text), "i");
  }
}

function labelTest(part: string) {
  const [, absent, key, op, value] = part.match(/^(!?)([^!=\s]+)\s*(!=|==?|)\s*(.*)$/) ?? [];
  if (!key) return () => false;
  return (labels: Record<string, string>) => (op ? (labels[key] === value) === (op !== "!=") : key in labels !== !!absent);
}

export function matcher(query: string): (row: Row) => boolean {
  const q = query.trim();
  if (!q) return () => true;
  if (q.startsWith("-l ")) {
    const tests = q
      .slice(3)
      .split(",")
      .map((part) => labelTest(part.trim()));
    return (row) => tests.every((test) => test(row.labels ?? {}));
  }
  if (q.startsWith("-f ")) {
    const wanted = [...q.slice(3).toLowerCase().replace(/\s/g, "")];
    return (row) => {
      const text = `${row.namespace}/${row.name}`.toLowerCase();
      let at = 0;
      return wanted.every((ch) => (at = text.indexOf(ch, at) + 1) > 0);
    };
  }
  const inverse = q.startsWith("!");
  const re = pattern(inverse ? q.slice(1).trim() : q);
  return (row) => (re.test(row.name) || re.test(row.namespace)) !== inverse;
}
