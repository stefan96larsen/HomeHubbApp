// Made-up family for the screenshot harness (scripts/shots.mjs). The repo is public: never put real names or data here.
// Dates are written relative to the harness's frozen clock (NOW), so every run renders the same screens.

/** Wednesday 11 March 2026, 16:30 in Copenhagen: an ordinary weekday, no holiday decoration (December has hats). */
export const NOW = '2026-03-11T16:30:00+01:00'

const HH = '00000000-0000-4000-8000-0000000000aa'
export const ME = '00000000-0000-4000-8000-000000000001'
const PARTNER = '00000000-0000-4000-8000-000000000002'
const CHILD = '00000000-0000-4000-8000-000000000003'

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
/** Local day `offset` days from NOW, "YYYY-MM-DD". */
const day = (offset) => {
  const d = new Date(Date.UTC(2026, 2, 11 + offset))
  return d.toISOString().slice(0, 10)
}
/** A timestamp `minutes` before NOW. */
const ago = (minutes) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString()

const household = { id: HH, name: 'Familien Testesen' }
const members = [
  {
    user_id: ME,
    household_id: HH,
    display_name: 'Ida',
    color: '#e07a5f',
    role: 'admin',
    figure_sex: 'kvinde',
    birth_year: 1988,
    created_at: ago(90000),
  },
  {
    user_id: PARTNER,
    household_id: HH,
    display_name: 'Jens',
    color: '#3d85c6',
    role: 'admin',
    figure_sex: 'mand',
    birth_year: 1986,
    created_at: ago(89000),
  },
  {
    user_id: CHILD,
    household_id: HH,
    display_name: 'Otto',
    color: '#6aa84f',
    role: 'member',
    figure_sex: 'mand',
    birth_year: 2016,
    created_at: ago(88000),
  },
]

const cat = (n, name, emoji, sort) => ({ id: id(100 + n), household_id: HH, name, emoji, sort_order: sort })
const categories = [
  cat(1, 'Frugt og grønt', '🥕', 10),
  cat(2, 'Mejeri', '🥛', 20),
  cat(3, 'Brød', '🍞', 30),
  cat(4, 'Kød og fisk', '🐟', 40),
  cat(5, 'Kolonial', '🥫', 50),
  cat(6, 'Husholdning', '🧻', 60),
]
const C = Object.fromEntries(categories.map((c) => [c.name, c.id]))

const stores = [
  { id: id(201), household_id: HH, name: 'Netto', category_order: [C['Brød'], C['Frugt og grønt'], C['Mejeri']], sort_order: 10 },
  { id: id(202), household_id: HH, name: 'Rema', category_order: [], sort_order: 20 },
]

let itemN = 300
const item = (name, category, extra = {}) => ({
  id: id(itemN++),
  household_id: HH,
  name,
  quantity: null,
  note: null,
  category_id: C[category] ?? null,
  store_id: null,
  added_by: PARTNER,
  checked: false,
  checked_by: null,
  checked_at: null,
  meal_tag: null,
  from_meal: false,
  created_at: ago(600 - itemN),
  updated_at: ago(600 - itemN),
  ...extra,
})
const shopping_items = [
  item('Bananer', 'Frugt og grønt', { quantity: '6 stk' }),
  item('Agurk', 'Frugt og grønt'),
  item('Gulerødder', 'Frugt og grønt', { quantity: '1 kg' }),
  item('Letmælk', 'Mejeri', { quantity: '2 l', added_by: ME }),
  item('Skyr', 'Mejeri', { note: 'vanilje' }),
  item('Rugbrød', 'Brød'),
  item('Laks', 'Kød og fisk', { quantity: '400 g' }),
  item('Pasta', 'Kolonial'),
  item('Opvasketabs', 'Husholdning', { store_id: stores[1].id }),
  item('Æbler', 'Frugt og grønt', { checked: true, checked_by: PARTNER, checked_at: ago(240) }),
  item('Smør', 'Mejeri', { checked: true, checked_by: PARTNER, checked_at: ago(239) }),
]

const item_history = shopping_items.map((i, n) => ({
  household_id: HH,
  name_key: i.name.toLowerCase(),
  name: i.name,
  category_id: i.category_id,
  use_count: 20 - n,
  last_used_at: ago(2000 + n),
}))
const favorites = ['Letmælk', 'Rugbrød', 'Bananer', 'Kaffe'].map((name, n) => ({
  id: id(400 + n),
  household_id: HH,
  name,
  name_key: name.toLowerCase(),
  sort_order: (n + 1) * 10,
}))
const item_defaults = [{ household_id: HH, name_key: 'letmælk', quantity: '2 l' }]

const payment_cards = [
  { id: id(501), household_id: HH, name: 'Fælleskort', is_default: true, sort_order: 10, created_at: ago(80000) },
  { id: id(502), household_id: HH, name: 'Idas kort', is_default: false, sort_order: 20, created_at: ago(79000) },
]

let lineN = 700
const receipt = (n, daysAgo, store, lines) => {
  const rid = id(600 + n)
  const rows = lines.map(([name, ore, category, quantity = null, unit = null], i) => ({
    id: id(lineN++),
    receipt_id: rid,
    position: i,
    name,
    raw_text: name.toUpperCase(),
    quantity,
    unit,
    amount_ore: ore,
    category_id: C[category] ?? null,
  }))
  return {
    id: rid,
    household_id: HH,
    store_id: stores.find((s) => s.name === store)?.id ?? null,
    store_name: store,
    bought_on: day(-daysAgo),
    total_ore: rows.reduce((sum, l) => sum + l.amount_ore, 0),
    created_at: ago(daysAgo * 1440),
    photo_paths: [],
    card_id: payment_cards[n % 2].id,
    lines: rows,
  }
}
const spending_receipts = [
  receipt(1, 1, 'Netto', [
    ['Letmælk', 1195, 'Mejeri', 1, 'l'],
    ['Rugbrød', 2200, 'Brød'],
    ['Bananer', 1800, 'Frugt og grønt', 6, 'stk'],
    ['Laks', 6995, 'Kød og fisk', 400, 'g'],
  ]),
  receipt(2, 4, 'Rema', [
    ['Pasta', 1200, 'Kolonial'],
    ['Tomater', 1500, 'Frugt og grønt'],
    ['Opvasketabs', 4500, 'Husholdning'],
  ]),
  receipt(3, 9, 'Netto', [
    ['Letmælk', 1195, 'Mejeri', 1, 'l'],
    ['Skyr', 1600, 'Mejeri'],
    ['Agurk', 900, 'Frugt og grønt'],
    ['Kyllingebryst', 5900, 'Kød og fisk'],
  ]),
  receipt(4, 20, 'Netto', [
    ['Letmælk', 1095, 'Mejeri', 1, 'l'],
    ['Rugbrød', 2000, 'Brød'],
    ['Æbler', 2400, 'Frugt og grønt'],
  ]),
  receipt(5, 38, 'Rema', [
    ['Pasta', 1100, 'Kolonial'],
    ['Hakket oksekød', 4900, 'Kød og fisk'],
    ['Smør', 2200, 'Mejeri'],
  ]),
]

const dish = (n, name, uses, ingredients, extra = {}) => ({
  id: id(800 + n),
  household_id: HH,
  name,
  use_count: uses,
  servings: 4,
  source_url: null,
  steps: [],
  ingredients: ingredients.map(([iname, quantity = null], i) => ({
    id: id(850 + n * 10 + i),
    position: i,
    name: iname,
    quantity,
    note: null,
  })),
  ...extra,
})
const meals_dishes = [
  dish(1, 'Laks med kartofler', 6, [['Laks', '400 g'], ['Kartofler', '1 kg'], ['Citron']], {
    steps: ['Kog kartoflerne.', 'Steg laksen 4 minutter på hver side.', 'Server med citron.'],
  }),
  dish(2, 'Pasta med kødsovs', 9, [['Pasta', '500 g'], ['Hakket oksekød', '500 g'], ['Hakkede tomater', '2 ds'], ['Løg']]),
  dish(3, 'Tarteletter', 2, [['Tarteletter', '8 stk'], ['Kylling'], ['Asparges']]),
]
const meals_plan = [
  { id: id(901), household_id: HH, day: day(0), dish_id: meals_dishes[0].id, contributions: [] },
  { id: id(902), household_id: HH, day: day(1), dish_id: meals_dishes[1].id, contributions: [] },
  { id: id(903), household_id: HH, day: day(3), dish_id: meals_dishes[2].id, contributions: [] },
]
const meals_staples = [{ household_id: HH, name_key: 'løg', at_home: true }]

const account = (n, name, owner_id) => ({
  id: id(990 + n),
  household_id: HH,
  name,
  owner_id,
  created_at: ago(60000 - n),
  updated_at: ago(60000 - n),
})
const economy_accounts = [account(1, 'Fælles', null), account(2, 'Ida', ME), account(3, 'Jens', PARTNER)]
const [SHARED, IDA, JENS] = economy_accounts.map((a) => a.id)

let ecoN = 1000
const eco = (kind, name, amount, every, start_on, extra = {}) => ({
  id: id(ecoN++),
  household_id: HH,
  account_id: SHARED,
  to_account_id: null,
  owner_id: null,
  member_id: null,
  kind,
  name,
  category: null,
  amount,
  every,
  start_on,
  end_on: null,
  varies: false,
  created_by: ME,
  created_at: ago(50000),
  updated_at: ago(50000),
  ...extra,
})
const economy_items = [
  eco('transfer', 'Til fælleskontoen', 1500000, 'month', '2025-01-25', { account_id: IDA, to_account_id: SHARED }),
  eco('transfer', 'Til fælleskontoen', 1500000, 'month', '2025-01-25', { account_id: JENS, to_account_id: SHARED }),
  eco('expense', 'Husleje', 1250000, 'month', '2025-01-01', { category: 'Bolig' }),
  eco('expense', 'El', 85000, 'month', '2025-01-15', { category: 'Bolig', varies: true }),
  eco('expense', 'Forsikringer', 420000, 'quarter', '2025-01-05', { category: 'Forsikring' }),
  eco('expense', 'Bilreparation', 380000, 'once', day(-6), { category: 'Transport' }),
  eco('income', 'Løn', 3200000, 'month', '2025-01-31', { account_id: IDA, owner_id: ME }),
  eco('expense', 'Mobil', 19900, 'month', '2025-01-10', { account_id: IDA, owner_id: ME, category: 'Abonnementer' }),
  eco('income', 'Løn', 3000000, 'month', '2025-01-31', { account_id: JENS, owner_id: PARTNER }),
]

let todoN = 1100
const todo = (name, extra = {}) => ({
  id: id(todoN++),
  household_id: HH,
  name,
  note: null,
  due_on: null,
  assignee_id: null,
  done: false,
  done_at: null,
  created_by: ME,
  created_at: ago(5000 - todoN),
  updated_at: ago(5000 - todoN),
  ...extra,
})
const todo_items = [
  todo('Skift pære på badeværelset', { due_on: day(1), assignee_id: PARTNER }),
  todo('Bestil tid til frisør', { due_on: day(6) }),
  todo('Rydde op i skuret', { note: 'Gamle maling kan afleveres på genbrugspladsen.' }),
  todo('Støvsuge bilen', { assignee_id: CHILD }),
  todo('Betale kontingent', { done: true, done_at: ago(1500) }),
]

/** Rows per table, as PostgREST would return them (the harness applies simple eq/in/is filters). */
export const TABLES = {
  households: [household],
  members,
  app_owners: [{ user_id: ME }],
  categories,
  stores,
  shopping_items,
  item_history,
  favorites,
  item_defaults,
  payment_cards,
  spending_receipts,
  meals_dishes,
  meals_plan,
  meals_staples,
  economy_accounts,
  economy_items,
  todo_items,
}

/** Drift og brug (public.app_stats, app owners): made-up numbers across made-up families. */
const app_stats = {
  today: day(0),
  db_bytes: 15_900_000,
  storage_bytes: 1_200_000,
  photos: 9,
  families: 3,
  people: 7,
  active_day: 4,
  active_week: 6,
  active_month: 7,
  keepalive_at: ago(660),
  items_since: day(-20),
  totals: { items: 412, receipts: 38, dishes: 24, recipes: 9, todos: 31, todos_done: 22, economy: 46 },
  today_counts: { receipts: 2, items: 14 },
  days: Array.from({ length: 20 }, (_, i) => ({ day: day(i - 20), active: [3, 4, 5, 4, 6][i % 5], db_bytes: 15_000_000 + i * 40_000 })),
  months: [
    { month: '2025-12', receipts: 4 },
    { month: '2026-01', receipts: 11 },
    { month: '2026-02', receipts: 15 },
    { month: '2026-03', receipts: 8 },
  ],
  tables: [
    { name: 'offers', bytes: 475_136 },
    { name: 'shopping_items', bytes: 155_648 },
    { name: 'economy_items', bytes: 131_072 },
    { name: 'spending_lines', bytes: 122_880 },
    { name: 'economy_accounts', bytes: 114_688 },
  ],
}

/** Answers to /rest/v1/rpc/<name> (other RPCs answer null). */
export const RPCS = { app_stats }

/** The stored login: a fake, unsigned token that only this harness's fake Supabase accepts. */
export function storedSession() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const exp = Math.floor(Date.parse(NOW) / 1000) + 10 * 365 * 86400
  const access_token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: ME, role: 'authenticated', aal: 'aal1', exp })}.x`
  return {
    access_token,
    refresh_token: 'shots-refresh',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    user: {
      id: ME,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'ida@example.invalid',
      app_metadata: { provider: 'email' },
      user_metadata: {},
      factors: [],
      created_at: ago(90000),
    },
  }
}
