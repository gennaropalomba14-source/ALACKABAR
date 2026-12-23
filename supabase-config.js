// Configurazione pubblica del client ALACKABAR.
// La publishable key è progettata per essere usata nel browser.
// La sicurezza dei dati è affidata alle policy RLS di Supabase.
const ALACK_SUPABASE_URL = "https://xelzlvbubdijzvqfsxmz.supabase.co";
const ALACK_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_eBIZJyiVU34Fe8xAcgBveg_l2Kuqq8i";

window.supabaseClient = window.supabase.createClient(
  ALACK_SUPABASE_URL,
  ALACK_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);
