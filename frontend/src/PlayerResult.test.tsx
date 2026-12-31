import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { PlayerSet, PlayerSets } from './api'
import PlayerResult from './PlayerResult'
import type { Filters } from './matchup'

const win: PlayerSet = {
  id: 100,
  completedAt: '2026-12-11T12:00:00+00:00',
  tournament: 'KINO 149',
  tournamentSlug: 'tournament/kino-149',
  event: 'KOF XV Singles',
  eventEntrants: 20,
  isOnline: true,
  round: 'Grand Final',
  opponent: { id: 2, gamerTag: 'RINO', prefix: null },
  playerScore: 3,
  opponentScore: 1,
  won: true,
}

function show(changes: Partial<PlayerSets> = {}, filters: Partial<Filters> = {}) {
  const onPickOpponent = vi.fn()
  render(
    <PlayerResult
      result={{
        player: { id: 1, gamerTag: 'Kula', prefix: null },
        totalSets: 1379,
        wins: 1097,
        losses: 282,
        dqsExcluded: 154,
        noWinnerExcluded: 1,
        sets: [win],
        ...changes,
      }}
      side="a"
      filters={{ minEntrants: 0, venue: 'all', ...filters }}
      onShowAll={vi.fn()}
      onPickOpponent={onPickOpponent}
    />,
  )
  return { onPickOpponent }
}

const cells = () => screen.getAllByRole('cell').map((cell) => cell.textContent)

afterEach(cleanup)

describe('single player result', () => {
  test('shows the overall wins and losses', () => {
    show()
    expect(screen.getByRole('heading', { name: 'Kula' })).toBeTruthy()
    expect(screen.getByText(/won,/).textContent).toBe('1,097 won, 282 lost')
  })

  test('shows date, tournament, round, opponent and result for a set', () => {
    show()
    expect(cells()).toEqual([
      'Dec 11, 2026',
      'KINO 149Online 20 entrants · KOF XV Singles',
      'Grand Final',
      'RINO',
      'Won 3 – 1',
    ])
  })

  test('keeps this player’s score first when they lost', () => {
    show({ sets: [{ ...win, playerScore: 0, opponentScore: 2, won: false }] })
    expect(cells()[4]).toBe('Lost 0 – 2')
  })

  test('shows only won or lost when no score was recorded', () => {
    show({ sets: [{ ...win, playerScore: null, opponentScore: null }] })
    expect(cells()[4]).toBe('Won')
  })

  test('clicking an opponent picks them', async () => {
    const { onPickOpponent } = show()
    await userEvent.click(screen.getByRole('button', { name: 'RINO' }))
    expect(onPickOpponent).toHaveBeenCalledExactlyOnceWith(win.opponent)
  })

  test('an opponent without a start.gg account cannot be clicked', () => {
    show({ sets: [{ ...win, opponent: { id: null, gamerTag: 'Guest', prefix: null } }] })
    expect(cells()[3]).toBe('Guest')
    expect(screen.queryByRole('button')).toBeNull()
  })

  test('says what was not counted, and when small events are hidden', () => {
    show({}, { minEntrants: 32 })
    expect(screen.getByText(/154 disqualifications, 1 set with no recorded winner/)).toBeTruthy()
    expect(screen.getByText(/Only counting events with 32\+ entrants/)).toBeTruthy()
  })

  test('says so when no sets are found', () => {
    show({ totalSets: 0, wins: 0, losses: 0, sets: [] })
    expect(screen.getByRole('heading', { name: 'No sets found for Kula' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })
})
