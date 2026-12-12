export function parseSerials(raw = "") {
  const values = raw.split(/[,\t\r\n]+/).map(value => value.trim()).filter(Boolean);
  const seen = new Set<string>();
  const duplicate = values.find(value => {
    const key = value.toLowerCase();
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
  return { values, duplicate };
}
