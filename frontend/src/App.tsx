import { useEffect, useState } from 'react'
import { getHeadToHead, type HeadToHead } from './api'

// Fixed matchup (Kula vs RINO) to prove the page reaches the API. Player search replaces this.
const SAMPLE = { a: 468616, b: 2194385 }

export default function App() {
  const [result, setResult] = useState<HeadToHead | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    getHeadToHead(SAMPLE.a, SAMPLE.b, controller.signal)
      .then(setResult)
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [])

  return (
    <main>
      <h1>FGC Match History</h1>
      <p>The King of Fighters XV head-to-head records</p>
      {error && <p role="alert">{error}</p>}
      {!error && !result && <p>Loading…</p>}
      {result && (
        <p className="score">
          {result.playerA.gamerTag} {result.playerAWins} – {result.playerBWins}{' '}
          {result.playerB.gamerTag}
        </p>
      )}
    </main>
  )
}
