/** The longest message, counted the way people count: one for each code point, not for each half of an emoji. */
export const CHAT_MAX = 120;
export const chatLength = (text: string) => [...text].length;

/** Characters that turn text around, or hide in it. The joiners stay, since emoji, Persian and Hindi are spelled with them. */
const TRICKS = /[\u00ad\u061c\u180e\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]|\p{Cs}/gu;
/** Every control character but the ones that are really spaces. */
const CONTROLS = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f]/g;
const SEEN = /[^\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/u;

/** One tidy line of plain text, or nothing if there is nothing to see. It is never shortened here: too long is for the caller to judge. */
export function cleanChat(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.replace(TRICKS, "").replace(CONTROLS, "").replace(/\s+/g, " ").trim().normalize("NFC");
  return SEEN.test(text) ? text : "";
}
