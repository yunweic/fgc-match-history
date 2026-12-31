import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { HeadToHead, HeadToHeadSet } from './api'
import HeadToHeadResult from './HeadToHeadResult'
import type { Filters } from './matchup'

const kula = { id: 1, gamerTag: 'Kula', prefix: null }
const rino = { id: 2, gamerTag: 'RINO', prefix: null }

const kulaWin: HeadToHeadSet = {
  id: 100,
  completedAt: '2026-12-11T12:00:00+00:00',
  tournament: 'KINO 149',
  tournamentSlug: 'tournament/kino-149',
  event: 'KOF XV Singles',
  eventEntrants: 20,
  isOnline: true,
  round: 'Grand Final',
  playerAScore: 3,
  playerBScore: 1,
  winnerId: 1,
}

function show(changes: Partial<HeadToHead> = {}, filters: Partial<Filters> = {}) {
  const onShowAll = vi.fn()
  render(
    <HeadToHeadResult
      result={{
        playerA: kula,
        playerB: rino,
        totalSets: 1,
        playerAWins: 1,
        playerBWins: 0,
        dqsExcluded: 0,
        noWinnerExcluded: 0,
        lastMet: kulaWin.completedAt,
        sets: [kulaWin],
        ...changes,
      }}
      filters={{ minEntrants: 0, venue: 'all', ...filters }}
      onShowAll={onShowAll}
    />,
  )
  return { onShowAll }
}

const cells = () => screen.getAllByRole('cell').map((cell) => cell.textContent)

afterEach(cleanup)

describe('head-to-head result', () => {
  test('shows the overall score and when they last met', () => {
    show()
    expect(screen.getByRole('heading', { name: 'Kula 1 – 0 RINO' })).toBeTruthy()
    expect(screen.getByText('Last met Dec 11, 2026')).toBeTruthy()
  })

  test('shows tournament, event, online, entrants, round and score for a set', () => {
    show()
    expect(cells().slice(1)).toEqual([
      'KINO 149Online 20 entrants · KOF XV Singles',
      'Grand Final',
      'Kula won 3 – 1',
    ])
  })

  test('puts the winner’s score first when player 2 won', () => {
    show({ sets: [{ ...kulaWin, playerAScore: 0, playerBScore: 2, winnerId: 2 }] })
    expect(cells()[3]).toBe('RINO won 2 – 0')
  })

  test('shows each winner in their own colour: player 1 red, player 2 blue', () => {
    show({ sets: [kulaWin, { ...kulaWin, id: 101, winnerId: 2 }] })
    const winners = [...document.querySelectorAll('td .winner')]
    expect(winners.map((w) => [w.textContent, w.classList.contains('player-a')])).toEqual([
      ['Kula', true],
      ['RINO', false],
    ])
  })

  test('shows only the winner when no score was recorded', () => {
    show({ sets: [{ ...kulaWin, playerAScore: null, playerBScore: null }] })
    expect(cells()[3]).toBe('Kula won')
  })

  test('leaves out the entrant count when it is unknown', () => {
    show({ sets: [{ ...kulaWin, eventEntrants: null, isOnline: false }] })
    expect(cells()[1]).toBe('KINO 149Offline KOF XV Singles')
  })

  test('links the tournament to its start.gg page', () => {
    show()
    expect(screen.getByRole('link', { name: 'KINO 149' }).getAttribute('href')).toBe(
      'https://www.start.gg/tournament/kino-149',
    )
  })

  test('says when only the most recent sets are listed', () => {
    show({ totalSets: 176 })
    expect(screen.getByText('Showing the 1 most recent of 176 sets')).toBeTruthy()
  })

  test('says how many sets were not counted, and why', () => {
    show({ dqsExcluded: 5, noWinnerExcluded: 1 })
    expect(
      screen.getByText('Not counted: 5 disqualifications, 1 set with no recorded winner.'),
    ).toBeTruthy()
  })

  test('does not claim two players never met when no sets are found', () => {
    show({ totalSets: 0, playerAWins: 0, sets: [], lastMet: null })
    expect(screen.getByRole('heading', { name: 'No sets found between Kula and RINO' })).toBeTruthy()
    expect(screen.getByText(/They may still have met/)).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  test('does not mention a filter when all events are counted', () => {
    show()
    expect(screen.queryByText(/Only counting/)).toBeNull()
  })

  test('says so when small events are not counted, including for the last meeting', () => {
    show({}, { minEntrants: 64 })
    expect(screen.getByText(/Only counting events with 64\+ entrants/)).toBeTruthy()
    expect(screen.getByText('Last met at one of these events: Dec 11, 2026')).toBeTruthy()
  })

  test.each([
    [{ venue: 'offline' }, 'Only counting offline events.'],
    [{ venue: 'online', minEntrants: 32 }, 'Only counting online events with 32+ entrants.'],
    [{ minEntrants: 16 }, 'Only counting events with 16+ entrants.'],
  ] satisfies [Partial<Filters>, string][])('describes the filters in words: %o', (filters, words) => {
    show({}, filters)
    expect(screen.getByText(/Only counting/).textContent).toBe(`${words} Show all events`)
  })

  test('offers to show all events when the filter hides every set', async () => {
    const { onShowAll } = show({ totalSets: 0, playerAWins: 0, sets: [], lastMet: null }, { minEntrants: 64 })
    expect(screen.getByText(/Only counting events with 64\+ entrants/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Show all events' }))
    expect(onShowAll).toHaveBeenCalledOnce()
  })
})
