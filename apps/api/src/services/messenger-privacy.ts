const patterns = [
  /\\+?\\d[\\d\\s().-]{8,}\\d/,
  /\\b\\d{2}\\s?\\d{2}\\s?\\d{6}\\b/,
  /\\b\\d{2}:\\d{2}:\\d{1,}:\\d{1,}\\b/,
  /\\b[А-ЯЁ][а-яё-]{2,}\\s+[А-ЯЁ][а-яё-]{2,}\\s+[А-ЯЁ][а-яё-]{2,}\\b/,
  /(?:долг|задолженн|начислен)[^\\n]{0,60}\\d[\\d\\s.,]*\\s?(?:₽|руб)/i,
];
export function containsSensitiveMessengerData(value: string): boolean {
  return patterns.some(pattern => pattern.test(value));
}
/** Never forward potentially identifying or debt-specific content to a messenger. */
export function safeMessengerNotice(value: string): string | null {
  if (containsSensitiveMessengerData(value)) return null;
  return value.replace(/[\\r\\n\\t]+/g, ' ').slice(0, 1500);
}
