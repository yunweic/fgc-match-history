import type { ReactNode } from 'react'
import type { HeadToHead, HeadToHeadSet, PlayerRef } from './api'
import { DateText, EventCells, FilterNote, NotCounted, SetCount } from './SetDetails'

interface Props {
  result: HeadToHead
  minEntrants: number // the filter the result was loaded with; 0 = all events
  onShowAll: () => void
}

/** The full record between two players: big score, when they last met, and the sets. */
export default function HeadToHeadResult({ result, minEntrants, onShowAll }: Props) {
  const { playerA, playerB, sets, totalSets } = result
  const filterNote = <FilterNote minEntrants={minEntrants} onShowAll={onShowAll} />
  const notCounted = <NotCounted dqs={result.dqsExcluded} noWinner={result.noWinnerExcluded} />

  if (totalSets === 0) {
    return (
      <section className="result">
        <h2>
          No sets found between {playerA.gamerTag} and {playerB.gamerTag}
        </h2>
        {filterNote}
        {minEntrants === 0 && (
          <p>They may still have met at an event that is not on start.gg or not loaded here.</p>
        )}
        {notCounted}
      </section>
    )
  }

  return (
    <section className="result">
      <h2 className="score">
        <span>{playerA.gamerTag}</span>{' '}
        <span className="numbers">
          <span className="player-a">{result.playerAWins}</span> –{' '}
          <span className="player-b">{result.playerBWins}</span>
        </span>{' '}
        <span>{playerB.gamerTag}</span>
      </h2>
      {result.lastMet && (
        <p className="last-met">
          {minEntrants > 0 ? 'Last met at an event this size: ' : 'Last met '}
          <DateText iso={result.lastMet} />
        </p>
      )}
      {filterNote}

      <table>
        <caption>
          <SetCount shown={sets.length} total={totalSets} />
        </caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Tournament</th>
            <th scope="col">Round</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {sets.map((set) => (
            <tr key={set.id}>
              <EventCells set={set} />
              <td>{describeWinner(set, playerA, playerB)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {notCounted}
    </section>
  )
}

/** e.g. "Kula won 3 – 1". The winner's score comes first; some sets have no score. */
function describeWinner(set: HeadToHeadSet, playerA: PlayerRef, playerB: PlayerRef): ReactNode {
  const aWon = set.winnerId === playerA.id
  const winner = aWon ? playerA : playerB
  const name = <span className={aWon ? 'winner player-a' : 'winner player-b'}>{winner.gamerTag}</span>
  if (set.playerAScore === null || set.playerBScore === null) return <>{name} won</>
  const [won, lost] = aWon
    ? [set.playerAScore, set.playerBScore]
    : [set.playerBScore, set.playerAScore]
  return (
    <>
      {name} won{' '}
      <span className="set-score">
        {won} – {lost}
      </span>
    </>
  )
}
