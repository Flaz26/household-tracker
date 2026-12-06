// Reads a photo of a till slip with Gemini and returns the store, date, total and each item with a category.
// Only signed-in full members of the household may use it (not helpers), at most 40 slips a day each.
// The Gemini key stays on the server (secret GEMINI_API_KEY); the photo is not stored.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'content-type': 'application/json' } });
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || (() => { try { return Object.values(JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'))[0] as string; } catch { return ''; } })();
const admin = createClient(Deno.env.get('SUPABASE_URL')!, secret, { auth: { persistSession: false } });
const KEY = Deno.env.get('GEMINI_API_KEY') || '';
const MODELS = [Deno.env.get('GEMINI_MODEL') || 'gemini-flash-lite-latest', 'gemini-flash-latest'];
const DAILY = 40;

// keep in step with SPEND in index.html
const CATS: Record<string, string> = {
  'Groceries': 'food and non-alcoholic drinks for home',
  'Household': 'cleaning products, toilet paper, dishwashing, light bulbs, batteries, kitchenware',
  'Personal care': 'toiletries, toothpaste, soap, shampoo, deodorant, cosmetics, shaving',
  'Health': 'medicine, pharmacy, vitamins, doctor',
  'Baby & kids': 'nappies, baby food, formula, wipes, toys, school supplies',
  'Pets': 'pet food, cat litter, vet',
  'Alcohol': 'beer, cider, wine, spirits',
  'Eating out': 'restaurants, takeaways, coffee shops',
  'Fuel': 'petrol, diesel, car wash, parking, transport',
  'Clothing': 'clothes, shoes',
  'Home & garden': 'hardware, tools, garden, braai wood, charcoal, gas, repairs, furniture',
  'Entertainment': 'movies, games, books, outings, gifts, hobbies',
  'Bills': 'prepaid electricity, water, airtime, data, subscriptions, insurance',
  'Other': 'anything else',
};
const prompt = (today: string) => `You are reading a photo of a shop till slip (receipt) for a household budget app. Today is ${today}. Read every line carefully.
Reply with only JSON:
{"store": the shop name (brand and branch if shown) or null,
 "date": purchase date "YYYY-MM-DD" or null (slips may print DD/MM/YYYY or YYYY/MM/DD),
 "total": the final amount paid as a number: use the line such as TOTAL, BALANCE DUE, AMOUNT DUE or TO PAY. Never use VAT, subtotal, cash tendered, change, savings or card lines,
 "currency": symbol or code as printed or null,
 "items": every purchased line, in order, as {"name": short plain words with the brand and size, abbreviations written out (e.g. "Clover fresh milk 2 L"), "price": the amount charged for that line as a number (for weighed items the line total, not the price per kg; for "3 @ 10.00" the 30.00), "cat": one category name},
 "discounts": total of discount or savings lines as a positive number, or 0,
 "readable": true if the total is clearly legible}
Put discount or savings lines into "discounts", not into items. Ignore deposit returns, change and payment lines.
If the photo is not a till slip, reply {"readable": false}.
Categories (use exactly these names; pick the best fit for each item): ${JSON.stringify(CATS)}`;

const num = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^\d.-]/g, '')); return isFinite(n) ? Math.round(n * 100) / 100 : null; };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method === 'GET') return json({ ready: !!KEY && !!secret });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: 'auth' }, 401);
    const { household_id, image, today } = await req.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(household_id))) return json({ error: 'input' }, 400);
    const b64 = String(image || '');
    if (!/^[A-Za-z0-9+/=]+$/.test(b64) || b64.length < 1000 || b64.length > 4_000_000) return json({ error: 'image' }, 400);
    const { data: mem } = await admin.from('household_members').select('role').eq('household_id', household_id).eq('user_id', user.id).maybeSingle();
    if (!mem || mem.role !== 'member') return json({ error: 'forbidden' }, 403);
    if (!KEY) return json({ error: 'not_configured' }, 503);
    const day = new Date().toISOString().slice(0, 10);
    const { data: use } = await admin.from('slip_usage').select('n').eq('user_id', user.id).eq('day', day).maybeSingle();
    if ((use?.n || 0) >= DAILY) return json({ error: 'limit' }, 429);
    await admin.from('slip_usage').upsert({ user_id: user.id, day, n: (use?.n || 0) + 1 });
    const t = /^\d{4}-\d{2}-\d{2}$/.test(String(today)) ? String(today) : day;
    let r: Response | null = null;
    for (const model of MODELS) { // the second model is a backup for when the first is busy
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 45_000);
      try {
        r = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
          method: 'POST', signal: ctl.signal,
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY },
          body: JSON.stringify({ model, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: [
            { type: 'text', text: prompt(t) }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64 } }] }] }),
        });
      } catch { r = null; } finally { clearTimeout(timer); }
      if (r && r.ok) break;
    }
    if (!r || r.status === 429 || r.status >= 500) return json({ error: 'busy' }, 503);
    if (!r.ok) return json({ error: 'model', status: r.status }, 502);
    const out = await r.json();
    let d: Record<string, unknown> = {};
    try { d = JSON.parse(String(out?.choices?.[0]?.message?.content || '{}').replace(/^```(json)?|```$/g, '').trim()); } catch { return json({ error: 'unreadable' }, 422); }
    const items = (Array.isArray(d.items) ? d.items : []).slice(0, 80).map((x: Record<string, unknown>) => ({
      name: String(x?.name || '').slice(0, 80), price: num(x?.price), cat: CATS[String(x?.cat)] ? String(x.cat) : 'Other',
    })).filter((x) => x.name);
    return json({
      store: d.store ? String(d.store).slice(0, 60) : null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(d.date)) ? d.date : null,
      total: num(d.total), currency: d.currency ? String(d.currency).slice(0, 4) : null,
      discounts: Math.abs(num(d.discounts) || 0), readable: d.readable !== false, items,
    });
  } catch (e) {
    return json({ error: 'failed', detail: String(e).slice(0, 200) }, 500);
  }
});
