// Sends a push notification to the OTHER full members (not helpers) of the caller's household.
// The caller must be signed in and a member of that household; only the short message text is sent.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'content-type': 'application/json' } });

webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')!, Deno.env.get('VAPID_PUBLIC')!, Deno.env.get('VAPID_PRIVATE')!);
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || (() => { try { return Object.values(JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'))[0] as string; } catch { return ''; } })();
const admin = createClient(Deno.env.get('SUPABASE_URL')!, secret, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method === 'GET') { const { error } = await admin.from('push_subs').select('endpoint', { count: 'exact', head: true }); return json({ ready: !!secret && !error }); }
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: 'auth' }, 401);
    const { household_id, body } = await req.json();
    const text = String(body || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    if (!text || !/^[0-9a-f-]{36}$/i.test(String(household_id))) return json({ error: 'input' }, 400);
    const { data: mem } = await admin.from('household_members').select('user_id,role').eq('household_id', household_id);
    if (!mem?.some((m) => m.user_id === user.id)) return json({ error: 'forbidden' }, 403);
    // helpers do not get household news: it can mention money and other people's chores
    const others = mem.filter((m) => m.user_id !== user.id && m.role !== 'helper').map((m) => m.user_id);
    if (!others.length) return json({ sent: 0 });
    const { data: subs } = await admin.from('push_subs').select('endpoint,p256dh,auth').eq('household_id', household_id).in('user_id', others);
    const payload = JSON.stringify({ title: 'Household Tracker', body: text, tag: 'hh-' + household_id });
    let sent = 0;
    await Promise.all((subs || []).map(async (s) => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, urgency: 'normal' }); sent++; }
      catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await admin.from('push_subs').delete().eq('endpoint', s.endpoint); }
    }));
    return json({ sent });
  } catch (e) {
    return json({ error: 'failed', detail: String(e).slice(0, 200) }, 500);
  }
});
