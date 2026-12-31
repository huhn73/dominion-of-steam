import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { applyCommand, projectView, seedDemo } from '@dos/shared/engine'
import { hexToPixel } from './components/hex'
import { Spielfeld } from './components'
import type { HexCoord, SpielfeldUndZuegeProps as Props } from './types'

// Aus Olis Tests zu #6, #7 und #8, ergänzt um die umgesetzte Bedienung
function demo() {
  const state = seedDemo()
  state.phase = 'yourTurn'
  return state
}
const view = () => projectView(demo(), 'p1')
const board = (patch: Partial<Props> = {}) => render(<Spielfeld {...view()} {...patch} />)
const button = (name: RegExp | string) => screen.getByRole('button', { name })
function tap(c: HexCoord) {
  const map = screen.getByRole('application', { name: 'Spielkarte' })
  const { x, y } = hexToPixel(c)
  const p = { clientX: x, clientY: y, pointerId: 1, button: 0 }
  fireEvent.pointerDown(map, p)
  fireEvent.pointerUp(map, p)
}

describe('Liste der Einheiten ohne Befehl (#6)', () => {
  const list = () => screen.queryByRole('region', { name: 'Einheiten ohne Befehl' })
  const names = () =>
    within(within(list()!).getByRole('list'))
      .getAllByRole('button')
      .map((b) => b.textContent)
  const openList = () => fireEvent.click(button('Einheiten ohne Befehl'))

  it('zeigt dieselben Einheiten wie der Zähler und filtert nach Luft mit Treibstoff', () => {
    const onSelectUnit = vi.fn()
    board({ onSelectUnit })
    expect(button(/Nächste/)).toHaveTextContent('5')
    openList()
    expect(names()).toHaveLength(5)
    fireEvent.click(button(/^Luft/))
    expect(names()).toEqual([expect.stringMatching(/Doppeldecker.*6\/12/)])
    fireEvent.click(button(/Doppeldecker/))
    expect(onSelectUnit).toHaveBeenLastCalledWith('u8')
    expect(screen.getByRole('region', { name: 'Einheit Doppeldecker' })).toBeInTheDocument()
    expect(list()).not.toBeInTheDocument()
  })

  it('stellt Flugzeuge mit wenig Treibstoff nach vorn', () => {
    const v = view()
    const plane = v.units.find((u) => u.id === 'u8')!
    board({ ...v, units: [...v.units, { ...plane, id: 'leer', fuel: 2 }] })
    openList()
    fireEvent.click(button(/^Luft/))
    expect(names()).toEqual([expect.stringContaining('2/12'), expect.stringContaining('6/12')])
  })

  it('zieht nach einem Befehl mit dem Zähler nach und behält den Filter', () => {
    const { rerender } = board()
    openList()
    fireEvent.click(button(/^Luft/))
    fireEvent.click(button(/Doppeldecker/))
    const after = applyCommand(demo(), 'p1', { type: 'sentry', unitId: 'u8' }).state
    rerender(<Spielfeld {...projectView(after, 'p1')} />)
    expect(button(/Nächste/)).toHaveTextContent('4')
    openList()
    expect(list()).toHaveTextContent('Hier haben alle Einheiten ihre Befehle.')
    fireEvent.click(button(/^Alle/))
    expect(names()).toHaveLength(4)
  })

  it('schließt mit Esc, N springt weiter zur nächsten Einheit', () => {
    const onSelectUnit = vi.fn()
    board({ onSelectUnit })
    openList()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(list()).not.toBeInTheDocument()
    openList()
    fireEvent.keyDown(window, { key: 'n' })
    expect(onSelectUnit).toHaveBeenLastCalledWith('u1')
    expect(list()).not.toBeInTheDocument()
  })

  it('ist im Gegnerzug gesperrt', () => {
    const v = view()
    board({ ...v, match: { ...v.match, phase: 'waiting' } })
    expect(button('Einheiten ohne Befehl')).toBeDisabled()
  })
})

describe('Halt durch Gelände in der Routenvorschau (#7)', () => {
  const from = { col: 3, row: 4 }
  const middle = { col: 4, row: 4 }
  const to = { col: 5, row: 4 }
  /** Ein Landstreifen aus drei Feldern im Meer, in der Mitte das Gelände `code` */
  function route(
    code: string,
    { kind = 'panzerwagen', city = false, moves = 2, unknown = false, target = to } = {},
  ) {
    const v = view()
    const onSetGoto = vi.fn()
    const onMoveUnit = vi.fn()
    const { container } = board({
      ...v,
      map: {
        ...v.map,
        width: 10,
        height: 9,
        terrain: '~'.repeat(43) + '.' + code + '.' + '~'.repeat(44),
        visibility: 'v'.repeat(44) + (unknown ? 'u' : 'v') + 'v'.repeat(45),
      },
      cities: city ? [{ ...v.cities[0]!, ...middle }] : [],
      units: [
        {
          ...v.units.find((u) => u.unitTypeId === kind)!,
          ...from,
          order: { type: 'none' },
          movesLeft: moves,
          needsOrders: true,
        },
      ],
      combatPreviews: [],
      onSetGoto,
      onMoveUnit,
    })
    tap(from)
    tap(target)
    const march = container.querySelector('polyline.dos-march')?.parentElement
    return {
      markers: [...(march?.querySelectorAll('text') ?? [])].map((el) => el.textContent),
      halt: screen.queryByRole('button', { name: /hier die Bewegung/ }),
      onSetGoto,
      onMoveUnit,
    }
  }

  it.each([
    ['f', 'Der Wald beendet'],
    ['h', 'Die Hügel beenden'],
    ['m', 'Das Gebirge beendet'],
  ])('nennt den Grund beim Antippen und per Tastatur (%s, %s)', (code, text) => {
    const { markers, halt, onSetGoto, onMoveUnit } = route(code)
    expect(markers).toEqual(['1', '2'])
    // Das Symbol gehört nicht zum Feld: kein neuer Weg, kein Marschbefehl
    fireEvent.pointerDown(halt!, { pointerId: 1, button: 0 })
    fireEvent.pointerUp(halt!, { pointerId: 1, button: 0 })
    fireEvent.click(halt!)
    expect(screen.getByRole('status')).toHaveTextContent(text)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    fireEvent.keyDown(halt!, { key: ' ' })
    expect(screen.getByRole('status')).toHaveTextContent(text)
    expect(onSetGoto).not.toHaveBeenCalled()
    expect(onMoveUnit).not.toHaveBeenCalled()
    tap(to)
    expect(onSetGoto).toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('erklärt den Halt auch, wenn das Ziel selbst im Wald liegt', () => {
    expect(route('f', { target: middle }).halt).toBeInTheDocument()
  })

  it.each([
    ['in einer Stadt', { city: true }, ['1']],
    ['für Grenadiere', { kind: 'grenadiere', moves: 1 }, ['1', '2']],
    ['beim letzten Bewegungspunkt', { moves: 1 }, ['1', '2']],
    ['ohne bekanntes Gelände', { unknown: true }, []],
  ])('zeigt %s keinen Hinweis', (_fall, options, expected) => {
    const { markers, halt } = route('f', options)
    expect(markers).toEqual(expected)
    expect(halt).not.toBeInTheDocument()
  })
})

describe('Wiedergabe steuern (#8)', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const wait = (ms: number) => {
    // In kleinen Schritten, damit jeder Schritt der Wiedergabe seinen eigenen Timer stellt
    for (let i = 0; i < ms; i += 100) act(() => void vi.advanceTimersByTime(100))
  }

  /** Bewegung, Bewegung, (unsichtbarer Angriff,) Angriff, Bewegung, Eroberung */
  function replay() {
    const s = seedDemo()
    s.log = [0, 0, 1, 1, 0, 2].map((i, k) => {
      const l = s.log[i]!
      return { ...l, seq: k + 1, seenBy: k === 2 ? {} : l.seenBy }
    })
    const v = projectView(s, 'p1')
    expect(v.replay.map((r) => r.action)).toEqual(['move', 'move', 'attack', 'move', 'capture'])
    const onSkipReplay = vi.fn()
    return { v, onSkipReplay, ...board({ ...v, onSkipReplay }) }
  }
  const fight = () => button('Nächstes Gefecht')

  it('springt nur zu sichtbaren Gefechten und endet mit „Überspringen“', () => {
    const { onSkipReplay } = replay()
    fireEvent.click(fight())
    expect(screen.getByText('3/5')).toBeInTheDocument()
    fireEvent.click(fight())
    expect(screen.getByText('5/5')).toBeInTheDocument()
    expect(fight()).toBeDisabled()
    expect(onSkipReplay).not.toHaveBeenCalled()
    fireEvent.click(button('Überspringen'))
    expect(onSkipReplay).toHaveBeenCalledTimes(1)
  })

  it('hält die Szene an und setzt dort fort, ein Sprung läuft weiter', () => {
    const { v, onSkipReplay, rerender } = replay()
    fireEvent.click(button('Pause'))
    wait(20_000)
    expect(screen.getByText('1/5')).toBeInTheDocument()
    // Ein neuer Stand vom Server ändert daran nichts
    rerender(<Spielfeld {...structuredClone(v)} onSkipReplay={onSkipReplay} />)
    wait(5_000)
    expect(screen.getByText('1/5')).toBeInTheDocument()
    fireEvent.click(button('Fortsetzen'))
    wait(v.replay[0]!.path.length * 500 + 1100)
    expect(screen.getByText('2/5')).toBeInTheDocument()
    fireEvent.click(button('Pause'))
    fireEvent.click(fight())
    expect(button('Pause')).toBeInTheDocument()
    wait(60_000)
    expect(onSkipReplay).toHaveBeenCalled()
  })

  it('beginnt jede neue Wiedergabe vorn und ohne Pause', () => {
    const { v, onSkipReplay, rerender } = replay()
    fireEvent.click(fight())
    fireEvent.click(button('Pause'))
    rerender(
      <Spielfeld {...v} match={{ ...v.match, phase: 'yourTurn' }} onSkipReplay={onSkipReplay} />,
    )
    rerender(<Spielfeld {...v} onSkipReplay={onSkipReplay} />)
    expect(screen.getByText('1/5')).toBeInTheDocument()
    expect(button('Pause')).toBeInTheDocument()
  })
})

it('beginnt auch die nächste Runde vorn, wenn die Wiedergabe durchgelaufen ist', () => {
  vi.useFakeTimers()
  try {
    const v = projectView(seedDemo(), 'p1')
    const onSkipReplay = vi.fn()
    const { rerender } = board({ ...v, onSkipReplay })
    for (let i = 0; i < 400 && !onSkipReplay.mock.calls.length; i++)
      act(() => void vi.advanceTimersByTime(200))
    expect(onSkipReplay).toHaveBeenCalledTimes(1)
    rerender(
      <Spielfeld {...v} match={{ ...v.match, phase: 'yourTurn' }} onSkipReplay={onSkipReplay} />,
    )
    rerender(<Spielfeld {...v} onSkipReplay={onSkipReplay} />)
    expect(screen.getByText(`1/${v.replay.length}`)).toBeInTheDocument()
    expect(onSkipReplay).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})
