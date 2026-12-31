import { afterEach, describe, expect, test, vi } from 'vitest'
import { getHeadToHead, getPlayerSets } from './api'

afterEach(() => vi.unstubAllGlobals())

function stubFetch() {
  const fetch = vi.fn(async (_url: string) => new Response('{}'))
  vi.stubGlobal('fetch', fetch)
  return () => fetch.mock.lastCall?.[0]
}

describe('filters sent to the API', () => {
  test('leaves out online when both kinds of event count', async () => {
    const url = stubFetch()
    await getPlayerSets(1, { minEntrants: 0, venue: 'all' })
    expect(url()).toBe('/api/players/1/sets?minEntrants=0')
  })

  test('offline only is online=false, online only is online=true', async () => {
    const url = stubFetch()
    await getPlayerSets(1, { minEntrants: 32, venue: 'offline' })
    expect(url()).toBe('/api/players/1/sets?minEntrants=32&online=false')
    await getHeadToHead(1, 2, { minEntrants: 0, venue: 'online' })
    expect(url()).toBe('/api/head-to-head?minEntrants=0&online=true&playerA=1&playerB=2')
  })
})
