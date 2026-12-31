import { expect, it } from 'vitest'
import { applyCommand, endTurn, projectView, type GameState } from '..'
import { UNIT_TYPES } from '../../catalog'
import { airBases, moveSafety, strandedAircraft } from '../../fuel'
import { city, makeState, unit } from './fixtures'

const now = new Date('2026-12-30T12:00:00Z')
const cities = () => [city('home', 'p1', 0, 0), city('away', 'p2', 0, 3)]
const find = (s: GameState, id: string) => s.units.find((u) => u.id === id)!

const target = { col: 7, row: 1 }
const planeType = UNIT_TYPES.find((t) => t.id === 'doppeldecker')!
function setup(taken: number, extra: 'ship2' | 'city' | 'none' = 'none') {
  const ids = ['a', 'b', 'c', 'd'].slice(0, taken)
  const map = Array<string>(4).fill('.~~~~~~~~~')
  const towns = cities()
  if (extra === 'city') {
    map[1] = '.~~~~~~.~~'
    towns.push(city('port', 'p1', 7, 1))
  }
  return makeState({
    map,
    cities: towns,
    units: [
      unit('plane', 'doppeldecker', 'p1', 6, 1, { fuel: 1 }),
      unit('ship', 'flugzeugtraeger', 'p1', 7, 1, { cargoUnitIds: ids }),
      ...ids.map((id) => unit(id, 'doppeldecker', 'p1', 7, 1, { carriedBy: 'ship', fuel: 0 })),
      ...(extra === 'ship2' ? [unit('ship2', 'flugzeugtraeger', 'p1', 7, 1)] : []),
    ],
  })
}
function warnings(s: GameState) {
  const v = projectView(s, 'p1')
  const bases = airBases(v.cities, v.units, UNIT_TYPES, 'p1')
  return strandedAircraft(v.units, UNIT_TYPES, bases, 'p1').map((r) => r.unit.id)
}
function fly(s: GameState, safe: boolean) {
  const v = projectView(s, 'p1')
  const bases = airBases(v.cities, v.units, UNIT_TYPES, 'p1')
  expect.soft(moveSafety(find(s, 'plane'), planeType, target, 1, bases).safe).toBe(safe)
  const after = applyCommand(s, 'p1', { type: 'move', unitId: 'plane', target }, now).state
  expect(find(after, 'plane')).toMatchObject({ ...target, fuel: 0 })
  return after
}
for (const mode of ['voller Träger', 'kein Träger']) {
  it(`Beide Warnungen bei fehlendem Landeplatz (${mode})`, () => {
    const s = setup(4)
    if (mode === 'kein Träger') s.units = s.units.filter((u) => u.id === 'plane')
    const after = fly(s, false)
    expect(find(after, 'plane').carriedBy).toBeNull()
    expect.soft(warnings(after)).toContain('plane')
    expect(endTurn(after, now).units.map((u) => u.id)).not.toContain('plane')
  })
}

for (const [taken, extra, carrier] of [
  [0, 'none', 'ship'],
  [3, 'none', 'ship'],
  [4, 'ship2', 'ship2'],
  [4, 'city', null],
] as const) {
  it(`Sichere Landung und Auftanken bei ${taken}/4 belegten Plätzen (${extra})`, () => {
    const after = fly(setup(taken, extra), true)
    expect(find(after, 'plane').carriedBy).toBe(carrier)
    if (carrier) expect(find(after, carrier).cargoUnitIds).toContain('plane')
    expect(warnings(after)).toEqual([])
    const next = endTurn(endTurn(after, now), now)
    expect(find(next, 'plane').fuel).toBeGreaterThan(0)
    expect(find(next, 'plane').carriedBy).toBe(carrier)
  })
}
it('Vier bereits gelandete Maschinen behalten ihre Plätze und tanken auf', () => {
  const s = setup(4)
  s.units = s.units.filter((u) => u.id !== 'plane')
  expect(warnings(s)).toEqual([])
  const next = endTurn(endTurn(s, now), now)
  expect(find(next, 'ship').cargoUnitIds).toHaveLength(4)
  for (const id of ['a', 'b', 'c', 'd']) {
    expect(find(next, id).carriedBy).toBe('ship')
    expect(find(next, id).fuel).toBeGreaterThan(0)
  }
})

it('Auf dem vollen Träger bleibt der eigene Platz eine Basis für den Rückflug', () => {
  const v = projectView(setup(4), 'p1')
  const aboard = v.units.find((u) => u.id === 'a')!
  const at = { col: 7, row: 1 }
  expect(airBases(v.cities, v.units, UNIT_TYPES, 'p1', aboard)).toContainEqual(at)
  expect(airBases(v.cities, v.units, UNIT_TYPES, 'p1')).not.toContainEqual(at)
})
