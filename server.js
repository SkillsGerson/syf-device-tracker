/**
 * SYF Device Tracker — Cloud Sync Server
 * Runs on Railway. Handles cross-device data sync for up to ~10 users.
 * No database needed — stores app state in memory + Railway volume if available.
 *
 * Env vars (set in Railway dashboard):
 *   PORT        — auto-set by Railway
 *   SYNC_SECRET — shared key all clients must send as X-Sync-Key header
 */

'use strict';

const http  = require('http');
const https = require('https');
const fs    = require('fs');
const path  = require('path');

const PORT        = process.env.PORT || 3000;
const SYNC_SECRET = process.env.SYNC_SECRET || '';
const DATA_PATH   = '/data/appdata.json'; // Railway volume mount point

// ── In-memory store ────────────────────────────────────────────────────────────
let appdata = {};

// Try to load from persistent volume on startup
try {
  if (fs.existsSync(DATA_PATH)) {
    appdata = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
    const count = appdata.devices?.length || 0;
    console.log(`✓ Loaded ${count} devices from volume`);
  }
} catch(e) {
  console.log('No persistent volume — starting with empty store');
}

function persistToVolume() {
  try {
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(appdata));
  } catch(e) {
    // No volume mounted — in-memory only (data survives until Railway restarts)
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function setCORS(res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Sync-Key');
}

function sendJSON(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise(resolve => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 10_000_000) body = ''; });
    req.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve({}); } });
  });
}

function checkAuth(req, res) {
  if (!SYNC_SECRET) return true;           // no secret → open (dev mode)
  if (req.headers['x-sync-key'] === SYNC_SECRET) return true;
  sendJSON(res, 401, { error: 'Invalid sync key' });
  return false;
}

// ── Request handler ────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');

  // CORS preflight
  if (req.method === 'OPTIONS') { setCORS(res); res.writeHead(204); res.end(); return; }
  setCORS(res);

  // Health check — no auth required so Railway can probe it
  if (pathname === '/api/ping') {
    sendJSON(res, 200, { ok: true, saved: appdata._saved || 0, ts: Date.now(), devices: appdata.devices?.length || 0 });
    return;
  }

  // GET /api/db/appdata — pull current state
  if (pathname === '/api/db/appdata' && req.method === 'GET') {
    if (!checkAuth(req, res)) return;
    sendJSON(res, 200, appdata);
    return;
  }

  // POST /api/db/appdata — push new state (only accepted if newer than what we have)
  if (pathname === '/api/db/appdata' && req.method === 'POST') {
    if (!checkAuth(req, res)) return;
    const body = await readBody(req);
    if (!body || !body._saved) { sendJSON(res, 400, { error: 'Missing _saved timestamp' }); return; }

    // Conflict resolution: always keep the newest version
    if (appdata._saved && body._saved < appdata._saved) {
      sendJSON(res, 200, { ok: true, skipped: true, serverSaved: appdata._saved });
      return;
    }

    appdata = body;
    persistToVolume();
    sendJSON(res, 200, { ok: true, saved: appdata._saved });
    return;
  }

  // Force-push (override even if older) — for manual conflict resolution
  if (pathname === '/api/db/appdata/force' && req.method === 'POST') {
    if (!checkAuth(req, res)) return;
    const body = await readBody(req);
    if (!body) { sendJSON(res, 400, { error: 'Empty body' }); return; }
    appdata = body;
    if (!appdata._saved) appdata._saved = Date.now();
    persistToVolume();
    sendJSON(res, 200, { ok: true, saved: appdata._saved });
    return;
  }

  sendJSON(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log('');
  console.log('╔══════════════════════════════════════════╗');
  console.log('║   SYF Device Tracker — Sync Server      ║');
  console.log('╠══════════════════════════════════════════╣');
  console.log(`║   Port:   ${String(PORT).padEnd(31)}║`);
  console.log(`║   Auth:   ${(SYNC_SECRET ? 'enabled ✓' : 'DISABLED — set SYNC_SECRET').padEnd(31)}║`);
  console.log('╚══════════════════════════════════════════╝');
  console.log('');
});
