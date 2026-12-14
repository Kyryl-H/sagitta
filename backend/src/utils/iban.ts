// Ukrainian IBAN: "UA" + 27 digits. Spaces and dashes are allowed when typing, we remove them.
export function normalizeIban(input: string): string {
  return input.replace(/[\s-]+/g, '').toUpperCase();
}

// Standard IBAN check (ISO 13616): catches typos before we try to pay money there
export function isValidUaIban(iban: string): boolean {
  if (!/^UA\d{27}$/.test(iban)) return false;

  // Move country code + check digits to the end, letters -> numbers (A=10 ... Z=35)
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const digits = rearranged.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));

  // mod 97 in chunks, the number is too big for a regular JS number
  let remainder = 0;
  for (let i = 0; i < digits.length; i += 7) {
    remainder = Number(String(remainder) + digits.slice(i, i + 7)) % 97;
  }
  return remainder === 1;
}
