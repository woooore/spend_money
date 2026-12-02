// 말콕(Malkok) AWS/Ubuntu 서버용 백엔드 API (외부 패키지 0개 · Node.js 12+ 호환)
// 실행: PORT=3400 DATA_DIR=./data node aws-server.js
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const makeId = () => crypto.randomBytes(16).toString('hex');

const PORT = +(process.env.PORT || 3400);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const WWW_DIR = path.resolve(process.env.WWW_DIR || path.join(__dirname, '..', 'www'));
const DB_FILE = path.join(DATA_DIR, 'malkok-db.json');
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const d = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      return {
        users: d.users || {},
        sessions: d.sessions || {},
        userData: d.userData || {},
        families: d.families || {},
        familyMembers: d.familyMembers || {},
        familyData: d.familyData || {}
      };
    }
  } catch (e) {
    console.error('DB 로드 오류:', e.message);
  }
  return { users: {}, sessions: {}, userData: {}, families: {}, familyMembers: {}, familyData: {} };
}

const DB = loadDb();

function persistDb() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(DB, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

// 기본 관리자 계정(admin / 0000) 자동 생성
(function ensureAdminUser() {
  const exists = Object.values(DB.users).find(u => u.username === 'admin');
  if (!exists) {
    const id = 'admin_root';
    const salt = crypto.randomBytes(16).toString('hex');
    const pwHash = crypto.pbkdf2Sync('0000', salt, 100000, 32, 'sha256').toString('hex');
    DB.users[id] = { id, username: 'admin', role: 'admin', pwHash, salt, realName: '관리자', phone: '', birthdate: '', createdAt: Date.now() };
    persistDb();
  } else if (exists.role !== 'admin') {
    exists.role = 'admin';
    persistDb();
  }
})();

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization'
};

function sendJson(res, data, status = 200) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...CORS });
  res.end(body);
}

function readBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', c => {
      total += c.length;
      if (total > maxBytes) { reject(new Error('요청 크기가 너무 커요')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error('잘못된 JSON 형식이에요'));
      }
    });
    req.on('error', reject);
  });
}

function hashPassword(password, saltHex) {
  return crypto.pbkdf2Sync(String(password), saltHex, 100000, 32, 'sha256').toString('hex');
}

function getUser(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  const sess = DB.sessions[token];
  if (!sess || sess.expiresAt <= Date.now()) {
    if (sess) { delete DB.sessions[token]; persistDb(); }
    return null;
  }
  const u = DB.users[sess.userId];
  return u ? { id: u.id, username: u.username, realName: u.realName || '', role: u.role || (u.username === 'admin' ? 'admin' : 'user'), token } : null;
}

function findUserByUsername(username) {
  return Object.values(DB.users).find(u => u.username === username) || null;
}

function getFamilyMembersList(familyId) {
  return Object.entries(DB.familyMembers)
    .filter(([, m]) => m.familyId === familyId)
    .map(([userId, m]) => ({ userId, displayName: m.displayName, emoji: m.emoji || '👤' }));
}

function mergeById(a, b) {
  const map = new Map();
  (a || []).forEach(x => x && x.id && map.set(x.id, x));
  (b || []).forEach(x => x && x.id && !map.has(x.id) && map.set(x.id, x));
  return [...map.values()];
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  // Nginx 리버스 프록시(/malkok-api/...) 또는 루트(/api/...) 둘 다 지원
  const p = url.pathname.replace(/^\/malkok-api/, '');

  try {
    if (p === '/health' || p === '/api/health') {
      return sendJson(res, { ok: true, service: 'malkok-aws-api', users: Object.keys(DB.users).length });
    }

    // 1. 회원가입
    if (p === '/api/auth/register' && req.method === 'POST') {
      const { username, password, realName, phone, birthdate } = await readBody(req);
      const name = String(username || '').trim();
      const rName = String(realName || '').trim();
      const ph = String(phone || '').replace(/\D/g, '');
      const bd = String(birthdate || '').replace(/\D/g, '');
      if (name.length < 2 || String(password || '').length < 4) {
        return sendJson(res, { error: '아이디는 2자 이상, 비밀번호는 4자 이상이어야 해요' }, 400);
      }
      if (findUserByUsername(name)) {
        return sendJson(res, { error: '이미 사용 중인 아이디예요' }, 409);
      }
      const id = makeId();
      const salt = crypto.randomBytes(16).toString('hex');
      const pwHash = hashPassword(password, salt);
      const token = crypto.randomBytes(32).toString('hex');
      const now = Date.now();
      DB.users[id] = { id, username: name, pwHash, salt, realName: rName, phone: ph, birthdate: bd, createdAt: now };
      DB.sessions[token] = { userId: id, expiresAt: now + 30 * 86400000 };
      persistDb();
      return sendJson(res, { token, user: { id, username: name, realName: rName } });
    }

    // 1-2. 아이디 찾기
    if (p === '/api/auth/find-id' && req.method === 'POST') {
      const { realName, phone, birthdate } = await readBody(req);
      const rName = String(realName || '').trim();
      const ph = String(phone || '').replace(/\D/g, '');
      const bd = String(birthdate || '').replace(/\D/g, '');
      if (!rName || ph.length < 9 || bd.length < 6) {
        return sendJson(res, { error: '이름, 전화번호, 생년월일을 모두 입력해 주세요' }, 400);
      }
      const u = Object.values(DB.users).find(x => x.realName === rName && x.phone === ph && x.birthdate === bd);
      if (!u) return sendJson(res, { error: '일치하는 회원 정보를 찾을 수 없어요' }, 404);
      return sendJson(res, { username: u.username });
    }

    // 1-3. 비밀번호 재설정
    if (p === '/api/auth/reset-password' && req.method === 'POST') {
      const { username, realName, phone, birthdate, newPassword } = await readBody(req);
      const name = String(username || '').trim();
      const rName = String(realName || '').trim();
      const ph = String(phone || '').replace(/\D/g, '');
      const bd = String(birthdate || '').replace(/\D/g, '');
      if (!name || !rName || ph.length < 9 || bd.length < 6 || String(newPassword || '').length < 4) {
        return sendJson(res, { error: '모든 정보와 새 비밀번호(4자 이상)를 입력해 주세요' }, 400);
      }
      const u = Object.values(DB.users).find(x => x.username === name && x.realName === rName && x.phone === ph && x.birthdate === bd);
      if (!u) return sendJson(res, { error: '일치하는 회원 정보를 찾을 수 없어요' }, 404);
      const salt = crypto.randomBytes(16).toString('hex');
      u.salt = salt;
      u.pwHash = hashPassword(newPassword, salt);
      persistDb();
      return sendJson(res, { ok: true });
    }

    // 2. 로그인
    if (p === '/api/auth/login' && req.method === 'POST') {
      const { username, password } = await readBody(req);
      const u = findUserByUsername(String(username || '').trim());
      if (!u || hashPassword(password || '', u.salt) !== u.pwHash) {
        return sendJson(res, { error: '아이디 또는 비밀번호가 맞지 않아요' }, 401);
      }
      const token = crypto.randomBytes(32).toString('hex');
      DB.sessions[token] = { userId: u.id, expiresAt: Date.now() + 30 * 86400000 };
      persistDb();
      return sendJson(res, { token, user: { id: u.id, username: u.username, realName: u.realName || '', role: u.role || (u.username === 'admin' ? 'admin' : 'user') } });
    }

    // 2-2. 관리자 전용 전체 사용자/DB 조회
    if (p === '/api/admin/overview' && req.method === 'GET') {
      const u = getUser(req);
      if (!u || u.role !== 'admin') return sendJson(res, { error: '관리자 권한이 필요해요' }, 403);
      const users = Object.values(DB.users).map(x => {
        const ud = DB.userData[x.id];
        const txs = (ud && ud.payload && Array.isArray(ud.payload.txs)) ? ud.payload.txs : [];
        const cards = (ud && ud.payload && Array.isArray(ud.payload.cards)) ? ud.payload.cards : [];
        const fm = DB.familyMembers[x.id];
        const fam = fm ? DB.families[fm.familyId] : null;
        return {
          id: x.id,
          username: x.username,
          role: x.role || 'user',
          realName: x.realName || '',
          phone: x.phone || '',
          birthdate: x.birthdate || '',
          createdAt: x.createdAt || 0,
          updatedAt: ud ? (ud.updatedAt || 0) : 0,
          txCount: txs.length,
          cardCount: cards.length,
          totalExpense: txs.filter(t => t.type === 'expense').reduce((a, t) => a + (+t.amount || 0), 0),
          familyCode: fam ? fam.code : ''
        };
      }).sort((a, b) => b.createdAt - a.createdAt);
      const families = Object.values(DB.families).map(f => ({
        id: f.id, code: f.code, name: f.name,
        members: getFamilyMembersList(f.id),
        txCount: (DB.familyData[f.id] && DB.familyData[f.id].payload && DB.familyData[f.id].payload.txs) ? DB.familyData[f.id].payload.txs.length : 0
      }));
      return sendJson(res, {
        stats: {
          userCount: users.length,
          familyCount: families.length,
          totalTxs: users.reduce((a, x) => a + x.txCount, 0)
        },
        users,
        families
      });
    }

    // 3. 로그아웃
    if (p === '/api/auth/logout' && req.method === 'POST') {
      const u = getUser(req);
      if (u) { delete DB.sessions[u.token]; persistDb(); }
      return sendJson(res, { ok: true });
    }

    // 4. 개인 가계부 데이터 동기화
    if (p === '/api/data') {
      const u = getUser(req);
      if (!u) return sendJson(res, { error: '로그인이 필요해요' }, 401);
      if (req.method === 'GET') {
        const rec = DB.userData[u.id];
        return sendJson(res, { data: rec ? rec.payload : null, updatedAt: rec ? (rec.updatedAt || 0) : 0 });
      }
      if (req.method === 'PUT') {
        const body = await readBody(req);
        const now = Date.now();
        DB.userData[u.id] = { payload: body.data, updatedAt: now };
        persistDb();
        return sendJson(res, { ok: true, updatedAt: now });
      }
    }

    // 5. 가족(부부) 연동 방
    if (p === '/api/family/create' && req.method === 'POST') {
      const u = getUser(req);
      if (!u) return sendJson(res, { error: '로그인이 필요해요' }, 401);
      const { name, password, displayName, emoji, sharedData } = await readBody(req);
      if (String(password || '').length < 4) return sendJson(res, { error: '방 비밀번호는 4자 이상이어야 해요' }, 400);

      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const rnd = crypto.randomBytes(6);
      let code = '';
      for (let i = 0; i < 6; i++) code += chars[rnd[i] % chars.length];
      const fid = makeId();
      const salt = crypto.randomBytes(16).toString('hex');
      const pwHash = hashPassword(password, salt);
      const now = Date.now();
      const roomName = String(name || '우리 가족 가계부').trim();
      const dName = String(displayName || u.username).trim() || u.username;
      const em = String(emoji || '👨').trim() || '👨';

      DB.families[fid] = { id: fid, code, name: roomName, pwHash, salt, createdAt: now };
      DB.familyMembers[u.id] = { familyId: fid, displayName: dName, emoji: em, joinedAt: now };
      DB.familyData[fid] = { payload: sharedData || { txs: [], recurring: [], recurringSkips: [], goals: [] }, updatedAt: now };
      persistDb();
      return sendJson(res, { family: { id: fid, code, name: roomName }, members: getFamilyMembersList(fid) });
    }

    if (p === '/api/family/join' && req.method === 'POST') {
      const u = getUser(req);
      if (!u) return sendJson(res, { error: '로그인이 필요해요' }, 401);
      const { code, password, displayName, emoji, sharedData } = await readBody(req);
      const c = String(code || '').trim().toUpperCase();
      const fam = Object.values(DB.families).find(f => f.code === c);
      if (!fam) return sendJson(res, { error: '입장코드를 찾을 수 없어요' }, 404);
      if (hashPassword(password || '', fam.salt) !== fam.pwHash) {
        return sendJson(res, { error: '방 비밀번호가 맞지 않아요' }, 401);
      }
      const now = Date.now();
      const dName = String(displayName || u.username).trim() || u.username;
      const em = String(emoji || '👩').trim() || '👩';
      DB.familyMembers[u.id] = { familyId: fam.id, displayName: dName, emoji: em, joinedAt: now };

      const curShared = (DB.familyData[fam.id] && DB.familyData[fam.id].payload) || { txs: [], recurring: [], recurringSkips: [], goals: [] };
      const inc = sharedData || {};
      const merged = {
        txs: mergeById(curShared.txs, inc.txs),
        recurring: mergeById(curShared.recurring, inc.recurring),
        recurringSkips: [...new Set([...(curShared.recurringSkips || []), ...(inc.recurringSkips || [])])],
        goals: mergeById(curShared.goals, inc.goals)
      };
      DB.familyData[fam.id] = { payload: merged, updatedAt: now };
      persistDb();
      return sendJson(res, { family: { id: fam.id, code: fam.code, name: fam.name }, members: getFamilyMembersList(fam.id), sharedData: merged });
    }

    if (p === '/api/family' && req.method === 'GET') {
      const u = getUser(req);
      if (!u) return sendJson(res, { error: '로그인이 필요해요' }, 401);
      const m = DB.familyMembers[u.id];
      if (!m || !DB.families[m.familyId]) return sendJson(res, { family: null, members: [], sharedData: null });
      const fam = DB.families[m.familyId];
      const fd = DB.familyData[fam.id];
      return sendJson(res, {
        family: { id: fam.id, code: fam.code, name: fam.name },
        me: { userId: u.id, displayName: m.displayName, emoji: m.emoji },
        members: getFamilyMembersList(fam.id),
        sharedData: fd ? fd.payload : null,
        updatedAt: fd ? (fd.updatedAt || 0) : 0
      });
    }

    if (p === '/api/family/data' && req.method === 'PUT') {
      const u = getUser(req);
      if (!u) return sendJson(res, { error: '로그인이 필요해요' }, 401);
      const m = DB.familyMembers[u.id];
      if (!m) return sendJson(res, { error: '가입된 가족 방이 없어요' }, 404);
      const body = await readBody(req);
      const now = Date.now();
      DB.familyData[m.familyId] = { payload: body.sharedData || {}, updatedAt: now };
      persistDb();
      return sendJson(res, { ok: true, updatedAt: now });
    }

    if (p === '/api/family/leave' && req.method === 'POST') {
      const u = getUser(req);
      if (!u) return sendJson(res, { error: '로그인이 필요해요' }, 401);
      delete DB.familyMembers[u.id];
      persistDb();
      return sendJson(res, { ok: true });
    }

    // 6. 선택적 Gemini AI 영수증 프록시
    if (p === '/api/receipt' && req.method === 'POST') {
      if (!GEMINI_API_KEY) return sendJson(res, { error: '서버에 GEMINI_API_KEY가 설정되지 않았어요' }, 500);
      const { imageBase64, mimeType, prompt } = await readBody(req);
      if (!imageBase64) return sendJson(res, { error: '이미지가 없어요' }, 400);
      const models = ['gemini-2.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.0-flash'];
      let lastErr = 'AI 분석 실패';
      for (const model of models) {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType || 'image/jpeg', data: imageBase64 } }] }],
            generationConfig: { responseMimeType: 'application/json' }
          })
        });
        if (r.ok) {
          const d = await r.json();
          const c0 = d && d.candidates && d.candidates[0];
          const p0 = c0 && c0.content && c0.content.parts && c0.content.parts[0];
          let raw = ((p0 && p0.text) || '[]').trim();
          raw = raw.replace(/^```json\s*|^```\s*|```$/g, '').trim();
          return sendJson(res, { items: JSON.parse(raw), model });
        }
        const e = await r.json().catch(() => ({}));
        lastErr = (e && e.error && e.error.message) || `API 오류 (${r.status})`;
        if (r.status === 400 || r.status === 401 || r.status === 403) break;
      }
      return sendJson(res, { error: lastErr }, 502);
    }

    // 7. 정적 웹앱(PWA) 서빙 — 아이폰 Safari에서 바로 열어 '홈 화면에 추가' 가능
    if (req.method === 'GET' && !p.startsWith('/api/')) {
      const reqRel = (p === '/' || p === '') ? '/index.html' : p;
      const safePath = path.normalize(path.join(WWW_DIR, reqRel));
      if (safePath.startsWith(WWW_DIR) && fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
        const ext = path.extname(safePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        fs.createReadStream(safePath).pipe(res);
        return;
      }
    }

    sendJson(res, { error: 'Not Found' }, 404);
  } catch (err) {
    sendJson(res, { error: err.message || 'Server Error' }, 500);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`말콕 AWS API 서버 실행 중: http://0.0.0.0:${PORT} (DB: ${DB_FILE})`);
});
