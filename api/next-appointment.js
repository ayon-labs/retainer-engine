// GET /api/next-appointment?email=lead@firm.com
// Looks up the lead's next booked Retainer Engine call in GoHighLevel so the
// confirmation page can pre-fill "Add to Calendar". Returns no PII beyond the
// call time and meeting link. Requires env GHL_API_TOKEN (Private Integration
// token with contacts.readonly + calendars/events.readonly scopes).
'use strict';

const API = 'https://services.leadconnectorhq.com';
const VERSION = '2021-07-28';
const LOCATION_ID = process.env.GHL_LOCATION_ID || 'NWDLmLfFc1NWKe8jhoXD';
const CALENDAR_ID = process.env.GHL_CALENDAR_ID || 'phvZsJwCIB8IQ234ox4p';
const LOCATION_TZ = process.env.GHL_TIMEZONE || 'America/New_York'; // sub-account timezone
const TITLE = 'Retainer Engine Strategy Call';
const GRACE_MS = 15 * 60 * 1000;          // still show a call that started <15 min ago
const HORIZON_MS = 30 * 24 * 3600 * 1000; // ignore anything more than 30 days out
const ALLOWED_ORIGINS = new Set([
  'https://retainer-engine.com',
  'https://www.retainer-engine.com',
  'https://retainer-engine.vercel.app',
  'https://retainer-engine-viralcoach-demo.vercel.app',
]);
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(body));
}

async function ghl(path, token) {
  const r = await fetch(API + path, {
    headers: { Authorization: 'Bearer ' + token, Version: VERSION, Accept: 'application/json' },
  });
  if (!r.ok) {
    const err = new Error('GHL ' + r.status + ' ' + path.split('?')[0]);
    err.status = r.status;
    throw err;
  }
  return r.json();
}

// Contact lookup: duplicate-search first (works with Private Integration tokens),
// then the exact-match lookup endpoint, then legacy query search filtered to an exact match.
async function findContactIds(email, token) {
  const e = encodeURIComponent(email);
  const loc = encodeURIComponent(LOCATION_ID);
  const ids = new Set();
  try {
    const d = await ghl(`/contacts/search/duplicate?locationId=${loc}&email=${e}`, token);
    if (d && d.contact && d.contact.id) ids.add(d.contact.id);
  } catch (_) { /* fall through */ }
  if (!ids.size) {
    try {
      const d = await ghl(`/contacts/lookup?locationId=${loc}&email=${e}&limit=5`, token);
      (d.contacts || []).forEach((c) => c && c.id && ids.add(c.id));
    } catch (_) { /* fall through */ }
  }
  if (!ids.size) {
    try {
      const d = await ghl(`/contacts/?locationId=${loc}&query=${e}&limit=10`, token);
      (d.contacts || []).forEach((c) => {
        if (c && c.id && String(c.email || '').toLowerCase() === email) ids.add(c.id);
      });
    } catch (_) { /* fall through */ }
  }
  return [...ids].slice(0, 5);
}

// Offset of `iana` at instant `date`, in minutes.
function tzOffsetMin(date, iana) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: iana, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p = {};
  for (const x of f.formatToParts(date)) p[x.type] = x.value;
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - date.getTime()) / 60000;
}

// GHL returns "2026-10-20 15:00:00" (sub-account local time) from the contact endpoint
// and "2026-10-20T15:00:00-04:00" from calendar endpoints. Handle both.
function toDate(v) {
  if (!v) return null;
  if (typeof v === 'number') return new Date(v);
  const s = String(v).trim();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) { const d = new Date(s); return isNaN(d) ? null : d; }
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const guess = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
  let off = tzOffsetMin(guess, LOCATION_TZ);
  let d = new Date(guess.getTime() - off * 60000);
  const off2 = tzOffsetMin(d, LOCATION_TZ);
  if (off2 !== off) d = new Date(guess.getTime() - off2 * 60000);
  return d;
}

function isLive(ev) {
  const st = String(ev.appointmentStatus || ev.appoinmentStatus || ev.status || '').toLowerCase();
  return !ev.deleted && !['cancelled', 'canceled', 'invalid', 'noshow', 'no_show'].includes(st);
}

function safeMeetingLink(addr) {
  const s = String(addr || '').trim();
  return /^https:\/\/([a-z0-9-]+\.)*(meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com)\//i.test(s) ? s : null;
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET, OPTIONS'); return send(res, 405, { error: 'method_not_allowed' }); }

  const url = new URL(req.url, 'http://localhost');
  const email = String(url.searchParams.get('email') || '').trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return send(res, 400, { error: 'invalid_email' });

  const token = process.env.GHL_API_TOKEN;
  if (!token) return send(res, 200, { found: false, reason: 'not_configured' });

  try {
    const contactIds = await findContactIds(email, token);
    if (!contactIds.length) return send(res, 200, { found: false });

    const now = Date.now();
    const candidates = [];
    for (const id of contactIds) {
      let d;
      try { d = await ghl(`/contacts/${encodeURIComponent(id)}/appointments`, token); } catch (_) { continue; }
      for (const ev of d.events || []) {
        if (!isLive(ev)) continue;
        const start = toDate(ev.startTime);
        if (!start) continue;
        const t = start.getTime();
        if (t < now - GRACE_MS || t > now + HORIZON_MS) continue;
        candidates.push({ ev, start });
      }
    }
    if (!candidates.length) return send(res, 200, { found: false });

    // Prefer the lander calendar, then the soonest call.
    candidates.sort((a, b) =>
      ((b.ev.calendarId === CALENDAR_ID) - (a.ev.calendarId === CALENDAR_ID)) || (a.start - b.start));
    const pick = candidates[0];
    let ev = pick.ev;
    let start = pick.start;
    let end = toDate(ev.endTime);

    // Re-read the appointment for offset-bearing times and the Meet link (best effort).
    if (ev.id) {
      try {
        const full = await ghl(`/calendars/events/appointments/${encodeURIComponent(ev.id)}`, token);
        const fe = (full && (full.appointment || full.event)) || null;
        if (fe) {
          start = toDate(fe.startTime) || start;
          end = toDate(fe.endTime) || end;
          ev = Object.assign({}, ev, { address: fe.address || ev.address });
        }
      } catch (_) { /* keep contact-endpoint values */ }
    }
    if (!end || end <= start) end = new Date(start.getTime() + 50 * 60000);

    return send(res, 200, {
      found: true,
      start: start.toISOString(),
      end: end.toISOString(),
      title: TITLE,
      location: safeMeetingLink(ev.address),
      timezone: LOCATION_TZ,
    });
  } catch (err) {
    return send(res, 200, { found: false, reason: 'lookup_failed' });
  }
};
