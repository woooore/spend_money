// Cloudflare Workers 백엔드 (무료 플랜: 로그인/회원가입 + 가계부 동기화 + Gemini AI 영수증 프록시)
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization'
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

async function hashPassword(password, saltHex) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(saltHex), iterations: 100000, hash: 'SHA-256' },
    key, 256
  );
  return hex(bits);
}

async function getUser(req, env) {
  const auth = req.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  const row = await env.DB.prepare(
    'SELECT u.id, u.username FROM sessions s JOIN users u ON s.user_id = u.id WHERE s.token = ? AND s.expires_at > ?'
  ).bind(token, Date.now()).first();
  return row ? { ...row, token } : null;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    const path = url.pathname;

    try {
      // 1. 회원가입 (이름·전화번호·생년월일 포함 — 아이디/비밀번호 찾기 지원)
      if (path === '/api/auth/register' && req.method === 'POST') {
        const { username, password, realName, phone, birthdate } = await req.json();
        const name = String(username || '').trim();
        const rName = String(realName || '').trim();
        const ph = String(phone || '').replace(/\D/g, '');
        const bd = String(birthdate || '').replace(/\D/g, '');
        if (name.length < 2 || String(password || '').length < 4) {
          return json({ error: '아이디는 2자 이상, 비밀번호는 4자 이상이어야 해요' }, 400);
        }
        const exists = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(name).first();
        if (exists) return json({ error: '이미 사용 중인 아이디예요' }, 409);

        const id = crypto.randomUUID();
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const pwHash = await hashPassword(password, salt);
        const token = hex(crypto.getRandomValues(new Uint8Array(32)));
        const now = Date.now();

        await env.DB.batch([
          env.DB.prepare('INSERT INTO users (id, username, pw_hash, salt, real_name, phone, birthdate, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, name, pwHash, salt, rName, ph, bd, now),
          env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(token, id, now + 30 * 86400000)
        ]);
        return json({ token, user: { id, username: name, realName: rName } });
      }

      // 1-2. 아이디 찾기 (이름 + 전화번호 + 생년월일)
      if (path === '/api/auth/find-id' && req.method === 'POST') {
        const { realName, phone, birthdate } = await req.json();
        const rName = String(realName || '').trim();
        const ph = String(phone || '').replace(/\D/g, '');
        const bd = String(birthdate || '').replace(/\D/g, '');
        if (!rName || ph.length < 9 || bd.length < 6) {
          return json({ error: '이름, 전화번호, 생년월일을 모두 입력해 주세요' }, 400);
        }
        const u = await env.DB.prepare('SELECT username FROM users WHERE real_name = ? AND phone = ? AND birthdate = ?').bind(rName, ph, bd).first();
        if (!u) return json({ error: '일치하는 회원 정보를 찾을 수 없어요' }, 404);
        return json({ username: u.username });
      }

      // 1-3. 비밀번호 재설정 (아이디 + 이름 + 전화번호 + 생년월일)
      if (path === '/api/auth/reset-password' && req.method === 'POST') {
        const { username, realName, phone, birthdate, newPassword } = await req.json();
        const name = String(username || '').trim();
        const rName = String(realName || '').trim();
        const ph = String(phone || '').replace(/\D/g, '');
        const bd = String(birthdate || '').replace(/\D/g, '');
        if (!name || !rName || ph.length < 9 || bd.length < 6 || String(newPassword || '').length < 4) {
          return json({ error: '모든 정보와 새 비밀번호(4자 이상)를 입력해 주세요' }, 400);
        }
        const u = await env.DB.prepare('SELECT id FROM users WHERE username = ? AND real_name = ? AND phone = ? AND birthdate = ?').bind(name, rName, ph, bd).first();
        if (!u) return json({ error: '일치하는 회원 정보를 찾을 수 없어요' }, 404);
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const pwHash = await hashPassword(String(newPassword), salt);
        await env.DB.prepare('UPDATE users SET pw_hash = ?, salt = ? WHERE id = ?').bind(pwHash, salt, u.id).run();
        return json({ ok: true });
      }

      // 2. 로그인
      if (path === '/api/auth/login' && req.method === 'POST') {
        const { username, password } = await req.json();
        const name = String(username || '').trim();
        const u = await env.DB.prepare('SELECT id, username, pw_hash, salt FROM users WHERE username = ?').bind(name).first();
        if (!u) return json({ error: '아이디 또는 비밀번호가 맞지 않아요' }, 401);
        const pwHash = await hashPassword(String(password || ''), u.salt);
        if (pwHash !== u.pw_hash) return json({ error: '아이디 또는 비밀번호가 맞지 않아요' }, 401);

        const token = hex(crypto.getRandomValues(new Uint8Array(32)));
        await env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
          .bind(token, u.id, Date.now() + 30 * 86400000).run();
        return json({ token, user: { id: u.id, username: u.username } });
      }

      // 3. 로그아웃
      if (path === '/api/auth/logout' && req.method === 'POST') {
        const u = await getUser(req, env);
        if (u) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(u.token).run();
        return json({ ok: true });
      }

      // 4. 내 가계부 데이터 불러오기 / 저장
      if (path === '/api/data') {
        const u = await getUser(req, env);
        if (!u) return json({ error: '로그인이 필요해요' }, 401);
        if (req.method === 'GET') {
          const row = await env.DB.prepare('SELECT payload, updated_at FROM user_data WHERE user_id = ?').bind(u.id).first();
          return json({ data: row ? JSON.parse(row.payload) : null, updatedAt: row?.updated_at || 0 });
        }
        if (req.method === 'PUT') {
          const body = await req.json();
          const now = Date.now();
          await env.DB.prepare(
            'INSERT INTO user_data (user_id, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at'
          ).bind(u.id, JSON.stringify(body.data), now).run();
          return json({ ok: true, updatedAt: now });
        }
      }

      // 5. 가족(부부) 방 생성 · 입장 · 공동 데이터 동기화 · 나가기
      if (path === '/api/family/create' && req.method === 'POST') {
        const u = await getUser(req, env);
        if (!u) return json({ error: '로그인이 필요해요' }, 401);
        const { name, password, displayName, emoji, sharedData } = await req.json();
        if (String(password || '').length < 4) return json({ error: '방 비밀번호는 4자 이상이어야 해요' }, 400);

        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const rnd = crypto.getRandomValues(new Uint8Array(6));
        const code = [...rnd].map(b => chars[b % chars.length]).join('');
        const fid = crypto.randomUUID();
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const pwHash = await hashPassword(String(password), salt);
        const now = Date.now();
        const dName = String(displayName || u.username).trim() || u.username;
        const em = String(emoji || '👨').trim() || '👨';

        await env.DB.batch([
          env.DB.prepare('INSERT INTO families (id, code, name, pw_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(fid, code, String(name || '우리 가족 가계부').trim(), pwHash, salt, now),
          env.DB.prepare('INSERT OR REPLACE INTO family_members (family_id, user_id, display_name, emoji, joined_at) VALUES (?, ?, ?, ?, ?)').bind(fid, u.id, dName, em, now),
          env.DB.prepare('INSERT INTO family_data (family_id, payload, updated_at) VALUES (?, ?, ?)').bind(fid, JSON.stringify(sharedData || { txs: [], recurring: [], recurringSkips: [], goals: [] }), now)
        ]);
        return json({ family: { id: fid, code, name: String(name || '우리 가족 가계부').trim() }, members: [{ userId: u.id, displayName: dName, emoji: em }] });
      }

      if (path === '/api/family/join' && req.method === 'POST') {
        const u = await getUser(req, env);
        if (!u) return json({ error: '로그인이 필요해요' }, 401);
        const { code, password, displayName, emoji, sharedData } = await req.json();
        const c = String(code || '').trim().toUpperCase();
        const fam = await env.DB.prepare('SELECT id, code, name, pw_hash, salt FROM families WHERE code = ?').bind(c).first();
        if (!fam) return json({ error: '입장코드를 찾을 수 없어요' }, 404);
        const pwHash = await hashPassword(String(password || ''), fam.salt);
        if (pwHash !== fam.pw_hash) return json({ error: '방 비밀번호가 맞지 않아요' }, 401);

        const now = Date.now();
        const dName = String(displayName || u.username).trim() || u.username;
        const em = String(emoji || '👩').trim() || '👩';
        await env.DB.prepare('INSERT OR REPLACE INTO family_members (family_id, user_id, display_name, emoji, joined_at) VALUES (?, ?, ?, ?, ?)')
          .bind(fam.id, u.id, dName, em, now).run();

        // 기존 방 데이터와 새로 합류한 구성원 내역 병합 (중복 id 제외)
        const row = await env.DB.prepare('SELECT payload FROM family_data WHERE family_id = ?').bind(fam.id).first();
        const curShared = row ? JSON.parse(row.payload) : { txs: [], recurring: [], recurringSkips: [], goals: [] };
        const inc = sharedData || {};
        const mergeById = (a, b) => {
          const map = new Map();
          (a || []).forEach(x => x && x.id && map.set(x.id, x));
          (b || []).forEach(x => x && x.id && !map.has(x.id) && map.set(x.id, x));
          return [...map.values()];
        };
        const merged = {
          txs: mergeById(curShared.txs, inc.txs),
          recurring: mergeById(curShared.recurring, inc.recurring),
          recurringSkips: [...new Set([...(curShared.recurringSkips || []), ...(inc.recurringSkips || [])])],
          goals: mergeById(curShared.goals, inc.goals)
        };
        await env.DB.prepare('INSERT OR REPLACE INTO family_data (family_id, payload, updated_at) VALUES (?, ?, ?)')
          .bind(fam.id, JSON.stringify(merged), now).run();
        const mems = await env.DB.prepare('SELECT user_id as userId, display_name as displayName, emoji FROM family_members WHERE family_id = ?').bind(fam.id).all();
        return json({ family: { id: fam.id, code: fam.code, name: fam.name }, members: mems.results || [], sharedData: merged });
      }

      if (path === '/api/family' && req.method === 'GET') {
        const u = await getUser(req, env);
        if (!u) return json({ error: '로그인이 필요해요' }, 401);
        const m = await env.DB.prepare('SELECT family_id, display_name, emoji FROM family_members WHERE user_id = ?').bind(u.id).first();
        if (!m) return json({ family: null, members: [], sharedData: null });
        const fam = await env.DB.prepare('SELECT id, code, name FROM families WHERE id = ?').bind(m.family_id).first();
        const mems = await env.DB.prepare('SELECT user_id as userId, display_name as displayName, emoji FROM family_members WHERE family_id = ?').bind(m.family_id).all();
        const row = await env.DB.prepare('SELECT payload, updated_at FROM family_data WHERE family_id = ?').bind(m.family_id).first();
        return json({ family: fam, me: { userId: u.id, displayName: m.display_name, emoji: m.emoji }, members: mems.results || [], sharedData: row ? JSON.parse(row.payload) : null, updatedAt: row?.updated_at || 0 });
      }

      if (path === '/api/family/data' && req.method === 'PUT') {
        const u = await getUser(req, env);
        if (!u) return json({ error: '로그인이 필요해요' }, 401);
        const m = await env.DB.prepare('SELECT family_id FROM family_members WHERE user_id = ?').bind(u.id).first();
        if (!m) return json({ error: '가입된 가족 방이 없어요' }, 404);
        const body = await req.json();
        const now = Date.now();
        await env.DB.prepare('INSERT OR REPLACE INTO family_data (family_id, payload, updated_at) VALUES (?, ?, ?)')
          .bind(m.family_id, JSON.stringify(body.sharedData || {}), now).run();
        return json({ ok: true, updatedAt: now });
      }

      if (path === '/api/family/leave' && req.method === 'POST') {
        const u = await getUser(req, env);
        if (!u) return json({ error: '로그인이 필요해요' }, 401);
        await env.DB.prepare('DELETE FROM family_members WHERE user_id = ?').bind(u.id).run();
        return json({ ok: true });
      }

      // 6. AI 영수증 분석 프록시 (Gemini API 키를 서버에만 보관)
      if (path === '/api/receipt' && req.method === 'POST') {
        if (!env.GEMINI_API_KEY) return json({ error: '서버에 GEMINI_API_KEY가 설정되지 않았어요' }, 500);
        const { imageBase64, mimeType, prompt } = await req.json();
        if (!imageBase64) return json({ error: '이미지가 없어요' }, 400);

        const models = ['gemini-2.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.0-flash', 'gemini-2.5-flash', 'gemini-2.0-flash'];
        let lastErr = 'AI 분석 실패';
        for (const model of models) {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType || 'image/jpeg', data: imageBase64 } }] }],
              generationConfig: { responseMimeType: 'application/json' }
            })
          });
          if (r.ok) {
            const d = await r.json();
            let raw = (d.candidates?.[0]?.content?.parts?.[0]?.text || '[]').trim();
            raw = raw.replace(/^```json\s*|^```\s*|```$/g, '').trim();
            return json({ items: JSON.parse(raw), model });
          }
          const e = await r.json().catch(() => ({}));
          lastErr = e.error?.message || `API 오류 (${r.status})`;
          if (r.status === 400 || r.status === 401 || r.status === 403) break;
        }
        return json({ error: lastErr }, 502);
      }

      return json({ error: 'Not Found' }, 404);
    } catch (err) {
      return json({ error: err.message || 'Server Error' }, 500);
    }
  }
};
