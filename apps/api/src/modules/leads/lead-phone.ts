/** Обычные формы сохраняют исходную запись, но считают лимит по цифрам. */
export function phoneKeyOf(value: string) {
  const digits = value.replace(/\D/g, '');
  if (value.trimStart().startsWith('+')) return digits;
  return digits.replace(/^8(?=\d{10}$)/, '7').replace(/^(?=9\d{9}$)/, '7');
}
