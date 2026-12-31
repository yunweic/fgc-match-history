import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { getHeadToHead, getPlayerSets, searchPlayers, type HeadToHead, type PlayerSets } from './api'
import App from './App'

vi.mock('./api')

const kula = { id: 1, gamerTag: 'Kula', prefix: null, setCount: 10 }
const rino = { id: 2, gamerTag: 'RINO', prefix: null, setCount: 20 }
const lokof = { id: 3, gamerTag: 'Lokof', prefix: null, setCount: 30 }
const everyone = [kula, rino, lokof]

// Player 1 always wins 5 – 3 in these tests.
function headToHead(a: number, b: number): HeadToHead {
  return {
    playerA: everyone.find((p) => p.id === a)!,
    playerB: everyone.find((p) => p.id === b)!,
    totalSets: 8,
    playerAWins: 5,
    playerBWins: 3,
    dqsExcluded: 0,
    noWinnerExcluded: 0,
    lastMet: null,
    sets: [],
  }
}

// Everyone's only set in these tests is a win over RINO.
function playerSets(id: number): PlayerSets {
  return {
    player: everyone.find((p) => p.id === id)!,
    totalSets: 1,
    wins: 1,
    losses: 0,
    dqsExcluded: 0,
    noWinnerExcluded: 0,
    sets: [
      {
        id: 100,
        completedAt: null,
        tournament: 'KINO 149',
        tournamentSlug: 'tournament/kino-149',
        event: 'Singles',
        eventEntrants: 20,
        isOnline: true,
        round: 'Grand Final',
        opponent: rino,
        playerScore: 3,
        opponentScore: 1,
        won: true,
      },
    ],
  }
}

const box = (label: string) => screen.getByRole<HTMLInputElement>('combobox', { name: label })

const filter = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Event size' })

const venue = () =>
  screen.getByRole<HTMLSelectElement>('combobox', { name: 'Online or offline' })

async function pick(label: string, name: string) {
  await userEvent.click(box(label))
  await userEvent.keyboard(name)
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(name) }))
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  window.scrollTo = vi.fn() // the simulated page cannot scroll
  vi.mocked(searchPlayers)
    .mockReset()
    .mockImplementation(async (text) => everyone.filter((p) => p.gamerTag === text))
  vi.mocked(getHeadToHead)
    .mockReset()
    .mockImplementation(async (a, b) => headToHead(a, b))
  vi.mocked(getPlayerSets)
    .mockReset()
    .mockImplementation(async (id) => playerSets(id))
})
afterEach(cleanup)

describe('matchup page', () => {
  test('asks for a player before anything is picked', () => {
    render(<App />)
    expect(screen.getByText(/^Pick a player to see their match history/)).toBeTruthy()
    expect(getHeadToHead).not.toHaveBeenCalled()
  })

  test('picking both players shows the score and puts them in the address', async () => {
    render(<App />)
    await pick('Player 1', 'Kula')
    await pick('Player 2 (optional)', 'RINO')
    expect(await screen.findByRole('heading', { name: 'Kula 5 – 3 RINO' })).toBeTruthy()
    expect(window.location.search).toBe('?a=1&b=2')
  })

  test('opening a shared link shows the score and fills in both names', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Kula 5 – 3 RINO' })).toBeTruthy()
    expect(box('Player 1').value).toBe('Kula')
    expect(box('Player 2 (optional)').value).toBe('RINO')
  })

  test('Back returns to the previous matchup', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2')
    render(<App />)
    await screen.findByRole('heading', { name: 'Kula 5 – 3 RINO' })
    await pick('Player 2 (optional)', 'Lokof')
    await screen.findByRole('heading', { name: 'Kula 5 – 3 Lokof' })
    act(() => window.history.back())
    expect(await screen.findByRole('heading', { name: 'Kula 5 – 3 RINO' })).toBeTruthy()
    expect(box('Player 2 (optional)').value).toBe('RINO')
  })

  test('typing right after a pick replaces the name instead of adding to it', async () => {
    render(<App />)
    await userEvent.click(box('Player 1'))
    await userEvent.keyboard('Kula')
    await screen.findByRole('option')
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('heading', { name: 'Kula' })).toBeTruthy()
    expect(box('Player 1').value).toBe('Kula')
    await userEvent.keyboard('RINO')
    expect(box('Player 1').value).toBe('RINO')
  })

  test('clicking a box that shows a picked player lets you type over the name', async () => {
    render(<App />)
    await pick('Player 1', 'Kula')
    await userEvent.click(box('Player 1'))
    await userEvent.keyboard('RINO')
    expect(box('Player 1').value).toBe('RINO')
  })

  test('hides the old score while a new matchup loads', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2')
    render(<App />)
    await screen.findByRole('heading', { name: 'Kula 5 – 3 RINO' })
    vi.mocked(getHeadToHead).mockReturnValue(new Promise(() => {})) // never answers
    await pick('Player 2 (optional)', 'Lokof')
    expect(screen.getByText('Loading…')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Kula 5 – 3 RINO' })).toBeNull()
  })

  test('shows the message from the API when the matchup is not possible', async () => {
    vi.mocked(getHeadToHead).mockRejectedValue(new Error('Choose two different players.'))
    render(<App />)
    await pick('Player 1', 'Kula')
    await pick('Player 2 (optional)', 'Kula')
    expect(await screen.findByText('Choose two different players.')).toBeTruthy()
  })

  test.each(['?a=abc', '?a=-1&b=', '?min=32'])('ignores a broken link: %s', (link) => {
    window.history.replaceState(null, '', `/${link}`)
    render(<App />)
    expect(screen.getByText(/^Pick a player to see their match history/)).toBeTruthy()
  })

  test('choosing an event size reloads the record and puts the filter in the address', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2')
    render(<App />)
    await userEvent.selectOptions(filter(), '64+ entrants')
    expect(await screen.findByText(/Only counting events with 64\+ entrants/)).toBeTruthy()
    expect(getHeadToHead).toHaveBeenLastCalledWith(1, 2, { minEntrants: 64, venue: 'all' }, expect.anything())
    expect(window.location.search).toBe('?a=1&b=2&min=64')
  })

  test('opening a shared link with a filter applies it', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2&min=32')
    render(<App />)
    await screen.findByText(/Only counting events with 32\+ entrants/)
    expect(filter().value).toBe('32')
  })

  test('the filter stays on when another player is picked', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2&min=32')
    render(<App />)
    await pick('Player 2 (optional)', 'Lokof')
    expect(window.location.search).toBe('?a=1&b=3&min=32')
  })

  test('Show all events and Back both change the filter', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2&min=32')
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Show all events' }))
    expect(window.location.search).toBe('?a=1&b=2')
    expect(filter().value).toBe('0')
    act(() => window.history.back())
    await screen.findByText(/Only counting events with 32\+ entrants/)
    expect(filter().value).toBe('32')
  })

  test('hides the old score while a new filter loads', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2')
    render(<App />)
    await screen.findByRole('heading', { name: 'Kula 5 – 3 RINO' })
    vi.mocked(getHeadToHead).mockReturnValue(new Promise(() => {})) // never answers
    await userEvent.selectOptions(filter(), '64+ entrants')
    expect(screen.getByText('Loading…')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Kula 5 – 3 RINO' })).toBeNull()
  })

  test.each(['50', '128', '-1', 'abc'])('an unknown filter in a link means all events: %s', (min) => {
    window.history.replaceState(null, '', `/?a=1&b=2&min=${min}`)
    render(<App />)
    expect(filter().value).toBe('0')
  })

  test('picking only one player shows their match history', async () => {
    render(<App />)
    await pick('Player 1', 'Kula')
    expect(await screen.findByRole('heading', { name: 'Kula' })).toBeTruthy()
    expect(window.location.search).toBe('?a=1')
    expect(getHeadToHead).not.toHaveBeenCalled()
  })

  test('one player also works from the second box', async () => {
    render(<App />)
    await pick('Player 2 (optional)', 'RINO')
    expect(await screen.findByRole('heading', { name: 'RINO' })).toBeTruthy()
    expect(window.location.search).toBe('?b=2')
  })

  test('clicking an opponent opens the head-to-head, and Back returns to the one player', async () => {
    window.history.replaceState(null, '', '/?a=1')
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'RINO' }))
    expect(await screen.findByRole('heading', { name: 'Kula 5 – 3 RINO' })).toBeTruthy()
    expect(window.location.search).toBe('?a=1&b=2')
    act(() => window.history.back())
    expect(await screen.findByRole('heading', { name: 'Kula' })).toBeTruthy()
    expect(box('Player 2 (optional)').value).toBe('')
  })

  test('clearing the second player goes back to the first player’s history', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2')
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Clear Player 2 (optional)' }))
    expect(await screen.findByRole('heading', { name: 'Kula' })).toBeTruthy()
    expect(window.location.search).toBe('?a=1')
  })

  test('emptying a box and leaving it also clears the player', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2')
    render(<App />)
    await screen.findByRole('heading', { name: 'Kula 5 – 3 RINO' })
    await userEvent.click(box('Player 2 (optional)'))
    await userEvent.keyboard('{Backspace}{Tab}')
    expect(await screen.findByRole('heading', { name: 'Kula' })).toBeTruthy()
  })

  test('clearing both players returns to the start', async () => {
    window.history.replaceState(null, '', '/?a=1')
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Clear Player 1' }))
    expect(screen.getByText(/^Pick a player to see their match history/)).toBeTruthy()
    expect(window.location.search).toBe('')
  })

  test('the event size filter applies to one player too', async () => {
    window.history.replaceState(null, '', '/?a=1')
    render(<App />)
    await userEvent.selectOptions(filter(), '32+ entrants')
    expect(await screen.findByText(/Only counting events with 32\+ entrants/)).toBeTruthy()
    expect(getPlayerSets).toHaveBeenLastCalledWith(1, { minEntrants: 32, venue: 'all' }, expect.anything())
    expect(window.location.search).toBe('?a=1&min=32')
  })

  test('offline only applies to the head-to-head and goes in the address', async () => {
    window.history.replaceState(null, '', '/?a=1&b=2&min=32')
    render(<App />)
    await userEvent.selectOptions(venue(), 'Offline only')
    expect(await screen.findByText(/Only counting offline events with 32\+ entrants/)).toBeTruthy()
    const filters = { minEntrants: 32, venue: 'offline' }
    expect(getHeadToHead).toHaveBeenLastCalledWith(1, 2, filters, expect.anything())
    expect(window.location.search).toBe('?a=1&b=2&min=32&events=offline')
  })

  test('opening a shared link with online only applies it to one player', async () => {
    window.history.replaceState(null, '', '/?a=1&events=online')
    render(<App />)
    await screen.findByText(/Only counting online events/)
    expect(venue().value).toBe('online')
    const filters = { minEntrants: 0, venue: 'online' }
    expect(getPlayerSets).toHaveBeenLastCalledWith(1, filters, expect.anything())
  })

  test('Show all events turns off both filters', async () => {
    window.history.replaceState(null, '', '/?a=1&min=32&events=offline')
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Show all events' }))
    expect(window.location.search).toBe('?a=1')
    expect([filter().value, venue().value]).toEqual(['0', 'all'])
  })

  test('an unknown online/offline value in a link means both', () => {
    window.history.replaceState(null, '', '/?a=1&events=abc')
    render(<App />)
    expect(venue().value).toBe('all')
  })
})
