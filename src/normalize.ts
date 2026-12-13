/**
 * 検索用の表記ゆれ吸収
 * ・全角／半角（英数字・記号・カタカナ）… NFKC で統一（半角カナ→全角カナ、全角英数→半角）
 * ・大文字／小文字 … 小文字に統一
 * ・ひらがな／カタカナ … カタカナに統一
 */
export function normalizeForSearch(s: string): string {
  const t = s.normalize('NFKC').toLowerCase();
  return t.replace(/[ぁ-ゖゝゞ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
}
