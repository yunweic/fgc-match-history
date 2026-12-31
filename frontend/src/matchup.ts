/** The two picked player ids. The page address keeps them as ?a=468616&b=2194385. */
export interface Matchup {
  a: number | null
  b: number | null
}

/** Reads the matchup from the address. Unless both ids are valid, nobody is picked. */
export function readMatchup(queryString: string): Matchup {
  const query = new URLSearchParams(queryString)
  const a = parseId(query.get('a'))
  const b = parseId(query.get('b'))
  return a && b ? { a, b } : { a: null, b: null }
}

function parseId(text: string | null): number | null {
  return text && /^\d{1,15}$/.test(text) ? Number(text) : null
}
