import { describe, expect, it } from "vitest";
import { chatLength, cleanChat } from "./index.ts";

describe("chat text", () => {
  it("trims, and folds every kind of space and line break into one", () => {
    expect(cleanChat("  hello \t\r\n  there\u00a0\u3000friend\u2028! ")).toBe("hello there friend !");
  });

  it("drops control characters and anything that turns text around", () => {
    expect(cleanChat("a\u0000b\u0007c\u001bd\u007fe\u0085f")).toBe("abcdef");
    expect(cleanChat("\u202egnp.exe\u202c \u2066x\u2069 \u200fy\u200e \u061cz\ufeff")).toBe("gnp.exe x y z");
    expect(cleanChat("half \ud83d an emoji")).toBe("half an emoji");
  });

  it("leaves every script and emoji whole", () => {
    for (const text of ["Đi dạo với mình nhé", "散歩しよう", "می‌خواهم", "क्‍ष नमस्ते", "مرحبا", "👩‍👩‍👧‍👦 🏴󠁧󠁢󠁳󠁣󠁴󠁿 ❤️ 👋🏽", "<b>hi</b> & \"bye\""]) expect(cleanChat(text)).toBe(text.normalize("NFC"));
  });

  it("gives nothing for what nobody could see, or what is not text", () => {
    for (const v of ["", "   ", "\u200b\u200d\u200c", "\u3164", "\u0000\u202e", null, undefined, 7, {}, ["hi"]]) expect(cleanChat(v)).toBe("");
  });

  it("changes nothing the second time, so the room agrees with the sender", () => {
    for (const text of [" a \u202e b ", "e\u0301  \u00a0x", "\u200e \u200e a"]) expect(cleanChat(cleanChat(text))).toBe(cleanChat(text));
  });

  it("counts an emoji once, and an accent typed on its own with its letter", () => {
    expect(chatLength("👋👋")).toBe(2);
    expect(chatLength(cleanChat("e\u0302\u0301"))).toBe(1);
  });
});
