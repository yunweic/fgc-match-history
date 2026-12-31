/** Choices for the event size filter. 0 = all events. */
export const ENTRANT_CHOICES = [0, 16, 32, 64, 128]

/** What the page is showing. The address keeps it as ?a=468616&b=2194385&min=64. */
export interface Matchup {
  a: number | null
  b: number | null
  minEntrants: number
}

/** Reads the matchup from the address. Unless both ids are valid, nobody is picked. */
export function readMatchup(queryString: string): Matchup {
  const query = new URLSearchParams(queryString)
  const a = parseId(query.get('a'))
  const b = parseId(query.get('b'))
  if (!a || !b) return { a: null, b: null, minEntrants: 0 }

  // An unknown filter value means all events, which never hides anything.
  const min = Number(query.get('min'))
  return { a, b, minEntrants: ENTRANT_CHOICES.includes(min) ? min : 0 }
}

/** The opposite of readMatchup. All events is the default, so it is left out. */
export function writeMatchup({ a, b, minEntrants }: Matchup): string {
  return `?a=${a}&b=${b}${minEntrants > 0 ? `&min=${minEntrants}` : ''}`
}

function parseId(text: string | null): number | null {
  return text && /^\d{1,15}$/.test(text) ? Number(text) : null
}
