import express from 'express';
import multer from 'multer';
import dotenv from 'dotenv';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCallback);

dotenv.config();
const app = express();
const PORT = process.env.PORT || 3000;
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const INDEX_FILE = path.join(APP_DIR, 'index.html');
const API_BASE = 'https://zernio.com/api/v1';
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 5 * 1024 * 1024 * 1024, files: 1 } });
app.use(express.json({ limit: '1mb' }));

// Serve FFmpeg's ESM modules from this origin. The FFmpeg package creates
// a module Worker relative to worker.js; hosting it on the same origin avoids
// the browser's cross-origin Worker restriction seen with unpkg imports.
app.use('/vendor/ffmpeg', express.static(path.join(APP_DIR, 'node_modules/@ffmpeg/ffmpeg/dist/esm')));
app.use('/vendor/ffmpeg-util', express.static(path.join(APP_DIR, 'node_modules/@ffmpeg/util/dist/esm')));
app.use('/vendor/ffmpeg-core', express.static(path.join(APP_DIR, 'node_modules/@ffmpeg/core/dist/umd'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
    if (filePath.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
  }
}));



// Lightweight single-instance account system. Passwords are scrypt-hashed; session IDs are HttpOnly cookies.
const dataDir = process.env.DATA_DIR || path.join(APP_DIR, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const usersFile = path.join(dataDir, 'users.json');
const sessions = new Map();
const attempts = new Map();
function readUsers() { try { return JSON.parse(fs.readFileSync(usersFile, 'utf8')); } catch { return []; } }
function writeUsers(users) { fs.writeFileSync(usersFile, JSON.stringify(users, null, 2), { mode: 0o600 }); }
function cookie(req, name) { return (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(name + '='))?.slice(name.length + 1); }
function setSession(res, token) { res.setHeader('Set-Cookie', `sm_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`); }
function currentUser(req) { const token = cookie(req, 'sm_session'); const session = token && sessions.get(token); if (!session || session.expires < Date.now()) return null; return readUsers().find(u => u.id === session.userId) || null; }
function requireAuth(req, res, next) { const user = currentUser(req); if (!user) return res.status(401).json({ error: 'Please sign in to continue.' }); req.user = user; next(); }
function authRateLimit(req, res, next) { const key = req.ip || 'unknown'; const now = Date.now(); const recent = (attempts.get(key) || []).filter(t => now - t < 10 * 60 * 1000); if (recent.length >= 15) return res.status(429).json({ error: 'Too many attempts. Try again in 10 minutes.' }); recent.push(now); attempts.set(key, recent); next(); }
app.post('/api/auth/register', authRateLimit, async (req, res) => { try { const email = String(req.body.email || '').trim().toLowerCase(); const password = String(req.body.password || ''); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' }); if (password.length < 10) return res.status(400).json({ error: 'Password must be at least 10 characters.' }); const users = readUsers(); if (users.length > 0 && process.env.ALLOW_REGISTRATION !== 'true') return res.status(403).json({ error: 'New registrations are closed. Ask the site owner for access.' }); if (users.some(u => u.email === email)) return res.status(409).json({ error: 'An account with this email already exists.' }); const salt = randomBytes(16).toString('hex'); const hash = (await scrypt(password, salt, 64)).toString('hex'); const user = { id: randomUUID(), email, salt, hash, createdAt: new Date().toISOString() }; users.push(user); writeUsers(users); const token = randomBytes(32).toString('hex'); sessions.set(token, { userId: user.id, expires: Date.now() + 7 * 86400000 }); setSession(res, token); res.json({ ok: true, user: { id: user.id, email } }); } catch (e) { res.status(500).json({ error: 'Could not create account.' }); } });
app.post('/api/auth/login', authRateLimit, async (req, res) => { try { const email = String(req.body.email || '').trim().toLowerCase(); const password = String(req.body.password || ''); const user = readUsers().find(u => u.email === email); if (!user) return res.status(401).json({ error: 'Email or password is incorrect.' }); const candidate = await scrypt(password, user.salt, 64); const stored = Buffer.from(user.hash, 'hex'); if (stored.length !== candidate.length || !timingSafeEqual(stored, candidate)) return res.status(401).json({ error: 'Email or password is incorrect.' }); const token = randomBytes(32).toString('hex'); sessions.set(token, { userId: user.id, expires: Date.now() + 7 * 86400000 }); setSession(res, token); res.json({ ok: true, user: { id: user.id, email } }); } catch { res.status(500).json({ error: 'Could not sign in.' }); } });
app.get('/api/auth/me', (req, res) => { const u = currentUser(req); res.json({ user: u ? { id: u.id, email: u.email } : null }); });
app.post('/api/auth/logout', (req, res) => { const token = cookie(req, 'sm_session'); if (token) sessions.delete(token); res.setHeader('Set-Cookie', `sm_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`); res.json({ ok: true }); });
// Serve the editor at the root.
app.get('/', (_req, res) => res.sendFile(INDEX_FILE));
app.get(/^\/(upload|editor|effects|ai-tools|tiktok|history)\/?$/, (_req, res) => res.sendFile(INDEX_FILE));

function authHeaders(extra = {}) {
  if (!process.env.ZERNIO_API_KEY) throw new Error('Server is missing ZERNIO_API_KEY. Add it to the hosting environment variables.');
  return { Authorization: `Bearer ${process.env.ZERNIO_API_KEY}`, ...extra };
}
async function zernio(pathname, options = {}) {
  const response = await fetch(`${API_BASE}${pathname}`, { ...options, headers: { ...authHeaders(), ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || `Zernio API returned ${response.status}`);
  return data;
}
app.get('/api/health', (_req, res) => res.json({ ok: true, zernioConfigured: Boolean(process.env.ZERNIO_API_KEY) }));
app.get('/api/tiktok/accounts', requireAuth, async (_req, res) => {
  try {
    const data = await zernio('/accounts');
    const accounts = data.accounts || data.data?.accounts || [];
    res.json({ accounts: accounts.filter(a => a.platform === 'tiktok' || (a.platforms || []).includes('tiktok')) });
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.get('/api/tiktok/creator-info', requireAuth, async (req, res) => {
  try {
    if (!req.query.accountId) return res.status(400).json({ error: 'accountId is required' });
    const data = await zernio(`/accounts/${encodeURIComponent(req.query.accountId)}/tiktok/creator-info?mediaType=video`);
    res.json(data);
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.post('/api/tiktok/publish', requireAuth, upload.single('video'), async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'A processed MP4 video is required.' });
  try {
    const { accountId, content = '', privacy_level = 'PUBLIC_TO_EVERYONE', allow_comment = 'true', allow_duet = 'true', allow_stitch = 'true', publishNow = 'true', scheduledFor, timezone = 'Asia/Bangkok' } = req.body;
    if (!accountId) throw new Error('Select a TikTok account first.');
    if (!['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'].includes(privacy_level)) throw new Error('Invalid privacy level.');
    if (publishNow !== 'true' && !scheduledFor) throw new Error('scheduledFor is required for scheduled posts.');

    const presign = await zernio('/media/presign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: path.basename(file.originalname || 'secret-method.mp4'), contentType: 'video/mp4', size: file.size }) });
    const stream = fs.createReadStream(file.path);
    const put = await fetch(presign.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: stream, duplex: 'half' });
    if (!put.ok) throw new Error(`Video upload to Zernio storage failed (${put.status}).`);

    const postBody = {
      content,
      mediaItems: [{ type: 'video', url: presign.publicUrl }],
      platforms: [{ platform: 'tiktok', accountId }],
      tiktokSettings: {
        privacy_level,
        allow_comment: allow_comment === 'true',
        allow_duet: allow_duet === 'true',
        allow_stitch: allow_stitch === 'true',
        content_preview_confirmed: true,
        express_consent_given: true
      },
      publishNow: publishNow === 'true'
    };
    if (publishNow !== 'true') { postBody.scheduledFor = scheduledFor; postBody.timezone = timezone; }
    const created = await zernio('/posts', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Request-Id': randomUUID() }, body: JSON.stringify(postBody) });
    res.json({ ok: true, message: publishNow === 'true' ? 'Post request sent to Zernio. Check the post status in your Zernio dashboard.' : 'Post scheduled through Zernio.', post: created.post || created });
  } catch (e) { res.status(502).json({ error: e.message }); }
  finally { fs.promises.unlink(file.path).catch(() => {}); }
});
app.listen(PORT, () => console.log(`SECRET METHOD running on port ${PORT}`));
