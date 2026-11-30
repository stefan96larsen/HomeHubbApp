import { useState } from 'react'
import type { ModuleProps } from '../../core/module'
import { Button, Card, Chips, Icon, IconButton, NavRow, Sheet, SortableList, TextInput } from '../../ui'
import { useStoreSettings } from './useStoreSettings'

type Open = 'route' | 'categories' | 'stores' | null

/**
 * Shopping's part of Settings: one compact card with three rows. Each opens its own sheet,
 * so the long lists (walking order, categories, stores) only take room when you work on them.
 */
export function ShoppingSettings({ householdId }: ModuleProps) {
  const s = useStoreSettings(householdId)
  const [open, setOpen] = useState<Open>(null)
  // Offline before the first load: say so instead of "0 butikker", which looks like lost data.
  const offline = !!s.error && s.stores.length === 0
  const plural = (n: number, one: string, many: string) => (offline ? 'Offline' : `${n} ${n === 1 ? one : many}`)

  return (
    <>
      <Card title="Indkøb" flush>
        <NavRow icon="route" label="Rækkefølge i butikken" value={offline ? 'Offline' : s.store?.name} onClick={() => setOpen('route')} />
        <NavRow
          icon="grip"
          label="Kategorier"
          value={plural(s.ordered.length, 'kategori', 'kategorier')}
          onClick={() => setOpen('categories')}
        />
        <NavRow icon="basket" label="Butikker" value={plural(s.stores.length, 'butik', 'butikker')} onClick={() => setOpen('stores')} />
      </Card>

      {open === 'route' && (
        <Sheet title="Rækkefølge i butikken" tall onClose={() => setOpen(null)}>
          {s.error && <p className="error small">{s.error}</p>}
          <Chips
            label="Butik"
            layout="wrap"
            value={s.store?.id ?? null}
            onChange={s.setStoreId}
            options={s.stores.map((st) => ({ value: st.id, label: st.name }))}
          />
          <p className="muted small">Træk i ≡, så afdelingerne står i den rækkefølge, du går rundt i butikken.</p>
          <SortableList
            label={`Afdelinger i ${s.store?.name ?? 'butikken'}`}
            items={s.ordered}
            getKey={(c) => c.id}
            getLabel={(c) => c.name}
            onReorder={(list) => void s.reorder(list.map((c) => c.id))}
            renderItem={(c, i) => (
              <>
                <span className="shopping-route__step">{i + 1}</span>
                <span className="shopping-route__name">{c.name}</span>
              </>
            )}
          />
        </Sheet>
      )}

      {open === 'categories' && <CategoriesSheet s={s} onClose={() => setOpen(null)} />}
      {open === 'stores' && <StoresSheet s={s} onClose={() => setOpen(null)} />}
    </>
  )
}

type StoreSettings = ReturnType<typeof useStoreSettings>

/** Rename, add or delete the household's categories (they are shared by every store). */
function CategoriesSheet({ s, onClose }: { s: StoreSettings; onClose: () => void }) {
  const [name, setName] = useState('')
  return (
    <Sheet
      title="Kategorier"
      tall
      onClose={onClose}
      toolbar={
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            void s.addCategory(name).then((ok) => ok && setName(''))
          }}
        >
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ny kategori"
            aria-label="Ny kategori"
            maxLength={40}
          />
          <Button type="submit" disabled={!name.trim()}>
            Tilføj
          </Button>
        </form>
      }
    >
      {s.error && <p className="error small">{s.error}</p>}
      <ul className="shopping-stores">
        {s.ordered.map((c) => (
          <li key={c.id}>
            <input
              className="shopping-cats__name"
              defaultValue={c.name}
              maxLength={40}
              aria-label={`Navn på ${c.name}`}
              enterKeyHint="done"
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={(e) => void s.renameCategory(c, e.target.value)}
            />
            <IconButton
              label={`Slet ${c.name}`}
              onClick={() => {
                if (window.confirm(`Slet kategorien "${c.name}"? Varer i den bliver uden kategori.`)) void s.removeCategory(c)
              }}
            >
              <Icon name="trash" size={18} />
            </IconButton>
          </li>
        ))}
      </ul>
      <p className="muted tiny">Tryk på et navn for at rette det. Ændringer gælder for alle butikker.</p>
    </Sheet>
  )
}

/** The shops the family uses; each has its own walking order. */
function StoresSheet({ s, onClose }: { s: StoreSettings; onClose: () => void }) {
  const [name, setName] = useState('')
  return (
    <Sheet
      title="Butikker"
      onClose={onClose}
      toolbar={
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            void s.addStore(name).then((ok) => ok && setName(''))
          }}
        >
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ny butik, fx Lidl"
            aria-label="Ny butik"
            maxLength={40}
          />
          <Button type="submit" disabled={!name.trim()}>
            Tilføj
          </Button>
        </form>
      }
    >
      {s.error && <p className="error small">{s.error}</p>}
      <ul className="shopping-stores">
        {s.stores.map((st) => (
          <li key={st.id}>
            <span className="spacer">{st.name}</span>
            {s.stores.length > 1 && (
              <IconButton
                label={`Fjern ${st.name}`}
                onClick={() => {
                  if (window.confirm(`Fjern butikken "${st.name}"?`)) void s.removeStore(st)
                }}
              >
                <Icon name="trash" size={18} />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
      <p className="muted tiny">En ny butik starter med samme rækkefølge som den, der er valgt under "Rækkefølge i butikken".</p>
    </Sheet>
  )
}
