import { describe, expect, it } from "vitest";
import { getAuthEntryIntent, getVerifyTab } from "../src/lib/intent";

describe("entry intent routing", () => {
  it("sends app-initiated /auth visits straight to the prove flow", () => {
    expect(getAuthEntryIntent("app=Crush&challenge=abc")).toBe("prove");
    expect(getAuthEntryIntent("challenge=abc")).toBe("prove");
    expect(getAuthEntryIntent("mode=popup")).toBe("prove");
    expect(getAuthEntryIntent("redirect=https://example.com/cb")).toBe("prove");
  });

  it("asks bare /auth visits what they want to do first", () => {
    expect(getAuthEntryIntent("")).toBe("choose");
    expect(getAuthEntryIntent("ref=homepage")).toBe("choose");
  });

  it("maps /verify intent params to the matching tab", () => {
    expect(getVerifyTab("intent=send-proof")).toBe("prove");
    expect(getVerifyTab("intent=prove")).toBe("prove");
    expect(getVerifyTab("intent=check-someone")).toBe("verify");
    expect(getVerifyTab("intent=verify")).toBe("verify");
    expect(getVerifyTab("")).toBe("verify");
    expect(getVerifyTab("platform=twitter&handle=urivalev")).toBe("verify");
  });
});
