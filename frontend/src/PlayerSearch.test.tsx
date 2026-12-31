import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { searchPlayers } from './api'
import PlayerSearch from './PlayerSearch'

vi.mock('./api')

const kula = { id: 1, gamerTag: 'Kula', prefix: 'STALLION', setCount: 1200 }
const kulo = { id: 2, gamerTag: 'Kulo', prefix: null, setCount: 1 }

function setup() {
  const onPick = vi.fn()
  render(<PlayerSearch label="Player 1" player={null} onPick={onPick} onClear={vi.fn()} />)
  return { onPick, box: screen.getByRole<HTMLInputElement>('combobox') }
}

beforeEach(() => {
  vi.mocked(searchPlayers).mockReset().mockResolvedValue([kula, kulo])
})
afterEach(cleanup)

describe('player search box', () => {
  test('does not search until 2 characters are typed', async () => {
    const { box } = setup()
    await userEvent.type(box, 'k')
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(searchPlayers).not.toHaveBeenCalled()
  })

  test('sends one search after a pause in typing, not one per letter', async () => {
    const { box } = setup()
    await userEvent.type(box, 'kula')
    await screen.findAllByRole('option')
    expect(vi.mocked(searchPlayers).mock.calls.map(([text]) => text)).toEqual(['kula'])
  })

  test('shows sponsor, tag and number of sets for each suggestion', async () => {
    const { box } = setup()
    await userEvent.type(box, 'kul')
    const options = await screen.findAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['STALLION Kula1,200 sets', 'Kulo1 set'])
  })

  test('picks a suggestion with the mouse', async () => {
    const { box, onPick } = setup()
    await userEvent.type(box, 'kul')
    await userEvent.click(await screen.findByText('Kulo'))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(kulo)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('Enter picks the first suggestion', async () => {
    const { box, onPick } = setup()
    await userEvent.type(box, 'kul')
    await screen.findAllByRole('option')
    await userEvent.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith(kula)
  })

  test('arrow keys move through the suggestions', async () => {
    const { box, onPick } = setup()
    await userEvent.type(box, 'kul')
    await screen.findAllByRole('option')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith(kulo)
  })

  test('Escape closes the list without picking anyone', async () => {
    const { box, onPick } = setup()
    await userEvent.type(box, 'kul')
    await screen.findAllByRole('option')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onPick).not.toHaveBeenCalled()
  })

  test('Enter does not pick an old suggestion while a new search is running', async () => {
    const { box, onPick } = setup()
    await userEvent.type(box, 'kul')
    await screen.findAllByRole('option')
    await userEvent.type(box, 'x{Enter}', { initialSelectionStart: 3 })
    expect(onPick).not.toHaveBeenCalled()
  })

  test('says so when no players match', async () => {
    vi.mocked(searchPlayers).mockResolvedValue([])
    const { box } = setup()
    await userEvent.type(box, 'zzzz')
    expect(await screen.findByText('No players found.')).toBeTruthy()
  })

  test('shows the error when the search fails', async () => {
    vi.mocked(searchPlayers).mockRejectedValue(new Error('The API is not responding (HTTP 500).'))
    const { box } = setup()
    await userEvent.type(box, 'kula')
    expect(await screen.findByText('The API is not responding (HTTP 500).')).toBeTruthy()
  })
})
