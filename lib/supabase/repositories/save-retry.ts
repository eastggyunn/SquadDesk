// 응답을 놓친 요청이 이미 반영됐는지 확인한다. 다른 변경은 덮어쓰지 않는다.
export function matchesSavedFields(row: object | null, fields: Record<string, unknown>) {
  if (!row) return false;
  return Object.entries(fields).every(([key, value]) => {
    const saved = (row as Record<string, unknown>)[key];
    if (key === "qa_checks" && Array.isArray(value)) {
      return Array.isArray(saved) && saved.length === value.length &&
        value.every((item, index) => item.label === saved[index]?.label && item.done === saved[index]?.done);
    }
    return Object.hasOwn(row, key) && saved === value;
  });
}
