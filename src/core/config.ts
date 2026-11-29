// The publishable key is designed to be public: it ships inside the app anyway,
// and Row Level Security in the database decides what each user may see.
// Never put the service_role / secret key here.
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? 'https://wxhxahlpatcsiteurcza.supabase.co'

export const SUPABASE_PUBLISHABLE_KEY: string =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_pgvWLnbTIQ7DciivttyODA_oB0RVaPw'
