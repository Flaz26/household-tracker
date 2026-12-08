// Looks up a barcode on UPCitemdb's free trial endpoint (no key, about 100 lookups a day shared by everyone).
// Browsers can't call UPCitemdb directly (no CORS), so the app asks this function. Signed-in users only.
// Answers {found:false} for anything unknown or rate-limited, so the app quietly falls back to "type the name once".
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'content-type': 'application/json' } });
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || (() => { try { return Object.values(JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'))[0] as string; } catch { return ''; } })();
const admin = createClient(Deno.env.get('SUPABASE_URL')!, secret, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: 'auth' }, 401);
    const { code } = await req.json();
    if (!/^\d{8,14}$/.test(String(code))) return json({ error: 'input' }, 400);
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch('https://api.upcitemdb.com/prod/trial/lookup?upc=' + code, { signal: ctl.signal, headers: { accept: 'application/json' } });
    clearTimeout(timer);
    if (!r.ok) return json({ found: false }); // 429 (limit reached), 404, etc.
    const j = await r.json();
    const it = j?.items?.[0];
    if (!it?.title) return json({ found: false });
    return json({ found: true, title: String(it.title).slice(0, 80), brand: String(it.brand || '').slice(0, 40), qty: String(it.size || '').slice(0, 30), category: String(it.category || '').slice(0, 120) });
  } catch { return json({ found: false }); }
});
