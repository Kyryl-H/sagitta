// SQL helpers without a database connection, so unit tests can import them

// % and _ are wildcards in ILIKE: a search for "100%" must match the text literally
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}
