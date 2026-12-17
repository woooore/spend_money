// 말콕(Malkok) AWS/Ubuntu 서버용 백엔드 API (외부 패키지 0개 · Node.js 12+ 호환)
// 실행: PORT=3400 DATA_DIR=./data node aws-server.js
const http = require('http');
const tls = require('tls');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const makeId = () => crypto.randomBytes(16).toString('hex');

const PORT = +(process.env.PORT || 3400);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const WWW_DIR = path.resolve(process.env.WWW_DIR || path.join(__dirname, '..', 'www'));
const DB_FILE = path.join(DATA_DIR, 'malkok-db.json');
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = +(process.env.SMTP_PORT || 465);
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const SMTP_FROM = process.env.SMTP_FROM || SMTP_USER;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

// 브루트포스 방지 및 이메일 인증코드 저장소 (메모리)
const LOGIN_FAILS = new Map(); // key -> { count, lockedUntil }
const RESET_CODES = new Map(); // userId -> { code, email, expiresAt, sentAt, attempts }

function checkRateLimit(key) {
  const rec = LOGIN_FAILS.get(key);
  if (rec && rec.lockedUntil > Date.now()) {
    const sec = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
    return `시도 횟수가 너무 많아요. ${sec}초 후에 다시 시도해 주세요`;
  }
  return null;
}
function recordAuthFail(key, maxFails = 5, lockMs = 180000) {
  const now = Date.now();
  const prev = LOGIN_FAILS.get(key);
  const count = (prev && prev.lockedUntil <= now) ? (prev.count + 1) : ((prev ? prev.count : 0) + 1);
  if (count >= maxFails) {
    LOGIN_FAILS.set(key, { count: 0, lockedUntil: now + lockMs });
    return `5회 연속 실패하여 ${Math.round(lockMs / 60000)}분간 잠겼어요`;
  }
  LOGIN_FAILS.set(key, { count, lockedUntil: 0 });
  return null;
}
function clearAuthFail(key) { LOGIN_FAILS.delete(key); }

function maskUsername(u) {
  const s = String(u || '');
  if (s.length <= 2) return s[0] + '*';
  if (s.length <= 4) return s.slice(0, 1) + '*'.repeat(s.length - 2) + s.slice(-1);
  return s.slice(0, 2) + '*'.repeat(Math.min(4, s.length - 3)) + s.slice(-1);
}

function isValidEmail(em) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(em || '').trim());
}

// 외부 패키지 없이 Node 내장 tls로 SMTP(Gmail/Naver 465 SSL) 이메일 발송
function sendEmail(to, subject, text) {
  return new Promise((resolve, reject) => {
    if (!SMTP_USER || !SMTP_PASS) {
      return reject(new Error('서버에 이메일 발송(SMTP) 설정이 되어 있지 않아요. 관리자에게 문의해 주세요.'));
    }
    const sock = tls.connect({ host: SMTP_HOST, port: SMTP_PORT, servername: SMTP_HOST });
    let buf = '';
    let step = 0;
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      try { sock.end(); sock.destroy(); } catch (e) {}
      if (err) reject(err); else resolve(true);
    };
    sock.setTimeout(12000, () => finish(new Error('이메일 서버 연결 시간이 초과됐어요')));
    sock.on('error', err => finish(new Error('이메일 서버 연결 오류: ' + err.message)));

    const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
    const encodedSub = `=?UTF-8?B?${b64(subject)}?=`;
    const bodyB64 = b64(text).replace(/.{1,76}/g, '$&\r\n');
    const mimeMsg = [
      `From: =?UTF-8?B?${b64('말콕 가계부')}?= <${SMTP_FROM}>`,
      `To: <${to}>`,
      `Subject: ${encodedSub}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      bodyB64,
      '.'
    ].join('\r\n');

    const cmds = [
      `EHLO malkok.local`,
      `AUTH LOGIN`,
      b64(SMTP_USER),
      b64(SMTP_PASS),
      `MAIL FROM:<${SMTP_FROM}>`,
      `RCPT TO:<${to}>`,
      `DATA`,
      mimeMsg,
      `QUIT`
    ];

    sock.on('data', chunk => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\r\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line || line.length < 3) continue;
        // 멀티라인 응답(예: 250-...)은 마지막 줄(250 ...)까지 대기
        if (line[3] === '-') continue;
        const code = parseInt(line.slice(0, 3), 10);
        if (code >= 400) {
          return finish(new Error('이메일 발송 실패 (SMTP ' + code + ')'));
        }
        if (step < cmds.length) {
          sock.write(cmds[step] + '\r\n');
          step++;
        } else {
          return finish(null);
        }
      }
    });
  });
}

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

// 기본 관리자(dnwogur) 및 Google Play 심사용 테스트 계정(malkok) 자동 생성/전환
(function ensureDefaultAccounts() {
  let dirty = false;
  const legacyAdmin = Object.values(DB.users).find(u => u.username === 'admin');
  let adminUser = Object.values(DB.users).find(u => u.username === 'dnwogur');

  if (!adminUser && legacyAdmin) {
    // 기존 임시 admin 계정을 새 관리자 계정(dnwogur / wk863531!)으로 안전하게 전환
    const salt = crypto.randomBytes(16).toString('hex');
    const pwHash = crypto.pbkdf2Sync('wk863531!', salt, 100000, 32, 'sha256').toString('hex');
    legacyAdmin.username = 'dnwogur';
    legacyAdmin.role = 'admin';
    legacyAdmin.salt = salt;
    legacyAdmin.pwHash = pwHash;
    adminUser = legacyAdmin;
    // 기존 admin 세션 무효화
    Object.keys(DB.sessions).forEach(tk => {
      if (DB.sessions[tk] && DB.sessions[tk].userId === legacyAdmin.id) delete DB.sessions[tk];
    });
    dirty = true;
  } else if (!adminUser) {
    const id = 'admin_root';
    const salt = crypto.randomBytes(16).toString('hex');
    const pwHash = crypto.pbkdf2Sync('wk863531!', salt, 100000, 32, 'sha256').toString('hex');
    DB.users[id] = { id, username: 'dnwogur', role: 'admin', pwHash, salt, realName: '관리자', phone: '', birthdate: '', email: '', createdAt: Date.now() };
    dirty = true;
  } else {
    // 이미 dnwogur 계정이 존재하고 임시 admin 계정도 남아 있는 경우: dnwogur에 관리자 권한/비밀번호 적용 후 admin 제거
    if (legacyAdmin && legacyAdmin.id !== adminUser.id) {
      const salt = crypto.randomBytes(16).toString('hex');
      const pwHash = crypto.pbkdf2Sync('wk863531!', salt, 100000, 32, 'sha256').toString('hex');
      adminUser.role = 'admin';
      adminUser.salt = salt;
      adminUser.pwHash = pwHash;
      Object.keys(DB.sessions).forEach(tk => {
        if (DB.sessions[tk] && (DB.sessions[tk].userId === legacyAdmin.id || DB.sessions[tk].userId === adminUser.id)) delete DB.sessions[tk];
      });
      delete DB.users[legacyAdmin.id];
      dirty = true;
    } else if (adminUser.role !== 'admin') {
      adminUser.role = 'admin';
      dirty = true;
    }
  }

  // Google Play 심사용 일반 테스트 계정 (malkok / test1234!)
  const reviewUser = Object.values(DB.users).find(u => u.username === 'malkok');
  if (!reviewUser) {
    const rid = 'review_malkok';
    const rsalt = crypto.randomBytes(16).toString('hex');
    const rhash = crypto.pbkdf2Sync('test1234!', rsalt, 100000, 32, 'sha256').toString('hex');
    DB.users[rid] = { id: rid, username: 'malkok', role: 'user', pwHash: rhash, salt: rsalt, realName: '테스트사용자', phone: '', birthdate: '', email: '', createdAt: Date.now() };
    dirty = true;
  }

  if (dirty) persistDb();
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

function kstToday() {
  return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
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
  if (u) {
    const today = kstToday();
    if (u.lastActiveDate !== today) {
      u.lastActiveDate = today;
      persistDb();
    }
  }
  return u ? { id: u.id, username: u.username, realName: u.realName || '', role: u.role || (u.username === 'dnwogur' ? 'admin' : 'user'), token } : null;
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
      const { username, password, realName, phone, birthdate, email } = await readBody(req);
      const name = String(username || '').trim();
      const rName = String(realName || '').trim();
      const ph = String(phone || '').replace(/\D/g, '');
      const bd = String(birthdate || '').replace(/\D/g, '');
      const em = String(email || '').trim().toLowerCase();
      if (name.length < 2 || String(password || '').length < 4) {
        return sendJson(res, { error: '아이디는 2자 이상, 비밀번호는 4자 이상이어야 해요' }, 400);
      }
      if (!isValidEmail(em)) {
        return sendJson(res, { error: '비밀번호 찾기에 사용할 올바른 이메일 주소를 입력해 주세요' }, 400);
      }
      if (findUserByUsername(name)) {
        return sendJson(res, { error: '이미 사용 중인 아이디예요' }, 409);
      }
      const id = makeId();
      const salt = crypto.randomBytes(16).toString('hex');
      const pwHash = hashPassword(password, salt);
      const token = crypto.randomBytes(32).toString('hex');
      const now = Date.now();
      DB.users[id] = { id, username: name, pwHash, salt, realName: rName, phone: ph, birthdate: bd, email: em, createdAt: now };
      DB.sessions[token] = { userId: id, expiresAt: now + 30 * 86400000 };
      persistDb();
      return sendJson(res, { token, user: { id, username: name, realName: rName, email: em } });
    }

    // 1-2. 아이디 찾기 (이메일 우선 · 아이디 일부 마스킹 반환)
    if (p === '/api/auth/find-id' && req.method === 'POST') {
      const { realName, email, phone, birthdate } = await readBody(req);
      const rName = String(realName || '').trim();
      const em = String(email || '').trim().toLowerCase();
      const ph = String(phone || '').replace(/\D/g, '');
      const bd = String(birthdate || '').replace(/\D/g, '');
      if (!rName || (!em && (ph.length < 9 || bd.length < 6))) {
        return sendJson(res, { error: '이름과 가입한 이메일을 입력해 주세요' }, 400);
      }
      const u = em
        ? Object.values(DB.users).find(x => x.realName === rName && String(x.email || '').toLowerCase() === em)
        : Object.values(DB.users).find(x => x.realName === rName && x.phone === ph && x.birthdate === bd);
      if (!u) return sendJson(res, { error: '일치하는 회원 정보를 찾을 수 없어요' }, 404);
      return sendJson(res, { username: maskUsername(u.username) });
    }

    // 1-3. 비밀번호 재설정용 이메일 6자리 인증코드 발송
    if (p === '/api/auth/send-reset-code' && req.method === 'POST') {
      const { username, email } = await readBody(req);
      const name = String(username || '').trim();
      const em = String(email || '').trim().toLowerCase();
      if (!name || !isValidEmail(em)) {
        return sendJson(res, { error: '아이디와 가입한 이메일을 입력해 주세요' }, 400);
      }
      const rlErr = checkRateLimit('reset:' + name.toLowerCase());
      if (rlErr) return sendJson(res, { error: rlErr }, 429);

      const u = findUserByUsername(name);
      if (!u || !u.email || String(u.email).toLowerCase() !== em) {
        recordAuthFail('reset:' + name.toLowerCase());
        return sendJson(res, { error: '아이디와 등록된 이메일이 일치하지 않아요' }, 404);
      }
      const prev = RESET_CODES.get(u.id);
      if (prev && Date.now() - prev.sentAt < 60000) {
        const wait = Math.ceil((60000 - (Date.now() - prev.sentAt)) / 1000);
        return sendJson(res, { error: `인증번호를 이미 보냈어요. ${wait}초 후에 다시 요청해 주세요` }, 429);
      }
      const code = String(crypto.randomBytes(4).readUInt32BE(0) % 1000000).padStart(6, '0');
      try {
        await sendEmail(
          em,
          `[말콕] 비밀번호 재설정 인증번호 (${code})`,
          `안녕하세요, 말콕 가계부입니다.\n\n비밀번호 재설정 인증번호는 [ ${code} ] 입니다.\n5분 이내에 앱 화면에 입력해 주세요.\n\n본인이 요청하지 않으셨다면 이 메일을 무시해 주세요.`
        );
      } catch (mailErr) {
        return sendJson(res, { error: mailErr.message || '이메일 발송에 실패했어요' }, 503);
      }
      RESET_CODES.set(u.id, { code, email: em, expiresAt: Date.now() + 5 * 60000, sentAt: Date.now(), attempts: 0 });
      clearAuthFail('reset:' + name.toLowerCase());
      return sendJson(res, { ok: true, expiresSec: 300 });
    }

    // 1-4. 비밀번호 재설정 (이메일 6자리 인증코드 필수 · 변경 시 전체 세션 강제 로그아웃)
    if (p === '/api/auth/reset-password' && req.method === 'POST') {
      const { username, email, code, newPassword } = await readBody(req);
      const name = String(username || '').trim();
      const em = String(email || '').trim().toLowerCase();
      const cd = String(code || '').replace(/\D/g, '');
      if (!name || !isValidEmail(em) || cd.length !== 6 || String(newPassword || '').length < 4) {
        return sendJson(res, { error: '아이디, 이메일, 6자리 인증번호, 새 비밀번호(4자 이상)를 모두 입력해 주세요' }, 400);
      }
      const u = findUserByUsername(name);
      if (!u || String(u.email || '').toLowerCase() !== em) {
        return sendJson(res, { error: '일치하는 회원 정보를 찾을 수 없어요' }, 404);
      }
      const rec = RESET_CODES.get(u.id);
      if (!rec || rec.email !== em || rec.expiresAt <= Date.now()) {
        RESET_CODES.delete(u.id);
        return sendJson(res, { error: '인증번호가 만료되었거나 없어요. 인증번호를 다시 받아주세요' }, 400);
      }
      if (rec.code !== cd) {
        rec.attempts++;
        if (rec.attempts >= 5) {
          RESET_CODES.delete(u.id);
          return sendJson(res, { error: '인증번호를 5회 틀려 폐기되었어요. 새로 발급받아 주세요' }, 400);
        }
        return sendJson(res, { error: `인증번호가 일치하지 않아요 (${rec.attempts}/5회)` }, 400);
      }
      const salt = crypto.randomBytes(16).toString('hex');
      u.salt = salt;
      u.pwHash = hashPassword(newPassword, salt);
      RESET_CODES.delete(u.id);
      // 비밀번호 변경 시 기존 모든 기기 세션 강제 로그아웃
      Object.keys(DB.sessions).forEach(tk => {
        if (DB.sessions[tk] && DB.sessions[tk].userId === u.id) delete DB.sessions[tk];
      });
      persistDb();
      return sendJson(res, { ok: true });
    }

    // 1-5. 로그인된 계정의 비밀번호 확인 (PIN 분실 시 본인 확인용)
    if (p === '/api/auth/verify-password' && req.method === 'POST') {
      const u = getUser(req);
      if (!u) return sendJson(res, { error: '로그인이 필요해요' }, 401);
      const rlKey = 'vpw:' + u.id;
      const rlErr = checkRateLimit(rlKey);
      if (rlErr) return sendJson(res, { error: rlErr }, 429);
      const { password } = await readBody(req);
      const rec = DB.users[u.id];
      if (!rec || hashPassword(password || '', rec.salt) !== rec.pwHash) {
        const lockMsg = recordAuthFail(rlKey);
        return sendJson(res, { error: lockMsg || '계정 비밀번호가 맞지 않아요' }, 401);
      }
      clearAuthFail(rlKey);
      return sendJson(res, { ok: true });
    }

    // 1-6. 기존 회원 이메일 등록/변경 (현재 비밀번호 확인 필수)
    if (p === '/api/auth/update-email' && req.method === 'POST') {
      const u = getUser(req);
      if (!u) return sendJson(res, { error: '로그인이 필요해요' }, 401);
      const { password, email } = await readBody(req);
      const em = String(email || '').trim().toLowerCase();
      if (!isValidEmail(em)) return sendJson(res, { error: '올바른 이메일 주소를 입력해 주세요' }, 400);
      const rec = DB.users[u.id];
      if (!rec || hashPassword(password || '', rec.salt) !== rec.pwHash) {
        return sendJson(res, { error: '현재 비밀번호가 맞지 않아요' }, 401);
      }
      rec.email = em;
      persistDb();
      return sendJson(res, { ok: true, email: em });
    }

    // 2. 로그인 (5회 연속 실패 시 3분 잠금)
    if (p === '/api/auth/login' && req.method === 'POST') {
      const { username, password } = await readBody(req);
      const uname = String(username || '').trim();
      const rlKey = 'login:' + uname.toLowerCase();
      const rlErr = checkRateLimit(rlKey);
      if (rlErr) return sendJson(res, { error: rlErr }, 429);
      const u = findUserByUsername(uname);
      if (!u || hashPassword(password || '', u.salt) !== u.pwHash) {
        const lockMsg = recordAuthFail(rlKey);
        return sendJson(res, { error: lockMsg || '아이디 또는 비밀번호가 맞지 않아요' }, 401);
      }
      clearAuthFail(rlKey);
      const token = crypto.randomBytes(32).toString('hex');
      DB.sessions[token] = { userId: u.id, expiresAt: Date.now() + 30 * 86400000 };
      u.lastActiveDate = kstToday();
      persistDb();
      return sendJson(res, { token, user: { id: u.id, username: u.username, realName: u.realName || '', email: u.email || '', role: u.role || (u.username === 'dnwogur' ? 'admin' : 'user') } });
    }

    // 2-1. 공개 앱 설정 조회 (공지사항 · 최신 버전 안내)
    if (p === '/api/app-config' && req.method === 'GET') {
      const cfg = DB.appConfig || {};
      return sendJson(res, {
        notice: cfg.notice || '',
        latestVersion: cfg.latestVersion || '',
        serverTime: Date.now()
      });
    }

    // 2-2. 관리자 전용 현황 조회 (개인정보·지출 내역 미포함, DAU·회원 아이디·공지/버전 관리)
    if (p === '/api/admin/overview' && req.method === 'GET') {
      const u = getUser(req);
      if (!u || u.role !== 'admin') return sendJson(res, { error: '관리자 권한이 필요해요' }, 403);
      const today = kstToday();
      const users = Object.values(DB.users).map(x => ({
        id: x.id,
        username: x.username,
        role: x.role || 'user',
        createdAt: x.createdAt || 0,
        lastActiveDate: x.lastActiveDate || ''
      })).sort((a, b) => b.createdAt - a.createdAt);
      const dau = users.filter(x => x.lastActiveDate === today).length;
      const cfg = DB.appConfig || {};
      return sendJson(res, {
        stats: {
          userCount: users.length,
          familyCount: Object.keys(DB.families || {}).length,
          dau
        },
        appConfig: {
          notice: cfg.notice || '',
          latestVersion: cfg.latestVersion || ''
        },
        users
      });
    }

    // 2-3. 관리자 전용 공지사항 / 최신 버전 설정
    if (p === '/api/admin/config' && req.method === 'PUT') {
      const u = getUser(req);
      if (!u || u.role !== 'admin') return sendJson(res, { error: '관리자 권한이 필요해요' }, 403);
      const body = await readBody(req);
      DB.appConfig = {
        notice: String(body.notice || '').trim().slice(0, 200),
        latestVersion: String(body.latestVersion || '').trim().slice(0, 20)
      };
      persistDb();
      return sendJson(res, { ok: true, appConfig: DB.appConfig });
    }

    // 2-4. 관리자 전용 회원 계정 영구 삭제 (이메일 탈퇴 요청 처리용)
    if (p.startsWith('/api/admin/users/') && req.method === 'DELETE') {
      const u = getUser(req);
      if (!u || u.role !== 'admin') return sendJson(res, { error: '관리자 권한이 필요해요' }, 403);
      const targetId = decodeURIComponent(p.slice('/api/admin/users/'.length)).trim();
      const target = DB.users[targetId];
      if (!target) return sendJson(res, { error: '해당 회원을 찾을 수 없어요' }, 404);
      if (target.id === u.id || target.role === 'admin') {
        return sendJson(res, { error: '관리자 계정은 삭제할 수 없어요' }, 400);
      }
      delete DB.users[targetId];
      delete DB.userData[targetId];
      delete DB.familyMembers[targetId];
      Object.keys(DB.sessions).forEach(tok => {
        if (DB.sessions[tok] && DB.sessions[tok].userId === targetId) delete DB.sessions[tok];
      });
      persistDb();
      return sendJson(res, { ok: true, deletedUsername: target.username });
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

      const stampMine = list => (Array.isArray(list) ? list : []).filter(t => t && t.id).map(t => Object.assign({}, t, {
        memberId: u.id,
        memberName: t.memberName || dName,
        memberEmoji: t.memberEmoji || em
      }));
      const initTxs = stampMine(sharedData && sharedData.txs);
      DB.families[fid] = { id: fid, code, name: roomName, pwHash, salt, createdAt: now };
      DB.familyMembers[u.id] = { familyId: fid, displayName: dName, emoji: em, joinedAt: now };
      DB.familyData[fid] = { payload: { txs: initTxs }, updatedAt: now };
      persistDb();
      return sendJson(res, { family: { id: fid, code, name: roomName }, members: getFamilyMembersList(fid), sharedData: { txs: initTxs } });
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

      const curTxs = (DB.familyData[fam.id] && DB.familyData[fam.id].payload && Array.isArray(DB.familyData[fam.id].payload.txs))
        ? DB.familyData[fam.id].payload.txs : [];
      const incTxs = (sharedData && Array.isArray(sharedData.txs) ? sharedData.txs : [])
        .filter(t => t && t.id && (!t.memberId || t.memberId === u.id))
        .map(t => Object.assign({}, t, { memberId: u.id, memberName: t.memberName || dName, memberEmoji: t.memberEmoji || em }));
      // 가족 공유는 지출/수입 내역(txs)만 공유 (목표·고정비·카드·설정은 각자 개인 DB에 독립 유지)
      const merged = { txs: mergeById(curTxs, incTxs) };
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
      const txs = (fd && fd.payload && Array.isArray(fd.payload.txs)) ? fd.payload.txs : [];
      return sendJson(res, {
        family: { id: fam.id, code: fam.code, name: fam.name },
        me: { userId: u.id, displayName: m.displayName, emoji: m.emoji },
        members: getFamilyMembersList(fam.id),
        sharedData: { txs },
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
      const curTxs = (DB.familyData[m.familyId] && DB.familyData[m.familyId].payload && Array.isArray(DB.familyData[m.familyId].payload.txs))
        ? DB.familyData[m.familyId].payload.txs : [];
      // 보안·권한 보호: 다른 가족 구성원이 작성한 내역은 절대 수정·삭제 불가 (원본 그대로 보존)
      const otherTxs = curTxs.filter(t => t && t.memberId && t.memberId !== u.id);
      const otherIds = new Set(otherTxs.map(t => t.id));
      const incTxs = (body.sharedData && Array.isArray(body.sharedData.txs)) ? body.sharedData.txs : [];
      const myTxs = incTxs
        .filter(t => t && t.id && !otherIds.has(t.id) && (!t.memberId || t.memberId === u.id))
        .map(t => Object.assign({}, t, {
          memberId: u.id,
          memberName: t.memberName || m.displayName,
          memberEmoji: t.memberEmoji || m.emoji
        }));
      const mergedTxs = otherTxs.concat(myTxs);
      DB.familyData[m.familyId] = { payload: { txs: mergedTxs }, updatedAt: now };
      persistDb();
      return sendJson(res, { ok: true, updatedAt: now, txs: mergedTxs });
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
