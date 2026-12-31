// Types mirror the records in backend/MatchHistory.Api/Lookup/LookupEndpoints.cs.

export interface PlayerRef {
  id: number
  gamerTag: string
  prefix: string | null
}

export interface PlayerSummary extends PlayerRef {
  setCount: number
}

/** When and where a set was played. */
export interface SetInfo {
  id: number
  completedAt: string | null
  tournament: string
  tournamentSlug: string
  event: string
  eventEntrants: number | null
  isOnline: boolean
  round: string | null
}

export interface HeadToHeadSet extends SetInfo {
  playerAScore: number | null
  playerBScore: number | null
  winnerId: number | null
}

export interface HeadToHead {
  playerA: PlayerRef
  playerB: PlayerRef
  totalSets: number
  playerAWins: number
  playerBWins: number
  dqsExcluded: number
  noWinnerExcluded: number
  lastMet: string | null
  sets: HeadToHeadSet[]
}

export interface PlayerSet extends SetInfo {
  opponent: { id: number | null; gamerTag: string; prefix: string | null } // no id: no start.gg account
  playerScore: number | null
  opponentScore: number | null
  won: boolean
}

export interface PlayerSets {
  player: PlayerRef
  totalSets: number
  wins: number
  losses: number
  dqsExcluded: number
  noWinnerExcluded: number
  sets: PlayerSet[]
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    // The API sends { error } for problems it knows about; the proxy sends no JSON if the API is down.
    const body = await response.json().catch(() => null)
    throw new Error(body?.error ?? `The API is not responding (HTTP ${response.status}).`)
  }
  return response.json()
}

export function searchPlayers(search: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ search, limit: '8' })
  return getJson<PlayerSummary[]>(`/api/players?${query}`, signal)
}

export function getPlayerSets(
  player: number,
  minEntrants: number, // 0 = all events
  signal?: AbortSignal,
) {
  return getJson<PlayerSets>(`/api/players/${player}/sets?minEntrants=${minEntrants}`, signal)
}

export function getHeadToHead(
  playerA: number,
  playerB: number,
  minEntrants: number, // 0 = all events
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({
    playerA: String(playerA),
    playerB: String(playerB),
    minEntrants: String(minEntrants),
  })
  return getJson<HeadToHead>(`/api/head-to-head?${query}`, signal)
}
