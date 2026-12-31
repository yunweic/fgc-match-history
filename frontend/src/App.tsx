import { useEffect, useState } from 'react'
import { getHeadToHead, type HeadToHead, type PlayerRef } from './api'
import { readMatchup } from './matchup'
import PlayerSearch from './PlayerSearch'

/** What came back for one matchup, so an old score is never shown for newly picked players. */
interface Outcome {
  a: number
  b: number
  result: HeadToHead | null
  error: string | null
}

export default function App() {
  const [matchup, setMatchup] = useState(() => readMatchup(window.location.search))
  // Names of players seen so far. The address only has ids.
  const [players, setPlayers] = useState<Record<number, PlayerRef>>({})
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const { a, b } = matchup

  // The browser's Back and Forward buttons change the address; follow along.
  useEffect(() => {
    const followAddress = () => setMatchup(readMatchup(window.location.search))
    window.addEventListener('popstate', followAddress)
    return () => window.removeEventListener('popstate', followAddress)
  }, [])

  // Load the head-to-head whenever both players are picked.
  useEffect(() => {
    if (a === null || b === null) return
    const controller = new AbortController()
    getHeadToHead(a, b, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setOutcome({ a, b, result, error: null })
        setPlayers((seen) => ({ ...seen, [a]: result.playerA, [b]: result.playerB }))
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setOutcome({ a, b, result: null, error: e.message })
      })
    return () => controller.abort()
  }, [a, b])

  function pick(side: 'a' | 'b', player: PlayerRef) {
    const next = { ...matchup, [side]: player.id }
    setPlayers((seen) => ({ ...seen, [player.id]: player }))
    setMatchup(next)
    const changed = next.a !== a || next.b !== b
    if (changed && next.a !== null && next.b !== null) {
      window.history.pushState(null, '', `?a=${next.a}&b=${next.b}`)
    }
  }

  const bothPicked = a !== null && b !== null
  const current = outcome?.a === a && outcome?.b === b ? outcome : null

  return (
    <main>
      <h1>FGC Match History</h1>
      <p>The King of Fighters XV head-to-head records</p>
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
      {!bothPicked && <p>Pick two players to see their record.</p>}
      {bothPicked && !current && <p>Loading…</p>}
      {current?.error && <p role="alert">{current.error}</p>}
      {current?.result && (
        <p className="score">
          {current.result.playerA.gamerTag} {current.result.playerAWins} –{' '}
          {current.result.playerBWins} {current.result.playerB.gamerTag}
        </p>
      )}
    </main>
  )
}
