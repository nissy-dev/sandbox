export const piiKinds = [
  "email",
  "phone",
  "postalCode",
  "myNumber",
  "creditCard",
  "corporateNumber",
  "driversLicense",
  "residenceCard",
  "passport",
  "birthDate",
  "ipv4",
] as const;

export type PiiKind = (typeof piiKinds)[number];
export type PiiProfile = "highConfidence" | "extended";

export const piiProfiles = {
  highConfidence: [
    "email",
    "phone",
    "postalCode",
    "myNumber",
    "creditCard",
    "corporateNumber",
  ],
  extended: piiKinds,
} as const satisfies Record<PiiProfile, readonly PiiKind[]>;

export interface PiiMatch {
  kind: PiiKind;
  value: string;
  start: number;
  end: number;
}

export interface MaskOptions {
  replacement?: string | ((match: PiiMatch) => string);
  kinds?: readonly PiiKind[];
  profile?: PiiProfile;
}

const DIGIT = "[0-9０-９]";
const HYPHENS = "[-－ー−‐‑]";
const NUMBER_SEPARATOR = "[ 　\\-－ー−‐‑]";
const CARD_FORMATS = [
  `${DIGIT}{4}(?:${NUMBER_SEPARATOR}?${DIGIT}{4}){2,3}`,
  `${DIGIT}{4}${NUMBER_SEPARATOR}${DIGIT}{6}${NUMBER_SEPARATOR}${DIGIT}{4,5}`,
  `${DIGIT}{12,19}`,
].join("|");
const patterns: ReadonlyArray<{
  kind: PiiKind;
  expression: RegExp;
  validate?: (value: string) => boolean;
}> = [
  {
    kind: "corporateNumber",
    expression: new RegExp(
      `(?<![0-9０-９])${DIGIT}{13}(?![0-9０-９])`,
      "gu",
    ),
    validate: hasValidCorporateNumberCheckDigit,
  },
  {
    kind: "creditCard",
    expression: new RegExp(
      `(?<![0-9０-９])(?:${CARD_FORMATS})(?![0-9０-９])`,
      "gu",
    ),
    validate: hasValidLuhn,
  },
  {
    kind: "myNumber",
    expression: new RegExp(
      `(?<![0-9０-９])${DIGIT}{4}(?:${HYPHENS}?${DIGIT}{4}){2}(?![0-9０-９])`,
      "gu",
    ),
    validate: hasValidMyNumberCheckDigit,
  },
  {
    kind: "driversLicense",
    expression: new RegExp(
      `(?<![0-9０-９])${DIGIT}{12}(?![0-9０-９])`,
      "gu",
    ),
  },
  {
    kind: "residenceCard",
    expression: /(?<![A-Z])(?:[A-Z]{2}\d{8}[A-Z]{2})(?![A-Z])/giu,
  },
  {
    kind: "passport",
    expression: /(?<![A-Z0-9])(?:[A-Z]{2}\d{7})(?![A-Z0-9])/giu,
  },
  {
    kind: "email",
    expression:
      /(?<![A-Za-z0-9.!#$%&'*+/=?^_`{|}~-])[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+(?![A-Z0-9-])/giu,
  },
  {
    kind: "phone",
    expression: new RegExp(
      `(?<![0-9０-９])(?:(?:\\+81|＋８１)${NUMBER_SEPARATOR}*${DIGIT}{1,4}${NUMBER_SEPARATOR}*${DIGIT}{1,4}${NUMBER_SEPARATOR}*${DIGIT}{4}|[(（]?[0０]${DIGIT}{1,4}[)）]?${NUMBER_SEPARATOR}*[(（]?${DIGIT}{1,4}[)）]?${NUMBER_SEPARATOR}*${DIGIT}{3,4})(?![0-9０-９])`,
      "gu",
    ),
    validate: isJapanesePhone,
  },
  {
    kind: "birthDate",
    expression: new RegExp(
      `(?<![0-9０-９])${DIGIT}{4}(?:${HYPHENS}|[/／]|年)${DIGIT}{1,2}(?:${HYPHENS}|[/／]|月)${DIGIT}{1,2}日?(?![0-9０-９])`,
      "gu",
    ),
    validate: isValidBirthDate,
  },
  {
    kind: "ipv4",
    expression:
      /(?<![0-9.])(?:\d{1,3}\.){3}\d{1,3}(?![0-9.])/g,
    validate: isValidIpv4,
  },
  {
    kind: "postalCode",
    expression: new RegExp(
      `(?<![0-9０-９])(?:(?:〒[ 　]?)?${DIGIT}{3}${HYPHENS}${DIGIT}{4}|〒[ 　]?${DIGIT}{7})(?![0-9０-９])`,
      "gu",
    ),
  },
];

export function detectPII(
  text: string,
  kinds: readonly PiiKind[] = piiKinds,
): PiiMatch[] {
  const enabledKinds = new Set(kinds);
  const matches: PiiMatch[] = [];

  for (const pattern of patterns) {
    if (!enabledKinds.has(pattern.kind)) {
      continue;
    }

    const { expression } = pattern;
    expression.lastIndex = 0;
    let rejectedEnd = 0;
    let match: RegExpExecArray | null;
    while ((match = expression.exec(text)) !== null) {
      const value = match[0];
      const start = match.index;
      const end = start + value.length;
      // A rejected candidate must not swallow a valid one that starts inside it,
      // but a mere fragment of the rejected candidate is not a match either.
      if (end <= rejectedEnd || (pattern.validate && !pattern.validate(value))) {
        rejectedEnd = Math.max(rejectedEnd, end);
        expression.lastIndex = start + 1;
        continue;
      }

      matches.push({ kind: pattern.kind, value, start, end });
    }
  }

  let end = 0;
  return matches
    .sort((a, b) => a.start - b.start || b.end - a.end)
    .filter((match) => {
      if (match.start < end) return false;
      end = match.end;
      return true;
    });
}

export function maskPII(text: string, options: MaskOptions = {}): string {
  const replacement = options.replacement ?? "[MASKED]";
  const kinds = options.kinds ?? piiProfiles[options.profile ?? "extended"];
  const matches = detectPII(text, kinds);
  if (matches.length === 0) {
    return text;
  }

  let masked = "";
  let cursor = 0;
  for (const match of matches) {
    masked += text.slice(cursor, match.start);
    masked += typeof replacement === "function" ? replacement(match) : replacement;
    cursor = match.end;
  }
  return masked + text.slice(cursor);
}

export function maskPIIObject<T extends object>(
  value: T,
  options: MaskOptions = {},
): T {
  return maskPIIValue(value, options, new WeakMap()) as T;
}

export function isJapanesePhone(value: string): boolean {
  const digits = toAsciiDigits(value).replace(/\D/g, "");
  if (value.startsWith("+81") || value.startsWith("＋８１")) {
    const domestic = `0${digits.slice(2)}`;
    return /^0\d{9,10}$/.test(domestic);
  }
  return /^0\d{9,10}$/.test(digits);
}

export function hasValidLuhn(value: string): boolean {
  const digits = toAsciiDigits(value).replace(/\D/g, "");
  if (!/^\d{12,19}$/.test(digits)) {
    return false;
  }

  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

export function hasValidMyNumberCheckDigit(value: string): boolean {
  const digits = toAsciiDigits(value).replace(/\D/g, "");
  if (!/^\d{12}$/.test(digits)) {
    return false;
  }

  const firstEleven = digits.slice(0, 11).split("").map(Number);
  let sum = 0;
  for (let index = 0; index < firstEleven.length; index += 1) {
    const positionFromRight = 11 - index;
    const multiplier = positionFromRight <= 6
      ? positionFromRight + 1
      : positionFromRight - 5;
    sum += firstEleven[index]! * multiplier;
  }

  const remainder = sum % 11;
  return Number(digits[11]) === (remainder <= 1 ? 0 : 11 - remainder);
}

export function hasValidCorporateNumberCheckDigit(value: string): boolean {
  const digits = toAsciiDigits(value).replace(/\D/g, "");
  if (!/^\d{13}$/.test(digits)) {
    return false;
  }

  const sum = digits
    .slice(1)
    .split("")
    .map(Number)
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 2 : 1), 0);
  return Number(digits[0]) === 9 - (sum % 9);
}

export function isValidBirthDate(value: string): boolean {
  const digits = toAsciiDigits(value).match(/\d+/g);
  if (!digits || digits.length !== 3) {
    return false;
  }

  const [yearText, monthText, dayText] = digits;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (year < 1900 || year > 2100) {
    return false;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function isValidIpv4(value: string): boolean {
  const parts = value.split(".");
  return parts.length === 4
    && parts.every((part) => /^(?:0|[1-9]\d{0,2})$/.test(part)
      && Number(part) <= 255);
}

function toAsciiDigits(value: string): string {
  return value.replace(/[０-９]/g, (digit) =>
    String.fromCharCode(digit.charCodeAt(0) - 0xfee0),
  );
}

function maskPIIValue(
  value: unknown,
  options: MaskOptions,
  seen: WeakMap<object, unknown>,
): unknown {
  if (typeof value === "string") {
    return maskPII(value, options);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }

  const previous = seen.get(value);
  if (previous) {
    return previous;
  }

  const prototype = Object.getPrototypeOf(value);
  // The second check accepts plain objects from other realms (iframes, vm contexts).
  if (
    !Array.isArray(value)
    && prototype !== null
    && Object.getPrototypeOf(prototype) !== null
  ) {
    return value;
  }

  const result: object = Array.isArray(value)
    ? new Array(value.length)
    : Object.create(prototype);
  seen.set(value, result);
  for (const key of Reflect.ownKeys(value)) {
    if (!Object.prototype.propertyIsEnumerable.call(value, key)) continue;
    Object.defineProperty(result, key, {
      value: maskPIIValue(Reflect.get(value, key), options, seen),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return result;
}
