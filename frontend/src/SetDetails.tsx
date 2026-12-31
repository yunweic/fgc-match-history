// Pieces shared by the head-to-head page and the single player page.
import type { SetInfo } from './api'
import type { Filters } from './matchup'

export function DateText({ iso }: { iso: string }) {
  return <>{new Date(iso).toLocaleDateString('en', { dateStyle: 'medium' })}</>
}

/** The table's title, e.g. "Showing the 20 most recent of 176 sets". */
export function SetCount({ shown, total }: { shown: number; total: number }) {
  if (shown < total) {
    return <>{`Showing the ${shown} most recent of ${total.toLocaleString('en')} sets`}</>
  }
  return <>{`${total} ${total === 1 ? 'set' : 'sets'}, most recent first`}</>
}

/** The date, tournament and round cells of one table row. */
export function EventCells({ set }: { set: SetInfo }) {
  return (
    <>
      <td className="date">{set.completedAt ? <DateText iso={set.completedAt} /> : 'Unknown'}</td>
      <td className="tournament">
        <a href={`https://www.start.gg/${set.tournamentSlug}`} target="_blank" rel="noreferrer">
          {set.tournament}
        </a>
        <div className="muted">
          <span className={set.isOnline ? 'tag' : 'tag offline'}>
            {set.isOnline ? 'Online' : 'Offline'}
          </span>{' '}
          {set.eventEntrants !== null && `${set.eventEntrants} entrants · `}
          {set.event}
        </div>
      </td>
      <td>{set.round}</td>
    </>
  )
}

/** Shown whenever a filter is on, so a filtered score never passes for the full record. */
export function FilterNote({ filters, onShowAll }: { filters: Filters; onShowAll: () => void }) {
  const { minEntrants, venue } = filters
  if (minEntrants === 0 && venue === 'all') return null
  return (
    <p className="filter-note">
      Only counting {venue !== 'all' && `${venue} `}events
      {minEntrants > 0 && ` with ${minEntrants}+ entrants`}.{' '}
      <button type="button" onClick={onShowAll}>
        Show all events
      </button>
    </p>
  )
}

/** e.g. "Not counted: 5 disqualifications, 1 set with no recorded winner." */
export function NotCounted({ dqs, noWinner }: { dqs: number; noWinner: number }) {
  const parts: string[] = []
  if (dqs > 0) parts.push(`${dqs} ${dqs === 1 ? 'disqualification' : 'disqualifications'}`)
  if (noWinner > 0) parts.push(`${noWinner} ${noWinner === 1 ? 'set' : 'sets'} with no recorded winner`)
  return parts.length > 0 ? <p className="muted">Not counted: {parts.join(', ')}.</p> : null
}
