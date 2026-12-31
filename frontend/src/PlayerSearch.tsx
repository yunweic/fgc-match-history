import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { searchPlayers, type PlayerRef, type PlayerSummary } from './api'

const MIN_LENGTH = 2 // the API rejects shorter searches
const TYPING_PAUSE_MS = 200

interface Props {
  label: string
  player: PlayerRef | null
  onPick: (player: PlayerRef) => void
  onClear: () => void
}

/** What came back for one search text, so old answers are never shown for newer text. */
interface Outcome {
  search: string
  players: PlayerSummary[]
  error: string | null
}

export default function PlayerSearch({ label, player, onPick, onClear }: Props) {
  // null = not typing, so the box shows the picked player.
  const [typed, setTyped] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [highlighted, setHighlighted] = useState(0)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  const search = typed?.trim() ?? ''
  const isSearching = search.length >= MIN_LENGTH

  // Search once typing pauses. More typing cancels the previous search.
  useEffect(() => {
    if (!isSearching) return
    const controller = new AbortController()
    const finish = (players: PlayerSummary[], error: string | null) => {
      if (controller.signal.aborted) return
      setOutcome({ search, players, error })
      setHighlighted(0)
    }
    const timer = setTimeout(() => {
      searchPlayers(search, controller.signal)
        .then((players) => finish(players, null))
        .catch((e: Error) => finish([], e.message))
    }, TYPING_PAUSE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [search, isSearching])

  // While the box shows a picked player, keep the name selected so typing replaces it.
  useEffect(() => {
    const input = inputRef.current
    if (typed === null && input && document.activeElement === input) input.select()
  }, [typed, player])

  const current = isSearching && outcome?.search === search ? outcome : null
  const options = current?.players ?? []

  let message: string | null = null
  if (isSearching && !current) message = 'Searching…'
  else if (current?.error) message = current.error
  else if (current && options.length === 0) message = 'No players found.'

  function close() {
    setTyped(null)
    setOutcome(null)
  }

  function pick(picked: PlayerRef) {
    onPick(picked)
    close()
  }

  // Emptying the box and leaving it removes the player.
  function handleBlur() {
    if (typed !== null && search === '' && player) onClear()
    close()
  }

  function handleKeyDown(event: KeyboardEvent) {
    // Enter also confirms Japanese/Chinese/Korean input; that must not pick a player.
    if (event.nativeEvent.isComposing) return

    if (event.key === 'Escape') {
      close()
    } else if (options.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setHighlighted((highlighted + 1) % options.length)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setHighlighted((highlighted - 1 + options.length) % options.length)
      } else if (event.key === 'Enter') {
        event.preventDefault()
        pick(options[highlighted])
      }
    }
  }

  return (
    <div className="player-search">
      <label>
        {label}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-activedescendant={options.length > 0 ? `${listId}-${highlighted}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Type a player name"
          value={typed ?? player?.gamerTag ?? ''}
          onChange={(event) => setTyped(event.target.value)}
          onFocus={(event) => event.target.select()}
          onMouseDown={(event) => {
            // The browser would place a cursor inside the picked name, so typing would add to it.
            if (typed !== null) return
            event.preventDefault()
            event.currentTarget.focus()
            event.currentTarget.select()
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      </label>
      {player && typed === null && (
        <button
          type="button"
          className="clear"
          aria-label={`Clear ${label}`}
          onClick={() => {
            onClear()
            inputRef.current?.focus()
          }}
        >
          ×
        </button>
      )}
      {options.length > 0 && (
        <ul id={listId} role="listbox" aria-label={`${label} suggestions`} className="suggestions">
          {options.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === highlighted}
              // Keep focus in the box, otherwise the list closes before the click lands.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setHighlighted(index)}
              onClick={() => pick(option)}
            >
              <span>
                {option.prefix && <span className="muted">{option.prefix} </span>}
                <strong>{option.gamerTag}</strong>
              </span>
              <span className="muted">
                {option.setCount.toLocaleString()} {option.setCount === 1 ? 'set' : 'sets'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p role="status" className="suggestions">
          {message}
        </p>
      )}
    </div>
  )
}
