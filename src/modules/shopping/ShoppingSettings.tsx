import { useState } from 'react'
import type { ModuleProps } from '../../core/module'
import { Button, Card, Chips, Icon, IconButton, TextInput } from '../../ui'
import { useStoreSettings } from './useStoreSettings'

/** Shopping's cards on the Settings screen: store walking order and the list of stores. */
export function ShoppingSettings({ householdId }: ModuleProps) {
  const s = useStoreSettings(householdId)
  const [newCat, setNewCat] = useState('')
  const [newStore, setNewStore] = useState('')

  return (
    <>
      <Card title="Rækkefølge i butikken" hint="Vælg en butik, og sæt kategorierne i den rækkefølge, du går rundt i den.">
        {s.error && <p className="error small">{s.error}</p>}
        <Chips
          label="Butik"
          layout="wrap"
          value={s.store?.id ?? null}
          onChange={s.setStoreId}
          options={s.stores.map((st) => ({ value: st.id, label: st.name }))}
        />
        <ul className="shopping-cats">
          {s.ordered.map((c, i) => (
            <li key={c.id}>
              <input
                className="shopping-cats__name"
                defaultValue={c.name}
                maxLength={40}
                aria-label="Kategoriens navn"
                onBlur={(e) => void s.renameCategory(c, e.target.value)}
              />
              <IconButton label={`Flyt ${c.name} op`} disabled={i === 0} onClick={() => void s.move(i, -1)}>
                <Icon name="arrow-up" size={18} />
              </IconButton>
              <IconButton label={`Flyt ${c.name} ned`} disabled={i === s.ordered.length - 1} onClick={() => void s.move(i, 1)}>
                <Icon name="arrow-down" size={18} />
              </IconButton>
              <IconButton
                label={`Slet ${c.name}`}
                onClick={() => {
                  if (window.confirm(`Slet kategorien "${c.name}"? Varer i den bliver uden kategori.`)) void s.removeCategory(c)
                }}
              >
                <Icon name="close" size={18} />
              </IconButton>
            </li>
          ))}
        </ul>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            void s.addCategory(newCat).then((ok) => ok && setNewCat(''))
          }}
        >
          <TextInput
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            placeholder="Ny kategori"
            aria-label="Ny kategori"
            maxLength={40}
          />
          <Button type="submit">Tilføj</Button>
        </form>
        <p className="muted tiny">Et nyt navn eller en slettet kategori gælder for alle butikker.</p>
      </Card>

      <Card title="Butikker">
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
                  <Icon name="close" size={18} />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            void s.addStore(newStore).then((ok) => ok && setNewStore(''))
          }}
        >
          <TextInput
            value={newStore}
            onChange={(e) => setNewStore(e.target.value)}
            placeholder="Ny butik, fx Lidl"
            aria-label="Ny butik"
            maxLength={40}
          />
          <Button type="submit">Tilføj</Button>
        </form>
      </Card>
    </>
  )
}
