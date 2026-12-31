import { Fuel, X } from 'lucide-react'
import type { Unit, UnitType } from '../types'
import { UnitIcon } from './unitIcons'
import { useT } from '../../../i18n'

export type UnitFilter = 'all' | UnitType['domain']
const FILTERS: UnitFilter[] = ['all', 'land', 'sea', 'air']

interface EinheitenlisteProps {
  /** Own units without orders, in the order of „Nächste Einheit“ */
  units: { unit: Unit; type: UnitType | undefined }[]
  filter: UnitFilter
  onFilter: (filter: UnitFilter) => void
  onSelect: (unitId: string) => void
  onClose: () => void
}

/** All units that still need orders, by land, sea and air; aircraft low on fuel come first */
export function Einheitenliste({ units, filter, onFilter, onSelect, onClose }: EinheitenlisteProps) {
  const t = useT()
  const matching = (f: UnitFilter) => (f === 'all' ? units : units.filter((u) => u.type?.domain === f))
  const shown =
    filter === 'air'
      ? [...matching('air')].sort((a, b) => (a.unit.fuel ?? Infinity) - (b.unit.fuel ?? Infinity))
      : matching(filter)
  return (
    <section
      id="dos-pending-list"
      aria-label={t('board.pendingList.title')}
      className="flex max-h-[min(24rem,60vh)] flex-col rounded-xl border border-stone-300 bg-white/95 text-stone-900 shadow-2xl backdrop-blur dark:border-stone-700 dark:bg-stone-900/95 dark:text-stone-100"
    >
      <header className="flex items-center justify-between gap-2 pl-4 pr-1 pt-1">
        <h2 className="font-['Big_Shoulders_Display'] text-lg font-black uppercase tracking-wider">
          {t('board.pendingList.title')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('board.close')}
          className="flex size-11 shrink-0 items-center justify-center rounded text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
        >
          <X className="size-5" />
        </button>
      </header>
      <div role="group" aria-label={t('board.pendingList.filter')} className="flex gap-1 px-3 pb-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => onFilter(f)}
            className={`min-h-10 flex-1 whitespace-nowrap rounded-md border px-1 text-sm font-semibold ${
              filter === f
                ? 'border-amber-500 bg-amber-100 dark:bg-amber-950'
                : 'border-stone-300 hover:border-teal-500 dark:border-stone-600'
            }`}
          >
            {f === 'all' ? t('board.pendingList.all') : t(`compendium.domain.${f}`)}{' '}
            <span className="font-['IBM_Plex_Mono'] text-xs font-normal text-stone-500 dark:text-stone-400">{matching(f).length}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul className="min-h-0 flex-1 overflow-y-auto border-t border-stone-200 p-1 dark:border-stone-800">
          {shown.map(({ unit, type }) => (
            <li key={unit.id}>
              <button
                type="button"
                onClick={() => onSelect(unit.id)}
                className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm hover:bg-amber-100/70 dark:hover:bg-stone-800"
              >
                <UnitIcon unitTypeId={unit.unitTypeId} domain={type?.domain} className="size-5 shrink-0 text-stone-500" />
                <span className="min-w-0 flex-1 truncate font-semibold">{type?.name ?? unit.unitTypeId}</span>
                {type?.range != null && unit.fuel != null && (
                  <span
                    aria-label={t('board.pendingList.fuel', { fuel: unit.fuel, range: type.range })}
                    className={`flex items-center gap-1 font-['IBM_Plex_Mono'] text-xs ${
                      unit.fuel <= type.range / 2 ? 'text-rose-700 dark:text-rose-400' : ''
                    }`}
                  >
                    <Fuel className="size-4" /> {unit.fuel}/{type.range}
                  </span>
                )}
                <span className="font-['IBM_Plex_Mono'] text-xs text-stone-500 dark:text-stone-400">
                  {unit.col},{unit.row}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-stone-200 px-4 py-3 text-sm text-stone-500 dark:border-stone-800 dark:text-stone-400">
          {t('board.pendingList.empty')}
        </p>
      )}
    </section>
  )
}
