import { describe, expect, it } from "vitest";

import {
  detectPII,
  hasValidCorporateNumberCheckDigit,
  hasValidLuhn,
  hasValidMyNumberCheckDigit,
  maskPII,
  maskPIIObject,
  piiProfiles,
} from "../src/index";

describe("maskPII", () => {
  it("masks supported Japanese PII", () => {
    const source =
      "連絡先: test@example.com / 03-1234-5678 / 100-0001 / 1234-5678-9018";

    expect(maskPII(source)).toBe(
      "連絡先: [MASKED] / [MASKED] / [MASKED] / [MASKED]",
    );
  });

  it("supports a replacement callback and kind filtering", () => {
    const source = "mail: user@example.jp, tel: 090-1234-5678";

    expect(
      maskPII(source, {
        kinds: ["email"],
        replacement: (match) => `<${match.kind}>`,
      }),
    ).toBe("mail: <email>, tel: 090-1234-5678");
  });

  it("handles full-width digits", () => {
    expect(maskPII("電話：０９０－１２３４－５６７８")).toBe("電話：[MASKED]");
  });

  it("does not mask unvalidated numeric strings", () => {
    expect(maskPII("番号 1234-5678-9012")).toBe("番号 1234-5678-9012");
    expect(maskPII("カード 1234-5678-9012-3456")).toBe(
      "カード 1234-5678-9012-3456",
    );
  });

  it("masks identifiers in the extended profile", () => {
    const source =
      "法人 7000012050002 / 免許 123456789012 / 在留 AB12345678CD / 旅券 AB1234567 / 生年 1990-01-02 / IP 192.168.1.10";

    expect(maskPII(source)).toBe(
      "法人 [MASKED] / 免許 [MASKED] / 在留 [MASKED] / 旅券 [MASKED] / 生年 [MASKED] / IP [MASKED]",
    );
  });

  it("supports confidence profiles", () => {
    const source = "mail: user@example.jp / date: 1990-01-02";

    expect(maskPII(source, { profile: "highConfidence" })).toBe(
      "mail: [MASKED] / date: 1990-01-02",
    );
    expect(piiProfiles.extended).toContain("birthDate");
  });

  it("masks valid 15-digit cards, including their 4-6-5 display format", () => {
    expect(maskPII("378282246310005 / 3782 822463 10005", { kinds: ["creditCard"] }))
      .toBe("[MASKED] / [MASKED]");
  });

  it("masks full-width leap dates without masking invalid calendar dates", () => {
    expect(maskPII("２０００年０２月２９日 / １９００年０２月２９日", { kinds: ["birthDate"] }))
      .toBe("[MASKED] / １９００年０２月２９日");
  });

  it("masks nested object values without mutating the source", () => {
    const source = {
      email: "user@example.jp",
      nested: {
        phones: ["03-1234-5678", null],
      },
      count: 1,
    };

    const masked = maskPIIObject(source);

    expect(masked).toEqual({
      email: "[MASKED]",
      nested: {
        phones: ["[MASKED]", null],
      },
      count: 1,
    });
    expect(source.email).toBe("user@example.jp");
    expect(masked).not.toBe(source);
    expect(masked.nested).not.toBe(source.nested);
  });

  it("preserves circular object references", () => {
    const source: { email: string; self?: unknown } = {
      email: "user@example.jp",
    };
    source.self = source;

    const masked = maskPIIObject(source);

    expect(masked.email).toBe("[MASKED]");
    expect(masked.self).toBe(masked);
  });

  it("masks dictionary values while retaining null prototypes, keys and array holes", () => {
    const key = Symbol("contact");
    const entry = { ["__proto__"]: "test@example.jp", [key]: "u@example.jp" };
    const records = Object.assign(Object.create(null), { entries: [, entry] });
    const masked = maskPIIObject(records);
    expect(masked).not.toBe(records);
    expect(Object.getPrototypeOf(masked)).toBeNull();
    expect(0 in masked.entries).toBe(false);
    expect(masked.entries[1]).toEqual({ ["__proto__"]: "[MASKED]", [key]: "[MASKED]" });
  });

  it("masks plain objects whose Object.prototype belongs to another realm", () => {
    // Stand-in for an iframe/vm object: its prototype is a root object other than ours.
    const foreignObjectPrototype = Object.create(null) as object;
    const foreign = Object.assign(Object.create(foreignObjectPrototype), {
      email: "user@example.jp",
    }) as { email: string };

    expect(maskPIIObject(foreign).email).toBe("[MASKED]");
  });
});

describe("detectPII", () => {
  it("finds a phone number that follows a rejected candidate", () => {
    expect(maskPII("1990-01-02 03-1234-5678", { kinds: ["phone"] })).toBe(
      "1990-01-02 [MASKED]",
    );
  });

  it("detects toll-free and parenthesized phone formats", () => {
    expect(maskPII("0120-123-456 / 03(1234)5678 / （０３）１２３４－５６７８", { kinds: ["phone"] }))
      .toBe("[MASKED] / [MASKED] / [MASKED]");
  });

  it("detects full-width slash dates and 4-6-4 card grouping", () => {
    expect(maskPII("１９９０／０１／０２", { kinds: ["birthDate"] })).toBe("[MASKED]");
    expect(maskPII("3622 720627 1667", { kinds: ["creditCard"] })).toBe("[MASKED]");
  });

  it("does not discard a postal code because a rejected phone candidate overlaps it", () => {
    expect(maskPII("a@example.012 123-4567")).toBe("[MASKED] [MASKED]");
  });
  it("returns stable offsets for consumers that need audit data", () => {
    expect(detectPII("A 03-1234-5678 Z")).toEqual([
      {
        kind: "phone",
        value: "03-1234-5678",
        start: 2,
        end: 14,
      },
    ]);
  });
});

describe("validators", () => {
  it("validates card numbers with Luhn", () => {
    expect(hasValidLuhn("4242 4242 4242 4242")).toBe(true);
    expect(hasValidLuhn("4242 4242 4242 4241")).toBe(false);
  });

  it("validates the My Number check digit", () => {
    expect(hasValidMyNumberCheckDigit("1234-5678-9018")).toBe(true);
    expect(hasValidMyNumberCheckDigit("1234-5678-9012")).toBe(false);
  });

  it("validates corporate number check digits", () => {
    expect(hasValidCorporateNumberCheckDigit("7000012050002")).toBe(true);
    expect(hasValidCorporateNumberCheckDigit("7000012020001")).toBe(false);
  });
});
