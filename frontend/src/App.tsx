import { useEffect, useState } from 'react'
import { getHeadToHead, type HeadToHead, type PlayerRef } from './api'
import HeadToHeadResult from './HeadToHeadResult'
import { ENTRANT_CHOICES, readMatchup, writeMatchup, type Matchup } from './matchup'
import PlayerSearch from './PlayerSearch'

/** What came back for one matchup and filter, so an old score is never shown for a new choice. */
interface Outcome {
  a: number
  b: number
  minEntrants: number
  result: HeadToHead | null
  error: string | null
}

export default function App() {
  const [matchup, setMatchup] = useState(() => readMatchup(window.location.search))
  // Names of players seen so far. The address only has ids.
  const [players, setPlayers] = useState<Record<number, PlayerRef>>({})
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const { a, b, minEntrants } = matchup

  // The browser's Back and Forward buttons change the address; follow along.
  useEffect(() => {
    const followAddress = () => setMatchup(readMatchup(window.location.search))
    window.addEventListener('popstate', followAddress)
    return () => window.removeEventListener('popstate', followAddress)
  }, [])

  // Load the head-to-head whenever both players are picked or the filter changes.
  useEffect(() => {
    if (a === null || b === null) return
    const controller = new AbortController()
    getHeadToHead(a, b, minEntrants, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setOutcome({ a, b, minEntrants, result, error: null })
        setPlayers((seen) => ({ ...seen, [a]: result.playerA, [b]: result.playerB }))
      })
      .catch((e: Error) => {
        if (controller.signal.aborted) return
        setOutcome({ a, b, minEntrants, result: null, error: e.message })
      })
    return () => controller.abort()
  }, [a, b, minEntrants])

  function pick(side: 'a' | 'b', player: PlayerRef) {
    setPlayers((seen) => ({ ...seen, [player.id]: player }))
    show({ ...matchup, [side]: player.id })
  }

  /** Switches to another matchup or filter, and records it in the address. */
  function show(next: Matchup) {
    setMatchup(next)
    const changed = next.a !== a || next.b !== b || next.minEntrants !== minEntrants
    if (changed && next.a !== null && next.b !== null) {
      window.history.pushState(null, '', writeMatchup(next))
    }
  }

  const bothPicked = a !== null && b !== null
  const current = 
    outcome?.a === a && outcome?.b === b && outcome?.minEntrants === minEntrants ? outcome : null

  return (
    <main>
      <h1>FGC Match History</h1>
      <p className="muted">The King of Fighters XV head-to-head records</p>
      <div className="matchup">
        <PlayerSearch
          label="Player 1"
          player={a === null ? null : (players[a] ?? null)}
          onPick={(player) => pick('a', player)}
        />
        <PlayerSearch
          label="Player 2"
          player={b === null ? null : (players[b] ?? null)}
          onPick={(player) => pick('b', player)}
        />
      </div>
      {bothPicked && (
        <label className="filter">
          Event size{' '}
          <select
            value={minEntrants}
            onChange={(event) => show({ ...matchup, minEntrants: Number(event.target.value) })}
          >
            {ENTRANT_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {choice === 0 ? 'All events' : `${choice}+ entrants`}
              </option>
            ))}
          </select>
        </label>
      )}
      {!bothPicked && <p>Pick two players to see their record.</p>}
      {bothPicked && !current && <p>Loading…</p>}
      {current?.error && <p role="alert">{current.error}</p>}
      {current?.result && (
        <HeadToHeadResult
          result={current.result}
          minEntrants={minEntrants}
          onShowAll={() => show({ ...matchup, minEntrants: 0 })}
        />
      )}
    </main>
  )
}
