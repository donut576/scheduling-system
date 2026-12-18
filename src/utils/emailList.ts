/** 通知信箱最多幾個 */
export const MAX_NOTIFY_EMAILS = 50;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ParsedEmailList {
  /** 有效且不重複的信箱（轉小寫） */
  valid: string[];
  /** 格式不正確的項目（第幾筆從 1 開始，原文） */
  invalid: { index: number; text: string }[];
  /** 重複被略過的個數（不分大小寫） */
  duplicates: number;
}

/** 把整段文字（Excel 整欄貼上的換行，或逗號、分號、空白分隔）拆成信箱清單 */
export function splitEmails(text: string | undefined): string[] {
  return (text ?? '')
    .split(/[\s,;，；、]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** 整理信箱清單：分出有效、格式錯誤與重複 */
export function parseEmailList(text: string | undefined): ParsedEmailList {
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: { index: number; text: string }[] = [];
  let duplicates = 0;
  splitEmails(text).forEach((item, i) => {
    if (item.length > 100 || !EMAIL_RE.test(item)) {
      invalid.push({ index: i + 1, text: item });
      return;
    }
    const key = item.toLowerCase();
    if (seen.has(key)) {
      duplicates += 1;
      return;
    }
    seen.add(key);
    valid.push(key);
  });
  return { valid, invalid, duplicates };
}

/** 移除第 index 筆（從 1 開始），回傳重新用換行串起來的文字 */
export function removeEmailAt(text: string | undefined, index: number): string {
  const items = splitEmails(text);
  items.splice(index - 1, 1);
  return items.join('\n');
}
