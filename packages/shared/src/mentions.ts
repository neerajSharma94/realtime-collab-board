/**
 * Extract @handles from comment text. Handles are 2-32 chars of
 * [a-z0-9_.-], must not be preceded by a word character (so emails such as
 * `ava@example.com` are not mentions) and are de-duplicated, lowercase.
 */
export function parseMentions(text: string): string[] {
  const out = new Set<string>();
  const re = /(^|[^\w@])@([a-z0-9][a-z0-9_.-]{1,31})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.add(m[2]!.replace(/[.-]+$/, '').toLowerCase());
  }
  return [...out].filter((h) => h.length >= 2);
}

/** Derive a mention handle from a display name, e.g. "Ava Lindqvist" -> "ava". */
export function handleFromName(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/\s+/)[0]!
    .replace(/[^a-z0-9_.-]/g, '');
  return base.length >= 2 ? base.slice(0, 24) : `user${base}`;
}
