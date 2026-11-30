/* HikeDex settings.
   The Supabase "publishable" (or "anon public") key is MEANT to be public — it's
   safe in this file. The database's security rules decide what it can do.
   NEVER put the "secret" / "service_role" key or your database password here. */
window.HIKEDEX_CONFIG = {
  supabaseUrl: 'YOUR_SUPABASE_URL',
  supabaseKey: 'YOUR_SUPABASE_PUBLISHABLE_KEY'
};
