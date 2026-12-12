import { describe, expect, it } from "vitest";
import {
  formatShortKeyTag,
  normalizeKeyTagClient,
} from "../src/lib/trustedKeys";

describe("trustedKeys helpers", () => {
  const sampleKey = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijk012345";

  it("normalizes noauth:pq1 tags, legacy tags, URLs, and raw 43-char keys", () => {
    expect(normalizeKeyTagClient(sampleKey)).toBe(sampleKey);
    expect(normalizeKeyTagClient(`noauth:pq1:${sampleKey}`)).toBe(sampleKey);
    expect(normalizeKeyTagClient(`noauth:${sampleKey}`)).toBe(sampleKey);
    expect(
      normalizeKeyTagClient(`https://noauth.uriv.me/pq1/${sampleKey}`),
    ).toBe(sampleKey);
    expect(normalizeKeyTagClient("not-a-valid-key")).toBeNull();
    expect(normalizeKeyTagClient("")).toBeNull();
  });

  it("formats a compact readable key preview", () => {
    expect(formatShortKeyTag(sampleKey)).toBe("noauth:pq1:ABCDEFGH…2345");
  });
});
