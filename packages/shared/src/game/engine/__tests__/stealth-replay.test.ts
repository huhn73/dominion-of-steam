import { expect, it } from 'vitest'
import { applyCommand, endTurn, projectView, type GameState } from '..'
import { city, makeState, unit } from './fixtures'

const now = new Date('2026-12-30T12:00:00Z')
const cities = () => [city('home', 'p1', 0, 0), city('away', 'p2', 0, 3)]
const find = (s: GameState, id: string) => s.units.find((u) => u.id === id)!

for (const mode of [
  'Wechsel der Wassertiefe',
  'Sonar',
  'aufgedeckt',
  'durchgängig getarnt',
] as const) {
  it(`Wiedergabe und Karte stimmen in beiden Richtungen überein (${mode})`, () => {
    const deep = { col: 3, row: 1 }
    const shallow = { col: 4, row: 1 }
    for (const [from, target] of [
      [deep, shallow],
      [shallow, deep],
    ] as const) {
      const map = Array<string>(4).fill('.~~~~~~~~~')
      if (mode !== 'durchgängig getarnt') map[1] = '.~~~s~~~~~'
      const state = makeState({
        map,
        cities: cities(),
        units: [
          unit('k', mode === 'Sonar' ? 'tauchboot' : 'kanonenboot', 'p1', 3, 2),
          unit('sub', 'tauchboot', 'p2', from.col, from.row),
        ],
      })
      state.seat = 1
      if (mode === 'aufgedeckt') find(state, 'sub').revealedTo = ['p1']
      const visible = (s: GameState) => projectView(s, 'p1').units.some((u) => u.id === 'sub')
      const expected = [from, target].filter(
        (p) =>
          mode === 'Sonar' ||
          mode === 'aufgedeckt' ||
          (mode === 'Wechsel der Wassertiefe' && p === shallow),
      )
      expect(visible(state)).toBe(expected.includes(from))
      const s = applyCommand(state, 'p2', { type: 'move', unitId: 'sub', target }, now).state
      expect(find(s, 'sub')).toMatchObject(target)
      expect(visible(s)).toBe(expected.includes(target))
      const replay = projectView(endTurn(s, now), 'p1').replay.flatMap((e) => e.path)
      expect.soft(replay, `Spalte ${from.col} → ${target.col}`).toEqual(expected)
    }
  })
}

it('Ein Angriff aus der Tarnung bleibt in der Wiedergabe verborgen', () => {
  const map = Array<string>(4).fill('.~~~~~~~~~')
  map[2] = '.~~s~~~~~~'
  const state = makeState({
    map,
    cities: cities(),
    units: [
      unit('k', 'frachter', 'p1', 3, 2),
      unit('zeuge', 'kanonenboot', 'p1', 4, 2),
      unit('sub', 'tauchboot', 'p2', 3, 0),
    ],
  })
  state.seat = 1
  const s = applyCommand(
    state,
    'p2',
    { type: 'attack', unitId: 'sub', target: { unitId: 'k' } },
    now,
  ).state
  const sub = s.units.find((u) => u.id === 'sub')
  const replay = projectView(endTurn(s, now), 'p1').replay
  // Only a submarine that moved onto the shallows of its victim is seen
  if (sub?.row === 2) expect(replay.flatMap((e) => e.path)).toEqual([{ col: 3, row: 2 }])
  else expect(replay).toEqual([])
})
