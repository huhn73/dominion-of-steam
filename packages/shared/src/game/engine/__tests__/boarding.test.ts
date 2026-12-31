import { expect, it } from 'vitest'
import { applyCommand, endTurn, type GameState } from '..'
import { city, makeState, unit } from './fixtures'

const now = new Date('2026-12-30T12:00:00Z')
const cities = () => [city('home', 'p1', 0, 0), city('away', 'p2', 0, 3)]
const find = (s: GameState, id: string) => s.units.find((u) => u.id === id)!

for (const mode of ['move', 'goto'] as const) {
  it(`Grenadiere gehen an Bord und fahren mit (${mode})`, () => {
    const start = mode === 'move' ? 1 : 0
    const state = makeState({
      map: ['..~~~~', '..~~~~', '..~~~~', '..~~~~'],
      cities: cities(),
      units: [unit('g', 'grenadiere', 'p1', start, 1), unit('f', 'frachter', 'p1', 2, 1)],
    })
    let s = applyCommand(
      state,
      'p1',
      { type: mode, unitId: 'g', target: { col: 2, row: 1 } },
      now,
    ).state
    if (mode === 'goto') {
      expect(find(s, 'g')).toMatchObject({
        col: 1,
        row: 1,
        carriedBy: null,
        order: { type: 'goto' },
      })
      s = endTurn(endTurn(s, now), now)
    }
    expect(find(s, 'g')).toMatchObject({ col: 2, row: 1, order: { type: 'none' } })
    expect.soft(find(s, 'g').carriedBy).toBe('f')
    expect.soft(find(s, 'f').cargoUnitIds).toEqual(['g'])
    const moved = applyCommand(
      s,
      'p1',
      { type: 'move', unitId: 'f', target: { col: 3, row: 1 } },
      now,
    ).state
    expect(find(moved, 'f').col).toBe(3)
    expect(find(moved, 'g')).toMatchObject({ col: 3, row: 1, carriedBy: 'f' })
  })
}

for (const mode of ['move', 'explore'] as const) {
  it(`Doppeldecker landet mit dem letzten Treibstoffpunkt und tankt auf (${mode})`, () => {
    const state = makeState({
      map: Array<string>(4).fill('.~~~~~~~~~'),
      cities: cities(),
      units: [
        unit('plane', 'doppeldecker', 'p1', 6, 1, { fuel: 1 }),
        unit('ship', 'flugzeugtraeger', 'p1', 7, 1),
      ],
    })
    const cmd =
      mode === 'move'
        ? { type: mode, unitId: 'plane', target: { col: 7, row: 1 } }
        : { type: mode, unitId: 'plane' }
    const s = applyCommand(state, 'p1', cmd, now).state
    expect(find(s, 'plane')).toMatchObject({ col: 7, row: 1, fuel: 0 })
    expect.soft(find(s, 'plane').carriedBy).toBe('ship')
    expect.soft(find(s, 'ship').cargoUnitIds).toEqual(['plane'])
    const enemyTurn = endTurn(s, now)
    expect(enemyTurn.units.map((u) => u.id)).toContain('plane')
    const next = endTurn(enemyTurn, now)
    expect(find(next, 'plane').fuel).toBeGreaterThan(0)
    expect(find(next, 'plane').carriedBy).toBe('ship')
  })
}

it('Eine Patrouille landet an ihrem Wegpunkt auf dem Träger und fliegt weiter', () => {
  const state = makeState({
    map: Array<string>(4).fill('.~~~~~~~~~'),
    cities: cities(),
    units: [unit('plane', 'doppeldecker', 'p1', 5, 1), unit('ship', 'flugzeugtraeger', 'p1', 7, 1)],
  })
  const waypoints = [
    { col: 5, row: 1 },
    { col: 7, row: 1 },
  ]
  let s = applyCommand(state, 'p1', { type: 'patrol', unitId: 'plane', waypoints }, now).state
  s = endTurn(endTurn(s, now), now)
  expect(find(s, 'plane')).toMatchObject({ col: 7, carriedBy: 'ship', order: { type: 'patrol' } })
  expect(find(s, 'ship').cargoUnitIds).toEqual(['plane'])
  s = endTurn(endTurn(s, now), now)
  expect(find(s, 'plane')).toMatchObject({ col: 5, carriedBy: null })
  expect(find(s, 'ship').cargoUnitIds).toEqual([])
})
