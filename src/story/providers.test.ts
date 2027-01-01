import { describe, expect, it } from "vitest";
import { mergeKeys, resolveProvider } from "./providers";

describe("narrator provider choice", () => {
  it("uses the stand-in when no key is configured", () => {
    expect(
      resolveProvider("auto", { openai: "", xai: "", anthropic: "", google: "" }),
    ).toBe("standin");
  });

  it("prefers a stored key over an empty environment key", () => {
    const keys = mergeKeys(
      { openai: "stored-openai", xai: "", anthropic: "", google: "" },
      { openai: "", xai: "env-xai", anthropic: "", google: "" },
    );
    expect(keys.openai).toBe("stored-openai");
    expect(keys.xai).toBe("env-xai");
    expect(resolveProvider("auto", keys)).toBe("openai");
    expect(resolveProvider("xai", keys)).toBe("xai");
  });
});
