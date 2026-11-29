import { useState } from 'react'
import type { ModuleProps } from '../../core/module'
import { Button, Card, Chips, IconButton, TextInput } from '../../ui'
import { useStoreSettings } from './useStoreSettings'

/** Shopping's cards on the Settings screen: store walking order and the list of stores. */
export function ShoppingSettings({ householdId }: ModuleProps) {
  const s = useStoreSettings(householdId)
  const [newCat, setNewCat] = useState('')
  const [newStore, setNewStore] = useState('')

  return (
    <>
      <Card title="Store layouts" hint="Pick a store and put the categories in the order you walk through it.">
        {s.error && <p className="error small">{s.error}</p>}
        <Chips
          label="Store"
          layout="wrap"
          value={s.store?.id ?? null}
          onChange={s.setStoreId}
          options={s.stores.map((st) => ({ value: st.id, label: st.name }))}
        />
        <ul className="shopping-cats">
          {s.ordered.map((c, i) => (
            <li key={c.id}>
              <input
                className="shopping-cats__emoji"
                defaultValue={c.emoji}
                maxLength={4}
                aria-label="Emoji"
                onBlur={(e) => void s.renameCategory(c, 'emoji', e.target.value)}
              />
              <input
                className="shopping-cats__name"
                defaultValue={c.name}
                maxLength={40}
                aria-label="Category name"
                onBlur={(e) => void s.renameCategory(c, 'name', e.target.value)}
              />
              <IconButton label="Move up" disabled={i === 0} onClick={() => void s.move(i, -1)}>
                ↑
              </IconButton>
              <IconButton label="Move down" disabled={i === s.ordered.length - 1} onClick={() => void s.move(i, 1)}>
                ↓
              </IconButton>
              <IconButton
                label={`Delete ${c.name}`}
                onClick={() => {
                  if (window.confirm(`Delete the category "${c.name}"? Items in it become uncategorised.`)) void s.removeCategory(c)
                }}
              >
                ×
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
          <TextInput value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="New category" maxLength={40} />
          <Button type="submit">Add</Button>
        </form>
        <p className="muted small">Renaming or deleting a category changes it for every store.</p>
      </Card>

      <Card title="Stores">
        <ul className="shopping-stores">
          {s.stores.map((st) => (
            <li key={st.id}>
              <span className="spacer">{st.name}</span>
              {s.stores.length > 1 && (
                <IconButton
                  label={`Remove ${st.name}`}
                  onClick={() => {
                    if (window.confirm(`Remove the store "${st.name}"?`)) void s.removeStore(st)
                  }}
                >
                  ×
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
          <TextInput value={newStore} onChange={(e) => setNewStore(e.target.value)} placeholder="New store, e.g. Lidl" maxLength={40} />
          <Button type="submit">Add</Button>
        </form>
      </Card>
    </>
  )
}
