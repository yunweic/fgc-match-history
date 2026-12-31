import type { ReactNode } from 'react'
import type { HeadToHead, HeadToHeadSet, PlayerRef } from './api'

interface Props {
  result: HeadToHead
  minEntrants: number // the filter the result was loaded with; 0 = all events
  onShowAll: () => void
}

/** The full record between two players: big score, when they last met, and the sets. */
export default function HeadToHeadResult({ result, minEntrants, onShowAll }: Props) {
  const { playerA, playerB, sets, totalSets } = result
  const excluded = describeExcluded(result)

  // Never let a filtered score pass for the full record.
  const filterNote = minEntrants > 0 && (
    <p className="filter-note">
      Only counting events with {minEntrants}+ entrants.{' '}
      <button type="button" onClick={onShowAll}>
        Show all events
      </button>
    </p>
  )

  if (totalSets === 0) {
    return (
      <section className="result">
        <h2>
          No sets found between {playerA.gamerTag} and {playerB.gamerTag}
        </h2>
        {filterNote || (
          <p>They may still have met at an event that is not on start.gg or not loaded here.</p>
        )}
        {excluded && <p className="muted">{excluded}</p>}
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
          {formatDate(result.lastMet)}
        </p>
      )}
      {filterNote}

      <table>
        <caption>
          {sets.length < totalSets
            ? `Showing the ${sets.length} most recent of ${totalSets} sets`
            : `${totalSets} ${totalSets === 1 ? 'set' : 'sets'}, most recent first`}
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
              <td className="date">{set.completedAt ? formatDate(set.completedAt) : 'Unknown'}</td>
              <td className="tournament">
                <a href={`https://www.start.gg/${set.tournamentSlug}`} target="_blank" rel="noreferrer">
                  {set.tournament}
                </a>
                <div className="muted">
                  <span className={set.isOnline ? 'tag' : 'tag offline'}>
                    {set.isOnline ? 'Online' : 'Offline'}
                  </span>{' '}
                  {describeEvent(set)}
                </div>
              </td>
              <td>{set.round}</td>
              <td>{describeWinner(set, playerA, playerB)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {excluded && <p className="muted">{excluded}</p>}
    </section>
  )
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en', { dateStyle: 'medium' })
}

/** e.g. "20 entrants · KOF XV Singles" */
function describeEvent(set: HeadToHeadSet): string {
  return set.eventEntrants === null ? set.event : `${set.eventEntrants} entrants · ${set.event}`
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

/** e.g. "Not counted: 5 disqualifications, 1 set with no recorded winner." */
function describeExcluded({ dqsExcluded, noWinnerExcluded }: HeadToHead): string | null {
  const parts: string[] = []
  if (dqsExcluded > 0) {
    parts.push(`${dqsExcluded} ${dqsExcluded === 1 ? 'disqualification' : 'disqualifications'}`)
  }
  if (noWinnerExcluded > 0) {
    parts.push(`${noWinnerExcluded} ${noWinnerExcluded === 1 ? 'set' : 'sets'} with no recorded winner`)
  }
  return parts.length > 0 ? `Not counted: ${parts.join(', ')}.` : null
}
