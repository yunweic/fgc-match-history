import type { PlayerRef, PlayerSet, PlayerSets } from './api'
import type { Filters } from './matchup'
import { EventCells, FilterNote, NotCounted, SetCount } from './SetDetails'

interface Props {
  result: PlayerSets
  side: 'a' | 'b' // which box the player is in, for their colour
  filters: Filters // the filters the result was loaded with
  onShowAll: () => void
  onPickOpponent: (opponent: PlayerRef) => void
}

/** One player's record against everyone, and their recent sets. */
export default function PlayerResult({ result, side, filters, onShowAll, onPickOpponent }: Props) {
  const { player, sets, totalSets } = result
  const filterNote = <FilterNote filters={filters} onShowAll={onShowAll} />
  const notCounted = <NotCounted dqs={result.dqsExcluded} noWinner={result.noWinnerExcluded} />

  if (totalSets === 0) {
    return (
      <section className="result">
        <h2>No sets found for {player.gamerTag}</h2>
        {filterNote}
        {notCounted}
      </section>
    )
  }

  return (
    <section className="result">
      <div className="player-score">
        <h2 className={`player-${side}`}>{player.gamerTag}</h2>
        <p>
          <strong>{result.wins.toLocaleString('en')}</strong> won,{' '}
          <strong>{result.losses.toLocaleString('en')}</strong> lost
        </p>
      </div>
      {filterNote}

      <table>
        <caption>
          <SetCount shown={sets.length} total={totalSets} />. Pick an opponent to see the
          head-to-head.
        </caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Tournament</th>
            <th scope="col">Round</th>
            <th scope="col">Opponent</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {sets.map((set) => (
            <tr key={set.id}>
              <EventCells set={set} />
              <td className="opponent">
                <Opponent opponent={set.opponent} onPick={onPickOpponent} />
              </td>
              <td className={set.won ? 'outcome' : 'outcome lost'}>
                {set.won ? 'Won' : 'Lost'}
                <Score set={set} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {notCounted}
    </section>
  )
}

function Opponent({
  opponent: { id, gamerTag, prefix },
  onPick,
}: {
  opponent: PlayerSet['opponent']
  onPick: (opponent: PlayerRef) => void
}) {
  // Without a start.gg account there is no head-to-head to open.
  if (id === null) return <>{gamerTag}</>
  return (
    <button type="button" onClick={() => onPick({ id, gamerTag, prefix })}>
      {gamerTag}
    </button>
  )
}

/** This player's score comes first; some sets have no score. */
function Score({ set }: { set: PlayerSet }) {
  if (set.playerScore === null || set.opponentScore === null) return null
  return (
    <>
      {' '}
      <span className="set-score">
        {set.playerScore} – {set.opponentScore}
      </span>
    </>
  )
}
