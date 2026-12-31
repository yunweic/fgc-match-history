import { useEffect, useState, type ReactNode } from 'react'
import { getHeadToHead, getPlayerSets, type HeadToHead, type PlayerRef, type PlayerSets } from './api'
import HeadToHeadResult from './HeadToHeadResult'
import { ENTRANT_CHOICES, readMatchup, writeMatchup, type Matchup, type Venue } from './matchup'
import PlayerResult from './PlayerResult'
import PlayerSearch from './PlayerSearch'

/** What came back for one address, so an old result is never shown for a new choice. */
interface Outcome {
  address: string
  headToHead?: HeadToHead // two players picked
  playerSets?: PlayerSets // one player picked
  error?: string
}

export default function App() {
  const [matchup, setMatchup] = useState(() => readMatchup(window.location.search))
  // Names of players seen so far. The address only has ids.
  const [players, setPlayers] = useState<Record<number, PlayerRef>>({})
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const { a, b, minEntrants, venue } = matchup
  const address = writeMatchup(matchup)

  // The browser's Back and Forward buttons change the address; follow along.
  useEffect(() => {
    const followAddress = () => setMatchup(readMatchup(window.location.search))
    window.addEventListener('popstate', followAddress)
    return () => window.removeEventListener('popstate', followAddress)
  }, [])

  // Load the head-to-head for two players, or the match history for one.
  useEffect(() => {
    const onlyPlayer = a ?? b
    if (onlyPlayer === null) return
    const controller = new AbortController()
    const filters = { minEntrants, venue }

    async function load(player: number) {
      try {
        if (a !== null && b !== null) {
          const headToHead = await getHeadToHead(a, b, filters, controller.signal)
          finish({ address, headToHead }, [headToHead.playerA, headToHead.playerB])
        } else {
          const playerSets = await getPlayerSets(player, filters, controller.signal)
          finish({ address, playerSets }, [playerSets.player])
        }
      } catch (e) {
        finish({ address, error: (e as Error).message }, [])
      }
    }

    function finish(next: Outcome, seenNow: PlayerRef[]) {
      if (controller.signal.aborted) return
      setOutcome(next)
      setPlayers((seen) => ({ ...seen, ...Object.fromEntries(seenNow.map((p) => [p.id, p])) }))
    }

    void load(onlyPlayer)
    return () => controller.abort()
  }, [a, b, minEntrants, venue, address])

  function pick(side: 'a' | 'b', player: PlayerRef) {
    setPlayers((seen) => ({ ...seen, [player.id]: player }))
    show({ ...matchup, [side]: player.id })
  }

  function clear(side: 'a' | 'b') {
    show({ ...matchup, [side]: null })
  }

  /** Switches to other players or another filter, and records it in the address. */
  function show(next: Matchup) {
    setMatchup(next)
    const nextAddress = writeMatchup(next)
    if (nextAddress !== address) {
      window.history.pushState(null, '', window.location.pathname + nextAddress)
    }
  }

  const somebodyPicked = a !== null || b !== null
  const current = outcome?.address === address ? outcome : null
  const showAll = () => show({ ...matchup, minEntrants: 0, venue: 'all' })

  let content: ReactNode
  if (!somebodyPicked) {
    content = <p>Pick a player to see their match history. Add a second to see their head-to-head.</p>
  } else if (!current) {
    content = <p>Loading…</p>
  } else if (current.error) {
    content = <p role="alert">{current.error}</p>
  } else if (current.headToHead) {
    content = (
      <HeadToHeadResult result={current.headToHead} filters={matchup} onShowAll={showAll} />
    )
  } else if (current.playerSets) {
    content = (
      <PlayerResult
        result={current.playerSets}
        side={a !== null ? 'a' : 'b'}
        filters={matchup}
        onShowAll={showAll}
        onPickOpponent={(opponent) => {
          pick(a !== null ? 'b' : 'a', opponent)
          window.scrollTo(0, 0)
        }}
      />
    )
  }

  return (
    <main>
      <h1>FGC Match History</h1>
      <p className="muted">The King of Fighters XV head-to-head records</p>
      <div className="matchup">
        <PlayerSearch
          label="Player 1"
          player={a === null ? null : (players[a] ?? null)}
          onPick={(player) => pick('a', player)}
          onClear={() => clear('a')}
        />
        <PlayerSearch
          label="Player 2 (optional)"
          player={b === null ? null : (players[b] ?? null)}
          onPick={(player) => pick('b', player)}
          onClear={() => clear('b')}
        />
      </div>
      {somebodyPicked && (
        <div className="filters">
          <label>
            Event size{' '}
            <select
              value={minEntrants}
              onChange={(event) => show({ ...matchup, minEntrants: Number(event.target.value) })}
            >
              {ENTRANT_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {choice === 0 ? 'Any size' : `${choice}+ entrants`}
                </option>
              ))}
            </select>
          </label>
          <label>
            Online or offline{' '}
            <select
              value={venue}
              onChange={(event) => show({ ...matchup, venue: event.target.value as Venue })}
            >
              <option value="all">Both</option>
              <option value="online">Online only</option>
              <option value="offline">Offline only</option>
            </select>
          </label>
        </div>
      )}
      {content}
    </main>
  )
}
