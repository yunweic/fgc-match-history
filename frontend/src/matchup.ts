/** Choices for the event size filter. 0 = all events. */
export const ENTRANT_CHOICES = [0, 16, 32, 64]

/** What the page is showing: nobody, one player, or two. Kept as ?a=468616&b=2194385&min=64. */
export interface Matchup {
  a: number | null
  b: number | null
  minEntrants: number
}

/** Reads the matchup from the address. An id that is missing or broken means nobody is picked. */
export function readMatchup(queryString: string): Matchup {
  const query = new URLSearchParams(queryString)
  // An unknown filter value means all events, which never hides anything.
  const min = Number(query.get('min'))
  return {
    a: parseId(query.get('a')),
    b: parseId(query.get('b')),
    minEntrants: ENTRANT_CHOICES.includes(min) ? min : 0,
  }
}

/** The opposite of readMatchup. Leaves out anything not chosen, so it can be empty. */
export function writeMatchup({ a, b, minEntrants }: Matchup): string {
  const query = new URLSearchParams()
  if (a !== null) query.set('a', String(a))
  if (b !== null) query.set('b', String(b))
  if (minEntrants > 0) query.set('min', String(minEntrants))
  return query.size > 0 ? `?${query}` : ''
}

function parseId(text: string | null): number | null {
  return text && /^\d{1,15}$/.test(text) ? Number(text) : null
}
