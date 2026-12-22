(() => {
  const APP_VERSION = 'v8.6.1';
  const $ = (s, r = document) => r.querySelector(s);
  const haptic = (ms = 12) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { } };
  const isAdminUser = () => !!(AUTH && AUTH.user && (AUTH.user.role === 'admin' || AUTH.user.username === 'dnwogur'));
  const payLabelOf = t => {
    const c = cardOf(t && t.cardId);
    if (c) return (c.emoji || '💳') + (c.nickname || c.name);
    if (t && t.payment === 'cash') return '💵현금';
    if (t && t.payment === 'voucher') return '🎟️상품권';
    if (t && t.payment === 'gifticon') return '🎁기프티콘';
    return '';
  };
  const KEY = 'howSpendMoney.v1';
  const AUTH_KEY = 'howSpendMoney.auth.v1';
  // 말콕 전용 백엔드 API 서버 주소 (고정 연결 — 사용자 화면에 서버 주소 칸 숨김)
  const DEFAULT_SERVER_URL = 'http://168.110.49.53:3400';
  const BUILTIN_EXP = Object.keys(Parser.CATEGORIES);
  const BUILTIN_INC = Object.keys(Parser.INCOME_CATEGORIES);
  const EXP_CATS = [...BUILTIN_EXP], INC_CATS = [...BUILTIN_INC];
  const ICON = { 식비: '🍚', 교통: '🚌', 쇼핑: '🛍️', 생활: '🧻', 주거통신: '🏠', 의료건강: '💊', 문화여가: '🎬', 교육: '📚', 경조사: '🎁', 미용: '💇', 기타지출: '💸', 급여: '💰', 용돈: '🧧', 부수입: '💵', 기타수입: '➕' };
  const BASE_ICON = { ...ICON };
  // 사용자 카테고리/키워드를 목록·아이콘에 반영 (기타지출/기타수입은 맨 뒤 유지)
  function refreshCats() {
    const cc = S.customCats || [];
    const build = (builtin, type, last) => [...builtin.filter(c => c !== last), ...cc.filter(c => c.type === type).map(c => c.name), last];
    EXP_CATS.splice(0, EXP_CATS.length, ...build(BUILTIN_EXP, 'expense', '기타지출'));
    INC_CATS.splice(0, INC_CATS.length, ...build(BUILTIN_INC, 'income', '기타수입'));
    Object.keys(ICON).forEach(k => delete ICON[k]); Object.assign(ICON, BASE_ICON);
    cc.forEach(c => ICON[c.name] = c.emoji || '🏷️');
  }
  const incomeCatNames = () => [...BUILTIN_INC, ...(S.customCats || []).filter(c => c.type === 'income').map(c => c.name)];
  const won = n => Math.round(n).toLocaleString('ko-KR') + '원';
  const fmtTxAmt = (n, cur) => cur ? (Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + cur) : won(n);
  const krwAmount = t => t.currency ? 0 : effectiveAmount(t);
  const uid = () => Math.random().toString(36).slice(2, 10);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const moneyVal = el => el ? (parseInt(String(el.value || '').replace(/[^0-9]/g, ''), 10) || 0) : 0;
  const fmtMoney = n => (+n > 0 ? Math.round(+n).toLocaleString('ko-KR') : '');

  // 커서 위치를 유지하며 3자리 콤마 자동 포맷
  function bindMoneyInput(el, onChange) {
    if (!el) return;
    el.addEventListener('input', () => {
      const raw = el.value;
      const digitsBefore = (raw.slice(0, el.selectionStart || 0).match(/\d/g) || []).length;
      const digits = raw.replace(/\D/g, '');
      if (!digits) { el.value = ''; if (onChange) onChange(0); return; }
      const num = parseInt(digits, 10);
      const fmt = num.toLocaleString('ko-KR');
      el.value = fmt;
      let pos = 0, seen = 0;
      while (pos < fmt.length && seen < digitsBefore) {
        if (/\d/.test(fmt[pos])) seen++;
        pos++;
      }
      try { el.setSelectionRange(pos, pos); } catch (e) { }
      if (onChange) onChange(num);
    });
  }

  // 엔터키로 다음 입력칸·선택지로 자동 이동 (한글 조합 중 중복 실행 방지)
  function bindEnterFlow(root, getSteps, onFinal) {
    const clearStepHi = () => root.querySelectorAll('.step-active').forEach(x => x.classList.remove('step-active'));
    const visibleSteps = () => (getSteps() || []).filter(el => el && el.offsetParent !== null && !el.disabled);

    function focusStep(el) {
      clearStepHi();
      if (!el) { if (onFinal) onFinal(); return; }
      if (el.hasAttribute('data-choice-group')) {
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        const box = el.closest('.step-box') || el;
        box.classList.add('step-active');
        box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const target = el.querySelector('.on') || el.querySelector('button');
        if (target) setTimeout(() => { try { target.focus({ preventScroll: true }); } catch (e) { } }, 40);
      } else {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => {
          try { el.focus({ preventScroll: true }); } catch (e) { }
          if (el.tagName === 'SELECT' && el.showPicker) { try { el.showPicker(); } catch (e) { } }
        }, 40);
      }
    }

    function advanceFrom(curEl) {
      const steps = visibleSteps();
      const idx = steps.findIndex(s => s === curEl || s.contains(curEl));
      if (idx >= 0 && idx + 1 < steps.length) focusStep(steps[idx + 1]);
      else { clearStepHi(); if (onFinal) onFinal(); }
    }

    const syncHints = () => {
      const steps = visibleSteps();
      steps.forEach((s, i) => {
        if (s.tagName === 'INPUT' || s.tagName === 'TEXTAREA') {
          s.setAttribute('enterkeyhint', i === steps.length - 1 ? 'done' : 'next');
        }
      });
    };
    syncHints();

    root.addEventListener('focusin', e => {
      const grp = e.target.closest('[data-choice-group]');
      clearStepHi();
      if (grp) (grp.closest('.step-box') || grp).classList.add('step-active');
    });

    root.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229) return;
      const grp = e.target.closest('[data-choice-group]');
      if (grp && ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
        const btns = [...grp.querySelectorAll('button')];
        if (!btns.length) return;
        e.preventDefault();
        let idx = btns.indexOf(document.activeElement);
        if (idx < 0) idx = btns.findIndex(b => b.classList.contains('on'));
        const dir = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1;
        const next = btns[(idx + dir + btns.length) % btns.length];
        if (next) { next.click(); next.focus({ preventScroll: true }); }
        return;
      }
      if (e.key !== 'Enter' || e.shiftKey) return;
      const t = e.target;
      if (t.id === 'fSent') return; // 문장 분석칸은 자체 엔터 처리
      if (t.tagName === 'BUTTON' && !grp) return; // 일반 버튼(저장/취소)은 기본 클릭 유지
      const steps = visibleSteps();
      const hit = steps.find(s => s === t || s.contains(t));
      if (!hit) return;
      e.preventDefault();
      syncHints();
      advanceFrom(hit);
    });

    return { focusStep, syncHints };
  }

  let S = load();
  let cur = new Date(); cur.setDate(1);
  let selDay = Parser.ymd(new Date());
  let tab = 'calendar';
  let query = '';
  let memberFilter = null; // 가족 연동 시 기본 본인(me.userId), 'all' 또는 특정 구성원 userId
  let catMemberFilter = null; // 통계 > 카테고리별 지출 카드 내 미니 탭 ('all' 또는 userId)
  let statsRange = { enabled: false, start: '', end: '' }; // 통계 탭 사용자 지정 기간 조회

  function createEmptyState() {
    return {
      txs: [], cards: [], customCats: [], keywords: {}, recurring: [],
      recurringSkips: [], favorites: [], seenNotifs: [], goals: [],
      settings: { salary: 0, budget: 0, catBudgets: {} }
    };
  }
  function normalizeState(s) {
    const d = (s && typeof s === 'object') ? s : createEmptyState();
    d.txs ||= []; d.cards ||= []; d.customCats ||= []; d.keywords ||= {};
    d.recurring ||= []; d.recurringSkips ||= []; d.favorites ||= [];
    d.seenNotifs ||= []; d.goals ||= [];
    d.settings ||= { salary: 0, budget: 0 };
    d.settings.catBudgets ||= {};
    return d;
  }
  function resetLocalState() {
    if (typeof syncTimer !== 'undefined') clearTimeout(syncTimer);
    S = createEmptyState();
    try { localStorage.removeItem(KEY); } catch (e) { }
    memberFilter = null;
    catMemberFilter = null;
    query = '';
    tab = 'calendar';
    refreshCats();
    applyTheme();
  }
  function load() {
    try { const d = JSON.parse(localStorage.getItem(KEY)); if (d) return normalizeState(d); } catch (e) { }
    return createEmptyState();
  }
  function applyTheme() {
    const t = S.settings.theme;
    document.documentElement.dataset.theme = (t === 'dark' || t === 'auto') ? t : 'light';
    document.documentElement.dataset.accent = S.settings.accent || 'blue';
    document.documentElement.dataset.bg = S.settings.bgStyle || 'gray';
    document.documentElement.dataset.font = S.settings.fontFamily || 'pretendard';
    const fs = Math.min(1.22, Math.max(0.9, Number(S.settings.fontScale) || 1));
    document.documentElement.style.setProperty('--font-scale', fs);
  }
  applyTheme();
  S.customCats ||= []; S.keywords ||= {}; S.recurring ||= []; S.recurringSkips ||= []; S.favorites ||= []; S.seenNotifs ||= []; S.goals ||= []; S.settings ||= { salary: 0, budget: 0 }; S.settings.catBudgets ||= {};
  const getStartDay = () => Math.min(28, Math.max(1, +S.settings.monthStartDay || 1));
  // 월급날(시작일)이 설정된 경우 오늘이 포함된 주기로 초기 월 보정
  if (getStartDay() > 1 && new Date().getDate() < getStartDay()) {
    cur.setMonth(cur.getMonth() - 1);
  }
  let AUTH = loadAuth();
  function loadAuth() {
    try { return JSON.parse(localStorage.getItem(AUTH_KEY)) || {}; } catch (e) { return {}; }
  }
  const saveAuth = () => localStorage.setItem(AUTH_KEY, JSON.stringify(AUTH));
  const getServerUrl = () => (AUTH.serverUrl || DEFAULT_SERVER_URL || '').replace(/\/+$/, '');
  async function apiFetch(path, opts = {}) {
    const base = getServerUrl();
    if (!base) throw new Error('서버 주소가 설정되지 않았어요');
    const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    if (AUTH.token) headers.Authorization = 'Bearer ' + AUTH.token;
    const res = await fetch(base + path, Object.assign({}, opts, { headers }));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `서버 오류 (${res.status})`);
    return data;
  }
  let syncTimer = null;
  function isOtherMemberTx(t) {
    if (!t || !S.family || !S.family.me || !t.memberId) return false;
    return t.memberId !== S.family.me.userId;
  }
  function getSharedPayload() {
    // 가족 방에는 내 지출·수입 내역(txs)만 공유 (목표·고정비·카드·설정은 각자 개인 DB에 독립 유지)
    return { txs: (S.txs || []).filter(t => !isOtherMemberTx(t)) };
  }
  function scheduleSync() {
    if (!AUTH.token || !getServerUrl()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      // 개인 DB에는 내 내역·목표·고정비·카드·설정만 독립 저장 (다른 가족 내역 제외)
      const personalData = Object.assign({}, S, { txs: (S.txs || []).filter(t => !isOtherMemberTx(t)) });
      apiFetch('/api/data', { method: 'PUT', body: JSON.stringify({ data: personalData }) }).catch(() => { });
      // 가족 방에 연동 중이면 내 지출·수입 내역(txs)만 가족 방에 병합 동기화 (타인 내역은 서버에서 원본 보존)
      if (S.family && !S.family.isLocal && S.family.id) {
        apiFetch('/api/family/data', { method: 'PUT', body: JSON.stringify({ sharedData: getSharedPayload() }) }).catch(() => { });
      }
    }, 500);
  }
  const getFamilyMembers = () => {
    const raw = (S.family && Array.isArray(S.family.members)) ? S.family.members : [];
    const myId = S.family && S.family.me ? S.family.me.userId : null;
    if (!myId) return raw;
    // 본인 계정이 항상 맨 앞(0번)에 오도록 정렬
    return [...raw].sort((a, b) => (a.userId === myId ? -1 : (b.userId === myId ? 1 : 0)));
  };
  const getDefaultMember = () => {
    if (!S.family || !S.family.me) return null;
    return S.family.me;
  };
  const resolveMemberFilter = () => {
    const fMems = getFamilyMembers();
    if (fMems.length < 2) { memberFilter = 'all'; return 'all'; }
    const myId = (S.family && S.family.me && S.family.me.userId) || fMems[0].userId;
    if (!memberFilter || (memberFilter !== 'all' && !fMems.some(m => m.userId === memberFilter))) {
      memberFilter = myId; // 기본값: 본인 계정 먼저!
    }
    return memberFilter;
  };
  function stampMember(tx, override) {
    const m = (override && override.memberName)
      ? { userId: override.memberId, displayName: override.memberName, emoji: override.memberEmoji }
      : getDefaultMember();
    if (m && m.displayName) {
      tx.memberId = m.userId;
      tx.memberName = m.displayName;
      tx.memberEmoji = m.emoji || '👤';
    }
    return tx;
  }
  const save = () => {
    if (AUTH && AUTH.user && AUTH.user.id) S._ownerId = AUTH.user.id;
    localStorage.setItem(KEY, JSON.stringify(S));
    scheduleSync();
  };
  const mKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const curKey = () => mKey(cur);
  const prevKey = () => { const d = new Date(cur); d.setMonth(d.getMonth() - 1); return mKey(d); };
  // 더치페이(N빵)·정산 차감 시 내 실제 지출 부담금 반환 (카드 실적은 원 결제금액 t.amount 유지)
  const effectiveAmount = t => (t && t.type === 'expense' && t.myShare != null && t.myShare >= 0 && t.myShare < t.amount) ? t.myShare : (t ? t.amount : 0);
  // 월급날 기준 한 달 주기 계산
  function periodRange(baseDate) {
    const sd = getStartDay();
    const y = baseDate.getFullYear(), m = baseDate.getMonth();
    const startDate = new Date(y, m, sd);
    const endDate = sd === 1 ? new Date(y, m + 1, 0) : new Date(y, m + 1, sd - 1);
    const fmtMD = d => `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    return { start: Parser.ymd(startDate), end: Parser.ymd(endDate), startDate, endDate, label: `${fmtMD(startDate)}~${fmtMD(endDate)}` };
  }
  const periodTxs = (baseDate, mfOverride) => {
    const r = periodRange(baseDate);
    const mf = mfOverride !== undefined ? mfOverride : resolveMemberFilter();
    return S.txs.filter(t => t.date >= r.start && t.date <= r.end && (mf === 'all' || t.memberId === mf));
  };
  const monthTxs = k => {
    const [y, m] = k.split('-').map(Number);
    return periodTxs(new Date(y, m - 1, 1));
  };
  const cardOf = id => S.cards.find(c => c.id === id);
  function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.h); if (ms > 0) toast.h = setTimeout(() => t.classList.add('hidden'), ms); }

  // ---------- 카드 혜택 계산 ----------
  function rateOf(card, cat) {
    if (card.rules && card.rules[cat] != null) return card.rules[cat];
    return card.defaultRate || 0;
  }
  function parseRules(str) {
    const rules = {}; let def = 0;
    (str || '').split(/[,\n]/).forEach(p => {
      const m = p.split(/[:=]/); if (m.length < 2) return;
      const k = m[0].trim(), v = parseFloat(m[1]);
      if (isNaN(v)) return;
      if (/기본|전체|default/.test(k)) def = v; else rules[k] = v;
    });
    return { rules, def };
  }
  const rulesToStr = c => ['기본:' + (c.defaultRate || 0), ...Object.entries(c.rules || {}).map(([k, v]) => k + ':' + v)].join(', ');

  function cardStats(key, pKey) {
    const out = {};
    const curList = monthTxs(key);
    const prevList = monthTxs(pKey);
    S.cards.forEach(c => {
      const cTxs = curList.filter(t => t.type === 'expense' && t.cardId === c.id);
      const spend = cTxs.reduce((a, t) => a + t.amount, 0);
      const instSpend = cTxs.filter(t => t.installmentGroup).reduce((a, t) => a + t.amount, 0);
      const recSpend = cTxs.filter(t => t.recurringId).reduce((a, t) => a + t.amount, 0);
      const prev = prevList.filter(t => t.type === 'expense' && t.cardId === c.id).reduce((a, t) => a + t.amount, 0);
      let pts = cTxs.reduce((a, t) => a + t.amount * rateOf(c, t.category) / 100, 0);
      const eligible = !c.minSpend || prev >= c.minSpend;
      if (c.cap && pts > c.cap) pts = c.cap;
      out[c.id] = { spend, instSpend, recSpend, prev, pts, eligible };
    });
    return out;
  }

  // ---------- 매달 고정비 자동 생성 엔진 ----------
  function resolveRecurringDay(r) {
    if (r.dayMode === 'cardPayDay') {
      const c = cardOf(r.cardId);
      if (c && c.payDay >= 1 && c.payDay <= 28) return c.payDay;
    }
    return Math.min(31, Math.max(1, +r.day || 1));
  }
  function recurringDayLabel(r) {
    if (r.dayMode === 'cardPayDay') {
      const c = cardOf(r.cardId);
      if (c && c.payDay >= 1 && c.payDay <= 28) return `카드결제일(매월 ${c.payDay}일)`;
      return `카드결제일(미설정→매월 ${r.day || 1}일)`;
    }
    return (+r.day >= 31) ? '매월 말일' : `매월 ${r.day || 1}일`;
  }
  function ensureRecurringForMonth(ym) {
    if (!S.recurring || !S.recurring.length) return false;
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    let changed = false;
    for (const r of S.recurring) {
      if (r.active === false) continue;
      if (r.startMonth && ym < r.startMonth) continue;
      const skipKey = r.id + ':' + ym;
      if ((S.recurringSkips || []).includes(skipKey)) continue;
      const existing = S.txs.find(t => t.recurringId === r.id && t.recurringMonth === ym);
      if (existing) {
        if (!existing.memberId && getDefaultMember()) { stampMember(existing); changed = true; }
        continue;
      }
      const day = Math.min(lastDay, resolveRecurringDay(r));
      const date = `${ym}-${String(day).padStart(2, '0')}`;
      S.txs.push(stampMember({
        id: uid(), type: r.type || 'expense', amount: r.amount, date,
        category: r.category, memo: r.memo, cardId: r.cardId || null,
        payment: r.cardId ? 'card' : (r.payment || 'none'),
        recurringId: r.id, recurringMonth: ym
      }));
      changed = true;
    }
    return changed;
  }
  function ensureRecurringAhead() {
    let changed = false;
    const base = nowKST();
    for (let i = 0; i <= 3; i++) {
      const d = new Date(base.getFullYear(), base.getMonth() + i, 1);
      if (ensureRecurringForMonth(mKey(d))) changed = true;
    }
    if (ensureRecurringForMonth(curKey())) changed = true;
    if (changed) save();
    if (typeof syncRecurringReminders === 'function') syncRecurringReminders();
  }

  // ---------- 렌더 ----------
  function render() {
    S.customCats ||= []; S.keywords ||= {}; S.recurring ||= []; S.recurringSkips ||= []; S.favorites ||= []; S.seenNotifs ||= []; S.goals ||= []; S.settings ||= { salary: 0, budget: 0 }; S.settings.catBudgets ||= {};
    refreshCats();
    ensureRecurringAhead();
    const ab = $('#authBtn');
    if (ab) {
      ab.textContent = AUTH.user ? '👤 ' + AUTH.user.username : '로그인';
      ab.classList.toggle('on', !!AUTH.user);
    }
    const fMems = getFamilyMembers();
    const activeMf = resolveMemberFilter();
    const pr = periodRange(cur);
    $('#monthTitle').innerHTML = `${cur.getFullYear()}년 ${cur.getMonth() + 1}월${getStartDay() > 1 ? `<div style="font-size:11px;font-weight:500;color:var(--mut);margin-top:2px">${pr.label}</div>` : ''}`;
    const txs = periodTxs(cur);
    const inc = txs.filter(t => t.type === 'income' && !t.currency).reduce((a, t) => a + t.amount, 0);
    const exp = txs.filter(t => t.type === 'expense').reduce((a, t) => a + krwAmount(t), 0);
    // 전체 모드일 때 하단에 구성원별 지출 요약 칩 표시 (클릭 시 해당 구성원 탭으로 즉시 이동)
    let sumMemHtml = '';
    if (fMems.length >= 2 && activeMf === 'all') {
      const chips = fMems.map(m => {
        const mExp = txs.filter(t => t.type === 'expense' && t.memberId === m.userId).reduce((a, t) => a + krwAmount(t), 0);
        return `<span class="sum-m" data-sum-fm="${esc(m.userId)}">${esc(m.emoji || '👤')} ${esc(m.displayName)} <b class="exp" style="font-size:12px">-${won(mExp)}</b></span>`;
      }).join('');
      sumMemHtml = `<div class="sum-members">${chips}</div>`;
    }
    $('#summary').innerHTML = `<div><small>수입</small><b class="inc">${won(inc)}</b></div><div><small>지출</small><b class="exp">${won(exp)}</b></div><div><small>합계</small><b>${won(inc - exp)}</b></div>${sumMemHtml}`;
    $('#summary').querySelectorAll('[data-sum-fm]').forEach(el => {
      el.onclick = () => { haptic(10); memberFilter = el.dataset.sumFm; catMemberFilter = memberFilter; render(); };
    });

    // 오늘 써도 되는 돈 (일일 권장 예산 배너)
    let dBar = $('#dailyBar');
    if (!dBar) {
      dBar = document.createElement('div');
      dBar.id = 'dailyBar';
      $('#summary').insertAdjacentElement('afterend', dBar);
    }
    const bud = +S.settings.budget || 0;
    const todayS = Parser.ymd(nowKST());
    if (bud > 0 && todayS >= pr.start && todayS <= pr.end) {
      const rem = bud - exp;
      const t0 = new Date(todayS + 'T00:00:00'), tEnd = new Date(pr.end + 'T00:00:00');
      const daysLeft = Math.max(1, Math.round((tEnd - t0) / 864e5) + 1);
      const perDay = Math.floor(rem / daysLeft);
      dBar.innerHTML = `<div class="tip ${rem >= 0 ? 'good' : ''}" style="margin:0 12px 10px;text-align:center;font-size:13px">${rem >= 0
          ? `💡 오늘 써도 되는 돈 <b>${won(perDay)}</b> · 남은 예산 ${won(rem)} <span class="muted">(${daysLeft}일 남음)</span>`
          : `⚠️ 이번 달 예산을 <b class="exp">${won(-rem)}</b> 초과했어요 <span class="muted">(${daysLeft}일 남음)</span>`
        }</div>`;
    } else {
      dBar.innerHTML = '';
    }

    // 👨‍👩‍👧 가족 구성원 필터 바 (본인 계정 먼저 → 다른 가족 → 전체 순)
    let fBar = $('#familyBar');
    if (!fBar) {
      fBar = document.createElement('div');
      fBar.id = 'familyBar';
      dBar.insertAdjacentElement('afterend', fBar);
    }
    const myId = S.family && S.family.me ? S.family.me.userId : null;
    if (fMems.length >= 2) {
      fBar.innerHTML = `<div class="chips" style="margin:0 16px 10px;justify-content:center">
        ${fMems.map(m => `<button type="button" class="chip ${activeMf === m.userId ? 'on' : ''}" data-fm="${esc(m.userId)}">${esc(m.emoji || '👤')} ${esc(m.displayName)}${m.userId === myId ? ' <small style="opacity:.78">(나)</small>' : ''}</button>`).join('')}
        <button type="button" class="chip ${activeMf === 'all' ? 'on' : ''}" data-fm="all">👨‍👩‍👧 전체</button>
      </div>`;
      fBar.onclick = e => {
        const b = e.target.closest('[data-fm]'); if (!b) return;
        haptic(10);
        memberFilter = b.dataset.fm;
        catMemberFilter = memberFilter;
        render();
      };
    } else {
      memberFilter = 'all';
      fBar.innerHTML = '';
    }

    const adminBtn = $('#adminNavBtn');
    if (adminBtn) adminBtn.style.display = isAdminUser() ? '' : 'none';
    if (tab === 'admin' && !isAdminUser()) tab = 'calendar';
    document.querySelectorAll('.tab').forEach(e => e.classList.toggle('active', e.id === 'tab-' + tab));
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    if (typeof syncNavPill === 'function') syncNavPill(false);
    ({ calendar: renderCalendar, list: renderList, stats: renderStats, manage: renderManage, settings: renderSettings, admin: renderAdmin })[tab]();
  }

  function txRow(t) {
    const pay = payLabelOf(t);
    const feeTxt = t.interestFee > 0 ? ` · 이자 ${won(t.interestFee)} 포함` : '';
    const isSplit = t.type === 'expense' && t.myShare != null && t.myShare < t.amount;
    const eff = effectiveAmount(t);
    const splitBadge = isSplit ? `<span class="badge" style="margin-left:0;margin-right:4px">🤝${t.splitCount ? t.splitCount + '빵' : '정산'}</span>` : '';
    const moodBadge = t.mood === 'impulse' ? '<span class="badge" style="margin-left:0;margin-right:4px;color:var(--exp)">😅아까움</span>' : (t.mood === 'good' ? '<span class="badge" style="margin-left:0;margin-right:4px;color:var(--inc)">👍잘씀</span>' : '');
    const memBadge = (getFamilyMembers().length >= 2 && t.memberName) ? `<span class="badge" style="margin-left:0;margin-right:4px">${esc(t.memberEmoji || '👤')}${esc(t.memberName)}</span>` : '';
    const splitSub = isSplit ? ` · 결제 ${fmtTxAmt(t.amount, t.currency)}` : '';
    return `<div class="tx" data-id="${t.id}"><div class="ic" data-c="${esc(t.category || '')}">${ICON[t.category] || '💸'}</div>
      <div class="mid"><div>${memBadge}${t.recurringId ? '<span class="badge" style="margin-left:0;margin-right:4px">🔁고정</span>' : ''}${splitBadge}${moodBadge}${esc(t.memo || t.category)}</div><small>${t.category}${pay ? ' · ' + esc(pay) : ''}${feeTxt}${splitSub}${t.date ? ' · ' + t.date.slice(5) : ''}</small></div>
      <div class="amt ${t.type === 'income' ? 'inc' : 'exp'}">${t.type === 'income' ? '+' : '-'}${fmtTxAmt(eff, t.currency)}</div></div>`;
  }
  function bindTx(root) { root.querySelectorAll('.tx').forEach(e => e.onclick = () => openForm(S.txs.find(t => t.id === e.dataset.id))); }

  // 자주 쓰는 1초 원터치 항목 계산 (고정 즐겨찾기 + 최근 빈도 상위 자동 추천)
  function getQuickFavorites() {
    const pinned = (S.favorites || []).map(f => ({ ...f, pinned: true }));
    if (pinned.length >= 5) return pinned.slice(0, 6);
    const freq = {};
    S.txs.filter(t => t.type === 'expense' && !t.installmentGroup && !t.recurringId && t.memo).forEach(t => {
      const k = `${t.memo}|${t.amount}|${t.category}`;
      if (!freq[k]) freq[k] = { count: 0, memo: t.memo, amount: t.amount, category: t.category, cardId: t.cardId, payment: t.payment };
      freq[k].count++;
    });
    const auto = Object.values(freq)
      .filter(x => x.count >= 2 && !pinned.some(p => p.memo === x.memo && p.amount === x.amount))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5 - pinned.length);
    return [...pinned, ...auto];
  }

  // 🌟 굿 소비 기준 설정 & 통계 (일 / 주 / 월 단위 + 사용자 지정 한도)
  function getGoodSpendConfig() {
    const gs = (S.settings && S.settings.goodSpend) || {};
    const unit = (gs.unit === 'week' || gs.unit === 'month') ? gs.unit : 'day';
    const limit = Math.max(0, Number(gs.limit) || 0);
    return { unit, limit };
  }

  function computeGoodSpendStats(baseDate) {
    const { unit, limit } = getGoodSpendConfig();
    const pr = periodRange(baseDate);
    const todayS = Parser.ymd(nowKST());
    const endCap = todayS < pr.end ? todayS : pr.end;
    const pTxs = periodTxs(baseDate).filter(t => t.type === 'expense');

    const varByDay = {}, impByDay = {};
    pTxs.forEach(t => {
      if (!t.recurringId) varByDay[t.date] = (varByDay[t.date] || 0) + effectiveAmount(t);
      if (t.mood === 'impulse') impByDay[t.date] = true;
    });

    const goodMap = {};
    if (unit === 'week') {
      const weeks = [];
      let curW = null;
      if (endCap >= pr.start) {
        const capDt = new Date(endCap + 'T00:00:00');
        for (let dt = new Date(pr.startDate); dt <= capDt; dt.setDate(dt.getDate() + 1)) {
          const ds = Parser.ymd(dt);
          if (!curW || dt.getDay() === 0) {
            curW = { days: [], spent: 0, imp: false };
            weeks.push(curW);
          }
          curW.days.push(ds);
          curW.spent += (varByDay[ds] || 0);
          if (impByDay[ds]) curW.imp = true;
        }
      }
      let goodCount = 0, streak = 0;
      weeks.forEach(w => {
        const ok = !w.imp && (limit === 0 || w.spent <= limit);
        if (ok) {
          goodCount++;
          streak++;
          w.days.forEach(ds => { goodMap[ds] = true; });
        } else {
          streak = 0;
        }
      });
      const lastW = weeks[weeks.length - 1];
      const todayGood = !!(lastW && !lastW.imp && (limit === 0 || lastW.spent <= limit));
      const curSpent = lastW ? lastW.spent : 0;
      return { unit, limit, goodMap, goodCount, streak, curSpent, todayGood };
    }

    if (unit === 'month') {
      const mf = resolveMemberFilter();
      const baseDt = new Date(baseDate.getFullYear(), baseDate.getMonth(), 1);
      const months = [];
      for (let i = 11; i >= 0; i--) {
        const md = new Date(baseDt.getFullYear(), baseDt.getMonth() - i, 1);
        const mPr = periodRange(md);
        const mEndCap = todayS < mPr.end ? todayS : mPr.end;
        if (mEndCap < mPr.start) continue;
        const mTxs = S.txs.filter(t => t.type === 'expense' && t.date >= mPr.start && t.date <= mEndCap && (mf === 'all' || t.memberId === mf));
        if (i > 0 && !mTxs.length && !months.length) continue;
        const spent = mTxs.filter(t => !t.recurringId).reduce((a, t) => a + effectiveAmount(t), 0);
        const imp = mTxs.some(t => t.mood === 'impulse');
        months.push({ ok: !imp && (limit === 0 || spent <= limit), spent, isCur: i === 0 });
      }
      let streak = 0;
      months.forEach(m => { if (m.ok) streak++; else streak = 0; });
      const curM = months[months.length - 1] || { ok: true, spent: 0 };
      if (curM.ok && endCap >= pr.start) {
        const capDt = new Date(endCap + 'T00:00:00');
        for (let dt = new Date(pr.startDate); dt <= capDt; dt.setDate(dt.getDate() + 1)) {
          goodMap[Parser.ymd(dt)] = true;
        }
      }
      return { unit, limit, goodMap, goodCount: curM.ok ? 1 : 0, streak, curSpent: curM.spent, todayGood: !!curM.ok };
    }

    // unit === 'day'
    let goodCount = 0, streak = 0;
    if (endCap >= pr.start) {
      const capDt = new Date(endCap + 'T00:00:00');
      for (let dt = new Date(pr.startDate); dt <= capDt; dt.setDate(dt.getDate() + 1)) {
        const ds = Parser.ymd(dt);
        const ok = !impByDay[ds] && (limit === 0 || (varByDay[ds] || 0) <= limit);
        if (ok) { goodMap[ds] = true; goodCount++; streak++; }
        else { streak = 0; }
      }
    }
    const curSpent = varByDay[endCap] || 0;
    return { unit, limit, goodMap, goodCount, streak, curSpent, todayGood: !!goodMap[endCap] };
  }

  function openGoodSpendModal() {
    const cfg = getGoodSpendConfig();
    let selUnit = cfg.unit;
    const presetsByUnit = {
      day: [['1만원', 10000], ['2만원', 20000], ['3만원', 30000], ['제한없음', 0]],
      week: [['5만원', 50000], ['10만원', 100000], ['15만원', 150000], ['제한없음', 0]],
      month: [['30만원', 300000], ['50만원', 500000], ['100만원', 1000000], ['제한없음', 0]]
    };
    const unitDesc = { day: '하루 변동지출 한도 (예: 일 20,000원 이하)', week: '일주일(일~토) 변동지출 한도 (예: 주 100,000원 이하)', month: '한 달 변동지출 한도 (예: 월 500,000원 이하)' };
    openModal(`<h3 style="margin-top:0">🌟 굿 소비 기준 설정</h3>
      <p class="muted" style="margin:0 0 10px">내가 정한 단위와 금액 이하로 쓰고 충동소비(😅 아까움)가 없으면 굿 소비로 기록돼요.</p>
      <label>기준 단위</label>
      <div class="seg" id="gsUnitSeg">
        <button type="button" data-u="day" class="${selUnit === 'day' ? 'on i' : ''}">일 단위 (N일차)</button>
        <button type="button" data-u="week" class="${selUnit === 'week' ? 'on i' : ''}">주 단위 (N주차)</button>
        <button type="button" data-u="month" class="${selUnit === 'month' ? 'on i' : ''}">월 단위 (N달차)</button>
      </div>
      <label id="gsDesc" style="margin-top:12px">${unitDesc[selUnit]}</label>
      <div class="amt-box"><input id="gsLimit" type="text" inputmode="numeric" autocomplete="off" placeholder="0 (금액 제한 없음)" value="${cfg.limit > 0 ? cfg.limit.toLocaleString() : ''}"><span class="unit">원 이하</span></div>
      <div class="chips" id="gsPresets" style="margin-top:8px"></div>
      <div class="btns" style="margin-top:16px">
        <button type="button" class="btn gray" id="gsCancel">취소</button>
        <button type="button" class="btn" id="gsSave">저장</button>
      </div>`);
    const renderPresets = () => {
      $('#gsDesc').textContent = unitDesc[selUnit];
      $('#gsPresets').innerHTML = presetsByUnit[selUnit].map(([lb, v]) => `<button type="button" class="chip" data-v="${v}">${lb}</button>`).join('');
      $('#gsPresets').onclick = e => {
        const b = e.target.closest('[data-v]'); if (!b) return;
        const v = +b.dataset.v;
        $('#gsLimit').value = v > 0 ? v.toLocaleString() : '';
      };
    };
    bindMoneyInput($('#gsLimit'));
    renderPresets();
    $('#gsUnitSeg').onclick = e => {
      const b = e.target.closest('[data-u]'); if (!b) return;
      selUnit = b.dataset.u;
      document.querySelectorAll('#gsUnitSeg button').forEach(x => x.classList.toggle('on', x === b) || x.classList.toggle('i', x === b));
      renderPresets();
    };
    $('#gsCancel').onclick = closeModal;
    $('#gsSave').onclick = () => {
      const lim = moneyVal($('#gsLimit'));
      S.settings.goodSpend = { unit: selUnit, limit: Math.max(0, lim || 0) };
      save(); closeModal(); render();
      toast('🌟 굿 소비 기준이 저장됐어요!');
    };
  }

  function renderCalendar() {
    const el = $('#tab-calendar');
    const pr = periodRange(cur);
    const todayS = Parser.ymd(nowKST());
    // 다른 달로 이동했을 때 이전 달에 선택돼 있던 날짜(selDay) 내역이 남지 않도록 현재 기간으로 자동 보정
    if (!selDay || selDay < pr.start || selDay > pr.end) {
      selDay = (todayS >= pr.start && todayS <= pr.end) ? todayS : pr.start;
    }
    const byDay = {};
    periodTxs(cur).forEach(t => {
      const b = (byDay[t.date] ||= { i: 0, e: 0, fx: [] });
      if (t.currency) {
        b.fx.push({ sign: t.type === 'income' ? '+' : '-', txt: fmtTxAmt(effectiveAmount(t), t.currency), type: t.type });
      } else if (t.type === 'income') b.i += t.amount;
      else b.e += effectiveAmount(t);
    });
    const gs = computeGoodSpendStats(cur);

    // 🌟 굿 소비 배너 (일/주/월 사용자 기준) + ⚡ 1초 원터치 즐겨찾기 바
    const favs = getQuickFavorites();
    const unitTitle = gs.unit === 'week'
      ? (gs.streak > 0 ? `🌟 굿 소비 연속 <span class="inc">${gs.streak}주차</span>!` : '🌱 이번 주 굿 소비 1주차 도전!')
      : gs.unit === 'month'
        ? (gs.streak > 0 ? `🌟 굿 소비 연속 <span class="inc">${gs.streak}달차</span>!` : '🌱 이번 달 굿 소비 0달차 (1달차 도전!)')
        : (gs.streak > 0 ? `🌟 굿 소비 연속 <span class="inc">${gs.streak}일차</span>!` : '🌱 오늘부터 굿 소비 1일차 시작!');
    const limitTxt = gs.limit > 0
      ? `${gs.unit === 'week' ? '주' : gs.unit === 'month' ? '월' : '일'} ${won(gs.limit)} 이하`
      : '충동소비 없음';
    const unitSub = gs.unit === 'week'
      ? `이번 달 ${gs.goodCount}주 성공 · ${limitTxt} (이번 주 ${won(gs.curSpent)} 사용)`
      : gs.unit === 'month'
        ? `${limitTxt} · 이번 달 ${won(gs.curSpent)} 사용`
        : `이번 달 굿 소비 ${gs.goodCount}일 · ${limitTxt}`;
    let h = `<div class="box" style="padding:9px 12px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:6px">
      <div style="min-width:0;flex:1"><div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${unitTitle}</div>
        <small class="muted" style="font-size:11px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${unitSub}</small></div>
      <div style="display:flex;align-items:center;gap:4px;flex:none">
        <span class="badge" style="font-size:11px;padding:3px 7px;margin:0">${gs.todayGood ? '👍 진행중' : '💪 화이팅'}</span>
        <button type="button" class="chip" id="goodSpendCfgBtn" style="padding:3px 7px;font-size:11px">⚙️ 기준</button>
      </div>
    </div>
    <div class="box" style="padding:9px 12px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
        <small class="muted" style="font-weight:600;font-size:11.5px">⚡ 1초 원터치 기록</small>
        <button type="button" class="chip" id="manageFavBtn" style="padding:2px 8px;font-size:11px">+ 관리</button>
      </div>
      <div class="chips" id="favChips" style="margin-top:4px">${favs.length
        ? favs.map((f, i) => `<button type="button" class="chip" data-fi="${i}">${ICON[f.category] || '⚡'} ${esc(f.memo)} ${f.amount.toLocaleString()}</button>`).join('')
        : '<span class="muted" style="font-size:11.5px">자주 쓰는 커피·교통 등을 [+ 관리]로 등록해 1초 만에 기록하세요</span>'
      }</div>
    </div>`;

    // 월급날 기준 달력(1일~말일 또는 N일~다음달 N-1일)
    const firstDow = pr.startDate.getDay();
    h += '<div class="cal">' + '일월화수목금토'.split('').map(d => `<div class="dow">${d}</div>`).join('');
    for (let i = 0; i < firstDow; i++) h += '<div></div>';
    for (let dt = new Date(pr.startDate); dt <= pr.endDate; dt.setDate(dt.getDate() + 1)) {
      const ds = Parser.ymd(dt), d = dt.getDate(), w = dt.getDay(), b = byDay[ds];
      const lbl = (getStartDay() > 1 && (d === 1 || ds === pr.start)) ? `${dt.getMonth() + 1}/${d}` : String(d);
      const star = gs.goodMap[ds] ? '<span style="font-size:8px;margin-left:1px" title="굿 소비">🌟</span>' : '';
      const fxHtml = b?.fx?.length ? b.fx.slice(0, 2).map(x => `<div class="${x.type === 'income' ? 'i' : 'e'}">${x.sign}${x.txt}</div>`).join('') : '';
      h += `<div class="day ${ds === todayS ? 'today' : ''} ${ds === selDay ? 'sel' : ''} ${w === 0 ? 'sun' : w === 6 ? 'sat' : ''}" data-d="${ds}"><div class="n">${lbl}${star}</div>${b?.i ? `<div class="i">+${b.i.toLocaleString()}</div>` : ''}${b?.e ? `<div class="e">-${b.e.toLocaleString()}</div>` : ''}${fxHtml}</div>`;
    }
    h += '</div>';
    const mf = resolveMemberFilter();
    const list = S.txs.filter(t => t.date === selDay && (mf === 'all' || t.memberId === mf));
    h += `<div class="box" style="margin-top:12px"><h3>${selDay} 내역</h3>${list.length ? list.map(txRow).join('') : '<div class="empty">내역이 없어요</div>'}</div>`;
    el.innerHTML = h;
    el.querySelectorAll('.day').forEach(e => e.onclick = () => { selDay = e.dataset.d; renderCalendar(); });
    if ($('#goodSpendCfgBtn')) $('#goodSpendCfgBtn').onclick = openGoodSpendModal;
    $('#manageFavBtn').onclick = openFavoritesModal;
    $('#favChips').onclick = e => {
      const b = e.target.closest('[data-fi]'); if (!b) return;
      const f = favs[+b.dataset.fi]; if (!f) return;
      const defCard = (S.cards.find(c => c.isDefault) || {}).id || null;
      const cardId = f.cardId && cardOf(f.cardId) ? f.cardId : (f.payment === 'cash' ? null : defCard);
      const tx = {
        id: uid(), type: 'expense', amount: f.amount, date: selDay || todayS,
        category: f.category || '식비', memo: f.memo,
        cardId, payment: cardId ? 'card' : (f.payment || 'none')
      };
      S.txs.push(stampMember(tx)); save(); render();
      const t = $('#toast');
      t.innerHTML = `⚡ ${esc(tx.memo)} -${won(tx.amount)} 기록 완료! <button id="undoFav" class="chip">되돌리기</button>`;
      t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 5000);
      $('#undoFav').onclick = () => { S.txs = S.txs.filter(x => x.id !== tx.id); save(); t.classList.add('hidden'); render(); };
    };
    bindTx(el);
  }

  let listSelectMode = false;
  let listSelected = new Set();
  let suppressListClickUntil = 0;

  function renderList() {
    const el = $('#tab-list');
    // 검색창을 DOM에 고정 유지해야 한글 IME 조합(자모 결합)이 끊기지 않음
    if (!$('#q', el)) {
      el.innerHTML = `<input id="q" enterkeyhint="search" placeholder="🔍 검색 (메모/카테고리 · 길게 눌러 여러 건 삭제)" value="${esc(query)}"><div id="qResults"></div>`;
      const qEl = $('#q', el);
      qEl.oninput = e => { query = e.target.value; renderListRows(); };
      qEl.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); qEl.blur(); } };
    }
    renderListRows();
  }
  function renderListRows() {
    const box = $('#qResults');
    if (!box) return;
    let txs = monthTxs(curKey()).sort((a, b) => b.date.localeCompare(a.date));
    const q = query.trim().toLowerCase();
    if (q) txs = txs.filter(t => (t.memo + ' ' + t.category).toLowerCase().includes(q));
    let h = '';
    if (listSelectMode) {
      const cnt = listSelected.size;
      const allSelected = txs.length > 0 && txs.every(t => listSelected.has(t.id));
      h += `<div class="box" style="padding:10px 12px;margin:8px 0;display:flex;align-items:center;justify-content:space-between;gap:6px;position:sticky;top:54px;z-index:4;border-color:var(--accent)">
        <span style="font-size:13px;font-weight:700;color:var(--accent)">✅ ${cnt}건 선택</span>
        <div style="display:flex;gap:6px">
          <button type="button" class="chip" id="lsToggleAll">${allSelected ? '전체 해제' : '전체 선택'}</button>
          <button type="button" class="chip" id="lsCancel">취소</button>
          <button type="button" class="chip" id="lsDel" style="background:var(--exp);color:#fff;border-color:var(--exp)" ${cnt ? '' : 'disabled'}>🗑️ 삭제</button>
        </div>
      </div>`;
    }
    if (!txs.length) h += '<div class="empty">내역이 없어요</div>';
    let last = '';
    const mf = resolveMemberFilter();
    for (const t of txs) {
      if (t.date !== last) {
        last = t.date;
        const day = S.txs.filter(x => x.date === t.date && (mf === 'all' || x.memberId === mf));
        h += `<div class="dayhdr"><span>${+t.date.slice(8, 10)}일 ${'일월화수목금토'[new Date(t.date).getDay()]}요일</span><span>-${won(day.filter(x => x.type === 'expense').reduce((a, x) => a + krwAmount(x), 0))}</span></div>`;
      }
      const isSel = listSelectMode && listSelected.has(t.id);
      const selStyle = isSel ? 'border-color:var(--accent);background:var(--accent-soft);' : '';
      const chkHtml = listSelectMode ? `<span style="font-size:18px;margin-right:8px;flex:none">${isSel ? '☑️' : '⬜'}</span>` : '';
      h += `<div class="box" data-txbox="${t.id}" style="padding:0 12px;margin-bottom:4px;display:flex;align-items:center;${selStyle}">${chkHtml}<div style="flex:1;min-width:0">${txRow(t)}</div></div>`;
    }
    box.innerHTML = h;

    if (listSelectMode) {
      $('#lsToggleAll').onclick = () => {
        haptic(8);
        const allSelected = txs.length > 0 && txs.every(t => listSelected.has(t.id));
        if (allSelected) listSelected.clear();
        else txs.forEach(t => listSelected.add(t.id));
        renderListRows();
      };
      $('#lsCancel').onclick = () => {
        listSelectMode = false;
        listSelected.clear();
        renderListRows();
      };
      $('#lsDel').onclick = () => {
        const ids = [...listSelected];
        if (!ids.length) return;
        openConfirmModal('내역 삭제 확인', `선택한 ${ids.length}건의 내역을 삭제할까요?`, '삭제하기', () => {
          S.recurringSkips ||= [];
          const idSet = new Set(ids);
          S.txs.forEach(t => {
            if (idSet.has(t.id) && t.recurringId && t.recurringMonth) {
              const sk = t.recurringId + ':' + t.recurringMonth;
              if (!S.recurringSkips.includes(sk)) S.recurringSkips.push(sk);
            }
          });
          S.txs = S.txs.filter(t => !idSet.has(t.id));
          listSelectMode = false;
          listSelected.clear();
          save(); render();
          haptic(20);
          toast(`🗑️ ${ids.length}건의 내역을 삭제했어요`);
        }, true);
      };
      box.querySelectorAll('[data-txbox]').forEach(el => {
        el.onclick = () => {
          if (performance.now() < suppressListClickUntil) return;
          const id = el.dataset.txbox;
          haptic(6);
          if (listSelected.has(id)) listSelected.delete(id);
          else listSelected.add(id);
          renderListRows();
        };
      });
    } else {
      bindTx(box);
      // 0.75초(약 1초) 꾹 누르면 다중 선택 삭제 모드 진입
      box.querySelectorAll('[data-txbox]').forEach(el => {
        let lpTimer = null, sx = 0, sy = 0;
        const clearLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
        const startLp = e => {
          const pt = (e.touches && e.touches[0]) || e;
          sx = pt.clientX; sy = pt.clientY;
          clearLp();
          lpTimer = setTimeout(() => {
            lpTimer = null;
            suppressListClickUntil = performance.now() + 400;
            haptic(20);
            listSelectMode = true;
            listSelected.clear();
            listSelected.add(el.dataset.txbox);
            renderListRows();
            toast('삭제할 내역을 추가로 탭해서 선택하세요 🗑️');
          }, 750);
        };
        const moveLp = e => {
          if (!lpTimer) return;
          const pt = (e.touches && e.touches[0]) || e;
          if (Math.abs(pt.clientX - sx) > 10 || Math.abs(pt.clientY - sy) > 10) clearLp();
        };
        el.addEventListener('touchstart', startLp, { passive: true });
        el.addEventListener('touchmove', moveLp, { passive: true });
        el.addEventListener('touchend', clearLp, { passive: true });
        el.addEventListener('touchcancel', clearLp, { passive: true });
        el.addEventListener('mousedown', startLp);
        el.addEventListener('mousemove', moveLp);
        el.addEventListener('mouseup', clearLp);
        el.addEventListener('mouseleave', clearLp);
      });
    }
  }

  function buildInsightsFor(list, prefixHtml = '') {
    const out = [];
    const listTotal = list.reduce((a, t) => a + effectiveAmount(t), 0);
    const impTxs = list.filter(t => t.mood === 'impulse');
    if (impTxs.length) {
      const impSum = impTxs.reduce((a, t) => a + effectiveAmount(t), 0);
      out.push(`${prefixHtml}😅 <b>아까웠던(충동) 소비 ${impTxs.length}건 · ${won(impSum)}</b> — 다음 달엔 이만큼 바로 아낄 수 있어요!`);
    }
    const leakTxs = list.filter(t => /카페|커피|스타벅스|메가커피|컴포즈|빽다방|투썸|이디야|배달|배민|요기요|쿠팡이츠|편의점|gs25|cu|세븐일레븐/i.test(t.memo || ''));
    if (leakTxs.length >= 2) {
      const leakSum = leakTxs.reduce((a, t) => a + effectiveAmount(t), 0);
      const saveYr = Math.round((leakSum / leakTxs.length) * 4 * 12);
      out.push(`${prefixHtml}☕ 카페·배달·편의점에 <b>${leakTxs.length}회 / ${won(leakSum)}</b> 썼어요 — 주 1회만 줄여도 연 <b>${won(saveYr)}</b> 절약!`);
    }
    const wknd = { s: 0, d: new Set() }, wkdy = { s: 0, d: new Set() };
    list.filter(t => !t.recurringId).forEach(t => {
      const dw = new Date(t.date + 'T00:00:00').getDay();
      const target = (dw === 0 || dw === 6) ? wknd : wkdy;
      target.s += effectiveAmount(t); target.d.add(t.date);
    });
    if (wknd.d.size && wkdy.d.size) {
      const wAvg = wknd.s / wknd.d.size, dAvg = wkdy.s / wkdy.d.size;
      if (wAvg > dAvg * 1.4) out.push(`${prefixHtml}📅 주말 하루 평균 지출(${won(wAvg)})이 평일(${won(dAvg)})보다 <b>${(wAvg / Math.max(1, dAvg)).toFixed(1)}배</b> 많아요`);
    }
    const recSum = list.filter(t => t.recurringId).reduce((a, t) => a + effectiveAmount(t), 0);
    if (recSum > 0 && listTotal > 0) {
      out.push(`${prefixHtml}🔁 고정비가 이번 달 지출의 <b>${Math.round(recSum / listTotal * 100)}%</b> (${won(recSum)})를 차지해요`);
    }
    return out;
  }

  function renderStats() {
    const el = $('#tab-stats');
    const fMems = getFamilyMembers();
    const activeMf = resolveMemberFilter();
    const isFamilyAll = fMems.length >= 2 && activeMf === 'all';
    const activeMemberObj = fMems.find(m => m.userId === activeMf);
    const pr = periodRange(cur);
    const prevDate = new Date(cur.getFullYear(), cur.getMonth() - 1, 1);
    const prevPr = periodRange(prevDate);
    const todayS = Parser.ymd(nowKST());

    // 기간 지정 모드 유효성 정리
    const customOn = !!statsRange.enabled;
    if (customOn) {
      if (!statsRange.start) statsRange.start = pr.start;
      if (!statsRange.end) statsRange.end = todayS < pr.end && todayS >= pr.start ? todayS : pr.end;
      if (statsRange.start > statsRange.end) {
        const tmp = statsRange.start; statsRange.start = statsRange.end; statsRange.end = tmp;
      }
    }
    const rangeTxs = (s, e, mfOverride) => {
      const mf = mfOverride !== undefined ? mfOverride : activeMf;
      return S.txs.filter(t => t.date >= s && t.date <= e && (mf === 'all' || t.memberId === mf));
    };
    const getStatsAllTxs = mfOverride => customOn ? rangeTxs(statsRange.start, statsRange.end, mfOverride) : periodTxs(cur, mfOverride);

    const allInScope = getStatsAllTxs();
    const txs = allInScope.filter(t => t.type === 'expense');
    const periodInc = allInScope.filter(t => t.type === 'income').reduce((a, t) => a + t.amount, 0);
    const total = txs.reduce((a, t) => a + effectiveAmount(t), 0);
    const by = {}; txs.forEach(t => by[t.category] = (by[t.category] || 0) + effectiveAmount(t));
    const bud = +S.settings.budget || 0;
    let h = '';

    // 📆 통계 기간 선택 바 (기본: 현재 월별 · 클릭 시 원하는 날짜 구간 조회)
    if (!customOn) {
      h += `<div class="box" style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center;gap:8px">
        <span style="font-size:13px;color:var(--sub)">📅 월별 조회 <b style="color:var(--txt)">${pr.label}</b></span>
        <button type="button" class="chip" id="stRangeToggle" style="font-weight:600">📆 기간 지정</button>
      </div>`;
    } else {
      const daysCnt = Math.max(1, Math.round((new Date(statsRange.end + 'T00:00:00') - new Date(statsRange.start + 'T00:00:00')) / 864e5) + 1);
      const avgDay = Math.round(total / daysCnt);
      h += `<div class="box" style="padding:12px 14px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span style="font-size:13.5px;font-weight:700">📆 기간별 통계 <span class="badge">${daysCnt}일간</span></span>
          <button type="button" class="chip" id="stRangeReset">월별로 돌아가기</button>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          <input type="date" id="stStart" value="${esc(statsRange.start)}" style="flex:1;padding:8px;font-size:13px">
          <span class="muted">~</span>
          <input type="date" id="stEnd" value="${esc(statsRange.end)}" style="flex:1;padding:8px;font-size:13px">
        </div>
        <div class="chips" id="stPresets" style="margin-top:8px">
          <button type="button" class="chip" data-pr="7">최근 7일</button>
          <button type="button" class="chip" data-pr="14">최근 14일</button>
          <button type="button" class="chip" data-pr="30">최근 30일</button>
          <button type="button" class="chip" data-pr="prevM">지난달 전체</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:10px;padding-top:10px;border-top:1px solid var(--line);text-align:center;font-size:12px">
          <div><small class="muted" style="display:block">기간 수입</small><b class="inc">+${won(periodInc)}</b></div>
          <div><small class="muted" style="display:block">기간 지출</small><b class="exp">-${won(total)}</b></div>
          <div><small class="muted" style="display:block">하루 평균</small><b>${won(avgDay)}</b></div>
        </div>
      </div>`;
    }

    if (!customOn && bud) {
      const p = Math.min(100, total / bud * 100);
      h += `<div class="box"><h3>이번 달 예산</h3><div class="bar ${total > bud ? 'over' : ''}"><i style="width:${p}%"></i></div>
      <p class="muted">${won(total)} / ${won(bud)} (${Math.round(total / bud * 100)}%) · ${total > bud ? '<b class="exp">' + won(total - bud) + ' 초과</b>' : '남은 예산 ' + won(bud - total)}</p></div>`;
    }

    // 지난달 이맘때 대비 (또는 기간 지정 시 직전 동일 기간 대비) 지출 비교
    let curSoFar, prevSoFar, compTitle, compBaseLabel;
    if (customOn) {
      const daysCnt = Math.max(1, Math.round((new Date(statsRange.end + 'T00:00:00') - new Date(statsRange.start + 'T00:00:00')) / 864e5) + 1);
      const pEndDt = new Date(statsRange.start + 'T00:00:00'); pEndDt.setDate(pEndDt.getDate() - 1);
      const pStartDt = new Date(pEndDt); pStartDt.setDate(pStartDt.getDate() - (daysCnt - 1));
      const pS = Parser.ymd(pStartDt), pE = Parser.ymd(pEndDt);
      curSoFar = txs;
      prevSoFar = rangeTxs(pS, pE).filter(t => t.type === 'expense');
      compTitle = `📊 직전 ${daysCnt}일(${pS.slice(5)}~${pE.slice(5)})과 비교`;
      compBaseLabel = `직전 ${daysCnt}일`;
    } else {
      const cutoff = (todayS >= pr.start && todayS <= pr.end) ? todayS : pr.end;
      const elapsedDays = Math.max(0, Math.round((new Date(cutoff + 'T00:00:00') - new Date(pr.start + 'T00:00:00')) / 864e5));
      const prevCutDt = new Date(prevPr.start + 'T00:00:00');
      prevCutDt.setDate(prevCutDt.getDate() + elapsedDays);
      const prevCutoff = Parser.ymd(prevCutDt) > prevPr.end ? prevPr.end : Parser.ymd(prevCutDt);
      curSoFar = txs.filter(t => t.date <= cutoff);
      prevSoFar = periodTxs(prevDate).filter(t => t.type === 'expense' && t.date <= prevCutoff);
      compTitle = '📊 지난달 이맘때와 비교';
      compBaseLabel = '지난달 같은 기간';
    }
    const curSum = curSoFar.reduce((a, t) => a + effectiveAmount(t), 0);
    const prevSum = prevSoFar.reduce((a, t) => a + effectiveAmount(t), 0);
    if (curSum > 0 || prevSum > 0) {
      const diff = curSum - prevSum;
      const prevBy = {}; prevSoFar.forEach(t => prevBy[t.category] = (prevBy[t.category] || 0) + effectiveAmount(t));
      const curBy = {}; curSoFar.forEach(t => curBy[t.category] = (curBy[t.category] || 0) + effectiveAmount(t));
      const catDiffs = [...new Set([...Object.keys(curBy), ...Object.keys(prevBy)])].map(c => ({ c, d: (curBy[c] || 0) - (prevBy[c] || 0) })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
      const top = catDiffs[0];
      const whoLabel = activeMemberObj ? `${esc(activeMemberObj.emoji || '👤')} ${esc(activeMemberObj.displayName)}님은 ` : (isFamilyAll ? '가족 전체는 ' : '');
      let memCompHtml = '';
      if (isFamilyAll) {
        memCompHtml = fMems.map(m => {
          const mCur = curSoFar.filter(t => t.memberId === m.userId);
          const mPrev = prevSoFar.filter(t => t.memberId === m.userId);
          const mc = mCur.reduce((a, t) => a + effectiveAmount(t), 0);
          const mp = mPrev.reduce((a, t) => a + effectiveAmount(t), 0);
          const md = mc - mp;
          const mCurBy = {}; mCur.forEach(t => mCurBy[t.category] = (mCurBy[t.category] || 0) + effectiveAmount(t));
          const mPrevBy = {}; mPrev.forEach(t => mPrevBy[t.category] = (mPrevBy[t.category] || 0) + effectiveAmount(t));
          const mTop = [...new Set([...Object.keys(mCurBy), ...Object.keys(mPrevBy)])].map(c => ({ c, d: (mCurBy[c] || 0) - (mPrevBy[c] || 0) })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
          const topSub = (mTop && mTop.d !== 0) ? `<small>주요 변화: ${ICON[mTop.c] || ''} ${esc(mTop.c)} (${mTop.d > 0 ? '+' : '-'}${won(Math.abs(mTop.d))})</small>` : '';
          return `<div class="mem-comp-row">
            <div><b>${esc(m.emoji || '👤')} ${esc(m.displayName)}</b>${topSub}</div>
            <div style="text-align:right;white-space:nowrap"><b class="${md <= 0 ? 'inc' : 'exp'}">${md === 0 ? '변동 없음' : `${won(Math.abs(md))} ${md < 0 ? '덜 사용 👍' : '더 사용 ⚠️'}`}</b><small>${won(mp)} → ${won(mc)}</small></div>
          </div>`;
        }).join('');
      }
      h += `<div class="box"><h3>${compTitle}</h3>
        <div class="tip ${diff <= 0 ? 'good' : ''}">${whoLabel}${compBaseLabel}(${won(prevSum)})보다 <b>${won(Math.abs(diff))}</b> ${diff <= 0 ? '덜 쓰고 있어요 👍' : '더 쓰고 있어요 ⚠️'}</div>
        ${top && top.d !== 0 ? `<p class="muted" style="margin:6px 0 0">가장 큰 변화: <b>${ICON[top.c] || ''} ${esc(top.c)}</b> (${top.d > 0 ? '+' : '-'}${won(Math.abs(top.d))})</p>` : ''}
        ${memCompHtml}
      </div>`;
    }

    // 🔍 돈 새는 구멍 · 소비 습관 자동 진단 리포트 (전체 모드 시 구성원 이름별 리포트 표시)
    let insights = [];
    if (isFamilyAll) {
      fMems.forEach(m => {
        const mList = txs.filter(t => t.memberId === m.userId);
        const badge = `<span class="badge" style="margin-left:0;margin-right:6px">${esc(m.emoji || '👤')} ${esc(m.displayName)}</span>`;
        insights = insights.concat(buildInsightsFor(mList, badge));
      });
      if (!insights.length) insights = buildInsightsFor(txs, '<span class="badge" style="margin-left:0;margin-right:6px">👨‍👩‍👧 전체</span>');
    } else {
      const badge = activeMemberObj ? `<span class="badge" style="margin-left:0;margin-right:6px">${esc(activeMemberObj.emoji || '👤')} ${esc(activeMemberObj.displayName)}</span>` : '';
      insights = buildInsightsFor(txs, badge);
    }
    if (insights.length) {
      h += `<div class="box"><h3>🔍 소비 습관 · 돈 새는 구멍 리포트</h3>${insights.map(x => `<div class="tip">${x}</div>`).join('')}</div>`;
    }

    // 🎯 저축 목표 (개인 전용)
    const surplus = Math.max(0, periodInc - total);
    h += `<div class="box"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <h3 style="margin:0">🏦 저축 목표</h3><button type="button" class="chip" id="addGoalBtn">+ 목표 추가</button></div>`;
    if (!(S.goals || []).length) {
      h += '<div class="muted" style="font-size:13px">예: 음성으로 "일본 여행 100만원 목표 설정해줘" 또는 [+ 목표 추가]</div>';
    } else {
      (S.goals || []).forEach(g => {
        const saved = +g.saved || 0;
        const proj = saved + surplus;
        const pct = Math.min(100, saved / Math.max(1, g.target) * 100);
        const projPct = Math.min(100, proj / Math.max(1, g.target) * 100);
        h += `<div class="tx" data-goal="${g.id}" style="padding:8px 0;display:block">
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
            <span>${esc(g.emoji || '🎯')} <b>${esc(g.name)}</b></span>
            <span><b>${won(saved)}</b> / ${won(g.target)} (${Math.round(pct)}%)</span>
          </div>
          <div class="bar"><i style="width:${pct}%"></i></div>
          ${surplus > 0 ? `<small class="muted">이번 달 흑자(+${won(surplus)}) 반영 시 예상 달성률 <b class="inc">${Math.round(projPct)}%</b></small>` : ''}
        </div>`;
      });
    }
    h += '</div>';

    // 카테고리별 세부 예산
    const cb = S.settings.catBudgets || {};
    const cbEntries = Object.entries(cb).filter(([, v]) => +v > 0);
    h += `<div class="box"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <h3 style="margin:0">🎯 카테고리별 예산</h3><button type="button" class="chip" id="editCatBud">+ 예산 설정</button></div>`;
    if (!cbEntries.length) {
      h += '<div class="muted" style="font-size:13px">예: 음성으로 "식비 예산 50만원으로 설정해줘" 또는 [+ 예산 설정]</div>';
    } else {
      cbEntries.forEach(([cat, lim]) => {
        const used = by[cat] || 0;
        const pct = Math.min(100, used / lim * 100);
        h += `<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
          <span>${ICON[cat] || '🏷️'} <b>${esc(cat)}</b></span>
          <span class="${used > lim ? 'exp' : 'muted'}">${won(used)} / ${won(lim)} (${Math.round(used / lim * 100)}%)</span>
        </div><div class="bar ${used > lim ? 'over' : ''}"><i style="width:${pct}%"></i></div></div>`;
      });
    }
    h += '</div>';

    // 📊 카테고리별 지출 (가족 연동 시 카드 내부에서 본인 / 가족 / 전체 탭 즉시 전환 + 전체 시 이름별 분해)
    if (fMems.length >= 2) {
      if (!catMemberFilter || (catMemberFilter !== 'all' && !fMems.some(m => m.userId === catMemberFilter))) catMemberFilter = activeMf;
    } else {
      catMemberFilter = 'all';
    }
    const catTxs = getStatsAllTxs(fMems.length >= 2 ? catMemberFilter : 'all').filter(t => t.type === 'expense');
    const catTotal = catTxs.reduce((a, t) => a + effectiveAmount(t), 0);
    const catBy = {};
    const catByMem = {}; // cat -> { userId: amount }
    catTxs.forEach(t => {
      const a = effectiveAmount(t);
      catBy[t.category] = (catBy[t.category] || 0) + a;
      if (t.memberId) {
        catByMem[t.category] ||= {};
        catByMem[t.category][t.memberId] = (catByMem[t.category][t.memberId] || 0) + a;
      }
    });
    const arr = Object.entries(catBy).sort((a, b) => b[1] - a[1]);
    const myId = S.family && S.family.me ? S.family.me.userId : null;
    const catMemTabsHtml = fMems.length >= 2
      ? `<div class="chips" id="catMemSeg" style="margin:0 0 12px">
          ${fMems.map(m => `<button type="button" class="chip ${catMemberFilter === m.userId ? 'on' : ''}" data-cm="${esc(m.userId)}">${esc(m.emoji || '👤')} ${esc(m.displayName)}${m.userId === myId ? ' (나)' : ''}</button>`).join('')}
          <button type="button" class="chip ${catMemberFilter === 'all' ? 'on' : ''}" data-cm="all">👨‍👩‍👧 전체</button>
        </div>` : '';

    const ct = S.settings.chartType === 'bar' ? 'bar' : 'donut';
    h += `<div class="box"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><h3 style="margin:0">카테고리별 지출</h3>
      <div class="seg mini" id="chartSeg"><button data-ct="donut" class="${ct === 'donut' ? 'on i' : ''}">원형</button><button data-ct="bar" class="${ct === 'bar' ? 'on i' : ''}">막대</button></div></div>
      ${catMemTabsHtml}`;
    if (!arr.length) h += '<div class="empty">지출이 없어요</div>';
    else if (ct === 'bar') {
      h += arr.map(([k, v]) => {
        let subMem = '';
        if (fMems.length >= 2 && catMemberFilter === 'all' && catByMem[k]) {
          const parts = fMems.filter(m => catByMem[k][m.userId] > 0)
            .map(m => `<span>${esc(m.emoji || '👤')} ${esc(m.displayName)} <b>${won(catByMem[k][m.userId])}</b></span>`).join('');
          if (parts) subMem = `<div class="mem-break">${parts}</div>`;
        }
        return `<div style="margin-bottom:8px"><div class="row" style="margin:0"><span class="l">${ICON[k] || ''} ${k}</span><div class="bar"><i style="width:${v / arr[0][1] * 100}%"></i></div><span class="r">${won(v)}<br><small class="muted">${Math.round(v / catTotal * 100)}%</small></span></div>${subMem}</div>`;
      }).join('');
    } else {
      h += donut(arr, catTotal);
      if (fMems.length >= 2 && catMemberFilter === 'all') {
        const memCatLines = arr.slice(0, 5).map(([k]) => {
          if (!catByMem[k]) return '';
          const parts = fMems.filter(m => catByMem[k][m.userId] > 0)
            .map(m => `<span>${esc(m.emoji || '👤')} ${esc(m.displayName)} <b>${won(catByMem[k][m.userId])}</b></span>`).join('');
          return parts ? `<div class="mem-break" style="align-items:center"><b style="font-size:12px;color:var(--txt)">${ICON[k] || ''} ${esc(k)}</b>${parts}</div>` : '';
        }).join('');
        if (memCatLines) h += `<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--line)">${memCatLines}</div>`;
      }
    }
    h += '</div>';
    // 기간 지정 모드 시 기간 내 주요 지출 TOP 5 표시
    if (customOn && txs.length) {
      const top5 = [...txs].sort((a, b) => effectiveAmount(b) - effectiveAmount(a)).slice(0, 5);
      h += `<div class="box" id="stTop5Box"><h3>🧾 기간 내 주요 지출 TOP ${top5.length}</h3>${top5.map(txRow).join('')}</div>`;
    }
    // 최근 6개월 추이
    const months = []; for (let i = 5; i >= 0; i--) { const d = new Date(cur); d.setMonth(d.getMonth() - i); months.push(mKey(d)); }
    const vals = months.map(k => monthTxs(k).filter(t => t.type === 'expense').reduce((a, t) => a + effectiveAmount(t), 0)); const mx = Math.max(...vals, 1);
    const trendTitle = activeMemberObj ? `최근 6개월 지출 (${esc(activeMemberObj.emoji || '👤')} ${esc(activeMemberObj.displayName)})` : (isFamilyAll ? '최근 6개월 지출 (👨‍👩‍👧 전체)' : '최근 6개월 지출');
    h += `<div class="box"><h3>${trendTitle}</h3>${months.map((k, i) => `<div class="row"><span class="l">${k.slice(2)}</span><div class="bar"><i style="width:${vals[i] / mx * 100}%"></i></div><span class="r">${won(vals[i])}</span></div>`).join('')}</div>`;
    el.innerHTML = h;
    if ($('#stRangeToggle')) {
      $('#stRangeToggle').onclick = () => {
        haptic(8);
        statsRange.enabled = true;
        if (!statsRange.start) statsRange.start = pr.start;
        if (!statsRange.end) statsRange.end = (todayS >= pr.start && todayS <= pr.end) ? todayS : pr.end;
        renderStats();
      };
    }
    if ($('#stRangeReset')) {
      $('#stRangeReset').onclick = () => { haptic(8); statsRange.enabled = false; renderStats(); };
    }
    if ($('#stStart')) {
      $('#stStart').onchange = e => { if (e.target.value) { statsRange.start = e.target.value; renderStats(); } };
    }
    if ($('#stEnd')) {
      $('#stEnd').onchange = e => { if (e.target.value) { statsRange.end = e.target.value; renderStats(); } };
    }
    if ($('#stPresets')) {
      $('#stPresets').onclick = e => {
        const b = e.target.closest('[data-pr]'); if (!b) return;
        haptic(8);
        const k = b.dataset.pr;
        if (k === 'prevM') {
          statsRange.start = prevPr.start; statsRange.end = prevPr.end;
        } else {
          const days = +k;
          const endDt = nowKST();
          const startDt = new Date(endDt); startDt.setDate(startDt.getDate() - (days - 1));
          statsRange.start = Parser.ymd(startDt); statsRange.end = Parser.ymd(endDt);
        }
        renderStats();
      };
    }
    if ($('#stTop5Box')) bindTx($('#stTop5Box'));
    $('#editCatBud').onclick = openCatBudgetsModal;
    $('#addGoalBtn').onclick = () => openGoalForm();
    el.querySelectorAll('[data-goal]').forEach(x => x.onclick = () => {
      const g = (S.goals || []).find(item => item.id === x.dataset.goal);
      if (g) openGoalForm(g);
    });
    if ($('#catMemSeg')) {
      $('#catMemSeg').onclick = e => {
        const b = e.target.closest('[data-cm]'); if (!b) return;
        haptic(8);
        catMemberFilter = b.dataset.cm;
        renderStats();
      };
    }
    $('#chartSeg').onclick = e => { const b = e.target.closest('[data-ct]'); if (!b) return; S.settings.chartType = b.dataset.ct; save(); renderStats(); };
    el.querySelectorAll('.lg').forEach(x => x.onmouseenter = x.onclick = () => {
      const k = x.dataset.k; const v = catBy[k];
      el.querySelector('#dcLabel').textContent = k; el.querySelector('#dcVal').textContent = won(v);
      el.querySelectorAll('.seg-arc').forEach(a => a.classList.toggle('dim', a.dataset.k !== k));
    });
  }

  const PALETTE = ['#f0627f', '#ffa45c', '#ffd15c', '#6fcf97', '#56ccf2', '#9b8cff', '#ff8fd0', '#4fd1c5', '#c0a080', '#a0aec0', '#e07a5f'];
  // 반투명 도넛 차트 (SVG)
  function donut(arr, total) {
    const R = 70, C = 2 * Math.PI * R; let off = 0;
    const arcs = arr.map(([k, v], i) => {
      const len = v / total * C, col = PALETTE[i % PALETTE.length];
      const s = `<circle class="seg-arc" data-k="${k}" r="${R}" cx="90" cy="90" fill="none" stroke="${col}" stroke-width="26" stroke-opacity=".78"
        stroke-dasharray="${Math.max(len - 2, 0)} ${C - Math.max(len - 2, 0)}" stroke-dashoffset="${-off}" transform="rotate(-90 90 90)"/>`;
      off += len; return s;
    }).join('');
    const legend = arr.map(([k, v], i) => `<div class="lg" data-k="${k}"><i style="background:${PALETTE[i % PALETTE.length]}"></i><span>${ICON[k] || ''} ${k}</span><b>${Math.round(v / total * 100)}%</b><small>${won(v)}</small></div>`).join('');
    return `<div class="donut"><svg viewBox="0 0 180 180"><circle r="${R}" cx="90" cy="90" fill="none" stroke="var(--surface2)" stroke-width="26"/>${arcs}
      <text x="90" y="84" text-anchor="middle" class="dc-l" id="dcLabel">총 지출</text><text x="90" y="104" text-anchor="middle" class="dc-v" id="dcVal">${won(total)}</text></svg>
      <div class="legend">${legend}</div></div>`;
  }

  function renderManage() {
    const el = $('#tab-manage');
    const st = cardStats(curKey(), prevKey());
    const cardsHtml = S.cards.length
      ? S.cards.map(c => {
          const s = st[c.id];
          const payDateInfo = c.payDay ? `매월 ${c.payDay}일 결제` : '이번 달 사용액';
          return `<div class="tx" data-card="${c.id}"><div class="avatar" style="background:${c.color || '#ffd6e0'}">${c.emoji || (c.kind === 'check' ? '🏧' : '💳')}</div><div class="mid">
            <div><b>${esc(c.nickname || c.name)}</b>${c.isDefault ? '<span class="badge">⭐ 기본</span>' : ''}<span class="badge">${esc(c.company || '')} ${esc(c.name)}</span><span class="badge">${c.kind === 'check' ? '체크' : '신용'}</span></div>
            <small>${payDateInfo} · <b class="exp">${won(s.spend)}</b></small>
          </div></div>`;
        }).join('')
      : '<div class="empty">등록된 카드가 없어요 · 별명을 등록하면 음성으로 "삼성이로 만원"처럼 바로 기록돼요</div>';
    const recTotal = (S.recurring || []).filter(r => r.active !== false && r.type !== 'income').reduce((a, r) => a + (+r.amount || 0), 0);
    const recListHtml = (S.recurring && S.recurring.length)
      ? S.recurring.map(r => {
          const c = cardOf(r.cardId);
          const pay = c ? `${c.emoji || '💳'}${esc(c.nickname || c.name)}` : (r.payment === 'cash' ? '💵현금' : '');
          return `<div class="tx" data-rec="${r.id}" style="${r.active === false ? 'opacity:.5' : ''}">
            <div class="ic">${ICON[r.category] || '🔁'}</div>
            <div class="mid"><div>${esc(r.memo || r.category)}${r.active === false ? '<span class="badge">일시중지</span>' : ''}</div>
              <small>${recurringDayLabel(r)}${pay ? ' · ' + pay : ''} · ${esc(r.category)}</small></div>
            <div class="amt ${r.type === 'income' ? 'inc' : 'exp'}">${r.type === 'income' ? '+' : '-'}${won(r.amount)}</div>
          </div>`;
        }).join('')
      : '<div class="empty">등록된 고정비가 없어요 · 예: "매달 20일 유튜브 프리미엄 14900원"</div>';

    el.innerHTML = `<div class="box"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <h3 style="margin:0">🔁 매달 고정비 ${recTotal ? `<small class="muted" style="font-weight:500">(월 ${won(recTotal)})</small>` : ''}</h3>
        <button class="chip" id="addRec">+ 고정비 추가</button></div>
      <p class="muted" style="margin:0 0 8px">OTT·보험·월세 등 매달 나가는 돈을 등록하면 매월 지정일(또는 카드 결제일)에 달력에 미리 자동 기록돼요.</p>
      ${recListHtml}</div>
    <div class="box"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <h3 style="margin:0">💳 내 카드 · 별명 등록</h3>
        <button class="chip" id="addCard">+ 카드 추가</button></div>
      <p class="muted" style="margin:0 0 8px">카드 별명과 결제일을 등록해 두면 음성 입력과 결제 알림이 카드를 자동으로 연결해 줘요.</p>
      ${cardsHtml}</div>
    <div class="box" id="sBasicBox"><h3>💰 월급 · 예산 · 월 시작일</h3>
      <label>월급 (음성으로 "월급 들어왔어" 라고 하면 자동 입력돼요)</label><div class="amt-box"><input id="sSalary" type="text" inputmode="numeric" value="${fmtMoney(S.settings.salary)}" placeholder="0"><span class="unit">원</span></div>
      <label>월 예산</label><div class="amt-box"><input id="sBudget" type="text" inputmode="numeric" value="${fmtMoney(S.settings.budget)}" placeholder="0"><span class="unit">원</span></div>
      <label>📅 월 시작일 (월급날 기준, 1~28일 · 기본 1일)</label><input id="sStartDay" type="number" inputmode="numeric" min="1" max="28" value="${getStartDay()}">
      <div class="btns"><button class="btn" id="sSave">저장</button></div></div>
    <div class="box"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><h3 style="margin:0">🏷️ 카테고리 · 자동 분류 단어</h3><button class="chip" id="addCat">+ 새 카테고리</button></div>
      <p class="muted" style="margin:0 0 8px">카테고리를 눌러 단어를 등록하세요. 예: 교회·헌금·십일조 → ⛪ 헌금</p>
      <div class="muted" style="margin:8px 0 4px">지출</div><div class="chips">${EXP_CATS.map(catChip).join('')}</div>
      <div class="muted" style="margin:12px 0 4px">수입</div><div class="chips">${INC_CATS.map(catChip).join('')}</div></div>`;

    $('#addRec').onclick = () => openForm(null, { isRecurring: true, recurringDayMode: S.cards.some(c => c.isDefault && c.payDay) ? 'cardPayDay' : 'custom', recurringDay: 1 });
    el.querySelectorAll('[data-rec]').forEach(x => x.onclick = () => {
      const r = (S.recurring || []).find(item => item.id === x.dataset.rec);
      if (r) openRecurringForm(r);
    });
    $('#addCard').onclick = () => openCardForm();
    el.querySelectorAll('[data-card]').forEach(e => e.onclick = () => openCardForm(cardOf(e.dataset.card)));
    $('#addCat').onclick = () => openCatForm();
    el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => openCatForm(b.dataset.cat));
    bindMoneyInput($('#sSalary'));
    bindMoneyInput($('#sBudget'));
    $('#sSave').onclick = () => {
      haptic(15);
      S.settings.salary = moneyVal($('#sSalary'));
      S.settings.budget = moneyVal($('#sBudget'));
      S.settings.monthStartDay = Math.min(28, Math.max(1, +$('#sStartDay').value || 1));
      save(); toast('저장됐어요'); render();
    };
    bindEnterFlow($('#sBasicBox'), () => [$('#sSalary'), $('#sBudget'), $('#sStartDay')], () => $('#sSave').click());
  }

  let adminCache = null;
  let adminPingMs = null;
  let adminQuery = '';
  let remoteAppConfig = { notice: '', latestVersion: '' };

  function compareSemver(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  function renderAppBanner() {
    let bn = $('#appBanner');
    const sum = $('#summary');
    if (!sum) return;
    if (!bn) {
      bn = document.createElement('div');
      bn.id = 'appBanner';
      sum.insertAdjacentElement('beforebegin', bn);
    }
    const items = [];
    const latest = (remoteAppConfig.latestVersion || '').trim();
    if (latest && compareSemver(APP_VERSION, latest) < 0 && sessionStorage.getItem('malkok.hideVer') !== latest) {
      items.push(`<div class="box" style="margin:6px 16px 0;padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;border-color:var(--accent)">
        <div style="font-size:13px">🚀 <b>새 버전(v${esc(latest.replace(/^v/i, ''))})</b>이 출시됐어요! <span class="muted">(현재 ${esc(APP_VERSION)})</span></div>
        <button type="button" class="chip" id="bnHideVer" style="padding:3px 8px;font-size:11px">닫기</button>
      </div>`);
    }
    const notice = (remoteAppConfig.notice || '').trim();
    if (notice && sessionStorage.getItem('malkok.hideNotice') !== notice) {
      items.push(`<div class="box" style="margin:6px 16px 0;padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--warn-bg)">
        <div style="font-size:13px">📢 ${esc(notice)}</div>
        <button type="button" class="chip" id="bnHideNotice" style="padding:3px 8px;font-size:11px">닫기</button>
      </div>`);
    }
    bn.innerHTML = items.join('');
    if ($('#bnHideVer')) $('#bnHideVer').onclick = () => { sessionStorage.setItem('malkok.hideVer', latest); renderAppBanner(); };
    if ($('#bnHideNotice')) $('#bnHideNotice').onclick = () => { sessionStorage.setItem('malkok.hideNotice', notice); renderAppBanner(); };
  }

  function fetchAppConfig() {
    const srv = getServerUrl();
    if (!srv) return;
    fetch(srv + '/api/app-config')
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (d) {
          remoteAppConfig = { notice: d.notice || '', latestVersion: d.latestVersion || '' };
          renderAppBanner();
        }
      })
      .catch(() => { });
  }

  function renderAdmin() {
    const el = $('#tab-admin');
    if (!isAdminUser()) { el.innerHTML = '<div class="empty">관리자 권한이 필요해요</div>'; return; }
    if (!adminCache) {
      el.innerHTML = '<div class="box"><h3>🛡️ 관리자 대시보드</h3><div class="empty">서버 상태를 확인하는 중...</div></div>';
      const t0 = performance.now();
      apiFetch('/api/admin/overview').then(d => {
        adminPingMs = Math.max(1, Math.round(performance.now() - t0));
        adminCache = d;
        if (d.appConfig) { remoteAppConfig = d.appConfig; renderAppBanner(); }
        if (tab === 'admin') renderAdmin();
      }).catch(e => {
        adminPingMs = null;
        el.innerHTML = `<div class="box"><h3>🛡️ 관리자 대시보드</h3><div class="tip">🔴 서버 연결 실패: ${esc(e.message)}</div><div class="btns"><button class="btn" id="admRetry">다시 불러오기</button></div></div>`;
        $('#admRetry').onclick = () => { adminCache = null; renderAdmin(); };
      });
      return;
    }
    const st = adminCache.stats || { userCount: 0, familyCount: 0, dau: 0 };
    const cfg = adminCache.appConfig || { notice: '', latestVersion: '' };
    const q = adminQuery.trim().toLowerCase();
    const users = (adminCache.users || []).filter(u => !q || String(u.username || '').toLowerCase().includes(q));
    el.innerHTML = `<div class="box">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">🛡️ 서버 상태 · 활성 현황</h3>
        <button type="button" class="chip" id="admRefresh">🔄 새로고침</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;text-align:center">
        <div style="background:var(--surface2);padding:10px;border-radius:12px"><small class="muted">서버 상태</small><div style="font-size:15px;font-weight:700;color:var(--inc)">🟢 정상 (${adminPingMs || '-'}ms)</div></div>
        <div style="background:var(--surface2);padding:10px;border-radius:12px"><small class="muted">오늘 접속 (DAU)</small><div style="font-size:18px;font-weight:700">${st.dau || 0}명</div></div>
        <div style="background:var(--surface2);padding:10px;border-radius:12px"><small class="muted">전체 회원</small><div style="font-size:18px;font-weight:700">${st.userCount}명</div></div>
        <div style="background:var(--surface2);padding:10px;border-radius:12px"><small class="muted">가족 방</small><div style="font-size:18px;font-weight:700">${st.familyCount}개</div></div>
      </div>
    </div>
    <div class="box">
      <h3 style="margin-top:0">📢 공지사항 · 🚀 최신 앱 버전</h3>
      <label style="margin-top:0">앱 상단 공지사항 <span class="muted">(비우면 숨김)</span></label>
      <input id="admNotice" placeholder="예: 12월 20일 새벽 2시 서버 점검 예정" value="${esc(cfg.notice || '')}">
      <label>최신 앱 버전 <span class="muted">(현재 앱: ${esc(APP_VERSION)} · 더 높은 버전을 적으면 구버전에 업데이트 배너 표시)</span></label>
      <input id="admLatestVer" placeholder="예: 8.6.2" value="${esc(cfg.latestVersion || '')}">
      <div class="btns" style="margin-top:10px"><button type="button" class="btn" id="admSaveCfg">공지 · 버전 저장</button></div>
    </div>
    <div class="box">
      <h3 style="margin-top:0">👤 회원 아이디 · 탈퇴 요청 처리</h3>
      <p class="muted" style="margin:0 0 10px;font-size:12.5px">개인정보 보호를 위해 지출·수입·금액·전화번호는 표시하지 않습니다.</p>
      <input id="admQ" placeholder="🔍 아이디 검색" value="${esc(adminQuery)}" style="margin-bottom:10px">
      ${users.length ? users.map(u => `<div class="tx" style="cursor:default">
        <div class="ic">${u.role === 'admin' ? '🛡️' : '👤'}</div>
        <div class="mid">
          <div><b>${esc(u.username)}</b>${u.role === 'admin' ? '<span class="badge">관리자</span>' : ''}</div>
          <small>${u.createdAt ? `가입 ${new Date(u.createdAt).toISOString().slice(0, 10)}` : ''}${u.lastActiveDate ? ` · 최근 ${esc(u.lastActiveDate)}` : ''}</small>
        </div>
        ${u.role !== 'admin' ? `<button type="button" class="chip" data-udel="${esc(u.id)}" data-uname="${esc(u.username)}" style="color:var(--exp);flex:none">계정 삭제</button>` : ''}
      </div>`).join('') : '<div class="empty">검색 결과가 없어요</div>'}
    </div>`;
    $('#admRefresh').onclick = () => { haptic(10); adminCache = null; renderAdmin(); };
    $('#admSaveCfg').onclick = async () => {
      const notice = $('#admNotice').value.trim();
      const latestVersion = $('#admLatestVer').value.trim();
      const btn = $('#admSaveCfg');
      btn.disabled = true; btn.textContent = '⏳ 저장 중...';
      try {
        const d = await apiFetch('/api/admin/config', { method: 'PUT', body: JSON.stringify({ notice, latestVersion }) });
        adminCache.appConfig = d.appConfig;
        remoteAppConfig = d.appConfig;
        sessionStorage.removeItem('malkok.hideNotice');
        sessionStorage.removeItem('malkok.hideVer');
        renderAppBanner();
        toast('📢 공지사항과 최신 버전 설정을 저장했어요!');
      } catch (e) { toast(e.message || '저장 실패'); }
      finally { btn.disabled = false; btn.textContent = '공지 · 버전 저장'; }
    };
    el.querySelectorAll('[data-udel]').forEach(b => b.onclick = () => {
      const uidTarget = b.dataset.udel, uname = b.dataset.uname;
      openConfirmModal('회원 계정 영구 삭제', `"${uname}" 계정과 서버 데이터를 영구 삭제할까요?\n삭제 후 복구할 수 없습니다.`, '영구 삭제', async () => {
        try {
          await apiFetch('/api/admin/users/' + encodeURIComponent(uidTarget), { method: 'DELETE' });
          toast(`🗑️ "${uname}" 계정을 영구 삭제했어요`);
          adminCache = null;
          renderAdmin();
        } catch (e) { toast(e.message || '삭제 실패'); }
      }, true);
    });
    $('#admQ').oninput = e => { adminQuery = e.target.value; renderAdmin(); const inp = $('#admQ'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } };
  }

  function catChip(c) {
    const n = (S.keywords[c] || []).length;
    return `<button class="chip" data-cat="${esc(c)}">${ICON[c] || '🏷️'} ${esc(c)}${n ? ` <span class="badge" style="margin:0 0 0 4px">${n}</span>` : ''}</button>`;
  }
  // 카테고리 추가/수정 + 자동 분류 단어 등록
  function openCatForm(name) {
    const custom = (S.customCats || []).find(c => c.name === name);
    const isNew = !name;
    const builtin = !isNew && !custom;
    const kw = (S.keywords[name] || []).join(', ');
    const type = custom ? custom.type : (BUILTIN_INC.includes(name) ? 'income' : 'expense');
    const quickEmojis = ['⛪', '☕', '🐶', '🏋️', '🎮', '👶', '🚗', '💼', '🏦', '💝', '🍺', '✈️'];
    openModal(`<h3 style="margin-top:0">${isNew ? '🏷️ 새 카테고리' : esc(name) + ' 설정'}</h3>
      ${builtin ? '' : `<label>이름</label><input id="kName" value="${esc(name || '')}" placeholder="예: 헌금">
        <label>이모지</label><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input id="kEmoji" value="${esc(custom ? custom.emoji : '⛪')}" maxlength="4" style="width:76px;font-size:22px;text-align:center"><div class="chips" id="kEmojiPick" style="margin:0">${quickEmojis.map(em => `<button type="button" class="chip em" tabindex="-1">${em}</button>`).join('')}</div></div>
        <div class="step-box"><label>종류</label><div class="seg" id="kType" data-choice-group><button type="button" data-t="expense" class="e ${type === 'expense' ? 'on' : ''}">지출</button><button type="button" data-t="income" class="i ${type === 'income' ? 'on' : ''}">수입</button></div></div>`}
      <label>이 단어가 들어가면 자동으로 ${builtin ? esc(name) : '이 카테고리'}로 분류 (쉼표로 구분)</label>
      <textarea id="kWords" rows="3" placeholder="예: 교회, 헌금, 십일조, 감사헌금">${esc(kw)}</textarea>
      <p class="muted">내가 등록한 단어는 기본 분류보다 우선해요. 엔터키로 다음 항목으로 넘어가요.</p>
      <div class="btns">${custom ? '<button class="btn red" id="kDel">삭제</button>' : ''}<button class="btn gray" id="kCancel">취소</button><button class="btn" id="kSave">저장</button></div>`);
    let t = type;
    if (!builtin) {
      $('#kType').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; t = b.dataset.t; document.querySelectorAll('#kType button').forEach(x => x.classList.toggle('on', x === b)); };
      $('#kEmojiPick').onclick = e => { const b = e.target.closest('button'); if (b) $('#kEmoji').value = b.textContent; };
    }
    $('#kCancel').onclick = closeModal;
    if (custom) $('#kDel').onclick = () => {
      if (!confirm('카테고리를 삭제할까요? 기존 내역은 기타로 옮겨져요.')) return;
      S.txs.forEach(x => { if (x.category === name) x.category = x.type === 'income' ? '기타수입' : '기타지출'; });
      S.customCats = S.customCats.filter(c => c.name !== name); delete S.keywords[name]; save(); closeModal(); render();
    };
    $('#kSave').onclick = () => {
      const words = $('#kWords').value.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
      let finalName = name;
      if (!builtin) {
        finalName = $('#kName').value.trim();
        if (!finalName) return toast('이름을 입력해 주세요');
        if (finalName !== name && [...BUILTIN_EXP, ...BUILTIN_INC, ...S.customCats.map(c => c.name)].includes(finalName)) return toast('이미 있는 이름이에요');
        const emoji = $('#kEmoji').value.trim() || '🏷️';
        if (custom) {
          if (finalName !== name) { S.txs.forEach(x => { if (x.category === name) x.category = finalName; }); delete S.keywords[name]; }
          Object.assign(custom, { name: finalName, emoji, type: t });
        } else S.customCats.push({ name: finalName, emoji, type: t });
      }
      if (words.length) S.keywords[finalName] = words; else delete S.keywords[finalName];
      save(); closeModal(); render(); toast('저장했어요');
    };
    bindEnterFlow($('#modalBox'), () => builtin ? [$('#kWords')] : [$('#kName'), $('#kEmoji'), $('#kType'), $('#kWords')], () => $('#kSave').click());
    setTimeout(() => (builtin ? $('#kWords') : $('#kName'))?.focus(), 60);
  }

  function renderSettings() {
    const el = $('#tab-settings');
    const isIOS = (window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform() === 'ios') || /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const hasNativePayAuto = !isIOS && !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PaymentAuto);
    const payAutoOn = S.settings.payAutoEnabled !== false;
    const payAutoIncOn = S.settings.payAutoIncomeEnabled !== false;
    const payAutoSelfOn = S.settings.payAutoSelfTransferIgnore !== false;
    const remOn = S.settings.reminderEnabled !== false;
    const remTimes = getReminderTimes();
    const fam = S.family;
    el.innerHTML = `<div class="box"><h3>🎤 음성 입력 가이드</h3>
      <p class="muted" style="margin:0 0 8px;line-height:1.5">말 한마디로 기록·더치페이·저축·고정비·과소비 분석까지 바로 처리해요.<br>예) “점심 만원, 카페 오천원” · “이번 달 뭐에 제일 많이 썼어?”</p>
      <div class="btns" style="margin-top:6px">
        <button class="btn gray" id="replayIntro">✨ 시작 안내 다시 보기</button>
        <button class="btn gray" id="replayOnboard">🎤 음성 튜토리얼</button>
      </div></div>
    <div class="box"><h3>👤 계정 · 서버 동기화</h3>
      <p class="muted" style="margin:0 0 8px">${AUTH.user ? `<b>${esc(AUTH.user.username)}</b>님으로 로그인 중 (자동 동기화)` : '로그인하면 휴대폰·PC 어디서나 내역이 동기화되고, 가족 연동도 가능해요.'}</p>
      <div class="btns" style="margin-top:8px"><button class="btn" id="openAuth">${AUTH.user ? '계정 관리 / 동기화' : '로그인 · 회원가입'}</button></div></div>
    <div class="box"><h3>👨‍👩‍👧 가족(부부) 공동 가계부 연동</h3>
      ${fam ? `<p class="muted" style="margin:0 0 8px"><b>${esc(fam.name)}</b> · 입장코드 <b style="color:var(--accent);letter-spacing:1px">${esc(fam.code)}</b>${fam.isLocal ? ' (로컬 테스트)' : ''}<br>구성원: ${fam.members.map(m => `${esc(m.emoji || '👤')}${esc(m.displayName)}`).join(', ')} · 지출·수입 내역만 조회 공유 (상대방 내역 수정 불가 · 목표/고정비/설정은 각자 독립)</p>`
        : '<p class="muted" style="margin:0 0 8px">입장코드와 비밀번호로 가족의 지출·수입 내역만 서로 볼 수 있게 공유하고, 저축 목표·고정비·카드·설정은 각자 따로 유지해요.</p>'}
      <div class="btns" style="margin-top:6px"><button class="btn ${fam ? 'gray' : ''}" id="openFamily">${fam ? '가족 방 관리 / 구성원 추가' : '가족 방 만들기 · 입장하기'}</button></div></div>
    <div class="box"><h3>🔒 앱 잠금 (PIN · 지문/Face ID)</h3>
      ${S.settings.lock && S.settings.lock.enabled
        ? `<p class="muted" style="margin:0 0 8px">4자리 PIN 잠금이 켜져 있어요. 생체인식 사용 시 지문/얼굴을 먼저 확인하고, 3회 실패하면 PIN 입력으로 전환돼요.</p>
           <label style="display:flex;align-items:center;gap:8px;margin:0 0 10px;color:var(--txt);font-size:14px">
             <input type="checkbox" id="sLockBio" style="width:auto" ${S.settings.lock.biometric ? 'checked' : ''}> 👆 지문 / Face ID 먼저 사용
           </label>
           <div class="btns" style="margin-top:4px">
             <button type="button" class="btn gray" id="sPinChange">PIN 변경</button>
             <button type="button" class="btn red" id="sLockOff">잠금 끄기</button>
           </div>`
        : `<p class="muted" style="margin:0 0 8px">앱을 열 때 4자리 PIN 번호 또는 등록된 지문/Face ID로 안전하게 잠글 수 있어요.</p>
           <div class="btns" style="margin-top:4px"><button type="button" class="btn" id="sLockOn">🔒 4자리 PIN 잠금 설정</button></div>`}
    </div>
    ${isIOS ? `<div class="box"><h3>📲 결제 문자 · Apple Pay 자동 기록</h3>
      <p class="muted" style="margin:0 0 8px">아이폰 기본 <b>[단축어 → 자동화]</b>에 한 번만 연결해 두면 카드·은행 결제 문자와 Apple Pay 결제 시 앱을 켜지 않아도 자동으로 기록돼요.</p>
      <label style="display:flex;align-items:center;gap:8px;margin:0 0 8px;color:var(--txt);font-size:14px">
        <input type="checkbox" id="sPayAuto" style="width:auto" ${payAutoOn ? 'checked' : ''}> 💳 결제 · 출금 자동 기록
      </label>
      <label style="display:flex;align-items:center;gap:8px;margin:0 0 8px;color:var(--txt);font-size:14px">
        <input type="checkbox" id="sPayAutoInc" style="width:auto" ${payAutoIncOn ? 'checked' : ''}> 💰 입금 자동 기록
      </label>
      <label style="display:flex;align-items:center;gap:8px;margin:0 0 10px;color:var(--txt);font-size:14px">
        <input type="checkbox" id="sPayAutoSelf" style="width:auto" ${payAutoSelfOn ? 'checked' : ''}> 🔄 내 계좌 간 이체 자동 제외 <small class="muted">(30초 내 같은 금액 출금↔입금)</small>
      </label>
      <div class="btns" style="margin-top:4px;flex-wrap:wrap">
        <button type="button" class="btn" id="openIosShortcutGuide">⚡ 아이폰 자동화 연결 방법</button>
        <button type="button" class="btn gray" id="pastePaySmsBtn">📋 복사한 문자 기록</button>
        ${isAdminUser() ? '<button type="button" class="btn gray" id="testPayNotif">🧪 테스트</button>' : ''}
      </div></div>` : `<div class="box"><h3>📲 결제 · 입금 알림(푸시·문자) 자동 기록</h3>
      <p class="muted" style="margin:0 0 8px">카드사·은행·토스·카카오페이 알림이 오면 결제·출금·입금을 자동으로 읽어 1초 만에 기록해요.</p>
      <label style="display:flex;align-items:center;gap:8px;margin:0 0 8px;color:var(--txt);font-size:14px">
        <input type="checkbox" id="sPayAuto" style="width:auto" ${payAutoOn ? 'checked' : ''}> 💳 결제 · 출금 알림 자동 기록
      </label>
      <label style="display:flex;align-items:center;gap:8px;margin:0 0 8px;color:var(--txt);font-size:14px">
        <input type="checkbox" id="sPayAutoInc" style="width:auto" ${payAutoIncOn ? 'checked' : ''}> 💰 입금 알림 자동 기록
      </label>
      <label style="display:flex;align-items:center;gap:8px;margin:0 0 10px;color:var(--txt);font-size:14px">
        <input type="checkbox" id="sPayAutoSelf" style="width:auto" ${payAutoSelfOn ? 'checked' : ''}> 🔄 내 계좌 간 이체 자동 제외 <small class="muted">(30초 내 같은 금액 출금↔입금)</small>
      </label>
      ${(hasNativePayAuto || isAdminUser()) ? `<div class="btns" style="margin-top:4px">
        ${hasNativePayAuto ? '<button class="btn" id="openNotifPerm">알림 접근 권한 설정</button>' : ''}
        ${isAdminUser() ? '<button class="btn gray" id="testPayNotif">🧪 결제 알림 테스트</button>' : ''}
      </div>` : ''}
      ${hasNativePayAuto ? '<p id="payAutoStatus" class="muted" style="margin:6px 0 0">권한 상태 확인 중...</p>' : ''}</div>`}
    <div class="box"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <h3 style="margin:0">⏰ 매일 가계부 작성 알림</h3>
        <button type="button" class="chip" id="sRemAdd">+ 시간 추가</button></div>
      <p class="muted" style="margin:0 0 8px">매일 정해진 시간에 "오늘 가계부 작성하셨나요?" 알림을 보내드려요. (최대 5개)</p>
      <label style="display:flex;align-items:center;gap:8px;margin:0 0 8px;color:var(--txt);font-size:14px">
        <input type="checkbox" id="sRemOn" style="width:auto" ${remOn ? 'checked' : ''}> 매일 알림 받기
      </label>
      <div id="sRemList" style="display:flex;flex-direction:column;gap:6px">
        ${remTimes.map((tm, i) => `<div style="display:flex;gap:6px;align-items:center">
          <input class="remTimeInp" data-ri="${i}" type="time" value="${esc(tm)}" style="flex:1">
          ${remTimes.length > 1 ? `<button type="button" class="chip remDel" data-ri="${i}" style="padding:8px 11px;color:var(--exp)">×</button>` : ''}
        </div>`).join('')}
      </div>
      ${isAdminUser() ? '<div class="btns" style="margin-top:8px"><button type="button" class="btn gray" id="sRemTest">🔔 알림 테스트</button></div>' : ''}</div>
    <div class="box"><h3>화면 모드</h3><div class="seg" id="themeSeg">
      <button data-th="light" class="${(!S.settings.theme || S.settings.theme === 'light') ? 'on i' : ''}">라이트</button>
      <button data-th="dark" class="${S.settings.theme === 'dark' ? 'on i' : ''}">다크</button>
      <button data-th="auto" class="${S.settings.theme === 'auto' ? 'on i' : ''}">시스템에 맞게</button></div>
      <p class="muted" style="margin:8px 0 12px">기본은 밝은 화면이에요. '시스템에 맞게'를 선택하면 휴대폰 설정에 따라 자동 전환돼요.</p>
      <h3 style="margin-top:4px">🎨 테마 색상</h3>
      <div class="accent-grid" id="accentGrid">${[
        ['blue', '애플 블루', '#3478f6'],
        ['rose', '로즈 핑크', '#f0627f'],
        ['green', '포레스트', '#189c6a'],
        ['slate', '모노 블랙', '#22262e'],
        ['violet', '바이올렛', '#7c5cff'],
        ['amber', '웜 앰버', '#e07a24']
      ].map(([id, name, col]) => `<button type="button" class="accent-opt ${(S.settings.accent || 'blue') === id ? 'on' : ''}" data-ac="${id}"><i class="accent-dot" style="background:${col}"></i><span>${name}</span></button>`).join('')}</div>
      <p class="muted" style="margin:8px 0 12px">가족 연동 중에도 각자 원하는 색상으로 따로 쓸 수 있어요.</p>
      <h3 style="margin-top:4px">🖼️ 배경</h3>
      <div class="seg" id="bgStyleSeg">${[
        ['gray', '애플 그레이'],
        ['white', '화이트'],
        ['tint', '테마색 은은하게']
      ].map(([id, label]) => `<button type="button" data-bgs="${id}" class="${(S.settings.bgStyle || 'gray') === id ? 'on i' : ''}">${label}</button>`).join('')}</div>
      <p class="muted" style="margin:8px 0 12px">기본은 연한 회색 배경 위에 흰 카드예요. 다크 모드에서는 자동으로 어둡게 바뀌어요.</p>
      <h3 style="margin-top:4px">🔠 글자 크기</h3>
      <div class="seg" id="fontScaleSeg">${[
        ['0.9', '작게'],
        ['1', '보통'],
        ['1.12', '크게'],
        ['1.22', '매우 크게']
      ].map(([val, label]) => `<button type="button" data-fs="${val}" class="${Math.abs((Number(S.settings.fontScale) || 1) - Number(val)) < 0.02 ? 'on i' : ''}">${label}</button>`).join('')}</div>
      <p class="muted" style="margin:8px 0 12px">화면이 깨지지 않는 범위(90%~122%) 안에서 글자 크기를 조절할 수 있어요.</p>
      <h3 style="margin-top:4px">✍️ 글씨체</h3>
      <div class="chips" id="fontFamChips">${[
        ['pretendard', '기본 (프리텐다드)', "'Pretendard Variable','Pretendard',sans-serif"],
        ['jua', '둥근체 (주아)', "'Jua',ui-rounded,sans-serif"],
        ['gowun', '고운돋움', "'Gowun Dodum',sans-serif"],
        ['gaegu', '손글씨 (개구)', "'Gaegu',cursive,sans-serif"],
        ['system', '시스템 기본', "-apple-system,system-ui,sans-serif"]
      ].map(([id, lb, ff]) => `<button type="button" class="chip ${(S.settings.fontFamily || 'pretendard') === id ? 'on' : ''}" data-ff="${id}" style="font-family:${ff}">${lb}</button>`).join('')}</div></div>
    <div class="box"><h3>데이터 초기화</h3>
      <p class="muted" style="margin:0 0 8px">삭제 전 보안을 위해 비밀번호(또는 확인 문구)를 입력해야 해요.</p>
      <div class="btns"><button class="btn red" id="reset">모든 데이터 삭제</button></div></div>
    <div style="text-align:center;padding:8px 0 4px;font-size:12px;color:var(--mut)">말콕 · <b>${APP_VERSION}</b></div>`;
    $('#openAuth').onclick = openAuthModal;
    $('#openFamily').onclick = openFamilyModal;
    const saveReminderTimes = (customMsg) => {
      S.settings.reminderEnabled = $('#sRemOn').checked;
      const vals = [...el.querySelectorAll('.remTimeInp')].map(inp => inp.value || '21:00');
      S.settings.reminderTimes = vals.length ? vals : ['21:00'];
      S.settings.reminderTime = S.settings.reminderTimes[0];
      save();
      syncDailyReminder(true, customMsg);
    };
    $('#sRemOn').onchange = () => saveReminderTimes();
    el.querySelectorAll('.remTimeInp').forEach(inp => inp.onchange = () => saveReminderTimes('알림 시간이 저장되었습니다'));
    $('#sRemAdd').onclick = () => {
      const curList = getReminderTimes();
      if (curList.length >= 5) return toast('알림 시간은 최대 5개까지 추가할 수 있어요');
      const defaults = ['12:30', '18:30', '21:00', '09:00', '22:00'];
      const next = defaults.find(t => !curList.includes(t)) || '12:00';
      S.settings.reminderTimes = [...curList, next];
      S.settings.reminderTime = S.settings.reminderTimes[0];
      save();
      renderSettings();
      syncDailyReminder(true, '알림 시간이 추가되었습니다');
    };
    el.querySelectorAll('.remDel').forEach(b => b.onclick = () => {
      const idx = +b.dataset.ri;
      const curList = getReminderTimes();
      if (curList.length <= 1) return;
      curList.splice(idx, 1);
      S.settings.reminderTimes = curList;
      S.settings.reminderTime = curList[0];
      save();
      renderSettings();
      syncDailyReminder(true, '알림 시간이 삭제되었습니다');
    });
    if ($('#sRemTest')) $('#sRemTest').onclick = () => {
      const dr = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.DailyReminder;
      if (dr) {
        dr.testNow().then(() => toast('상단 알림바를 확인해 보세요 🔔')).catch(e => toast(e.message || '알림 권한을 허용해 주세요'));
      } else {
        toast('🐣 오늘 가계부 작성하셨나요? (' + getReminderTimes().join(', ') + ')', 4000);
      }
    };
    if ($('#sLockOn')) $('#sLockOn').onclick = () => startPinSetupFlow();
    if ($('#sPinChange')) $('#sPinChange').onclick = () => openLockScreen({ mode: 'verify', title: '현재 PIN 입력', onSuccess: () => startPinSetupFlow() });
    if ($('#sLockOff')) $('#sLockOff').onclick = () => openLockScreen({ mode: 'verify', title: '잠금 해제(끄기) 확인', onSuccess: () => { S.settings.lock = { enabled: false, pinHash: '', biometric: false }; save(); renderSettings(); toast('앱 잠금을 껐어요'); } });
    if ($('#sLockBio')) $('#sLockBio').onchange = async e => {
      const want = e.target.checked;
      if (!want) {
        S.settings.lock.biometric = false; save();
        return toast('생체인식을 껐어요 (PIN만 사용)');
      }
      const avail = await checkBiometricSupport();
      if (!avail.ok) {
        e.target.checked = false;
        return toast(avail.reason || '이 기기/환경에서는 생체인식을 사용할 수 없어요', 4200);
      }
      const ok = await runBiometricAuth('말콕 생체인식 등록', '지문 또는 얼굴을 인증해 생체 잠금을 켜주세요', true);
      if (ok && ok.authenticated) {
        S.settings.lock.biometric = true; save();
        toast('👆 지문/Face ID 잠금을 켰어요! (3회 실패 시 PIN 전환)');
      } else {
        e.target.checked = false;
        toast((ok && ok.reason) || '생체인증이 취소됐어요');
      }
    };
    $('#replayOnboard').onclick = () => openVoiceOnboarding(true);
    if ($('#replayIntro')) $('#replayIntro').onclick = () => openWelcomeIntro(true);
    if ($('#sPayAuto')) $('#sPayAuto').onchange = e => { S.settings.payAutoEnabled = e.target.checked; save(); toast(e.target.checked ? '결제·출금 알림 자동 기록을 켰어요' : '결제·출금 알림 자동 기록을 껐어요'); };
    if ($('#sPayAutoInc')) $('#sPayAutoInc').onchange = e => { S.settings.payAutoIncomeEnabled = e.target.checked; save(); toast(e.target.checked ? '입금 알림 자동 기록을 켰어요' : '입금 알림 자동 기록을 껐어요'); };
    if ($('#sPayAutoSelf')) $('#sPayAutoSelf').onchange = e => { S.settings.payAutoSelfTransferIgnore = e.target.checked; save(); toast(e.target.checked ? '내 계좌 간 이체 자동 제외를 켰어요 🔄' : '내 계좌 간 이체 자동 제외를 껐어요'); };
    if ($('#testPayNotif')) $('#testPayNotif').onclick = openPayAutoTestModal;
    if ($('#openIosShortcutGuide')) $('#openIosShortcutGuide').onclick = openIosShortcutGuideModal;
    if ($('#pastePaySmsBtn')) $('#pastePaySmsBtn').onclick = async () => {
      try {
        const txt = (await navigator.clipboard.readText() || '').trim();
        if (txt && handleIncomingPaymentNotification({ title: '클립보드 결제문자', body: txt }, true)) return;
      } catch (e) { }
      openPayAutoTestModal();
    };
    if (hasNativePayAuto) {
      $('#openNotifPerm').onclick = () => window.Capacitor.Plugins.PaymentAuto.openSettings().catch(e => toast(e.message));
      window.Capacitor.Plugins.PaymentAuto.isEnabled().then(r => {
        const st = $('#payAutoStatus');
        if (st) st.textContent = r.enabled ? '✅ 알림 접근 권한이 켜져 있어요 (결제 시 자동 기록)' : '⚠️ [알림 접근 권한 설정]에서 "말콕"을 켜주세요.';
      }).catch(() => { });
    }
    $('#themeSeg').onclick = e => { const b = e.target.closest('[data-th]'); if (!b) return; S.settings.theme = b.dataset.th; applyTheme(); save(); renderSettings(); };
    $('#accentGrid').onclick = e => {
      const b = e.target.closest('[data-ac]'); if (!b) return;
      haptic(10);
      S.settings.accent = b.dataset.ac;
      applyTheme(); save(); renderSettings();
      toast('🎨 테마 색상을 변경했어요!');
    };
    $('#bgStyleSeg').onclick = e => {
      const b = e.target.closest('[data-bgs]'); if (!b) return;
      haptic(10);
      S.settings.bgStyle = b.dataset.bgs;
      applyTheme(); save(); renderSettings();
      toast('🖼️ 배경을 변경했어요!');
    };
    $('#fontScaleSeg').onclick = e => {
      const b = e.target.closest('[data-fs]'); if (!b) return;
      haptic(10);
      S.settings.fontScale = Math.min(1.22, Math.max(0.9, Number(b.dataset.fs) || 1));
      applyTheme(); save(); renderSettings();
      toast('🔠 글자 크기를 변경했어요!');
    };
    $('#fontFamChips').onclick = e => {
      const b = e.target.closest('[data-ff]'); if (!b) return;
      haptic(10);
      S.settings.fontFamily = b.dataset.ff;
      applyTheme(); save(); renderSettings();
      toast('✍️ 글씨체를 변경했어요!');
    };
    $('#reset').onclick = () => {
      const doReset = () => {
        S = { txs: [], cards: [], settings: { salary: 0, budget: 0 } };
        save(); closeModal(); render();
        toast('모든 데이터를 초기화했어요');
      };
      if (AUTH.user && AUTH.token) {
        openModal(`<h3 style="margin-top:0">⚠️ 모든 데이터 삭제 확인</h3>
          <p class="muted" style="margin:0 0 10px">계정 <b>${esc(AUTH.user.username)}</b>의 모든 가계부 내역이 삭제됩니다. 계속하려면 <b>계정 비밀번호</b>를 입력해 주세요.</p>
          <input id="rstPw" type="password" placeholder="계정 비밀번호 입력" autocomplete="current-password">
          <div class="btns" style="margin-top:14px">
            <button type="button" class="btn gray" id="rstCancel">취소</button>
            <button type="button" class="btn red" id="rstConfirm">삭제하기</button>
          </div>`, true);
        $('#rstCancel').onclick = closeModal;
        $('#rstConfirm').onclick = async () => {
          const pw = $('#rstPw').value;
          if (!pw) return toast('비밀번호를 입력해 주세요');
          const btn = $('#rstConfirm');
          btn.disabled = true; btn.textContent = '⏳ 확인 중...';
          try {
            await apiFetch('/api/auth/verify-password', { method: 'POST', body: JSON.stringify({ password: pw }) });
            doReset();
          } catch (e) {
            btn.disabled = false; btn.textContent = '삭제하기';
            toast(e.message || '비밀번호가 일치하지 않아요');
          }
        };
        setTimeout(() => $('#rstPw')?.focus(), 60);
      } else if (S.settings.lock && S.settings.lock.enabled) {
        openLockScreen({ mode: 'verify', title: '데이터 삭제 PIN 확인', onSuccess: doReset });
      } else {
        openModal(`<h3 style="margin-top:0">⚠️ 모든 데이터 삭제 확인</h3>
          <p class="muted" style="margin:0 0 10px">로그인되지 않은 상태입니다. 실수 방지를 위해 아래 칸에 <b>삭제</b>라고 입력해 주세요.</p>
          <input id="rstWord" placeholder="삭제">
          <div class="btns" style="margin-top:14px">
            <button type="button" class="btn gray" id="rstCancel">취소</button>
            <button type="button" class="btn red" id="rstConfirm">삭제하기</button>
          </div>`, true);
        $('#rstCancel').onclick = closeModal;
        $('#rstConfirm').onclick = () => {
          if ($('#rstWord').value.trim() !== '삭제') return toast('"삭제"라고 정확히 입력해 주세요');
          doReset();
        };
        setTimeout(() => $('#rstWord')?.focus(), 60);
      }
    };
  }

  // ---------- 모달 ----------
  const closeModal = () => { $('#modal').classList.add('hidden'); $('#modal').classList.remove('centered'); };
  const openModal = (html, centered = false) => {
    $('#modalBox').innerHTML = html;
    $('#modal').classList.toggle('centered', !!centered);
    $('#modal').classList.remove('hidden');
  };
  const openConfirmModal = (title, desc, okLabel, onOk, isDanger = false) => {
    openModal(`<h3 style="margin-top:0">${esc(title)}</h3>
      <p class="muted" style="margin:0 0 14px;line-height:1.5">${esc(desc)}</p>
      <div class="btns">
        <button type="button" class="btn gray" id="cfmCancel">취소</button>
        <button type="button" class="btn ${isDanger ? 'red' : ''}" id="cfmOk">${esc(okLabel || '확인')}</button>
      </div>`, true);
    $('#cfmCancel').onclick = closeModal;
    $('#cfmOk').onclick = () => { closeModal(); if (onOk) onOk(); };
  };
  $('#modal').onclick = e => { if (e.target.id === 'modal' && !$('#modal').classList.contains('centered')) closeModal(); };
  // iOS 왼쪽 끝에서 오른쪽으로 스와이프(뒤로가기 제스처)로 모달·음성시트 닫기
  (() => {
    const bindEdgeBack = (wrapSel, boxSel, onClose) => {
      const wrap = $(wrapSel);
      if (!wrap) return;
      let st = null;
      wrap.addEventListener('touchstart', e => {
        if (wrap.classList.contains('hidden')) return;
        if (wrapSel === '#modal' && wrap.classList.contains('centered')) return;
        const pt = e.touches && e.touches[0];
        if (!pt || pt.clientX > 36) return;
        st = { sx: pt.clientX, sy: pt.clientY, dx: 0, active: false };
      }, { passive: true });
      wrap.addEventListener('touchmove', e => {
        if (!st) return;
        const pt = e.touches && e.touches[0];
        if (!pt) return;
        const dx = pt.clientX - st.sx;
        const dy = pt.clientY - st.sy;
        if (!st.active) {
          if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { st = null; return; }
          if (dx > 12 && dx > Math.abs(dy) * 1.2) st.active = true;
          else return;
        }
        st.dx = Math.max(0, dx);
        if (e.cancelable) e.preventDefault();
        const box = $(boxSel);
        if (box) {
          box.style.transition = 'none';
          box.style.transform = `translate3d(${st.dx * 0.55}px, 0, 0)`;
          box.style.opacity = String(Math.max(0.45, 1 - st.dx / 380));
        }
      }, { passive: false });
      const endSwipe = () => {
        if (!st) return;
        const { active, dx } = st;
        st = null;
        const box = $(boxSel);
        if (box) {
          box.style.transition = 'transform .18s ease, opacity .18s ease';
          box.style.transform = '';
          box.style.opacity = '';
          setTimeout(() => { if (box) box.style.transition = ''; }, 190);
        }
        if (active && dx > 72) {
          haptic(10);
          onClose();
        }
      };
      wrap.addEventListener('touchend', endSwipe, { passive: true });
      wrap.addEventListener('touchcancel', endSwipe, { passive: true });
    };
    bindEdgeBack('#modal', '#modalBox', closeModal);
    bindEdgeBack('#voiceSheet', '.vsheet', () => $('#vCancel')?.click());
  })();

  // 날짜에 n개월 더하기 (말일 보정)
  function addMonths(ymdStr, n) {
    const [y, m, d] = ymdStr.split('-').map(Number);
    const dt = new Date(y, m - 1 + n, 1);
    const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
    dt.setDate(Math.min(d, last));
    return Parser.ymd(dt);
  }
  // 거래일 + 카드 결제일 → 첫 청구일 계산
  function firstPayDate(txDate, payDay) {
    if (!payDay || payDay < 1 || payDay > 28) return txDate;
    const [y, m, d] = txDate.split('-').map(Number);
    const dt = new Date(y, m - 1 + (d >= payDay ? 1 : 0), payDay);
    return Parser.ymd(dt);
  }
  // 한국 카드사 표준 할부 상환 스케줄 (원금균등 + 미결제 잔액 기준 체감 수수료, 부분무이자 지원)
  function calcInstallmentSchedule(amt, n, mode, annualRate, freeMonths) {
    const months = Math.max(1, +n || 1);
    const base = Math.floor(amt / months), rem = amt - base * months;
    const rate = (mode === 'free') ? 0 : (Math.max(0, +annualRate || 0) / 100);
    const fm = mode === 'partial' ? Math.max(0, Math.min(months - 1, +freeMonths || 0)) : 0;
    let remaining = amt, totalFee = 0;
    const items = [];
    for (let i = 0; i < months; i++) {
      const principal = i === 0 ? base + rem : base;
      const isFreeTurn = mode === 'free' || (mode === 'partial' && i < fm);
      const fee = isFreeTurn ? 0 : Math.round(remaining * rate / 12);
      remaining -= principal;
      totalFee += fee;
      items.push({ turn: i + 1, principal, fee, total: principal + fee });
    }
    return { items, totalFee, totalPay: amt + totalFee };
  }

  function openForm(t, preset) {
    // 다른 가족 구성원이 작성한 내역은 조회 전용 (수정·삭제 불가)
    if (t && isOtherMemberTx(t)) {
      const owner = `${t.memberEmoji || '👤'} ${t.memberName || '가족'}`;
      const pay = payLabelOf(t) || '결제수단 미지정';
      openModal(`<h3 style="margin-top:0">${esc(owner)}님의 내역</h3>
        <div class="box" style="background:var(--surface2);box-shadow:none;padding:14px">
          <div style="font-size:22px;font-weight:800;color:${t.type === 'income' ? 'var(--inc)' : 'var(--exp)'};margin-bottom:8px">${t.type === 'income' ? '+' : '-'}${won(t.amount)}</div>
          <div style="font-size:15px;font-weight:700;margin-bottom:6px">${ICON[t.category] || '📌'} ${esc(t.memo || t.category)}</div>
          <div class="muted" style="font-size:13px;line-height:1.7">
            📅 날짜: <b>${esc(t.date)}</b><br>
            🏷️ 카테고리: <b>${esc(t.category)}</b><br>
            💳 결제수단: <b>${esc(pay)}</b>${t.installment > 1 ? ` (${t.installment}개월 할부)` : ''}
          </div>
        </div>
        <div class="note">🔒 다른 가족 구성원이 기록한 내역은 조회만 가능하며 수정·삭제할 수 없어요.</div>
        <div class="btns"><button type="button" class="btn gray" id="roClose">닫기</button></div>`);
      $('#roClose').onclick = closeModal;
      return;
    }
    const isNew = !t;
    t = t || Object.assign({ id: uid(), type: 'expense', amount: '', date: selDay, category: '식비', memo: '', installment: 1, interestFree: true, cardId: (S.cards.find(c => c.isDefault) || {}).id || null, payment: S.cards.some(c => c.isDefault) ? 'card' : 'none' }, preset || {});
    const instOpts = [1, 2, 3, 6, 10, 12, 24];
    const initInst = t.installment || 1;
    if (!instOpts.includes(initInst)) instOpts.push(initInst);
    instOpts.sort((a, b) => a - b);
    const recentMemos = [...new Set(S.txs.slice().reverse().map(x => (x.memo || '').replace(/^\[\d+\/\d+\]\s*/, '').trim()).filter(m => m && !EXP_CATS.includes(m) && !INC_CATS.includes(m)))].slice(0, 6);

    openModal(`<h3 style="margin-top:0">${isNew ? '내역 추가' : '내역 수정'}</h3>
      ${isNew ? `<div style="display:flex;gap:6px;margin-bottom:8px">
          <button type="button" class="btn gray" id="fPhoto" style="flex:1;padding:10px">📷 영수증 사진</button>
          <button type="button" class="btn gray" id="fVoice" style="flex:1;padding:10px">🎤 음성 채우기</button>
        </div>
        <div style="display:flex;gap:6px"><input id="fSent" enterkeyhint="go" placeholder="💬 한 줄 입력 (예: 어제 삼성이로 점심 만이천원)"><button type="button" class="btn" id="fParse" style="white-space:nowrap">분석</button></div>` : ''}
      <div class="seg" id="fTypeSeg" style="margin-top:12px"><button type="button" class="e" data-t="expense">지출</button><button type="button" class="i" data-t="income">수입</button></div>

      <label>금액 ${isNew ? '<span class="muted">(엔터 누르면 다음 칸으로 이동)</span>' : ''}</label>
      <div class="amt-box"><input id="fAmt" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${t.currency ? (t.amount || '') : fmtMoney(t.amount)}"><select id="fCur" style="width:auto;border:0;background:transparent;font-weight:700;padding:4px 6px;color:var(--txt)">${[['', '원'], ['달러', '달러'], ['불', '불'], ['엔', '엔'], ['위안', '위안'], ['유로', '유로']].map(([v, lb]) => `<option value="${v}" ${(t.currency || '') === v ? 'selected' : ''}>${lb}</option>`).join('')}</select></div>
      <div class="chips" id="fQuickAmt">${[['+1천', 1000], ['+5천', 5000], ['+1만', 10000], ['+5만', 50000], ['+10만', 100000], ['초기화', 0]].map(([lb, v]) => `<button type="button" class="chip" data-add="${v}" tabindex="-1">${lb}</button>`).join('')}</div>

      <label>내용 (메모)</label>
      <input id="fMemo" placeholder="예: 스타벅스, 쿠팡 충전기 (입력 시 카테고리 자동 추천)" value="${esc(t.memo)}">
      ${isNew && recentMemos.length ? `<div class="chips" id="fRecentMemo">${recentMemos.map(m => `<button type="button" class="chip" tabindex="-1">${esc(m)}</button>`).join('')}</div>` : ''}

      <div class="step-box"><label>카테고리</label><div class="chips" id="fCatChips" data-choice-group></div></div>

      <div class="step-box" id="payStep"><label>결제수단</label><div class="chips" id="fPayChips" data-choice-group></div></div>

      <label>날짜 <span id="fDateErr" style="color:var(--exp);font-size:12px;font-weight:600"></span></label>
      <div style="display:flex;gap:6px;align-items:center">
        <input id="fDate" type="date" value="${t.date}" style="flex:1">
        <button type="button" class="chip dquick" data-off="0" tabindex="-1">오늘</button>
        <button type="button" class="chip dquick" data-off="-1" tabindex="-1">어제</button>
        <button type="button" class="chip dquick" data-off="-2" tabindex="-1">그제</button>
      </div>

      <div class="step-box" id="moodWrap" style="margin-top:12px">
        <label>소비 만족도 <span class="muted">(선택 · 굿 소비 N일차에 반영)</span></label>
        <div class="chips" id="fMoodChips">${[['', '보통'], ['good', '👍 잘 씀'], ['impulse', '😅 아까움(충동)']].map(([v, lb]) => `<button type="button" class="chip ${(t.mood || '') === v ? 'on' : ''}" data-md="${v}" tabindex="-1">${lb}</button>`).join('')}</div>
      </div>
      <div class="step-box" id="splitWrap" style="margin-top:12px">
        <label>🤝 더치페이(N빵) · 정산 차감 <span class="muted">(선택 · 카드 실적은 결제액 유지)</span></label>
        <div class="chips" id="fSplitChips">${[['안 함', 0], ['2명', 2], ['3명', 3], ['4명', 4], ['5명', 5]].map(([lb, n]) => `<button type="button" class="chip ${(t.splitCount || 0) === n && !(n === 0 && t.myShare != null && t.myShare < t.amount) ? 'on' : ''}" data-sp="${n}" tabindex="-1">${lb}</button>`).join('')}</div>
        <div id="splitDetail" style="display:${(t.myShare != null && t.myShare < t.amount) ? 'block' : 'none'};margin-top:8px;padding:10px;border-radius:12px;background:var(--surface2)">
          <label style="margin-top:0">내 실제 부담금 (예산·통계에 반영되는 금액)</label>
          <div class="amt-box"><input id="fMyShare" type="text" inputmode="numeric" placeholder="0" value="${t.myShare != null ? fmtMoney(t.myShare) : ''}"><span class="unit">원</span></div>
          <div id="splitHint" class="note"></div>
        </div>
      </div>
      ${isNew ? `<div class="step-box" style="margin-top:12px">
        <label style="display:flex;align-items:center;gap:8px;margin:0;color:var(--txt);font-size:14px">
          <input type="checkbox" id="fRec" style="width:auto" ${t.isRecurring ? 'checked' : ''}> 🔁 매달 고정비로 자동 등록 (달력에 미리 기록)
        </label>
        <div id="recDetail" style="display:none;margin-top:10px;padding:10px;border-radius:12px;background:var(--surface2)">
          <div class="seg mini" id="recModeSeg" style="margin-bottom:8px">
            <button type="button" data-rm="custom" class="${t.recurringDayMode !== 'cardPayDay' ? 'on i' : ''}">날짜 직접 지정</button>
            <button type="button" data-rm="cardPayDay" class="${t.recurringDayMode === 'cardPayDay' ? 'on i' : ''}">카드 결제일</button>
          </div>
          <div id="recDayBox">
            <label style="margin-top:0">매월 몇 일 (31 입력 시 말일)</label>
            <input id="fRecDay" type="number" inputmode="numeric" min="1" max="31" value="${t.recurringDay || +t.date.slice(8) || 1}">
          </div>
          <div id="recPayHint" class="note" style="display:none;margin-top:4px"></div>
        </div>
      </div>` : ''}
      ${isNew ? `<div id="instWrap" class="step-box">
        <label>할부</label>
        <div class="chips" id="fInstChips" data-choice-group>${instOpts.map(n => `<button type="button" class="chip ${n === initInst ? 'on' : ''}" data-inst="${n}">${n === 1 ? '일시불' : n + '개월'}</button>`).join('')}</div>
        <div id="instDetail" style="display:none;margin-top:8px;padding:10px;border-radius:12px;background:var(--surface2)">
          <div class="seg mini" id="fInstMode" style="margin-bottom:8px">
            <button type="button" data-im="free" class="i">무이자</button>
            <button type="button" data-im="paid" class="i">유이자</button>
            <button type="button" data-im="partial" class="i">부분무이자</button>
          </div>
          <div id="fRateBox" style="display:none">
            <label style="margin-top:0">연 할부 수수료율 (%) · 카드사 평균 12~19.9%</label>
            <input id="fRate" type="number" step="0.1" value="${t.interestRate || 14.5}">
            <div class="chips" id="fRateChips" style="margin-top:6px">${[10, 12, 14.5, 16.9, 19.9].map(r => `<button type="button" class="chip" data-r="${r}" tabindex="-1">${r}%</button>`).join('')}</div>
          </div>
          <div id="fPartialBox" style="display:none;margin-top:8px">
            <label style="margin-top:0">앞 몇 개월(회차) 이자 면제?</label>
            <div class="chips" id="fFreeMChips">${[2, 3, 4, 5, 6].map(m => `<button type="button" class="chip" data-fm="${m}" tabindex="-1">1~${m}회차 면제</button>`).join('')}</div>
          </div>
          <label>첫 결제일 (카드 결제일 기준, 수정 가능)</label><input id="fFirstPay" type="date" value="${firstPayDate(t.date, (cardOf(t.cardId) || {}).payDay)}">
          <div id="instPreview" class="note"></div>
        </div>
      </div>` : ''}
      <div class="btns">${isNew ? '' : '<button type="button" class="btn red" id="fDel">삭제</button>'}<button type="button" class="btn gray" id="fCancel">취소</button><button type="button" class="btn" id="fSave">저장</button></div>`);

    let type = t.type;
    let selCat = t.category || (type === 'income' ? '급여' : '식비');
    let selPay = t.cardId ? t.cardId : (['cash', 'voucher', 'gifticon'].includes(t.payment) ? t.payment : 'none');
    let selInst = initInst;
    let instMode = t.interestMode || (t.interestFree === false ? 'paid' : 'free');
    let freeMonths = t.freeMonths || 3;
    let catTouched = !isNew || !!(preset && preset.category);

    const renderCatChips = () => {
      const cats = type === 'income' ? INC_CATS : EXP_CATS;
      if (!cats.includes(selCat)) selCat = cats[0];
      $('#fCatChips').innerHTML = cats.map(c => `<button type="button" class="chip ${c === selCat ? 'on' : ''}" data-c="${esc(c)}">${ICON[c] || '🏷️'} ${esc(c)}</button>`).join('');
    };
    const renderPayChips = () => {
      const opts = [
        ...S.cards.map(c => ({ v: c.id, lb: `${c.emoji || '💳'} ${esc(c.nickname || c.name)}` })),
        { v: 'cash', lb: '💵 현금' },
        { v: 'voucher', lb: '🎟️ 상품권' },
        { v: 'gifticon', lb: '🎁 기프티콘' },
        { v: 'none', lb: '선택 안 함' }
      ];
      if (!opts.some(o => o.v === selPay)) selPay = 'none';
      $('#fPayChips').innerHTML = opts.map(o => `<button type="button" class="chip ${o.v === selPay ? 'on' : ''}" data-p="${esc(o.v)}">${o.lb}</button>`).join('');
    };
    const fill = () => {
      document.querySelectorAll('#fTypeSeg button').forEach(b => {
        b.classList.toggle('on', b.dataset.t === type);
        b.classList.toggle(b.dataset.t === 'income' ? 'i' : 'e', true);
      });
      renderCatChips();
      renderPayChips();
      $('#payStep').style.display = type === 'expense' ? 'block' : 'none';
      if ($('#moodWrap')) $('#moodWrap').style.display = type === 'expense' ? 'block' : 'none';
      if ($('#splitWrap')) $('#splitWrap').style.display = type === 'expense' ? 'block' : 'none';
      if (isNew) $('#instWrap').style.display = type === 'expense' ? 'block' : 'none';
    };
    fill();

    const updateInst = (recalcDate) => {
      if (!isNew) return;
      const n = selInst || 1;
      $('#instDetail').style.display = (type === 'expense' && n > 1) ? 'block' : 'none';
      if (n <= 1) return;
      document.querySelectorAll('#fInstMode button').forEach(b => b.classList.toggle('on', b.dataset.im === instMode));
      $('#fRateBox').style.display = instMode === 'free' ? 'none' : 'block';
      $('#fPartialBox').style.display = instMode === 'partial' ? 'block' : 'none';
      if (instMode === 'partial') {
        if (freeMonths >= n) freeMonths = Math.max(1, Math.floor(n / 2));
        document.querySelectorAll('#fFreeMChips button').forEach(b => {
          const fm = +b.dataset.fm;
          b.style.display = fm < n ? '' : 'none';
          b.classList.toggle('on', fm === freeMonths);
        });
      }
      if (recalcDate) {
        const c = cardOf(selPay);
        $('#fFirstPay').value = firstPayDate($('#fDate').value, c && c.payDay);
      }
      const amt = moneyVal($('#fAmt'));
      const rate = instMode === 'free' ? 0 : (+$('#fRate').value || 0);
      const fp = $('#fFirstPay').value || $('#fDate').value;
      if (!(amt > 0)) {
        $('#instPreview').textContent = '금액을 입력하면 월 납입금과 할부이자가 계산돼요';
        return;
      }
      const sch = calcInstallmentSchedule(amt, n, instMode, rate, freeMonths);
      if (instMode === 'free') {
        $('#instPreview').innerHTML = `월 <b>${won(sch.items[0].total)}</b> × ${n}개월 (무이자 · 총 ${won(amt)}) · ${fp.slice(5)}부터 매월 기록`;
      } else {
        const first = sch.items[0].total, last = sch.items[sch.items.length - 1].total;
        const partTxt = instMode === 'partial' ? `1~${freeMonths}회차 면제 · ` : '';
        $('#instPreview').innerHTML = `💡 ${partTxt}총 할부이자 <b class="exp">+${won(sch.totalFee)}</b> (원금+이자 총 <b>${won(sch.totalPay)}</b>)<br>1회차 ${won(first)} → ${n}회차 ${won(last)} (잔액 기준 체감 · ${fp.slice(5)}부터 기록)`;
      }
    };

    let selMood = t.mood || '';
    $('#fMoodChips').onclick = e => {
      const b = e.target.closest('[data-md]'); if (!b) return;
      selMood = b.dataset.md;
      document.querySelectorAll('#fMoodChips .chip').forEach(x => x.classList.toggle('on', x === b));
    };
    let selSplit = t.splitCount || 0;
    const updateSplitHint = () => {
      const amt = moneyVal($('#fAmt'));
      const ms = moneyVal($('#fMyShare'));
      const box = $('#splitDetail');
      if (!box) return;
      if (selSplit >= 2 && amt > 0) {
        $('#fMyShare').value = fmtMoney(Math.round(amt / selSplit));
      }
      const curMs = moneyVal($('#fMyShare'));
      if (box.style.display !== 'none' && amt > 0 && curMs > 0 && curMs < amt) {
        $('#splitHint').textContent = `💳 카드 실적 ${won(amt)} 유지 · 📊 내 지출 통계 ${won(curMs)} 반영 (정산 차감 ${won(amt - curMs)})`;
      } else if (box.style.display !== 'none') {
        $('#splitHint').textContent = '내 부담금을 결제 금액보다 적게 입력하면 통계/예산에 내 몫만 반영돼요';
      }
    };
    bindMoneyInput($('#fMyShare'), () => { selSplit = 0; document.querySelectorAll('#fSplitChips .chip').forEach(x => x.classList.remove('on')); updateSplitHint(); });
    $('#fSplitChips').onclick = e => {
      const b = e.target.closest('[data-sp]'); if (!b) return;
      selSplit = +b.dataset.sp;
      document.querySelectorAll('#fSplitChips .chip').forEach(x => x.classList.toggle('on', x === b));
      if (selSplit === 0) {
        $('#splitDetail').style.display = 'none';
        $('#fMyShare').value = '';
      } else {
        $('#splitDetail').style.display = 'block';
        updateSplitHint();
      }
    };
    updateSplitHint();

    bindMoneyInput($('#fAmt'), () => { updateInst(false); updateSplitHint(); });
    $('#fQuickAmt').onclick = e => {
      const b = e.target.closest('[data-add]'); if (!b) return;
      const v = +b.dataset.add;
      $('#fAmt').value = v === 0 ? '' : fmtMoney(moneyVal($('#fAmt')) + v);
      updateInst(false);
      $('#fAmt').focus();
    };
    $('#fMemo').oninput = () => {
      if (catTouched) return;
      const g = Parser.inferCategory($('#fMemo').value, S.keywords, type);
      if (g && g !== selCat) { selCat = g; renderCatChips(); }
    };
    if ($('#fRecentMemo')) {
      $('#fRecentMemo').onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        $('#fMemo').value = b.textContent;
        const g = Parser.inferCategory(b.textContent, S.keywords, type);
        if (g) { selCat = g; renderCatChips(); }
        $('#fMemo').focus();
      };
    }
    $('#fCatChips').onclick = e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      selCat = b.dataset.c; catTouched = true; renderCatChips();
    };
    $('#fPayChips').onclick = e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      selPay = b.dataset.p; renderPayChips(); updateInst(true);
    };
    $('#modalBox').querySelectorAll('.dquick').forEach(b => b.onclick = () => {
      const d = nowKST(); d.setDate(d.getDate() + (+b.dataset.off));
      $('#fDate').value = Parser.ymd(d);
      updateInst(true);
    });

    if (isNew) {
      let recMode = t.recurringDayMode === 'cardPayDay' ? 'cardPayDay' : 'custom';
      const syncRecUI = () => {
        const on = $('#fRec').checked;
        $('#recDetail').style.display = on ? 'block' : 'none';
        if (!on) return;
        document.querySelectorAll('#recModeSeg button').forEach(b => b.classList.toggle('on', b.dataset.rm === recMode));
        const c = cardOf(selPay);
        const hasPayDay = !!(c && c.payDay >= 1 && c.payDay <= 28);
        $('#recDayBox').style.display = (recMode === 'custom' || !hasPayDay) ? 'block' : 'none';
        const hint = $('#recPayHint');
        if (recMode === 'cardPayDay') {
          hint.style.display = 'block';
          hint.textContent = hasPayDay
            ? `💳 ${c.nickname || c.name} 결제일(매월 ${c.payDay}일)에 자동 기록돼요`
            : '⚠️ 선택한 카드의 결제일이 설정되지 않았어요. 아래 날짜를 쓰거나 [카드] 탭에서 결제일을 입력해 주세요.';
        } else {
          hint.style.display = 'none';
        }
      };
      syncRecUI();
      $('#fRec').onchange = syncRecUI;
      $('#recModeSeg').onclick = e => {
        const b = e.target.closest('[data-rm]'); if (!b) return;
        recMode = b.dataset.rm; syncRecUI();
      };
      $('#fPayChips').addEventListener('click', () => setTimeout(syncRecUI, 0));
      updateInst(false);
      $('#fPhoto').onclick = () => { closeModal(); pickReceiptPhoto(); };
      $('#fVoice').onclick = () => {
        closeModal();
        startVoiceSession(text => {
          const list = Parser.parseTransactions(text, { cards: S.cards, salary: S.settings.salary, now: nowKST(), defaultCardId: (S.cards.find(c => c.isDefault) || {}).id, keywords: S.keywords, incomeCats: incomeCatNames(), members: getFamilyMembers() });
          if (list.length >= 2) openBatchForm(list, '🎤 음성 다건 자동 분리');
          else openForm(null, list[0]);
        });
      };
      $('#fInstChips').onclick = e => {
        const b = e.target.closest('[data-inst]'); if (!b) return;
        selInst = +b.dataset.inst;
        document.querySelectorAll('#fInstChips button').forEach(x => x.classList.toggle('on', x === b));
        updateInst(true);
        flow.syncHints();
      };
      $('#fInstMode').onclick = e => {
        const b = e.target.closest('[data-im]'); if (!b) return;
        instMode = b.dataset.im; updateInst(false); flow.syncHints();
      };
      $('#fRateChips').onclick = e => {
        const b = e.target.closest('[data-r]'); if (!b) return;
        $('#fRate').value = b.dataset.r; updateInst(false);
      };
      $('#fFreeMChips').onclick = e => {
        const b = e.target.closest('[data-fm]'); if (!b) return;
        freeMonths = +b.dataset.fm; updateInst(false);
      };
      $('#fRate').oninput = () => updateInst(false);
      $('#fDate').onchange = () => {
        if ($('#fDateErr')) $('#fDateErr').textContent = '';
        $('#fDate').style.borderColor = '';
        updateInst(true);
      };
      $('#fFirstPay').onchange = () => updateInst(false);
      const runSentenceParse = () => {
        const val = $('#fSent').value.trim();
        if (!val) return toast('문장을 입력해 주세요');
        const list = Parser.parseTransactions(val, { cards: S.cards, salary: S.settings.salary, now: nowKST(), defaultCardId: (S.cards.find(c => c.isDefault) || {}).id, keywords: S.keywords, incomeCats: incomeCatNames() });
        closeModal();
        if (list.length >= 2) openBatchForm(list, '💬 한 문장에서 ' + list.length + '건을 분리했어요');
        else openForm(null, list[0]);
      };
      $('#fParse').onclick = runSentenceParse;
      $('#fSent').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); runSentenceParse(); } };
    }

    document.querySelectorAll('#fTypeSeg button').forEach(b => b.onclick = () => {
      type = b.dataset.t; selCat = type === 'income' ? '급여' : '식비'; catTouched = false;
      fill(); if (flow) flow.syncHints();
    });
    $('#fCancel').onclick = closeModal;
    if (!isNew) $('#fDel').onclick = () => {
      if (t.recurringId && t.recurringMonth) {
        S.recurringSkips ||= [];
        const sk = t.recurringId + ':' + t.recurringMonth;
        if (!S.recurringSkips.includes(sk)) S.recurringSkips.push(sk);
      }
      if (t.installmentGroup) {
        const cnt = S.txs.filter(x => x.installmentGroup === t.installmentGroup).length;
        if (cnt > 1 && confirm(`같은 할부 내역이 ${cnt}건 있어요.\n확인: ${cnt}건 모두 삭제 / 취소: 이 회차만 삭제`)) {
          S.txs = S.txs.filter(x => x.installmentGroup !== t.installmentGroup);
        } else S.txs = S.txs.filter(x => x.id !== t.id);
      } else S.txs = S.txs.filter(x => x.id !== t.id);
      save(); closeModal(); render();
    };
    $('#fSave').onclick = () => {
      const curUnit = $('#fCur') ? $('#fCur').value : '';
      const rawAmt = $('#fAmt').value.replace(/,/g, '').trim();
      const amt = curUnit ? (parseFloat(rawAmt) || 0) : moneyVal($('#fAmt'));
      if (!(amt > 0)) { $('#fAmt').focus(); return toast('금액을 입력해 주세요'); }
      const dateVal = ($('#fDate').value || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal) || Number.isNaN(new Date(dateVal + 'T00:00:00').getTime())) {
        if ($('#fDateErr')) $('#fDateErr').textContent = '📅 날짜를 선택해 주세요';
        $('#fDate').style.borderColor = 'var(--exp)';
        $('#fDate').scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast('📅 날짜를 선택해 주세요');
        setTimeout(() => $('#fDate')?.focus(), 220);
        return;
      }
      const cardId = cardOf(selPay) ? selPay : null, payment = cardId ? 'card' : selPay;
      const isRec = isNew && $('#fRec') && $('#fRec').checked;
      if (isRec) {
        const rm = document.querySelector('#recModeSeg .on')?.dataset.rm || 'custom';
        const rDay = Math.min(31, Math.max(1, +$('#fRecDay').value || 1));
        const startMonth = ($('#fDate').value || selDay).slice(0, 7);
        const rec = {
          id: uid(), type, amount: amt, memo: $('#fMemo').value.trim() || selCat,
          category: selCat, cardId, payment, dayMode: rm, day: rDay, active: true, startMonth
        };
        S.recurring ||= [];
        S.recurring.push(rec);
        ensureRecurringAhead();
        save(); selDay = `${startMonth}-${String(Math.min(28, resolveRecurringDay(rec))).padStart(2, '0')}`;
        const d = new Date(selDay); cur = new Date(d.getFullYear(), d.getMonth(), 1);
        closeModal(); render();
        return toast(`🔁 매달 고정비로 등록됐어요 (${recurringDayLabel(rec)})`);
      }
      const n = (isNew && type === 'expense') ? (selInst || 1) : 1;
      if (n > 1) {
        const rate = instMode === 'free' ? 0 : (+$('#fRate').value || 0);
        const sch = calcInstallmentSchedule(amt, n, instMode, rate, freeMonths);
        const fp = $('#fFirstPay').value || $('#fDate').value;
        const gid = uid(), memo = $('#fMemo').value.trim() || selCat;
        sch.items.forEach((it, i) => {
          S.txs.push({
            id: uid(), type: 'expense', amount: it.total,
            principal: it.principal, interestFee: it.fee,
            date: addMonths(fp, i), category: selCat,
            memo: `[${i + 1}/${n}] ${memo}`, cardId, payment,
            installmentGroup: gid, installmentInfo: `${i + 1}/${n}`
          });
        });
        save(); selDay = fp; const d = new Date(fp); cur = new Date(d.getFullYear(), d.getMonth(), 1);
        closeModal(); render();
        toast(sch.totalFee > 0 ? `${n}개월 할부 등록 완료 (총 이자 +${won(sch.totalFee)})` : `${n}개월 무이자 할부(${won(sch.items[0].total)}/월)로 등록됐어요`);
      } else {
        const msVal = type === 'expense' ? moneyVal($('#fMyShare')) : 0;
        const myShare = (msVal > 0 && msVal < amt) ? msVal : undefined;
        const splitCount = (myShare != null && selSplit >= 2) ? selSplit : undefined;
        const mood = (type === 'expense' && selMood) ? selMood : undefined;
        Object.assign(t, { type, amount: amt, currency: curUnit || undefined, date: $('#fDate').value, category: selCat, memo: $('#fMemo').value.trim() || selCat, cardId, payment, myShare, splitCount, mood });
        if (!curUnit) delete t.currency;
        if (myShare == null) { delete t.myShare; delete t.splitCount; }
        if (!mood) delete t.mood;
        if (isNew) { stampMember(t); S.txs.push(t); }
        save(); selDay = t.date; const d = new Date(t.date); cur = new Date(d.getFullYear(), d.getMonth(), 1);
        closeModal(); render(); toast('저장됐어요');
      }
    };

    const flow = bindEnterFlow($('#modalBox'), () => [
      $('#fAmt'),
      $('#fMemo'),
      $('#fCatChips'),
      type === 'expense' ? $('#fPayChips') : null,
      $('#fDate'),
      (isNew && type === 'expense') ? $('#fInstChips') : null,
      (isNew && type === 'expense' && selInst > 1 && instMode !== 'free') ? $('#fRate') : null,
      (isNew && type === 'expense' && selInst > 1) ? $('#fFirstPay') : null
    ], () => $('#fSave').click());

    if (isNew) {
      setTimeout(() => {
        if (!t.amount && $('#fSent')) $('#fSent').focus();
        else if (!t.amount) $('#fAmt')?.focus();
        else if (!t.memo) $('#fMemo')?.focus();
      }, 60);
    }
  }

  function openRecurringForm(r) {
    const payOpts = [
      ...S.cards.map(c => ({ v: c.id, lb: `${c.emoji || '💳'} ${c.nickname || c.name}` })),
      { v: 'cash', lb: '💵 현금' },
      { v: 'none', lb: '선택 안 함' }
    ];
    let rm = r.dayMode === 'cardPayDay' ? 'cardPayDay' : 'custom';
    const cats = r.type === 'income' ? INC_CATS : EXP_CATS;
    openModal(`<h3 style="margin-top:0">🔁 고정비 수정</h3>
      <label>내용 (메모)</label><input id="rMemo" value="${esc(r.memo)}">
      <label>금액</label><div class="amt-box"><input id="rAmt" type="text" inputmode="numeric" value="${fmtMoney(r.amount)}"><span class="unit">원</span></div>
      <label>카테고리</label><select id="rCat">${cats.map(c => `<option ${c === r.category ? 'selected' : ''}>${c}</option>`).join('')}</select>
      <label>결제수단</label><select id="rPay">${payOpts.map(o => `<option value="${esc(o.v)}" ${(r.cardId ? r.cardId : (r.payment || 'none')) === o.v ? 'selected' : ''}>${esc(o.lb)}</option>`).join('')}</select>
      <label>매달 기록 날짜</label>
      <div class="seg mini" id="rModeSeg" style="margin-bottom:8px">
        <button type="button" data-rm="custom" class="${rm === 'custom' ? 'on i' : ''}">날짜 직접 지정</button>
        <button type="button" data-rm="cardPayDay" class="${rm === 'cardPayDay' ? 'on i' : ''}">카드 결제일</button>
      </div>
      <div id="rDayWrap"><input id="rDay" type="number" inputmode="numeric" min="1" max="31" value="${r.day || 1}" placeholder="1~31 (31=말일)"></div>
      <div id="rPayHint" class="note" style="display:none;margin-top:4px"></div>
      <label style="display:flex;align-items:center;gap:8px;margin-top:14px;color:var(--txt);font-size:14px">
        <input type="checkbox" id="rActive" style="width:auto" ${r.active !== false ? 'checked' : ''}> 자동 등록 활성화
      </label>
      <div class="btns"><button type="button" class="btn red" id="rDel">삭제</button><button type="button" class="btn gray" id="rCancel">취소</button><button type="button" class="btn" id="rSave">저장</button></div>`);
    bindMoneyInput($('#rAmt'));
    const syncR = () => {
      document.querySelectorAll('#rModeSeg button').forEach(b => b.classList.toggle('on', b.dataset.rm === rm));
      const c = cardOf($('#rPay').value);
      const hasPay = !!(c && c.payDay >= 1 && c.payDay <= 28);
      $('#rDayWrap').style.display = (rm === 'custom' || !hasPay) ? 'block' : 'none';
      const hint = $('#rPayHint');
      if (rm === 'cardPayDay') {
        hint.style.display = 'block';
        hint.textContent = hasPay ? `💳 ${c.nickname || c.name} 결제일(매월 ${c.payDay}일)에 기록돼요` : '⚠️ 카드 결제일이 없어 아래 날짜를 사용해요';
      } else hint.style.display = 'none';
    };
    syncR();
    $('#rModeSeg').onclick = e => { const b = e.target.closest('[data-rm]'); if (!b) return; rm = b.dataset.rm; syncR(); };
    $('#rPay').onchange = syncR;
    $('#rCancel').onclick = closeModal;
    $('#rDel').onclick = () => {
      const curYm = mKey(nowKST());
      S.recurring = S.recurring.filter(x => x.id !== r.id);
      if (confirm('이미 달력에 미리 생성된 이번 달·다음 달 고정비 내역도 함께 지울까요?')) {
        S.txs = S.txs.filter(t => !(t.recurringId === r.id && (t.recurringMonth || '') >= curYm));
      }
      save(); closeModal(); render(); toast('고정비를 삭제했어요');
    };
    $('#rSave').onclick = () => {
      const amt = moneyVal($('#rAmt')); if (!(amt > 0)) return toast('금액을 입력해 주세요');
      const pay = $('#rPay').value;
      const cardId = cardOf(pay) ? pay : null;
      Object.assign(r, {
        memo: $('#rMemo').value.trim() || $('#rCat').value,
        amount: amt,
        category: $('#rCat').value,
        cardId,
        payment: cardId ? 'card' : pay,
        dayMode: rm,
        day: Math.min(31, Math.max(1, +$('#rDay').value || 1)),
        active: $('#rActive').checked
      });
      // 이번 달 이후 미리 생성된 내역도 새 설정으로 갱신
      const curYm = mKey(nowKST());
      S.txs = S.txs.filter(t => !(t.recurringId === r.id && (t.recurringMonth || '') >= curYm));
      ensureRecurringAhead();
      save(); closeModal(); render(); toast('고정비가 수정됐어요 ✨');
    };
  }

  function openCardForm(c) {
    const isNew = !c;
    const DB = window.CARD_DB;
    c = c || { id: uid(), company: '', name: '', nickname: '', emoji: '💳', color: DB.colors[Math.floor(Math.random() * DB.colors.length)], kind: 'credit', payDay: 0 };
    let selKind = c.kind || 'credit';
    openModal(`<h3 style="margin-top:0">${isNew ? '💳 새 카드 등록' : '✏️ 카드 수정'}</h3>
      <label>카드사</label><select id="cCompany"><option value="">선택</option>${DB.companies.map(x => `<option ${x === c.company ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <label>카드 명칭</label><input id="cName" value="${esc(c.name)}" placeholder="예: 삼성 iD 카드, 현대 M카드">
      <label>별명 🎤 (음성으로 부를 이름 · 선택)</label><input id="cNick" value="${esc(c.nickname)}" placeholder="예: 삼성이, 현대이">
      <div class="step-box"><label>종류</label><div class="seg" id="cKindSeg" data-choice-group><button type="button" data-k="credit" class="i ${selKind === 'credit' ? 'on' : ''}">신용카드</button><button type="button" data-k="check" class="i ${selKind === 'check' ? 'on' : ''}">체크카드</button></div></div>
      <label>카드 결제일 (매월 1~28일 · 할부/고정비 자동 기록용, 없으면 0)</label><input id="cPayDay" type="number" inputmode="numeric" min="0" max="28" value="${c.payDay || 0}">
      <label style="display:flex;align-items:center;gap:8px;margin-top:16px;color:var(--txt);font-size:14px"><input type="checkbox" id="cDef" style="width:auto" ${c.isDefault ? 'checked' : ''}> ⭐ 기본 카드로 설정 (카드를 말하지 않으면 이 카드로 기록)</label>
      <div class="btns">${isNew ? '' : '<button type="button" class="btn red" id="cDel">삭제</button>'}<button type="button" class="btn gray" id="cCancel">취소</button><button type="button" class="btn" id="cSave">저장</button></div>`);
    $('#cCancel').onclick = closeModal;
    $('#cKindSeg').onclick = e => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      selKind = b.dataset.k;
      document.querySelectorAll('#cKindSeg button').forEach(x => x.classList.toggle('on', x.dataset.k === selKind));
    };
    if (!isNew) $('#cDel').onclick = () => { if (confirm('카드를 삭제할까요? (기존 내역은 유지)')) { S.cards = S.cards.filter(x => x.id !== c.id); S.txs.forEach(t => { if (t.cardId === c.id) { t.cardId = null; t.payment = 'none'; } }); save(); closeModal(); render(); } };
    $('#cSave').onclick = () => {
      if (!$('#cName').value.trim()) { $('#cName').focus(); return toast('카드 명칭을 입력해 주세요'); }
      haptic(15);
      const co = $('#cCompany').value;
      const nick = $('#cNick').value.trim() || (co ? co.replace(/카드|뱅크/g, '') + '이' : '');
      Object.assign(c, { company: co, name: $('#cName').value.trim(), nickname: nick, kind: selKind, payDay: Math.min(28, Math.max(0, +$('#cPayDay').value || 0)) });
      if (isNew) S.cards.push(c);
      c.isDefault = $('#cDef').checked;
      if (c.isDefault) S.cards.forEach(x => { if (x.id !== c.id) x.isDefault = false; });
      else if (S.cards.length === 1) c.isDefault = true;
      save(); closeModal(); render();
    };
    bindEnterFlow($('#modalBox'), () => [$('#cCompany'), $('#cName'), $('#cNick'), $('#cKindSeg'), $('#cPayDay')], () => $('#cSave').click());
  }

  // ---------- 음성 (앱 네이티브 SpeechRecognizer 우선 + 웹 SpeechRecognition + 실시간 시트) ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let activeVoice = null;

  function nowKST() { return new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' })); }

  function startVoiceSession(onComplete) {
    if (activeVoice) { activeVoice.finish(true); return; }
    const nativeSpeech = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeSpeech;
    if ((SR || nativeSpeech) && !localStorage.getItem('malkok.voiceNoticeAck.v1')) {
      openModal(`<div style="text-align:center">
        <div style="font-size:34px;margin-bottom:6px">🎤</div>
        <h3 style="margin:0 0 8px">음성 입력 권한 안내</h3>
        <p class="muted" style="margin:0 0 12px;text-align:left;line-height:1.55">
          말씀하신 지출·수입 내역을 글자로 바꾸기 위해 <b>휴대폰 기본 음성인식(마이크)</b> 기능을 사용해요.<br><br>
          • 이어서 뜨는 시스템 팝업에 <i>"음성 데이터가 Apple/Google로 전송..."</i> 안내가 나올 수 있으나, 이는 기기 기본 음성인식이 작동하기 위한 OS 표준 안내문이에요.<br>
          • <b>말콕</b>은 사용자의 음성을 별도로 녹음·저장하거나 수집하지 않아요.
        </p>
        <div class="btns">
          <button type="button" class="btn gray" id="vNoticeCancel">나중에</button>
          <button type="button" class="btn" id="vNoticeOk">확인하고 시작하기</button>
        </div>
      </div>`, true);
      $('#vNoticeCancel').onclick = closeModal;
      $('#vNoticeOk').onclick = () => {
        try { localStorage.setItem('malkok.voiceNoticeAck.v1', '1'); } catch (e) { }
        closeModal();
        startVoiceSession(onComplete);
      };
      return;
    }
    const VOICE_EXAMPLES = [
      '어제 삼성이로 쿠팡 충전기 삼만원 샀어',
      '매달 14일 보험비 10만원 있어',
      '지난달 식비 계산해줘',
      '이번 달 뭐에 제일 많이 썼어?',
      '12월 10일부터 14일까지 총 지출 얼마야?',
      '회식 10만원 4명이서 더치페이할거야',
      '일본 여행에 10만원 저축했어',
      '나 삼성카드 쓰는데 별명을 삼성이로 해줘',
      '떡볶이 만원 현금으로 먹고 카페 오천원 썼어',
      '점심 25달러 결제했어',
      '식비 예산 50만원 설정해줘'
    ];
    const shuffledEx = VOICE_EXAMPLES.slice().sort(() => Math.random() - 0.5);
    const randPlaceholder = shuffledEx[0];
    const voiceGuideHtml = `💬 <b>지출·수입 · 다건 분리 · 더치페이 · 고정비 · 저축 · 카드 별명 · 기간별 지출 질문</b>까지 모두 말로 돼요!<br><small class="muted">예: "${esc(shuffledEx[1])}" · "${esc(shuffledEx[2])}"</small>`;
    const sheet = $('#voiceSheet');
    sheet.innerHTML = `<div class="vsheet">
      <div class="vhead">
        <span class="vwave" id="vWave"><i></i><i></i><i></i></span>
        <span id="vStatus" style="flex:1;font-size:13px;font-weight:600">듣고 있어요 · 틀리면 "~가 아니라 ~"로 바로 정정!</span>
        <button type="button" class="chip" id="vCancel">취소</button>
      </div>
      <input id="vInput" enterkeyhint="done" placeholder="예: ${esc(randPlaceholder)}">
      <div class="vtimer"><i id="vBar"></i></div>
      <div class="vprev" id="vPrev">${voiceGuideHtml}</div>
      <div id="vPermWrap" style="display:none;margin-top:8px">
        <button type="button" class="btn" id="vOpenSettings" style="width:100%">⚙️ 아이폰 설정에서 마이크 · 음성인식 허용하기</button>
      </div>
      <div class="btns" style="margin-top:10px">
        <button type="button" class="btn gray" id="vEdit">상세 수정</button>
        <button type="button" class="btn" id="vCommit">바로 등록 ↵</button>
      </div>
    </div>`;
    sheet.classList.remove('hidden');
    $('#micBtn').classList.add('rec');

    let finalText = '', interim = '', done = false, manualMode = false;
    let countdownId = null, animId = null;
    let webRec = null;

    const currentText = () => $('#vInput') ? $('#vInput').value.trim() : (finalText + ' ' + interim).trim();
    const parseCurrentList = txt => Parser.parseTransactions(txt, {
      cards: S.cards, salary: S.settings.salary, now: nowKST(),
      defaultCardId: (S.cards.find(c => c.isDefault) || {}).id,
      keywords: S.keywords, incomeCats: incomeCatNames(),
      members: getFamilyMembers()
    });

    function fmtItemLine(p) {
      const cardStr = esc(payLabelOf(p));
      const recStr = p.isRecurring ? ` · <b>🔁매달(${p.recurringDayMode === 'cardPayDay' ? '카드결제일' : ((p.recurringDay >= 31 ? '말일' : p.recurringDay + '일'))})</b>` : '';
      const splitStr = (p.myShare != null && p.myShare < p.amount) ? ` · <b>🤝${p.splitCount ? p.splitCount + '빵 ' : '정산 '}내 몫 ${won(p.myShare)}</b>` : '';
      const moodStr = p.mood === 'impulse' ? ' · <b class="exp">😅아까움</b>' : (p.mood === 'good' ? ' · <b class="inc">👍잘씀</b>' : '');
      let instStr = '';
      if (p.installment > 1) {
        if (p.interestMode && p.interestMode !== 'free') {
          const sch = calcInstallmentSchedule(p.amount, p.installment, p.interestMode, p.interestRate || 14.5, p.freeMonths || 3);
          instStr = ` · <b>${p.installment}개월(${p.interestMode === 'partial' ? `1~${p.freeMonths}회무이자·` : `연${p.interestRate || 14.5}%·`}이자+${won(sch.totalFee)})</b>`;
        } else {
          instStr = ` · <b>${p.installment}개월무이자</b>`;
        }
      }
      return `<b>${p.date.slice(5)}</b> · ${ICON[p.category] || '🏷️'} <b>${esc(p.category)}</b>${cardStr ? ' · ' + cardStr : ''}${recStr}${splitStr}${moodStr}${instStr} · <b class="${p.type === 'income' ? 'inc' : 'exp'}">${p.type === 'income' ? '+' : '-'}${fmtTxAmt(p.amount, p.currency)}</b> · "${esc(p.memo)}"`;
    }

    function updatePreview(txt) {
      const el = $('#vPrev'); if (!el) return;
      if (!txt) {
        el.innerHTML = voiceGuideHtml;
        return;
      }
      const cmd = Parser.parseVoiceCommand(txt, { expenseCats: EXP_CATS, now: nowKST() });
      if (cmd) {
        if (cmd.kind === 'queryTopSpend') {
          el.innerHTML = `🏆 <b>과소비 · 지출 순위 분석:</b> ${esc(cmd.rangeLabel)} 가장 많이 쓴 항목 TOP`;
        } else if (cmd.kind === 'querySpend') {
          const tLb = cmd.targetType === 'savings' ? '저축' : cmd.targetType === 'income' ? '수입' : '지출';
          el.innerHTML = `📊 <b>음성 조회:</b> ${esc(cmd.rangeLabel)} ${cmd.category ? `<b>${esc(cmd.category)}</b> ` : ''}총 <b>${tLb}</b> 계산`;
        } else if (cmd.kind === 'addSavings') {
          const gName = (cmd.goalName || '').replace(/에$/, '').trim();
          el.innerHTML = `🏦 <b>저축 적립 (지출·수입 제외):</b> ${gName ? `<b>${esc(gName)}</b>에 ` : ''}<b>${won(cmd.amount)}</b> 저축`;
        } else if (cmd.kind === 'setCardAlias') {
          el.innerHTML = `💳 <b>카드 별명 등록:</b> ${esc(cmd.cardName)} → 별명 <b>"${esc(cmd.alias)}"</b>`;
        } else if (cmd.kind === 'setCardAliasError') {
          el.innerHTML = `⚠️ <span class="exp">${esc(cmd.reason)}</span>`;
        } else if (cmd.kind === 'setMonthStartDay') el.innerHTML = `⚙️ <b>명령 인식:</b> 월 시작일(월급날)을 <b>매월 ${cmd.day}일</b>로 설정`;
        else if (cmd.kind === 'setCatBudget') el.innerHTML = `🎯 <b>명령 인식:</b> ${ICON[cmd.category] || ''} <b>${esc(cmd.category)} 예산</b>을 <b>${won(cmd.amount)}</b>으로 설정`;
        else if (cmd.kind === 'setBudget') el.innerHTML = `🎯 <b>명령 인식:</b> <b>월 전체 예산</b>을 <b>${won(cmd.amount)}</b>으로 설정`;
        else if (cmd.kind === 'addGoal') el.innerHTML = `🏦 <b>명령 인식:</b> 저축 목표 <b>"${esc(cmd.name)}" (${won(cmd.target)})</b> 추가`;
        return;
      }
      const list = parseCurrentList(txt);
      const valid = list.filter(x => x.ok);
      if (valid.length >= 2) {
        el.innerHTML = `✅ <b>${valid.length}건 자동 분리!</b><br>` + valid.map((p, i) => `${i + 1}. ${fmtItemLine(p)}`).join('<br>');
      } else if (valid.length === 1) {
        el.innerHTML = `✅ ` + fmtItemLine(valid[0]);
      } else {
        el.innerHTML = `👂 인식 중: "${esc(txt)}" <span class="muted">(금액을 말씀해 주세요)</span>`;
      }
    }

    function stopTimer() {
      clearTimeout(countdownId); cancelAnimationFrame(animId);
      const bar = $('#vBar'); if (bar) bar.style.width = '0%';
    }

    function armAutoFinish(ms) {
      if (manualMode || done) return;
      stopTimer();
      const start = performance.now();
      const tick = now => {
        if (done || manualMode) return;
        const pct = Math.min(100, ((now - start) / ms) * 100);
        const bar = $('#vBar'); if (bar) bar.style.width = pct + '%';
        if (pct < 100) animId = requestAnimationFrame(tick);
      };
      animId = requestAnimationFrame(tick);
      countdownId = setTimeout(() => finish(true), ms);
    }

    function stopEngines() {
      if (webRec) { try { webRec.stop(); } catch (e) { } webRec = null; }
      if (nativeSpeech) {
        nativeSpeech.stop().catch(() => { });
        if (nativeSpeech.removeAllListeners) nativeSpeech.removeAllListeners().catch(() => { });
      }
    }

    function finish(commit) {
      if (done) return;
      done = true;
      stopTimer();
      stopEngines();
      const text = currentText();
      sheet.classList.add('hidden');
      $('#micBtn').classList.remove('rec');
      activeVoice = null;
      if (!commit) return;
      if (!text) return toast('잘 못 들었어요 🐣 다시 눌러서 말씀해 주세요');
      (onComplete || handleVoice)(text);
    }

    activeVoice = { finish };
    sheet.onclick = e => { if (e.target === sheet) finish(false); };
    $('#vCancel').onclick = () => finish(false);
    $('#vCommit').onclick = () => finish(true);
    $('#vEdit').onclick = () => {
      const txt = currentText();
      const list = txt ? parseCurrentList(txt) : [];
      finish(false);
      if (list.length >= 2) openBatchForm(list, '🎤 음성 다건 수정');
      else openForm(null, list[0] || null);
    };
    $('#vInput').onfocus = () => {
      manualMode = true;
      stopTimer();
      stopEngines();
      $('#vWave')?.classList.add('paused');
      const st = $('#vStatus'); if (st) st.textContent = '직접 다듬는 중 · 엔터를 누르면 바로 등록돼요';
    };
    $('#vInput').oninput = e => updatePreview(e.target.value);
    $('#vInput').onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); finish(true); }
    };

    const onSpeechUpdate = () => {
      if (done || manualMode) return;
      const txt = (finalText + ' ' + interim).replace(/\s+/g, ' ').trim();
      const inp = $('#vInput'); if (inp) inp.value = txt;
      updatePreview(txt);
      const cmd = Parser.parseVoiceCommand(txt, { expenseCats: EXP_CATS });
      const list = cmd ? [] : parseCurrentList(txt);
      // 명령어 또는 금액까지 인식됐으면 3초 뒤 자동 등록, 아직 금액 말하기 전이면 5초 여유!
      armAutoFinish((cmd || list.some(x => x.ok)) ? 3000 : 5000);
    };

    if (nativeSpeech) {
      nativeSpeech.addListener('partial', ev => { interim = ev.text || ''; onSpeechUpdate(); });
      nativeSpeech.addListener('segment', ev => {
        if (ev.text) finalText = (finalText + ' ' + ev.text).trim();
        interim = '';
        onSpeechUpdate();
      });
      nativeSpeech.addListener('speechError', ev => {
        if (done || manualMode) return;
        const st = $('#vStatus');
        if (st && !currentText()) st.textContent = (ev && ev.message) || '말씀이 들리지 않았어요 · 직접 입력도 가능해요';
      });
      nativeSpeech.start({ lang: 'ko-KR' }).catch(err => {
        const st = $('#vStatus');
        const msg = (err && err.message) || '마이크를 시작할 수 없어요 · 아래 칸에 적어주세요';
        if (st) st.textContent = msg;
        if (nativeSpeech.openSettings && $('#vPermWrap')) {
          $('#vPermWrap').style.display = 'block';
          $('#vOpenSettings').onclick = () => nativeSpeech.openSettings().catch(() => { });
        }
        $('#vWave')?.classList.add('paused');
        setTimeout(() => $('#vInput')?.focus(), 60);
      });
      armAutoFinish(12000);
      return;
    }

    if (SR) {
      const r = webRec = new SR();
      r.lang = 'ko-KR'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
      r.onresult = e => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const seg = e.results[i][0].transcript;
          if (e.results[i].isFinal) finalText += ' ' + seg; else interim += seg;
        }
        onSpeechUpdate();
      };
      r.onerror = e => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        const st = $('#vStatus');
        const msg = (e.error === 'not-allowed' || e.error === 'service-not-allowed')
          ? ((location.protocol !== 'https:' && location.protocol !== 'capacitor:')
            ? '웹(HTTP)에서는 마이크가 제한돼요 · 아래 칸을 눌러 자판 마이크(🎤)로 입력해 주세요'
            : '음성·마이크 권한이 꺼져 있어요 · 아이폰 [설정 → 말콕]에서 마이크·음성 인식을 켜주세요')
          : '마이크 오류(' + e.error + ') · 아래 칸에 직접 입력할 수 있어요';
        if (st) st.textContent = msg;
        if ((e.error === 'not-allowed' || e.error === 'service-not-allowed') && nativeSpeech && nativeSpeech.openSettings && $('#vPermWrap')) {
          $('#vPermWrap').style.display = 'block';
          $('#vOpenSettings').onclick = () => nativeSpeech.openSettings().catch(() => { });
        }
        $('#vWave')?.classList.add('paused');
        setTimeout(() => $('#vInput')?.focus(), 60);
      };
      r.onend = () => { if (!done && !manualMode && webRec) { try { r.start(); } catch (e) { } } };
      try { r.start(); armAutoFinish(12000); } catch (e) { }
      return;
    }

    // 음성 API 미지원 브라우저: 키보드 음성입력/타이핑으로 바로 유도
    manualMode = true;
    $('#vWave')?.classList.add('paused');
    $('#vStatus').textContent = '자판의 마이크 버튼이나 타이핑 후 엔터를 눌러주세요';
    setTimeout(() => $('#vInput')?.focus(), 60);
  }

  $('#micBtn').onclick = () => startVoiceSession(handleVoice);

  // 음성 결과를 확인창 없이 바로 등록 (예산/월급날 명령어 + 다건 분리 + N빵 + 할부 + 고정비 모두 지원!)
  function handleVoice(text) {
    const cmd = Parser.parseVoiceCommand(text, { expenseCats: EXP_CATS, now: nowKST() });
    if (cmd) {
      S.settings ||= { salary: 0, budget: 0 };
      S.settings.catBudgets ||= {};
      if (cmd.kind === 'queryTopSpend') {
        const mf = resolveMemberFilter();
        const rows = S.txs.filter(t =>
          t.type === 'expense' &&
          t.date >= cmd.startDate && t.date <= cmd.endDate &&
          (mf === 'all' || t.memberId === mf)
        );
        const total = rows.reduce((a, t) => a + krwAmount(t), 0);
        const byCat = {};
        rows.forEach(t => {
          const amt = krwAmount(t);
          if (!(amt > 0)) return;
          byCat[t.category] = byCat[t.category] || { sum: 0, count: 0 };
          byCat[t.category].sum += amt;
          byCat[t.category].count++;
        });
        const ranked = Object.entries(byCat).sort((a, b) => b[1].sum - a[1].sum);
        const medals = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣'];
        const topSingle = rows.filter(t => krwAmount(t) > 0).sort((a, b) => krwAmount(b) - krwAmount(a)).slice(0, 3);
        const impRows = rows.filter(t => t.mood === 'impulse');
        const impSum = impRows.reduce((a, t) => a + krwAmount(t), 0);
        openModal(`<h3 style="margin-top:0">🏆 ${esc(cmd.rangeLabel)} 지출 순위</h3>
          <div style="text-align:center;padding:8px 0 12px">
            <div class="muted" style="font-size:12px">${cmd.startDate} ~ ${cmd.endDate} · 총 ${rows.length}건</div>
            <div style="font-size:26px;font-weight:800;color:var(--exp);margin-top:4px">${won(total)}</div>
          </div>
          ${ranked.length ? ranked.slice(0, 5).map(([cat, info], i) => {
            const pct = total > 0 ? Math.round((info.sum / total) * 100) : 0;
            return `<div style="margin-bottom:10px">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:14px;margin-bottom:4px">
                <span><b>${medals[i] || (i + 1) + '위'} ${ICON[cat] || '🏷️'} ${esc(cat)}</b> <small class="muted">(${info.count}건 · ${pct}%)</small></span>
                <b class="exp">${won(info.sum)}</b>
              </div>
              <div class="bar"><i style="width:${pct}%"></i></div>
            </div>`;
          }).join('') : '<div class="empty">해당 기간에 지출 내역이 없어요</div>'}
          ${impRows.length ? `<div class="tip" style="margin-top:10px">😅 충동(아까움) 소비 <b>${impRows.length}건 · ${won(impSum)}</b>이 포함돼 있어요</div>` : ''}
          ${topSingle.length ? `<div style="margin-top:12px"><small class="muted" style="font-weight:700">💸 가장 컸던 지출 TOP ${topSingle.length}</small>${topSingle.map(txRow).join('')}</div>` : ''}
          <div class="btns" style="margin-top:14px"><button type="button" class="btn" id="vqTopClose">확인</button></div>`);
        $('#vqTopClose').onclick = closeModal;
        return;
      }
      if (cmd.kind === 'querySpend') {
        if (cmd.targetType === 'savings') {
          const goals = S.goals || [];
          const totalSaved = goals.reduce((a, g) => a + (+g.saved || 0), 0);
          openModal(`<h3 style="margin-top:0">🏦 저축 현황 조회</h3>
            <div style="text-align:center;padding:12px 0">
              <div class="muted" style="font-size:13px">현재 총 누적 저축액</div>
              <div style="font-size:28px;font-weight:800;color:var(--inc);margin-top:4px">${won(totalSaved)}</div>
            </div>
            ${goals.length ? goals.map(g => `<div class="tx" style="padding:8px 0"><div class="ic">${g.emoji || '🎯'}</div><div class="mid"><div>${esc(g.name)}</div><small>목표 ${g.target > 0 ? won(g.target) : '미설정'}</small></div><div class="amt inc">${won(g.saved || 0)}</div></div>`).join('') : '<div class="empty">등록된 저축 내역이 없어요</div>'}
            <div class="btns" style="margin-top:14px"><button type="button" class="btn" id="vqClose">확인</button></div>`);
          $('#vqClose').onclick = closeModal;
          return;
        }
        const mf = resolveMemberFilter();
        const rows = S.txs.filter(t =>
          t.type === cmd.targetType &&
          t.date >= cmd.startDate && t.date <= cmd.endDate &&
          (mf === 'all' || t.memberId === mf) &&
          (!cmd.category || t.category === cmd.category)
        ).sort((a, b) => b.date.localeCompare(a.date));
        const krwSum = rows.reduce((a, t) => a + krwAmount(t), 0);
        const fxMap = {};
        rows.filter(t => t.currency).forEach(t => { fxMap[t.currency] = (fxMap[t.currency] || 0) + effectiveAmount(t); });
        const fxLines = Object.entries(fxMap).map(([c, v]) => fmtTxAmt(v, c)).join(' · ');
        const tLb = cmd.targetType === 'income' ? '수입' : '지출';
        openModal(`<h3 style="margin-top:0">📊 ${esc(cmd.rangeLabel)} ${cmd.category ? esc(cmd.category) + ' ' : ''}총 ${tLb}</h3>
          <div style="text-align:center;padding:10px 0 14px">
            <div class="muted" style="font-size:12px">${cmd.startDate} ~ ${cmd.endDate} · 총 ${rows.length}건</div>
            <div style="font-size:28px;font-weight:800;color:${cmd.targetType === 'income' ? 'var(--inc)' : 'var(--exp)'};margin-top:4px">${won(krwSum)}</div>
            ${fxLines ? `<div class="muted" style="font-size:13px;margin-top:4px">외화 별도: ${esc(fxLines)}</div>` : ''}
          </div>
          ${rows.length ? rows.slice(0, 8).map(txRow).join('') : `<div class="empty">해당 기간에 ${tLb} 내역이 없어요</div>`}
          ${rows.length > 8 ? `<div class="muted" style="text-align:center;font-size:12px;margin-top:6px">외 ${rows.length - 8}건 더 있어요</div>` : ''}
          <div class="btns" style="margin-top:14px"><button type="button" class="btn" id="vqClose">확인</button></div>`);
        $('#vqClose').onclick = closeModal;
        return;
      }
      if (cmd.kind === 'addSavings') {
        S.goals ||= [];
        const cleanGoal = (cmd.goalName || '').replace(/에$/, '').trim();
        let targetGoal = cleanGoal
          ? S.goals.find(g => g.name.includes(cleanGoal) || cleanGoal.includes(g.name))
          : (S.goals[0] || null);
        if (!targetGoal) {
          targetGoal = { id: uid(), name: cleanGoal || '내 저축', target: 0, saved: 0, emoji: '🏦' };
          S.goals.push(targetGoal);
        }
        targetGoal.saved = (+targetGoal.saved || 0) + cmd.amount;
        save(); render();
        haptic(20);
        return toast(`🏦 "${targetGoal.name}"에 ${won(cmd.amount)} 저축했어요! (지출·수입 미포함 · 누적 ${won(targetGoal.saved)}) ✨`, 4500);
      }
      if (cmd.kind === 'setCardAliasError') {
        return toast('⚠️ ' + cmd.reason, 4500);
      }
      if (cmd.kind === 'setCardAlias') {
        S.cards ||= [];
        const norm = v => String(v || '').replace(/\s+/g, '').replace(/카드$/, '');
        const want = norm(cmd.cardName);
        let card = S.cards.find(c => norm(c.name) === want || norm(c.company) === want || norm(c.name).includes(want));
        if (card) {
          card.nickname = cmd.alias;
        } else {
          card = { id: uid(), name: cmd.cardName, nickname: cmd.alias, company: cmd.cardName, emoji: '💳', payDay: 14, isDefault: !S.cards.length };
          S.cards.push(card);
        }
        save(); render();
        haptic(20);
        return toast(`💳 ${card.name} 별명을 "${cmd.alias}"(으)로 등록했어요! 이제 "${cmd.alias}로 만원"처럼 말해보세요 ✨`, 4500);
      }
      if (cmd.kind === 'setMonthStartDay') {
        S.settings.monthStartDay = cmd.day;
        cur = new Date(); cur.setDate(1);
        if (cmd.day > 1 && new Date().getDate() < cmd.day) cur.setMonth(cur.getMonth() - 1);
        save(); render();
        return toast(`📅 월 시작일(월급날)을 매월 ${cmd.day}일로 설정했어요 ✨`);
      }
      if (cmd.kind === 'setCatBudget') {
        S.settings.catBudgets[cmd.category] = cmd.amount;
        save(); render();
        return toast(`🎯 ${cmd.category} 예산을 ${won(cmd.amount)}으로 설정했어요 ✨`);
      }
      if (cmd.kind === 'setBudget') {
        S.settings.budget = cmd.amount;
        save(); render();
        return toast(`🎯 이번 달 예산을 ${won(cmd.amount)}으로 설정했어요 ✨`);
      }
      if (cmd.kind === 'addGoal') {
        S.goals ||= [];
        S.goals.push({ id: uid(), name: cmd.name, target: cmd.target, saved: 0, emoji: '🎯' });
        save(); render();
        return toast(`🏦 저축 목표 "${cmd.name}" (${won(cmd.target)})을 추가했어요 ✨`);
      }
    }
    const list = Parser.parseTransactions(text, { cards: S.cards, salary: S.settings.salary, now: nowKST(), defaultCardId: (S.cards.find(c => c.isDefault) || {}).id, keywords: S.keywords, incomeCats: incomeCatNames(), members: getFamilyMembers() });
    const valid = list.filter(x => x.ok);
    if (!valid.length) { toast('금액을 못 알아들었어요: ' + text); return openForm(null, list[0]); }

    const addedIds = [], addedGroups = [], addedRecIds = [];
    let lastDate = selDay;

    for (const p of valid) {
      const c = cardOf(p.cardId);
      if (p.isRecurring) {
        const startMonth = mKey(nowKST());
        const rec = {
          id: uid(), type: p.type, amount: p.amount, memo: p.memo,
          category: p.category, cardId: p.cardId, payment: p.payment,
          dayMode: p.recurringDayMode === 'cardPayDay' ? 'cardPayDay' : 'custom',
          day: p.recurringDay || nowKST().getDate(),
          active: true, startMonth
        };
        S.recurring ||= [];
        S.recurring.push(rec);
        addedRecIds.push(rec.id);
        ensureRecurringAhead();
        lastDate = `${startMonth}-${String(Math.min(28, resolveRecurringDay(rec))).padStart(2, '0')}`;
        continue;
      }
      const n = (p.type === 'expense' && p.installment > 1) ? p.installment : 1;
      if (n > 1) {
        const im = p.interestMode || (p.interestFree === false ? 'paid' : 'free');
        const sch = calcInstallmentSchedule(p.amount, n, im, p.interestRate || 14.5, p.freeMonths || 3);
        const fp = firstPayDate(p.date, c && c.payDay);
        const gid = uid();
        sch.items.forEach((it, i) => {
          S.txs.push({
            id: uid(), type: 'expense', amount: it.total,
            principal: it.principal, interestFee: it.fee,
            date: addMonths(fp, i), category: p.category,
            memo: `[${i + 1}/${n}] ${p.memo}`, cardId: p.cardId, payment: p.payment,
            installmentGroup: gid, installmentInfo: `${i + 1}/${n}`
          });
        });
        p._totalFee = sch.totalFee;
        addedGroups.push(gid);
        lastDate = fp;
      } else {
        const tx = stampMember({ id: uid(), type: p.type, amount: p.amount, currency: p.currency || undefined, date: p.date, category: p.category, memo: p.memo, cardId: p.cardId, payment: p.payment }, p);
        if (!p.currency) delete tx.currency;
        if (p.myShare != null && p.myShare < p.amount) { tx.myShare = p.myShare; if (p.splitCount) tx.splitCount = p.splitCount; }
        if (p.mood) tx.mood = p.mood;
        S.txs.push(tx);
        addedIds.push(tx.id);
        lastDate = tx.date;
      }
    }

    save();
    selDay = lastDate; const d = new Date(lastDate); cur = new Date(d.getFullYear(), d.getMonth(), 1);
    render();

    const t = $('#toast');
    if (valid.length === 1) {
      const p = valid[0], c = cardOf(p.cardId), n = (p.type === 'expense' && p.installment > 1) ? p.installment : 1;
      const recTag = p.isRecurring ? ` · 🔁매달(${p.recurringDayMode === 'cardPayDay' && c?.payDay ? `결제일 ${c.payDay}일` : (p.recurringDay >= 31 ? '말일' : (p.recurringDay || nowKST().getDate()) + '일')})` : '';
      const instTag = n > 1 ? ` (${n}개월${p._totalFee > 0 ? ` · 이자+${won(p._totalFee)}` : ' 무이자'})` : '';
      const spTag = (p.myShare != null && p.myShare < p.amount) ? ` · 🤝내 몫 ${won(p.myShare)}` : '';
      const payStr = payLabelOf(p);
      haptic(20);
      t.innerHTML = `✅ ${p.date.slice(5)} · ${esc(p.memo)} · ${p.category}${recTag}${instTag}${spTag} · ${p.type === 'income' ? '+' : '-'}${fmtTxAmt(p.amount, p.currency)}${payStr ? ' · ' + esc(payStr) : ''}<br><small>"${esc(text)}"</small> <button id="undoV" class="chip">되돌리기</button>`;
    } else {
      const sum = valid.reduce((a, x) => a + (x.type === 'income' ? x.amount : -x.amount), 0);
      const summaryNames = valid.map(x => `${esc(x.memo)}(${won(x.amount)})`).join(', ');
      t.innerHTML = `✅ <b>${valid.length}건 따로따로 등록 완료!</b> (${sum >= 0 ? '+' : '-'}${won(Math.abs(sum))})<br><small>${summaryNames}</small> <button id="undoV" class="chip">되돌리기</button>`;
    }
    t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 7500);
    $('#undoV').onclick = () => {
      S.txs = S.txs.filter(x => !addedIds.includes(x.id) && (!x.installmentGroup || !addedGroups.includes(x.installmentGroup)) && (!x.recurringId || !addedRecIds.includes(x.recurringId)));
      S.recurring = (S.recurring || []).filter(r => !addedRecIds.includes(r.id));
      save(); t.classList.add('hidden'); render();
    };
  }
  $('#addBtn').onclick = () => openForm();

  // ---------- 영수증 사진 분석 (AI 또는 브라우저 OCR) ----------
  function fileToBase64(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result.split(',')[1]);
      fr.onerror = rej;
      fr.readAsDataURL(file);
    });
  }
  function buildReceiptPrompt(today) {
    const cardDesc = S.cards.map(c => `${c.id}:${c.company || ''}/${c.name}/${c.nickname || ''}`).join(', ');
    const kwDesc = Object.entries(S.keywords || {}).map(([k, v]) => `${k}:[${v.join(',')}]`).join(', ');
    return `이미지는 카드 영수증 또는 카드사 앱 이용내역 목록이다. 모든 결제 건을 JSON 배열로 추출하라.
규칙:
- 오늘 날짜는 ${today}. 날짜 형식은 YYYY-MM-DD (예: 26.11.21 -> 2026-11-21).
- memo는 가맹점명 또는 상품명만 깔끔히 적고 아이콘·포인트 적립·날짜구분선('11월 20일 금요일')은 제외.
- amount는 정수(원). 포인트(+39P)는 제외.
- installment는 할부 개월수(일시불이면 1). interestFree는 무이자면 true, 유이자면 false.
- category는 반드시 다음 중 하나: ${EXP_CATS.join(', ')}${kwDesc ? `. 사용자 키워드 우선: ${kwDesc}` : ''}
- cardId는 다음 등록 카드 중 일치하는 id 또는 null: [${cardDesc || '없음'}]
출력 JSON 스키마: [{"date":"YYYY-MM-DD","memo":"string","amount":number,"category":"string","installment":number,"interestFree":boolean,"cardId":string|null}]`;
  }
  function normalizeAiItems(parsed, today) {
    const arr = Array.isArray(parsed) ? parsed : (parsed.items || parsed.transactions || [parsed]);
    if (!Array.isArray(arr) || !arr.length) throw new Error('내역을 찾지 못했어요');
    const defId = (S.cards.find(c => c.isDefault) || {}).id || null;
    return arr.map(x => {
      const cid = (x.cardId && cardOf(x.cardId)) ? x.cardId : defId;
      return {
        type: 'expense',
        amount: Math.round(+x.amount) || 0,
        date: /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : today,
        category: EXP_CATS.includes(x.category) ? x.category : '기타지출',
        memo: String(x.memo || '카드결제').slice(0, 45),
        installment: Math.max(1, +x.installment || 1),
        interestFree: x.interestFree !== false,
        cardId: cid, payment: cid ? 'card' : 'none', ok: (+x.amount || 0) > 0
      };
    });
  }
  async function analyzeWithServer(file) {
    const b64 = await fileToBase64(file);
    const today = Parser.ymd(nowKST());
    const d = await apiFetch('/api/receipt', {
      method: 'POST',
      body: JSON.stringify({ imageBase64: b64, mimeType: file.type || 'image/jpeg', prompt: buildReceiptPrompt(today) })
    });
    return normalizeAiItems(d.items, today);
  }
  async function analyzeWithGemini(file, apiKey) {
    const b64 = await fileToBase64(file);
    const today = Parser.ymd(nowKST());
    const prompt = buildReceiptPrompt(today);

    let res, data, lastErr = '';
    const baseModels = ['gemini-2.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.0-flash', 'gemini-2.5-flash', 'gemini-2.0-flash'];
    const savedM = S.settings.geminiModel;
    const models = savedM ? [savedM, ...baseModels.filter(m => m !== savedM)] : baseModels;
    for (const model of models) {
      toast(`🤖 AI 분석 중... (${model})`, 0);
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 18000);
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: file.type || 'image/jpeg', data: b64 } }] }],
            generationConfig: { responseMimeType: 'application/json' }
          })
        });
        if (res.ok) {
          data = await res.json();
          if (S.settings.geminiModel !== model) { S.settings.geminiModel = model; save(); }
          break;
        }
        const err = await res.json().catch(() => ({}));
        lastErr = err.error?.message || `API 오류 (${res.status})`;
        if (res.status === 400 || res.status === 401 || res.status === 403 || /API key not valid/i.test(lastErr)) throw new Error(lastErr);
      } catch (e) {
        if (/API key not valid/i.test(e.message || '')) throw e;
        lastErr = e.name === 'AbortError' ? '응답 시간 초과' : (e.message || String(e));
      } finally { clearTimeout(to); }
    }
    if (!data) throw new Error(lastErr || '모든 모델 응답 실패');
    let raw = (data.candidates?.[0]?.content?.parts?.[0]?.text || '[]').trim();
    raw = raw.replace(/^```json\s*|^```\s*|```$/g, '').trim();
    const parsed = JSON.parse(raw);
    return normalizeAiItems(parsed, today);
  }
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.onload = () => res(window.Tesseract);
      s.onerror = () => rej(new Error('OCR 엔진 로드 실패 (인터넷 연결을 확인해 주세요)'));
      document.head.appendChild(s);
    });
  }
  // 기본 OCR 인식률 개선용 2배 확대 전처리
  function preprocessForOcr(file) {
    return new Promise(res => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const scale = img.width < 1200 ? 2 : 1;
        const cv = document.createElement('canvas');
        cv.width = img.width * scale; cv.height = img.height * scale;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(b => res(b || file), 'image/png');
      };
      img.onerror = () => { URL.revokeObjectURL(url); res(file); };
      img.src = url;
    });
  }
  async function scanReceiptBase64(b64, mimeType) {
    const nativeOcr = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.OfflineOcr;
    if (nativeOcr) {
      toast('📱 기기 내장 AI로 영수증을 읽고 있어요...', 0);
      try {
        const { text } = await nativeOcr.recognize({ base64: b64 });
        const r = Parser.parseReceipt(text, {
          cards: S.cards, now: nowKST(),
          defaultCardId: (S.cards.find(c => c.isDefault) || {}).id,
          keywords: S.keywords
        });
        if (r.batch && r.batch.length) {
          haptic(20);
          toast(`📱 오프라인 인식으로 ${r.batch.length}건을 읽어왔어요 ✨`);
          return openBatchForm(r.batch, '📱 기기 내장 온디바이스 OCR (오프라인)');
        }
        if (r.ok) {
          haptic(20);
          toast('📱 오프라인으로 영수증을 읽어왔어요! 확인 후 저장해 주세요 ✨');
          return openForm(null, r);
        }
        // 오프라인 인식에서 금액을 못 찾았고 인터넷이 연결돼 있으면 서버 AI로 2차 분석 시도
        if (navigator.onLine && getServerUrl()) {
          try {
            toast('🤖 온라인 AI로 정밀 재분석 중...', 0);
            const blob = await fetch(`data:${mimeType || 'image/jpeg'};base64,${b64}`).then(res => res.blob());
            const items = await analyzeWithServer(blob);
            if (items && items.length) {
              haptic(20);
              if (items.length >= 2) {
                toast(`🤖 ${items.length}건을 읽어왔어요 ✨`);
                return openBatchForm(items, '🤖 서버 AI 영수증 분석');
              }
              toast('🤖 영수증을 읽어왔어요 ✨');
              return openForm(null, items[0]);
            }
          } catch (e) { }
        }
        toast('금액을 못 찾았어요. 직접 입력해 주세요');
        return openForm(null, r);
      } catch (err) {
        if (!navigator.onLine) {
          toast('오프라인 OCR 오류: ' + (err.message || err));
          return openForm(null, null);
        }
      }
    }
    const blob = await fetch(`data:${mimeType || 'image/jpeg'};base64,${b64}`).then(r => r.blob());
    return scanReceipt(blob);
  }

  async function pickReceiptPhoto() {
    haptic(10);
    const gp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.GalleryPicker;
    if (gp) {
      try {
        const r = await gp.pickImage();
        if (r && !r.cancelled && r.base64) {
          await scanReceiptBase64(r.base64, r.mimeType);
        }
      } catch (e) {
        toast('갤러리를 열 수 없어요: ' + (e.message || e));
      }
      return;
    }
    $('#receiptFile').click();
  }

  async function scanReceipt(file) {
    // 1순위: 앱(Capacitor) 내장 오프라인 온디바이스 OCR (인터넷 불필요, API 키 불필요)
    const nativeOcr = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.OfflineOcr;
    if (nativeOcr) {
      const b64 = await fileToBase64(file);
      return scanReceiptBase64(b64, file.type || 'image/jpeg');
    }

    let aiErr = '';
    const srv = getServerUrl();
    if (srv) {
      toast('🤖 영수증을 분석하고 있어요...', 0);
      try {
        const items = await analyzeWithServer(file);
        haptic(20);
        if (items.length >= 2) {
          toast(`🤖 ${items.length}건을 읽어왔어요 ✨`);
          return openBatchForm(items, '🤖 서버 AI 영수증 분석');
        }
        toast('🤖 영수증을 읽어왔어요 ✨');
        return openForm(null, items[0]);
      } catch (err) {
        aiErr = err.name === 'AbortError' ? '응답 시간 초과' : (err.message || String(err));
      }
    }
    toast('🔍 영수증 글자를 읽고 있어요... (첫 실행은 5~10초 걸릴 수 있어요)', 0);
    try {
      const T = await loadTesseract();
      const imgBlob = await preprocessForOcr(file);
      const { data: { text } } = await T.recognize(imgBlob, 'kor+eng', {
        logger: m => { if (m.status === 'recognizing text') toast(`🔍 영수증 분석 중... ${Math.round((m.progress || 0) * 100)}%`); }
      });
      const r = Parser.parseReceipt(text, {
        cards: S.cards, now: nowKST(),
        defaultCardId: (S.cards.find(c => c.isDefault) || {}).id,
        keywords: S.keywords
      });
      const note = '🔍 기본 OCR로 읽었어요 · 내용을 확인 후 저장해 주세요';
      if (r.batch && r.batch.length) {
        toast(`📋 내역 ${r.batch.length}건을 읽어왔어요! 확인 후 저장해 주세요`);
        openBatchForm(r.batch, note);
      } else {
        toast(r.ok ? '영수증을 읽어왔어요! 확인 후 저장해 주세요 ✨' : '금액을 못 찾았어요. 직접 입력해 주세요');
        openForm(null, r);
      }
    } catch (err) {
      toast('영수증 분석 오류: ' + (err.message || err));
      openForm();
    }
  }
  // 카드 이용내역 캡처 / 음성 다건 등 일괄 등록 모달 (항목별 결제수단 유지 지원)
  function openBatchForm(items, sourceNote) {
    const payValOf = it => it.cardId ? it.cardId : (['cash', 'voucher', 'gifticon'].includes(it.payment) ? it.payment : 'none');
    const makePayOpts = sel => `<option value="none" ${sel === 'none' ? 'selected' : ''}>미지정</option><option value="cash" ${sel === 'cash' ? 'selected' : ''}>💵 현금</option><option value="voucher" ${sel === 'voucher' ? 'selected' : ''}>🎟️ 상품권</option><option value="gifticon" ${sel === 'gifticon' ? 'selected' : ''}>🎁 기프티콘</option>` +
      S.cards.map(c => `<option value="${c.id}" ${sel === c.id ? 'selected' : ''}>${c.emoji || '💳'} ${esc(c.nickname || c.name)}</option>`).join('');
    const rows = items.map((it, i) => {
      const cats = it.type === 'income' ? INC_CATS : EXP_CATS;
      return `
      <div class="box" style="padding:10px;margin-bottom:8px;background:var(--surface2);box-shadow:none">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
          <input type="checkbox" class="bChk" data-i="${i}" checked style="width:auto">
          <input type="date" class="bDate" data-i="${i}" value="${it.date}" style="flex:1;padding:6px 8px;font-size:13px">
          <select class="bCat" data-i="${i}" style="width:98px;padding:6px;font-size:13px">${cats.map(c => `<option ${c === it.category ? 'selected' : ''}>${c}</option>`).join('')}</select>
          <select class="bPayRow" data-i="${i}" style="width:104px;padding:6px;font-size:13px">${makePayOpts(payValOf(it))}</select>
        </div>
        <div style="display:flex;gap:8px">
          <input class="bMemo" data-i="${i}" value="${esc(it.memo)}" placeholder="내용" style="flex:1;padding:6px 8px;font-size:14px">
          <input type="text" inputmode="numeric" class="bAmt" data-i="${i}" value="${fmtMoney(it.amount)}" style="width:110px;padding:6px 8px;font-size:14px;text-align:right">
        </div>
      </div>`;
    }).join('');
    openModal(`<h3 style="margin-top:0">📋 내역 ${items.length}건 한 번에 등록</h3>
      ${sourceNote ? `<div class="note" style="margin:0 0 10px">${esc(sourceNote)}</div>` : ''}
      <label style="margin-top:0">전체 결제수단 일괄 변경 (선택 시 아래 항목 모두 변경)</label>
      <select id="bPayAll" style="margin-bottom:10px"><option value="">항목별 결제수단 그대로 유지</option>${makePayOpts('')}</select>
      ${rows}
      <div class="btns"><button class="btn gray" id="bCancel">취소</button><button class="btn" id="bSave">${items.length}건 저장</button></div>`);
    $('#modalBox').querySelectorAll('.bAmt').forEach(el => bindMoneyInput(el));
    $('#bPayAll').onchange = e => {
      if (!e.target.value) return;
      $('#modalBox').querySelectorAll('.bPayRow').forEach(s => { s.value = e.target.value; });
    };
    $('#bCancel').onclick = closeModal;
    $('#bSave').onclick = () => {
      let added = 0, lastDate = selDay;
      items.forEach((it, i) => {
        if (!$(`.bChk[data-i="${i}"]`).checked) return;
        const amt = moneyVal($(`.bAmt[data-i="${i}"]`)); if (!(amt > 0)) return;
        const date = $(`.bDate[data-i="${i}"]`).value || selDay;
        const cat = $(`.bCat[data-i="${i}"]`).value;
        const memo = $(`.bMemo[data-i="${i}"]`).value.trim() || cat;
        const pay = $(`.bPayRow[data-i="${i}"]`).value;
        const cardId = cardOf(pay) ? pay : null, payment = cardId ? 'card' : pay;
        S.txs.push(stampMember({ id: uid(), type: it.type || 'expense', amount: amt, date, category: cat, memo, cardId, payment }));
        added++; lastDate = date;
      });
      if (!added) return toast('저장할 내역을 선택해 주세요');
      save(); selDay = lastDate; const d = new Date(lastDate); cur = new Date(d.getFullYear(), d.getMonth(), 1);
      closeModal(); render(); toast(`${added}건이 등록됐어요 ✨`);
    };
    bindEnterFlow($('#modalBox'), () => [...$('#modalBox').querySelectorAll('.bDate, .bCat, .bPayRow, .bMemo, .bAmt')], () => $('#bSave').click());
  }
  $('#photoBtn').onclick = () => pickReceiptPhoto();
  $('#receiptFile').onchange = e => {
    const f = e.target.files[0]; e.target.value = '';
    if (f) scanReceipt(f);
  };

  // ---------- 계정 / 서버 동기화 모달 ----------
  async function syncFromServer(allowGuestUpload = false) {
    if (!AUTH.token || !getServerUrl()) return;
    const ownerId = AUTH.user && AUTH.user.id;
    const res = await apiFetch('/api/data');
    if (res.data && Array.isArray(res.data.txs)) {
      S = normalizeState(res.data);
      if (ownerId) S._ownerId = ownerId;
    } else if (allowGuestUpload && !S._ownerId && ((S.txs && S.txs.length) || (S.cards && S.cards.length))) {
      if (ownerId) S._ownerId = ownerId;
      await apiFetch('/api/data', { method: 'PUT', body: JSON.stringify({ data: S }) });
    } else {
      // 서버에 데이터가 없는 신규 계정은 이전 계정의 로컬 잔여 데이터를 물려받지 않고 깨끗하게 시작
      S = createEmptyState();
      if (ownerId) S._ownerId = ownerId;
    }
    // 가족 방에 가입돼 있으면 가족 지출·수입 내역(txs)만 병합, 목표·고정비·카드·설정은 개인 그대로 유지
    try {
      const fr = await apiFetch('/api/family');
      if (fr && fr.family) {
        S.family = { ...fr.family, me: fr.me, members: fr.members || [], isLocal: false };
        if (fr.sharedData && Array.isArray(fr.sharedData.txs)) {
          S.txs = fr.sharedData.txs;
        }
      } else {
        delete S.family;
      }
    } catch (e) { }
    refreshCats();
    applyTheme();
    localStorage.setItem(KEY, JSON.stringify(S));
    render();
  }
  function openAuthModal(isWelcome = false) {
    const srv = getServerUrl();
    if (AUTH.user && !isWelcome) {
      openModal(`<h3 style="margin-top:0">👤 내 계정</h3>
        <p class="muted"><b>${esc(AUTH.user.username)}</b>${AUTH.user.realName ? ` (${esc(AUTH.user.realName)})` : ''}님으로 로그인 중이에요.</p>
        <div class="box" style="background:var(--surface2);box-shadow:none;padding:10px 12px;margin-bottom:10px">
          <div style="font-size:12.5px;color:var(--sub)">📧 등록된 이메일 (비밀번호 찾기용)</div>
          <div style="font-size:14px;font-weight:700;margin-top:3px">${AUTH.user.email ? esc(AUTH.user.email) : '<span style="color:var(--exp)">미등록 · 안전을 위해 등록해 주세요</span>'}</div>
          <details style="margin-top:8px"><summary style="cursor:pointer;font-size:12.5px;color:var(--accent);font-weight:600">${AUTH.user.email ? '이메일 변경하기' : '+ 이메일 지금 등록하기'}</summary>
            <label style="margin-top:8px">새 이메일 주소</label><input id="aNewEmail" type="email" inputmode="email" value="${esc(AUTH.user.email || '')}" placeholder="example@gmail.com">
            <label>현재 계정 비밀번호 확인</label><input id="aEmailPw" type="password" placeholder="현재 비밀번호">
            <div class="btns" style="margin-top:8px"><button type="button" class="btn" id="aSaveEmail">이메일 저장</button></div>
          </details>
        </div>
        ${DEFAULT_SERVER_URL ? '' : `<label>서버 주소</label><input id="aSrv" value="${esc(srv)}" placeholder="https://how-spend-money-api.xxx.workers.dev">`}
        <div class="btns">
          <button class="btn gray" id="aSync">지금 동기화</button>
          <button class="btn red" id="aLogout">로그아웃</button>
        </div>
        <div class="btns"><button class="btn gray" id="aClose">닫기</button></div>`, true);
      $('#aClose').onclick = closeModal;
      if ($('#aSaveEmail')) {
        $('#aSaveEmail').onclick = async () => {
          const email = $('#aNewEmail').value.trim(), password = $('#aEmailPw').value;
          if (!email || !password) return toast('이메일과 현재 비밀번호를 입력해 주세요');
          try {
            const d = await apiFetch('/api/auth/update-email', { method: 'POST', body: JSON.stringify({ email, password }) });
            AUTH.user.email = d.email; saveAuth();
            toast('이메일을 저장했어요 📧');
            openAuthModal(false);
          } catch (e) { toast(e.message); }
        };
      }
      $('#aSync').onclick = async () => {
        if ($('#aSrv')) { AUTH.serverUrl = $('#aSrv').value.trim(); saveAuth(); }
        try { await syncFromServer(); toast('동기화 완료 ✨'); closeModal(); }
        catch (e) { toast('동기화 오류: ' + e.message); }
      };
      $('#aLogout').onclick = async () => {
        clearTimeout(syncTimer);
        try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch (e) { }
        AUTH = { serverUrl: $('#aSrv') ? $('#aSrv').value.trim() : srv }; saveAuth();
        resetLocalState();
        render();
        openAuthModal(true);
        toast('로그아웃했어요');
      };
      return;
    }

    let mode = 'login';
    let findSub = 'reset'; // 'reset' | 'id'
    openModal(`<div class="brand-hero">
        <img src="logo.png" alt="말콕 로고" onerror="this.style.display='none'">
        <h2>말콕</h2>
        <p>말로 콕 집어서 기록하는 똑똑한 가계부</p>
      </div>
      <div class="seg mini" id="aSeg" style="margin-bottom:12px">
        <button type="button" data-m="login" class="on i">로그인</button>
        <button type="button" data-m="reg">회원가입</button>
        <button type="button" data-m="find">아이디/비번 찾기</button>
      </div>
      <div id="aFindSub" class="seg mini" style="display:none;margin-bottom:10px">
        <button type="button" data-fm="reset" class="on i">📧 이메일로 비번 재설정</button>
        <button type="button" data-fm="id">아이디 찾기</button>
      </div>
      <div id="aRegExtra" style="display:none">
        <label style="margin-top:6px">이름</label><input id="aRealName" autocomplete="name" placeholder="예: 홍길동">
        <label id="aPhoneLbl">전화번호</label><input id="aPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="010-1234-5678">
        <label id="aBirthLbl">생년월일 (8자리)</label><input id="aBirth" type="text" inputmode="numeric" maxlength="8" placeholder="예: 19950315">
      </div>
      <div id="aEmailBox" style="display:none">
        <label style="margin-top:6px">이메일 (비밀번호 찾기 인증용)</label>
        <div style="display:flex;gap:6px;align-items:center">
          <input id="aEmail" type="email" inputmode="email" autocomplete="email" placeholder="example@gmail.com" style="flex:1">
          <button type="button" class="btn gray" id="aSendCode" style="display:none;white-space:nowrap;padding:10px 12px;font-size:12.5px">인증번호 발송</button>
        </div>
      </div>
      <div id="aCredBox">
        <label style="margin-top:6px" id="aIdLbl">아이디</label><input id="aId" autocomplete="username" placeholder="2자 이상">
        <div id="aCodeBox" style="display:none">
          <label style="margin-top:6px">이메일 6자리 인증번호</label>
          <input id="aResetCode" type="text" inputmode="numeric" maxlength="6" placeholder="메일로 받은 숫자 6자리">
        </div>
        <label id="aPwLbl">비밀번호</label><input id="aPw" type="password" autocomplete="current-password" placeholder="4자 이상">
      </div>
      <div id="aFindHint" class="note" style="display:none">🔒 보안을 위해 비밀번호 재설정은 가입한 이메일로 받은 6자리 인증번호가 필요해요. 변경 시 다른 기기는 자동 로그아웃됩니다.</div>
      ${DEFAULT_SERVER_URL ? '' : `<details style="margin-top:10px"><summary class="muted" style="cursor:pointer;font-size:12px">⚙️ 서버 주소 설정 (AWS 서버 연결 시)</summary><input id="aSrv" value="${esc(srv)}" placeholder="https://내도메인/malkok-api 또는 http://IP:3400" style="margin-top:6px"></details>`}
      <div class="btns" style="margin-top:14px">
        ${isWelcome ? '' : '<button type="button" class="btn gray" id="aCancel">닫기</button>'}
        <button type="button" class="btn" id="aGo">로그인</button>
      </div>
      <button type="button" class="btn gray" id="aGuest" style="width:100%;margin-top:8px;font-size:13px">로그인 없이 이 폰에서만 바로 시작하기 →</button>`, true);

    const syncAuthUI = () => {
      document.querySelectorAll('#aSeg button').forEach(x => {
        const on = x.dataset.m === mode;
        x.classList.toggle('on', on); x.classList.toggle('i', on);
      });
      document.querySelectorAll('#aFindSub button').forEach(x => {
        const on = x.dataset.fm === findSub;
        x.classList.toggle('on', on); x.classList.toggle('i', on);
      });
      const isFind = mode === 'find';
      const isFindReset = isFind && findSub === 'reset';
      const isFindId = isFind && findSub === 'id';

      $('#aFindSub').style.display = isFind ? 'flex' : 'none';
      $('#aRegExtra').style.display = (mode === 'reg' || isFindId) ? 'block' : 'none';
      $('#aPhoneLbl').style.display = mode === 'reg' ? 'block' : 'none';
      $('#aPhone').style.display = mode === 'reg' ? 'block' : 'none';
      $('#aBirthLbl').style.display = mode === 'reg' ? 'block' : 'none';
      $('#aBirth').style.display = mode === 'reg' ? 'block' : 'none';
      $('#aEmailBox').style.display = (mode === 'reg' || isFind) ? 'block' : 'none';
      $('#aSendCode').style.display = isFindReset ? 'inline-block' : 'none';
      $('#aCredBox').style.display = isFindId ? 'none' : 'block';
      $('#aCodeBox').style.display = isFindReset ? 'block' : 'none';
      $('#aFindHint').style.display = isFindReset ? 'block' : 'none';
      $('#aPwLbl').textContent = isFindReset ? '새 비밀번호' : '비밀번호';
      $('#aId').placeholder = '2자 이상';
      $('#aGo').textContent = mode === 'login' ? '로그인' : (mode === 'reg' ? '회원가입' : (isFindReset ? '🔒 비밀번호 변경' : '아이디 찾기'));
    };
    $('#aSeg').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; mode = b.dataset.m; syncAuthUI(); };
    $('#aFindSub').onclick = e => { const b = e.target.closest('[data-fm]'); if (!b) return; findSub = b.dataset.fm; syncAuthUI(); };
    if ($('#aCancel')) $('#aCancel').onclick = closeModal;
    $('#aSendCode').onclick = async () => {
      const username = $('#aId').value.trim(), email = $('#aEmail').value.trim();
      if (!username || !email) return toast('아이디와 가입한 이메일을 먼저 입력해 주세요');
      const btn = $('#aSendCode');
      btn.disabled = true; btn.textContent = '발송 중...';
      try {
        await apiFetch('/api/auth/send-reset-code', { method: 'POST', body: JSON.stringify({ username, email }) });
        toast('📧 6자리 인증번호를 이메일로 보냈어요! (5분 유효)', 4500);
        $('#aResetCode').focus();
      } catch (e) { toast(e.message, 4000); }
      finally { btn.disabled = false; btn.textContent = '인증번호 발송'; }
    };
    $('#aGuest').onclick = () => {
      haptic(12);
      S.settings.guestStarted = true;
      save(); closeModal(); render();
      toast('이 기기에 자동 저장돼요! 언제든 우측 상단에서 로그인할 수 있어요 ✨');
      if (!S.settings.onboarded) setTimeout(() => openVoiceOnboarding(false), 300);
    };
    $('#aGo').onclick = async () => {
      if ($('#aSrv')) { AUTH.serverUrl = $('#aSrv').value.trim(); saveAuth(); }
      if (!getServerUrl()) {
        return toast('아직 서버 주소가 연결되지 않았어요. 아래 [로그인 없이 바로 시작하기]를 누르거나 서버를 연결해 주세요!');
      }
      const username = $('#aId').value.trim(), password = $('#aPw').value;
      const realName = $('#aRealName').value.trim(), phone = $('#aPhone').value.trim(), birthdate = $('#aBirth').value.trim(), email = $('#aEmail').value.trim();
      const subBtn = $('#aGo');
      const setBusy = (on, label) => {
        if (!subBtn) return;
        subBtn.disabled = on;
        subBtn.style.opacity = on ? '0.7' : '';
        if (on) subBtn.textContent = label || '⏳ 처리 중...';
        else syncAuthUI();
      };
      try {
        if (mode === 'find') {
          if (findSub === 'reset') {
            const code = $('#aResetCode').value.trim();
            if (!username || !email || code.length !== 6 || password.length < 4) {
              return toast('아이디, 이메일, 6자리 인증번호, 새 비밀번호를 모두 입력해 주세요');
            }
            setBusy(true, '⏳ 비밀번호 변경 중...');
            await apiFetch('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ username, email, code, newPassword: password }) });
            toast('🔒 비밀번호를 변경했어요! 새 비밀번호로 로그인해 주세요 ✨', 4500);
            mode = 'login'; syncAuthUI();
            $('#aPw').value = '';
          } else {
            if (!realName || !email) return toast('이름과 가입한 이메일을 입력해 주세요');
            setBusy(true, '⏳ 아이디 조회 중...');
            const d = await apiFetch('/api/auth/find-id', { method: 'POST', body: JSON.stringify({ realName, email }) });
            toast(`찾으신 아이디는 "${d.username}" 입니다 ✨`, 5500);
            mode = 'login'; syncAuthUI();
          }
          return;
        }
        if (!username || !password) return toast('아이디와 비밀번호를 입력해 주세요');
        if (mode === 'reg') {
          if (!realName || !phone || !birthdate || !email) return toast('이름, 전화번호, 생년월일, 이메일을 모두 입력해 주세요');
          setBusy(true, '⏳ 회원가입 중...');
          await apiFetch('/api/auth/register', { method: 'POST', body: JSON.stringify({ username, password, realName, phone, birthdate, email }) });
          haptic(20);
          mode = 'login'; syncAuthUI();
          $('#aId').value = username;
          $('#aPw').value = '';
          $('#aPw').focus();
          return toast(`회원가입 완료! "${username}" 아이디로 로그인해 주세요 ✨`, 4500);
        }
        setBusy(true, '⏳ 로그인 및 데이터 동기화 중...');
        toast('⏳ 로그인하고 데이터를 불러오는 중이에요...', 0);
        const wasGuestOnly = !AUTH.token && !S._ownerId && ((S.txs && S.txs.length) || (S.cards && S.cards.length));
        const d = await apiFetch('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
        haptic(20);
        clearTimeout(syncTimer);
        if (!wasGuestOnly) resetLocalState();
        AUTH.token = d.token; AUTH.user = d.user; saveAuth();
        await syncFromServer(wasGuestOnly);
        S.settings.guestStarted = true;
        localStorage.setItem(KEY, JSON.stringify(S));
        closeModal(); render();
        toast(`${d.user.realName || d.user.username}님 환영해요 ✨`);
        if (!S.settings.onboarded) setTimeout(() => openVoiceOnboarding(false), 320);
      } catch (e) { toast(e.message, 3800); } finally { setBusy(false); }
    };
    setTimeout(() => $('#aId')?.focus(), 60);
  }
  // ---------- 원터치 즐겨찾기 / 카테고리 예산 / 결제 알림 자동수집 ----------
  function openFavoritesModal() {
    S.favorites ||= [];
    let editIdx = -1;
    const listHtml = S.favorites.length
      ? S.favorites.map((f, i) => `<div class="tx" data-fvrow="${i}" style="padding:8px 0"><div class="ic">${ICON[f.category] || '⚡'}</div>
          <div class="mid"><div>${esc(f.memo)}</div><small>${esc(f.category)} · ${won(f.amount)}</small></div>
          <div style="display:flex;gap:5px;flex:none">
            <button type="button" class="chip" data-fedit="${i}">수정</button>
            <button type="button" class="chip" data-fdel="${i}" style="color:var(--exp)">삭제</button>
          </div></div>`).join('')
      : '<div class="muted" style="font-size:13px;margin:8px 0">등록된 즐겨찾기가 없어요. 자주 쓰는 항목을 아래에서 추가하세요.</div>';
    openModal(`<h3 style="margin-top:0">⚡ 1초 원터치 즐겨찾기</h3>
      ${listHtml}
      <hr style="border:0;border-top:1px solid var(--line);margin:12px 0">
      <div id="fvFormTitle" style="font-size:13px;font-weight:700;color:var(--accent);margin-bottom:6px;display:none">✏️ 기존 항목 수정 중</div>
      <label style="margin-top:0">내용 (예: 아메리카노, 지하철)</label><input id="fvMemo" placeholder="예: 아메리카노">
      <label>금액</label><div class="amt-box"><input id="fvAmt" type="text" inputmode="numeric" placeholder="0"><span class="unit">원</span></div>
      <label>카테고리</label><select id="fvCat">${EXP_CATS.map(c => `<option>${c}</option>`).join('')}</select>
      <div class="btns"><button type="button" class="btn gray" id="fvClose">닫기</button><button type="button" class="btn" id="fvAdd">+ 추가</button></div>`);
    bindMoneyInput($('#fvAmt'));
    const resetEditMode = () => {
      editIdx = -1;
      $('#fvFormTitle').style.display = 'none';
      $('#fvAdd').textContent = '+ 추가';
      $('#fvClose').textContent = '닫기';
      $('#fvMemo').value = '';
      $('#fvAmt').value = '';
      $('#modalBox').querySelectorAll('[data-fvrow]').forEach(r => r.style.background = '');
    };
    $('#fvClose').onclick = () => {
      if (editIdx >= 0) resetEditMode();
      else closeModal();
    };
    $('#modalBox').querySelectorAll('[data-fedit]').forEach(b => b.onclick = () => {
      const idx = +b.dataset.fedit;
      const f = S.favorites[idx];
      if (!f) return;
      editIdx = idx;
      $('#fvFormTitle').style.display = 'block';
      $('#fvFormTitle').textContent = `✏️ "${f.memo}" 수정 중`;
      $('#fvMemo').value = f.memo || '';
      $('#fvAmt').value = fmtMoney(f.amount);
      $('#fvCat').value = f.category || EXP_CATS[0];
      $('#fvAdd').textContent = '수정 저장';
      $('#fvClose').textContent = '수정 취소';
      $('#modalBox').querySelectorAll('[data-fvrow]').forEach(r => r.style.background = (+r.dataset.fvrow === idx) ? 'var(--accent-soft)' : '');
      $('#fvMemo').focus();
    });
    $('#modalBox').querySelectorAll('[data-fdel]').forEach(b => b.onclick = () => {
      S.favorites.splice(+b.dataset.fdel, 1); save(); render(); openFavoritesModal();
    });
    $('#fvAdd').onclick = () => {
      const memo = $('#fvMemo').value.trim(), amt = moneyVal($('#fvAmt')), cat = $('#fvCat').value;
      if (!memo || !(amt > 0)) return toast('내용과 금액을 입력해 주세요');
      if (editIdx >= 0 && S.favorites[editIdx]) {
        S.favorites[editIdx] = { memo, amount: amt, category: cat };
        save(); closeModal(); render(); toast('원터치 즐겨찾기를 수정했어요 ⚡');
      } else {
        S.favorites.push({ memo, amount: amt, category: cat });
        save(); closeModal(); render(); toast('원터치 즐겨찾기에 추가했어요 ⚡');
      }
    };
  }

  function openCatBudgetsModal() {
    S.settings.catBudgets ||= {};
    const cb = S.settings.catBudgets;
    openModal(`<h3 style="margin-top:0">🎯 카테고리별 월 예산</h3>
      <p class="muted" style="margin:0 0 10px">비워두거나 0원이면 제한 없음 · 음성으로 "식비 예산 50만원"도 가능해요</p>
      ${EXP_CATS.filter(c => c !== '기타지출').map(c => `<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <span style="width:92px;font-size:13px">${ICON[c] || '🏷️'} ${esc(c)}</span>
        <div class="amt-box" style="flex:1;margin:0"><input class="cbInp" data-cat="${esc(c)}" type="text" inputmode="numeric" value="${fmtMoney(cb[c])}" placeholder="0"><span class="unit">원</span></div>
      </div>`).join('')}
      <div class="btns"><button type="button" class="btn gray" id="cbCancel">취소</button><button type="button" class="btn" id="cbSave">저장</button></div>`);
    $('#modalBox').querySelectorAll('.cbInp').forEach(el => bindMoneyInput(el));
    $('#cbCancel').onclick = closeModal;
    $('#cbSave').onclick = () => {
      const next = {};
      $('#modalBox').querySelectorAll('.cbInp').forEach(el => {
        const v = moneyVal(el);
        if (v > 0) next[el.dataset.cat] = v;
      });
      S.settings.catBudgets = next;
      save(); closeModal(); render(); toast('카테고리 예산을 저장했어요 🎯');
    };
  }

  function handleIncomingPaymentNotification(ev, isTest) {
    S.seenNotifs ||= [];
    if (ev.id && !isTest) {
      if (S.seenNotifs.includes(ev.id)) return false;
      S.seenNotifs.push(ev.id);
      if (S.seenNotifs.length > 100) S.seenNotifs = S.seenNotifs.slice(-100);
    }
    const p = Parser.parsePaymentNotification(ev.title, ev.body, {
      cards: S.cards, now: nowKST(),
      defaultCardId: (S.cards.find(c => c.isDefault) || {}).id,
      keywords: S.keywords
    });
    if (!p.ok) return false;

    const evTs = ev.timestamp || Date.now();
    const selfIgnoreOn = S.settings.payAutoSelfTransferIgnore !== false;

    // 🔄 내 계좌 간 이체(자가 이체) 자동 감지: 30초 이내 동일 금액 출금↔입금 쌍이면 둘 다 지출/수입에서 상계!
    if (selfIgnoreOn && p.isTransferLike && !p.isCancel) {
      const oppType = p.type === 'expense' ? 'income' : 'expense';
      const pairIdx = S.txs.findIndex(x =>
        x && !isOtherMemberTx(x) && x.type === oppType && x.amount === p.amount &&
        x.autoNotif && x.autoNotif.isTransferLike && Math.abs(evTs - (x.autoNotif.ts || 0)) <= 30 * 1000
      );
      if (pairIdx >= 0) {
        const removed = S.txs.splice(pairIdx, 1)[0];
        save(); render();
        const t = $('#toast');
        t.innerHTML = `🔄 내 계좌 간 이체(${won(p.amount)}) 감지 · 지출/수입에서 자동 제외했어요 <button id="undoSelfTr" class="chip">되돌리기</button>`;
        t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 6500);
        $('#undoSelfTr').onclick = () => {
          S.txs.push(removed);
          save(); t.classList.add('hidden'); render();
        };
        return true;
      }
    }

    // 사용자 ON/OFF 설정 확인 (지출 vs 입금 개별 제어)
    if (!isTest) {
      if (p.type === 'income' && p.isDeposit && S.settings.payAutoIncomeEnabled === false) return false;
      if ((p.type === 'expense' || p.isCancel) && S.settings.payAutoEnabled === false) return false;
    }

    const addedIds = [];
    let addedGroup = null;
    if (p.type === 'expense' && p.installment > 1) {
      const c = cardOf(p.cardId);
      const sch = calcInstallmentSchedule(p.amount, p.installment, 'free', 0, 0);
      const fp = firstPayDate(p.date, c && c.payDay);
      addedGroup = uid();
      sch.items.forEach((it, i) => {
        S.txs.push(stampMember({
          id: uid(), type: 'expense', amount: it.total, date: addMonths(fp, i),
          category: p.category, memo: `[${i + 1}/${p.installment}] ${p.memo}`,
          cardId: p.cardId, payment: p.payment, installmentGroup: addedGroup, installmentInfo: `${i + 1}/${p.installment}`,
          autoNotif: { ts: evTs, isTransferLike: !!p.isTransferLike }
        }));
      });
    } else {
      const tx = stampMember({
        id: uid(), type: p.type, amount: p.amount, date: p.date, category: p.category,
        memo: p.memo, cardId: p.cardId, payment: p.payment,
        autoNotif: { ts: evTs, isTransferLike: !!p.isTransferLike }
      });
      S.txs.push(tx);
      addedIds.push(tx.id);
    }
    save(); selDay = p.date; render();
    const t = $('#toast');
    const kindLbl = p.isDeposit ? '💰 입금 알림' : '📲 결제 알림';
    t.innerHTML = `${kindLbl} 자동 기록! ${esc(p.memo)} ${p.type === 'income' ? '+' : '-'}${won(p.amount)}${p.installment > 1 ? ` (${p.installment}개월)` : ''} <button id="undoPayAuto" class="chip">되돌리기</button>`;
    t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 6500);
    $('#undoPayAuto').onclick = () => {
      S.txs = S.txs.filter(x => !addedIds.includes(x.id) && (!addedGroup || x.installmentGroup !== addedGroup));
      save(); t.classList.add('hidden'); render();
    };
    return true;
  }

  function openIosShortcutGuideModal() {
    openModal(`<h3 style="margin-top:0">⚡ 아이폰 결제 문자 · Apple Pay 자동 기록</h3>
      <p class="muted" style="margin:0 0 10px;line-height:1.45">아이폰은 애플 보안 정책상 타 앱 푸시를 직접 읽을 수 없어, <b>기본 [단축어] 자동화</b>로 결제 문자(SMS)와 Apple Pay를 백그라운드 수집합니다.</p>
      <div class="box" style="padding:11px 12px;margin-bottom:8px;background:var(--surface2)">
        <b style="font-size:13px">📩 1. 카드·은행 결제 문자 자동화 (추천)</b>
        <ol style="margin:5px 0 0;padding-left:17px;font-size:12.5px;line-height:1.55">
          <li><b>단축어</b> 앱 → 하단 <b>[자동화]</b> → 우측 상단 <b>[+]</b> → <b>[메시지]</b></li>
          <li><b>발신자</b>에 내 카드사·은행 대표번호를 넣거나, <b>메시지 포함</b>에 <code>승인</code>(또는 <code>출금</code>) 입력 → <b>[즉시 실행]</b> 체크</li>
          <li><b>[새로운 빈 자동화]</b> → <b>말콕</b> 검색 → <b>[말콕에 결제 문자·알림 자동 기록]</b> 선택 후 입력칸에 <b>[단축어 입력]</b> 연결!</li>
        </ol>
        <small class="muted" style="display:block;margin-top:5px">💡 일상 문자("학원", "원래" 등)가 들어와도 말콕이 실제 결제 금액(숫자+원) 형식이 아니면 자동으로 무시합니다.</small>
      </div>
      <div class="box" style="padding:11px 12px;margin-bottom:10px;background:var(--surface2)">
        <b style="font-size:13px">💳 2. Apple Pay(지갑) 결제 자동화</b>
        <p class="muted" style="margin:4px 0 0;font-size:12px;line-height:1.5">자동화 <b>[+] → [거래]</b> → 카드 선택 & <b>[즉시 실행]</b> → <b>[말콕에 결제 문자·알림 자동 기록]</b>에 가맹점·금액을 연결하면 결제 즉시 자동 기록돼요.</p>
      </div>
      <div class="btns">
        <button type="button" class="btn gray" id="iosScClose">닫기</button>
        <button type="button" class="btn" id="iosScOpen">⚡ 단축어 앱 열기</button>
      </div>`);
    $('#iosScClose').onclick = closeModal;
    $('#iosScOpen').onclick = () => {
      const pa = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PaymentAuto;
      if (pa && pa.openSettings) pa.openSettings().catch(() => { });
      else location.href = 'shortcuts://';
    };
  }

  function openPayAutoTestModal() {
    const samples = [
      { title: '삼성카드', body: '[삼성카드] 11/29 14:22 스타벅스 4,500원 일시불 승인' },
      { title: '카카오뱅크 출금', body: '[카카오뱅크] 출금 100,000원 토스뱅크' },
      { title: '토스뱅크 입금', body: '[토스뱅크] 입금 100,000원 카카오뱅크' },
      { title: '신한SOL페이', body: '[신한카드] 승인취소 15,000원 올리브영' }
    ];
    openModal(`<h3 style="margin-top:0">🧪 결제 알림 자동기록 테스트</h3>
      <p class="muted" style="margin:0 0 8px">샘플 알림을 누르거나 카드 문자/푸시 문구를 직접 붙여넣어 테스트해 보세요.</p>
      <div class="chips" id="paSamples" style="margin-bottom:10px">${samples.map((s, i) => `<button type="button" class="chip" data-si="${i}">${esc(s.title)}</button>`).join('')}</div>
      <label style="margin-top:0">알림 제목 (앱/카드사)</label><input id="paTitle" value="${esc(samples[0].title)}">
      <label>알림 내용</label><textarea id="paBody" rows="3">${esc(samples[0].body)}</textarea>
      <div class="btns"><button type="button" class="btn gray" id="paClose">닫기</button><button type="button" class="btn" id="paRun">알림 수신 시뮬레이션</button></div>`);
    $('#paSamples').onclick = e => {
      const b = e.target.closest('[data-si]'); if (!b) return;
      const s = samples[+b.dataset.si];
      $('#paTitle').value = s.title; $('#paBody').value = s.body;
    };
    $('#paClose').onclick = closeModal;
    $('#paRun').onclick = () => {
      const ok = handleIncomingPaymentNotification({ title: $('#paTitle').value, body: $('#paBody').value }, true);
      if (ok) closeModal();
      else toast('결제 금액("원")이 포함된 알림 문구를 입력해 주세요');
    };
  }

  function initPaymentAuto() {
    const pa = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PaymentAuto;
    if (!pa) return;
    const drain = () => pa.drainPending().then(r => {
      (r.items || []).forEach(ev => handleIncomingPaymentNotification(ev, false));
    }).catch(() => { });
    pa.addListener('paymentNotification', ev => handleIncomingPaymentNotification(ev, false));
    drain();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') drain(); });
  }

  function openGoalForm(g) {
    const isNew = !g;
    g = g || { id: uid(), name: '', target: 0, saved: 0, emoji: '🎯' };
    const emojis = ['🎯', '✈️', '🏠', '🚗', '💰', '📱', '💍', '🎓'];
    openModal(`<h3 style="margin-top:0">${isNew ? '🏦 저축 목표 추가' : '🏦 저축 목표 수정'}</h3>
      <div class="chips" id="gEmoji">${emojis.map(e => `<button type="button" class="chip ${e === g.emoji ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
      <label>목표 이름</label><input id="gName" value="${esc(g.name)}" placeholder="예: 일본 여행, 비상금, 맥북">
      <label>목표 금액</label><div class="amt-box"><input id="gTarget" type="text" inputmode="numeric" value="${fmtMoney(g.target)}" placeholder="0"><span class="unit">원</span></div>
      <label>현재까지 모은 금액</label><div class="amt-box"><input id="gSaved" type="text" inputmode="numeric" value="${fmtMoney(g.saved)}" placeholder="0"><span class="unit">원</span></div>
      <div class="btns">${isNew ? '' : '<button type="button" class="btn red" id="gDel">삭제</button>'}<button type="button" class="btn gray" id="gCancel">취소</button><button type="button" class="btn" id="gSave">저장</button></div>`);
    bindMoneyInput($('#gTarget'));
    bindMoneyInput($('#gSaved'));
    let selE = g.emoji || '🎯';
    $('#gEmoji').onclick = e => { const b = e.target.closest('[data-e]'); if (!b) return; selE = b.dataset.e; document.querySelectorAll('#gEmoji .chip').forEach(x => x.classList.toggle('on', x === b)); };
    $('#gCancel').onclick = closeModal;
    if (!isNew) $('#gDel').onclick = () => { S.goals = (S.goals || []).filter(x => x.id !== g.id); save(); closeModal(); render(); toast('목표를 삭제했어요'); };
    $('#gSave').onclick = () => {
      const name = $('#gName').value.trim(), target = moneyVal($('#gTarget')), saved = moneyVal($('#gSaved'));
      if (!name || !(target > 0)) return toast('목표 이름과 금액을 입력해 주세요');
      Object.assign(g, { name, target, saved, emoji: selE });
      if (isNew) { S.goals ||= []; S.goals.push(g); }
      save(); closeModal(); render(); toast('저축 목표를 저장했어요 🏦');
    };
  }

  // ---------- 🎤 첫 실행 "따라 말하기" 음성 온보딩 (스킵 가능 · 연습 모드) ----------
  function openVoiceOnboarding(force) {
    if (!force && S.settings.onboarded) return;
    const steps = [
      {
        title: '1/3 · 한 문장에 여러 건 말하기',
        desc: '여러 지출을 한 번에 말해도 자동으로 따로따로 쪼개서 기록해요.',
        phrase: '떡볶이 만원 현금으로 먹고 카페 오천원 썼어',
        check: txt => {
          const list = Parser.parseTransactions(txt, { cards: S.cards, now: nowKST() }).filter(x => x.ok);
          if (list.length >= 2) return { ok: true, html: `✅ <b>${list.length}건 자동 분리 성공!</b><br>` + list.map((p, i) => `${i + 1}. ${esc(p.memo)} · -${won(p.amount)} (${p.payment === 'cash' ? '💵현금' : '💳카드'})`).join('<br>') };
          if (list.length === 1) return { ok: true, html: `✅ <b>인식 성공!</b> ${esc(list[0].memo)} · -${won(list[0].amount)}` };
          return { ok: false, html: `👂 인식된 말: "${esc(txt)}"` };
        }
      },
      {
        title: '2/3 · 틀려도 바로 말바꾸기 정정',
        desc: '잘못 말하거나 잘못 인식되면 "~가 아니라 ~"라고 이어 말하면 즉시 고쳐져요.',
        phrase: '커피 만원이 아니라 오천원',
        check: txt => {
          const p = Parser.parseTransaction(txt, { cards: S.cards, now: nowKST() });
          if (p.ok) return { ok: true, html: `✅ <b>실시간 정정 성공!</b> ${esc(p.memo)} · <b>-${won(p.amount)}</b>` };
          return { ok: false, html: `👂 인식된 말: "${esc(txt)}"` };
        }
      },
      {
        title: '3/3 · 예산·고정비·N빵도 말로 끝!',
        desc: '예산 설정, 매달 고정비, N빵 정산까지 모두 음성으로 가능해요.',
        phrase: '식비 예산 50만원으로 설정해줘',
        check: txt => {
          const cmd = Parser.parseVoiceCommand(txt, { expenseCats: EXP_CATS });
          if (cmd && cmd.kind === 'setCatBudget') return { ok: true, html: `✅ <b>명령 인식 성공!</b> 🎯 ${esc(cmd.category)} 예산 <b>${won(cmd.amount)}</b> 설정` };
          if (cmd && cmd.kind === 'setBudget') return { ok: true, html: `✅ <b>명령 인식 성공!</b> 🎯 월 예산 <b>${won(cmd.amount)}</b> 설정` };
          const p = Parser.parseTransaction(txt, { cards: S.cards, now: nowKST() });
          if (p.ok) return { ok: true, html: `✅ <b>인식 성공!</b> ${esc(p.memo)} · -${won(p.amount)}` };
          return { ok: false, html: `👂 인식된 말: "${esc(txt)}"` };
        }
      }
    ];

    let idx = 0, obRec = null;
    const stopObSpeech = () => {
      if (obRec) { try { obRec.stop(); } catch (e) { } obRec = null; }
      const ns = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeSpeech;
      if (ns) { ns.stop().catch(() => { }); if (ns.removeAllListeners) ns.removeAllListeners().catch(() => { }); }
    };
    const finishOnboarding = () => {
      stopObSpeech();
      S.settings.onboarded = true; save();
      closeModal();
    };

    const renderStep = () => {
      stopObSpeech();
      const st = steps[idx];
      openModal(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span class="badge" style="margin:0">🎤 음성 체험 (실제 저장 안 됨)</span>
          <button type="button" class="chip" id="obSkip">건너뛰기</button>
        </div>
        <h3 style="margin:4px 0 6px">${st.title}</h3>
        <p class="muted" style="margin:0 0 12px">${st.desc}</p>
        <div class="box" style="background:var(--surface2);box-shadow:none;text-align:center;padding:14px">
          <small class="muted">아래 문장을 따라 말해 보세요</small>
          <div style="font-size:16px;font-weight:700;margin-top:6px;color:var(--accent)">"${st.phrase}"</div>
        </div>
        <div class="btns" style="margin:10px 0">
          <button type="button" class="btn" id="obMic">🎤 눌러서 따라 말하기</button>
          <button type="button" class="btn gray" id="obSim">✨ 예시로 테스트</button>
        </div>
        <div id="obRes" class="note" style="min-height:42px">마이크를 눌러 인식이 잘 되는지 바로 확인해 보세요!</div>
        <div class="btns" style="margin-top:12px">
          ${idx > 0 ? '<button type="button" class="btn gray" id="obPrev">← 이전</button>' : ''}
          <button type="button" class="btn" id="obNext">${idx < steps.length - 1 ? '다음 →' : '가계부 시작하기 ✨'}</button>
        </div>`);

      const applyResult = txt => {
        const box = $('#obRes'); if (!box) return;
        const r = st.check(txt);
        box.innerHTML = r.html;
        if (r.ok) box.style.borderColor = 'var(--inc)';
      };

      $('#obSkip').onclick = finishOnboarding;
      $('#obNext').onclick = () => { if (idx < steps.length - 1) { idx++; renderStep(); } else finishOnboarding(); };
      if ($('#obPrev')) $('#obPrev').onclick = () => { idx--; renderStep(); };
      $('#obSim').onclick = () => { stopObSpeech(); applyResult(st.phrase); };
      $('#obMic').onclick = () => {
        const btn = $('#obMic');
        if (obRec) { stopObSpeech(); btn.textContent = '🎤 눌러서 따라 말하기'; return; }
        const ns = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeSpeech;
        btn.textContent = '🔴 듣고 있어요... (다시 누르면 중지)';
        $('#obRes').textContent = '👂 말씀하시면 바로 인식 결과가 표시돼요...';
        if (ns) {
          let acc = '';
          ns.addListener('partial', ev => { if (ev.text) applyResult((acc + ' ' + ev.text).trim()); });
          ns.addListener('segment', ev => { if (ev.text) { acc = (acc + ' ' + ev.text).trim(); applyResult(acc); } });
          ns.start({ lang: 'ko-KR' }).catch(() => { $('#obRes').textContent = '마이크를 시작할 수 없어요. [✨ 예시로 테스트]를 눌러보세요!'; });
          obRec = { stop: () => ns.stop().catch(() => { }) };
          return;
        }
        if (SR) {
          const r = obRec = new SR();
          r.lang = 'ko-KR'; r.continuous = false; r.interimResults = true;
          r.onresult = e => {
            let txt = '';
            for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
            if (txt.trim()) applyResult(txt.trim());
          };
          r.onerror = () => { $('#obRes').textContent = '마이크 권한이 없거나 조용해요. [✨ 예시로 테스트]로도 체험할 수 있어요!'; };
          r.onend = () => { obRec = null; const b = $('#obMic'); if (b) b.textContent = '🎤 눌러서 따라 말하기'; };
          try { r.start(); } catch (e) { }
        } else {
          $('#obRes').textContent = '이 브라우저는 웹 음성 API를 지원하지 않아요. [✨ 예시로 테스트]를 눌러보세요!';
          btn.textContent = '🎤 눌러서 따라 말하기';
        }
      };
    };
    renderStep();
  }

  // ---------- 매일 가계부 작성 알림 동기화 (다중 시간 지원) ----------
  function getReminderTimes() {
    if (Array.isArray(S.settings.reminderTimes) && S.settings.reminderTimes.length) {
      return S.settings.reminderTimes.filter(t => typeof t === 'string' && t.includes(':'));
    }
    return [S.settings.reminderTime || '21:00'];
  }
  function syncRecurringReminders() {
    const dr = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.DailyReminder;
    const activeRecs = (S.recurring || []).filter(r => r && r.active !== false);
    if (dr && dr.scheduleRecurring) {
      const items = activeRecs.map(r => {
        const day = Math.min(28, Math.max(1, resolveRecurringDay(r)));
        return {
          id: r.id,
          day,
          title: '🔁 고정비 지출 자동 기록',
          body: `${r.memo || r.category} ${won(r.amount)}이(가) 오늘(${day}일) 고정비로 기록됐어요.`
        };
      });
      dr.scheduleRecurring({ items }).catch(() => { });
    }
    // 오늘(오전 9시 이후) 기록된 고정비가 있으면 앱 실행 시 1회 안내 토스트
    const now = nowKST();
    const todayS = Parser.ymd(now);
    const seenKey = 'malkok.recToast.' + todayS;
    if (now.getHours() >= 9 && !localStorage.getItem(seenKey)) {
      const todayRecs = S.txs.filter(t => t.date === todayS && t.recurringId);
      if (todayRecs.length) {
        try { localStorage.setItem(seenKey, '1'); } catch (e) { }
        const first = todayRecs[0];
        const extra = todayRecs.length > 1 ? ` 외 ${todayRecs.length - 1}건` : '';
        setTimeout(() => toast(`🔁 오늘 고정비 지출 기록됨: ${first.memo} ${won(first.amount)}${extra}`, 4500), 800);
      }
    }
  }
  function syncDailyReminder(showFeedback, customMsg) {
    syncRecurringReminders();
    const dr = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.DailyReminder;
    const enabled = S.settings.reminderEnabled !== false;
    const times = getReminderTimes();
    const okMsg = customMsg || '매일 알림 받기 설정이 활성화되었습니다';
    const offMsg = '매일 알림 받기 설정이 해제되었습니다';
    if (!dr) {
      if (showFeedback) toast(enabled ? okMsg : offMsg);
      return;
    }
    if (enabled) {
      const [hh, mm] = String(times[0] || '21:00').split(':').map(n => +n || 0);
      dr.schedule({ times, hour: hh, minute: mm })
        .then(() => { if (showFeedback) toast(okMsg); })
        .catch(e => { if (showFeedback) toast(e.message || '알림 권한을 허용해 주세요'); });
    } else {
      dr.cancel().then(() => { if (showFeedback) toast(offMsg); }).catch(() => { });
    }
  }

  // ---------- 👨‍👩‍👧 가족(부부) 연동 모달 (입장코드 + 비밀번호 · 개인 설정 독립 유지) ----------
  function openFamilyModal() {
    const fam = S.family;
    const canServer = !!(AUTH.token && getServerUrl());

    if (fam) {
      openModal(`<h3 style="margin-top:0">👨‍👩‍👧 ${esc(fam.name)}</h3>
        <div class="box" style="background:var(--surface2);box-shadow:none;text-align:center;padding:12px">
          <small class="muted">가족 입장코드 (상대방에게 공유하세요)</small>
          <div style="font-size:22px;font-weight:800;letter-spacing:3px;color:var(--accent);margin-top:4px">${esc(fam.code)}</div>
        </div>
        <label>가족 구성원 (누가 썼는지 자동 구분 · 상단 필터로 따로 보기 가능)</label>
        <div>${fam.members.map(m => `<div class="tx" style="padding:8px 0"><div class="ic">${esc(m.emoji || '👤')}</div>
          <div class="mid"><div><b>${esc(m.displayName)}</b>${fam.me && fam.me.userId === m.userId ? '<span class="badge">나</span>' : ''}</div>
            <small>음성으로 "${esc(m.displayName)}이/가 마트 5만원 썼어" 처럼 말해도 자동 구분돼요</small></div></div>`).join('')}</div>
        ${fam.isLocal ? `<label>구성원 추가 (로컬 테스트/단독 기기용)</label>
          <div style="display:flex;gap:6px"><input id="fmNewName" placeholder="예: 아내, 남편, 엄마" style="flex:1"><button type="button" class="btn" id="fmAddMem" style="white-space:nowrap">+ 추가</button></div>` : ''}
        <div class="btns">
          <button type="button" class="btn red" id="fmLeave">가족 방 나가기</button>
          <button type="button" class="btn gray" id="fmClose">닫기</button>
        </div>`);
      $('#fmClose').onclick = closeModal;
      if ($('#fmAddMem')) {
        $('#fmAddMem').onclick = () => {
          const nm = $('#fmNewName').value.trim();
          if (!nm) return toast('구성원 이름을 입력해 주세요');
          const ems = ['👩', '👨', '👧', '👦', '🧑'];
          fam.members.push({ userId: 'local_' + uid(), displayName: nm, emoji: ems[fam.members.length % ems.length] });
          save(); render(); openFamilyModal(); toast(`${nm} 구성원을 추가했어요 👨‍👩‍👧`);
        };
      }
      $('#fmLeave').onclick = async () => {
        if (!confirm('가족 방에서 나갈까요? (내가 기록한 내역과 목표·설정은 그대로 유지돼요)')) return;
        if (!fam.isLocal && canServer) { try { await apiFetch('/api/family/leave', { method: 'POST' }); } catch (e) { } }
        S.txs = (S.txs || []).filter(t => !isOtherMemberTx(t));
        delete S.family; memberFilter = 'all'; save(); closeModal(); render(); toast('가족 방에서 나왔어요');
      };
      return;
    }

    let mode = 'create';
    openModal(`<h3 style="margin-top:0">👨‍👩‍👧 가족(부부) 연동</h3>
      <p class="muted" style="margin:0 0 10px">지출·수입 내역만 서로 조회할 수 있게 공유하고, 상대방 내역은 수정·삭제할 수 없어요. 저축 목표·고정비·카드·설정은 각자 따로 유지돼요.</p>
      <div class="seg" id="famSeg" style="margin-bottom:10px">
        <button type="button" data-m="create" class="on i">방 만들기</button>
        <button type="button" data-m="join">입장코드로 합류</button>
      </div>
      <div id="famCreateBox">
        <label>가족 방 이름</label><input id="fRoomName" value="우리 가족 가계부" placeholder="예: 우리 부부 가계부">
      </div>
      <div id="famJoinBox" style="display:none">
        <label>6자리 입장코드</label><input id="fCode" placeholder="예: K7M9P2" style="text-transform:uppercase">
      </div>
      <label>방 비밀번호 (4자 이상)</label><input id="fRoomPw" type="password" placeholder="가족끼리 맞출 비밀번호">
      <label>내 표시 이름 (예: 남편, 아내)</label><input id="fMyName" value="${esc(AUTH.user?.username || '나')}" placeholder="예: 남편">
      <div class="chips" id="fMyEmoji">${['👨', '👩', '🧑', '🐻', '🐱'].map((e, i) => `<button type="button" class="chip ${i === 0 ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
      <p class="muted" style="margin:8px 0 0">${canServer ? '🌐 로그인된 서버로 실시간 가족 연동됩니다.' : '💡 서버 로그인 전에도 [방 만들기]로 가족 구성원·필터·음성 지정을 바로 테스트할 수 있어요.'}</p>
      <div class="btns"><button type="button" class="btn gray" id="fmCancel">취소</button><button type="button" class="btn" id="fmGo">방 만들기</button></div>`);

    let selEm = '👨';
    $('#fMyEmoji').onclick = e => { const b = e.target.closest('[data-e]'); if (!b) return; selEm = b.dataset.e; document.querySelectorAll('#fMyEmoji .chip').forEach(x => x.classList.toggle('on', x === b)); };
    $('#famSeg').onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      mode = b.dataset.m;
      document.querySelectorAll('#famSeg button').forEach(x => { x.classList.toggle('on', x === b); x.classList.toggle('i', x === b); });
      $('#famCreateBox').style.display = mode === 'create' ? 'block' : 'none';
      $('#famJoinBox').style.display = mode === 'join' ? 'block' : 'none';
      $('#fmGo').textContent = mode === 'create' ? '방 만들기' : '입장하기';
    };
    $('#fmCancel').onclick = closeModal;
    $('#fmGo').onclick = async () => {
      const pw = $('#fRoomPw').value;
      const displayName = $('#fMyName').value.trim() || '나';
      if (pw.length < 4) return toast('방 비밀번호는 4자 이상 입력해 주세요');

      if (!canServer) {
        if (mode === 'join') return toast('다른 기기와 합류하려면 먼저 로그인(서버 연결)이 필요해요');
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
        const me = { userId: 'local_me', displayName, emoji: selEm };
        S.family = { id: 'local_' + uid(), code, name: $('#fRoomName').value.trim() || '우리 가족 가계부', me, members: [me], isLocal: true };
        S.txs.forEach(t => { if (!t.memberName) stampMember(t); });
        save(); render(); openFamilyModal();
        return toast(`가족 방(${code})을 만들었어요! 구성원을 추가해 보세요 👨‍👩‍👧`);
      }

      try {
        S.txs.forEach(t => { if (!t.memberName) { t.memberId = AUTH.user.id; t.memberName = displayName; t.memberEmoji = selEm; } });
        if (mode === 'create') {
          const d = await apiFetch('/api/family/create', {
            method: 'POST',
            body: JSON.stringify({ name: $('#fRoomName').value.trim() || '우리 가족 가계부', password: pw, displayName, emoji: selEm, sharedData: getSharedPayload() })
          });
          S.family = { ...d.family, me: { userId: AUTH.user.id, displayName, emoji: selEm }, members: d.members, isLocal: false };
          save(); render(); openFamilyModal();
          toast(`가족 방 생성 완료! 입장코드: ${d.family.code}`);
        } else {
          const code = $('#fCode').value.trim().toUpperCase();
          if (code.length < 4) return toast('입장코드를 입력해 주세요');
          const d = await apiFetch('/api/family/join', {
            method: 'POST',
            body: JSON.stringify({ code, password: pw, displayName, emoji: selEm, sharedData: getSharedPayload() })
          });
          S.family = { ...d.family, me: { userId: AUTH.user.id, displayName, emoji: selEm }, members: d.members, isLocal: false };
          if (d.sharedData && Array.isArray(d.sharedData.txs)) {
            S.txs = d.sharedData.txs;
          }
          save(); closeModal(); render();
          toast(`"${d.family.name}" 가족 방에 합류했어요 ✨`);
        }
      } catch (e) { toast(e.message || '가족 연동 오류'); }
    };
  }

  $('#authBtn').onclick = () => openAuthModal(false);
  if ($('#helpBtn')) $('#helpBtn').onclick = () => { haptic(10); openVoiceOnboarding(true); };
  if (AUTH.token && getServerUrl()) {
    syncFromServer().catch(() => { }).finally(() => { if (typeof drainWidgetQueue === 'function') drainWidgetQueue(); });
  }
  initPaymentAuto();
  syncDailyReminder(false);
  fetchAppConfig();

  // ---------- 리퀴드 글래스 슬라이딩 탭 필 (#navPill) + 하단바 직접 드래그 ----------
  const navEl = $('nav');
  let navPill = null;
  if (navEl) {
    navPill = document.createElement('i');
    navPill.id = 'navPill';
    navPill.setAttribute('aria-hidden', 'true');
    navEl.prepend(navPill);
  }
  function visibleNavBtns() {
    return navEl ? [...navEl.querySelectorAll('button')].filter(b => b.style.display !== 'none') : [];
  }
  function setNavPillGeometry(x, w, dragging = false, scale = 1) {
    if (!navPill) return;
    navPill.classList.toggle('dragging', !!dragging);
    navPill.style.width = w + 'px';
    navPill.style.transform = `translate3d(${x}px, 0, 0) scale(${scale})`;
  }
  let isNavDragging = false;
  function syncNavPill(immediate = false) {
    if (!navPill || !navEl || isNavDragging) return;
    const btns = visibleNavBtns();
    const active = btns.find(b => b.dataset.tab === tab) || btns[0];
    if (!active) return;
    setNavPillGeometry(active.offsetLeft, active.offsetWidth, immediate, 1);
  }
  function syncNavPillLerp(fromTab, toTab, progress) {
    if (!navPill || !navEl) return;
    const btns = visibleNavBtns();
    const b1 = btns.find(b => b.dataset.tab === fromTab);
    const b2 = btns.find(b => b.dataset.tab === toTab);
    if (!b1 || !b2) return;
    const p = Math.max(0, Math.min(1, progress));
    const x = b1.offsetLeft + (b2.offsetLeft - b1.offsetLeft) * p;
    const w = b1.offsetWidth + (b2.offsetWidth - b1.offsetWidth) * p;
    setNavPillGeometry(x, w, true, 1 + Math.sin(Math.PI * p) * 0.05);
  }
  window.addEventListener('resize', () => syncNavPill(true));

  // 하단 탭바 위를 손가락/마우스로 직접 드래그하면 리퀴드 유리 필이 손가락을 따라 미끄러지며 탭 전환!
  if (navEl) {
    let navDrag = null;
    const getPt = e => (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
    const onNavDown = e => {
      if (e.type === 'mousedown' && e.button !== 0) return;
      const btns = visibleNavBtns();
      if (!btns.length) return;
      const pt = getPt(e);
      const rect = navEl.getBoundingClientRect();
      navDrag = { sx: pt.clientX, rect, btns, moved: false, hoverTab: tab };
    };
    const onNavMove = e => {
      if (!navDrag) return;
      const pt = getPt(e);
      if (!navDrag.moved && Math.abs(pt.clientX - navDrag.sx) < 8) return;
      navDrag.moved = true;
      isNavDragging = true;
      if (e.cancelable) e.preventDefault();
      const btns = navDrag.btns;
      const first = btns[0], last = btns[btns.length - 1];
      const relX = pt.clientX - navDrag.rect.left;
      const pillW = first.offsetWidth;
      const minX = first.offsetLeft, maxX = last.offsetLeft;
      const clampedX = Math.max(minX, Math.min(maxX, relX - pillW / 2));
      setNavPillGeometry(clampedX, pillW, true, 1.06);

      // 손가락이 지나가는 탭을 순서대로 실시간 전환 + 미세 진동
      let hit = btns[0];
      for (const b of btns) {
        if (relX >= b.offsetLeft && relX <= b.offsetLeft + b.offsetWidth) { hit = b; break; }
      }
      if (hit && hit.dataset.tab !== navDrag.hoverTab) {
        navDrag.hoverTab = hit.dataset.tab;
        haptic(6);
        btns.forEach(b => b.classList.toggle('on', b === hit));
        if (hit.dataset.tab !== tab) switchTab(hit.dataset.tab);
      }
    };
    const onNavUp = () => {
      if (!navDrag) return;
      const d = navDrag;
      navDrag = null;
      isNavDragging = false;
      if (!d.moved) return;
      if (d.hoverTab && d.hoverTab !== tab) switchTab(d.hoverTab);
      else syncNavPill(false);
    };
    navEl.addEventListener('touchstart', onNavDown, { passive: true });
    navEl.addEventListener('touchmove', onNavMove, { passive: false });
    navEl.addEventListener('touchend', onNavUp, { passive: true });
    navEl.addEventListener('touchcancel', onNavUp, { passive: true });
    navEl.addEventListener('mousedown', onNavDown);
    window.addEventListener('mousemove', onNavMove);
    window.addEventListener('mouseup', onNavUp);
  }

  // ---------- 대각선 종이 말림(Page Curl) & 실시간 손가락 슬라이드 전환 ----------
  const TAB_ORDER = ['calendar', 'list', 'stats', 'manage', 'settings'];
  let curlAnimId = null;
  let pendingCurlRollback = null;

  function destroyCurlStage() {
    cancelAnimationFrame(curlAnimId);
    curlAnimId = null;
    if (pendingCurlRollback) {
      const rb = pendingCurlRollback;
      pendingCurlRollback = null;
      rb();
    }
    document.querySelectorAll('main > .curl-stage').forEach(el => el.remove());
    document.querySelectorAll('.tab').forEach(el => { el.style.visibility = ''; });
    $('#monthTitle')?.classList.remove('hdr-flip-next', 'hdr-flip-prev');
  }

  // q: 0(윗장 완전히 덮임) ~ 1(윗장이 우하단부터 대각선으로 완전히 말려 넘어감)
  function renderCurlFrame(stageObj, q, dir, progress) {
    if (stageObj.kind === 'slide') {
      const p = Math.max(0, Math.min(1, progress));
      stageObj.oldLayer.style.transform = `translate3d(${-dir * p * 100}%,0,0)`;
      stageObj.newLayer.style.transform = `translate3d(${dir * (1 - p) * 100}%,0,0)`;
      return;
    }
    const cq = Math.max(0, Math.min(1, q));
    const t = 100 - cq * 108; // 상단 접힘선 X%
    const b = 100 - cq * 142; // 하단 접힘선 X% (아래쪽 모서리가 먼저 대각선으로 들림)
    const wave = Math.sin(Math.PI * cq);
    const fw = wave * 18;     // 말려 올라간 반투명 종이 뒷면 폭(%)
    const sw = wave * 13;     // 아래 페이지에 드리우는 대각선 그림자 폭(%)

    stageObj.top.style.clipPath = `polygon(0% 0%, ${t}% 0%, ${b}% 100%, 0% 100%)`;
    // 중간까지 슬라이드할 때 윗장이 살짝 반투명해지며 뒷장이 은은하게 비침
    stageObj.top.style.opacity = String(dir >= 0 ? (1 - cq * 0.36) : (1 - (1 - cq) * 0.25));
    stageObj.bottom.style.opacity = String(0.58 + 0.42 * Math.min(1, progress * 1.35));

    stageObj.flap.style.clipPath = `polygon(${t - fw}% 0%, ${t}% 0%, ${b}% 100%, ${b - fw * 1.28}% 100%)`;
    stageObj.flap.style.opacity = String(wave * 0.94);

    stageObj.shadow.style.clipPath = `polygon(${t}% 0%, ${t + sw}% 0%, ${b + sw * 1.3}% 100%, ${b}% 100%)`;
    stageObj.shadow.style.opacity = String(wave * 0.9);
  }

  function createCurlStage(oldHtml, newHtml, dir, kind = 'curl') {
    const mainEl = $('main');
    const act = $('.tab.active');
    if (!mainEl || !act) return null;
    const h = Math.max(mainEl.offsetHeight, act.offsetHeight, 360);
    act.style.visibility = 'hidden';

    const stage = document.createElement('div');
    stage.className = 'curl-stage';
    stage.style.minHeight = h + 'px';

    if (kind === 'slide') {
      stage.style.background = 'transparent';
      const oldLayer = document.createElement('div');
      oldLayer.className = 'slide-layer';
      oldLayer.innerHTML = oldHtml;
      const newLayer = document.createElement('div');
      newLayer.className = 'slide-layer';
      newLayer.innerHTML = newHtml;
      newLayer.style.transform = `translate3d(${dir * 100}%,0,0)`;
      stage.append(oldLayer, newLayer);
      mainEl.appendChild(stage);
      return { kind: 'slide', stage, oldLayer, newLayer };
    }

    const bottom = document.createElement('div');
    bottom.className = 'curl-layer curl-bottom';
    bottom.innerHTML = dir >= 0 ? newHtml : oldHtml;

    const shadow = document.createElement('div');
    shadow.className = 'curl-shadow';

    const top = document.createElement('div');
    top.className = 'curl-layer curl-top';
    top.innerHTML = dir >= 0 ? oldHtml : newHtml;

    const flap = document.createElement('div');
    flap.className = 'curl-flap';

    stage.append(bottom, shadow, top, flap);
    mainEl.appendChild(stage);
    return { kind: 'curl', stage, bottom, top, flap, shadow };
  }

  function animateCurlProgress(stageObj, dir, fromP, toP, durationMs, onDone) {
    cancelAnimationFrame(curlAnimId);
    const start = performance.now();
    const step = now => {
      const u = Math.min(1, (now - start) / Math.max(1, durationMs));
      const eased = 1 - Math.pow(1 - u, 3);
      const p = fromP + (toP - fromP) * eased;
      const q = dir >= 0 ? p : (1 - p);
      renderCurlFrame(stageObj, q, dir, p);
      if (u < 1) {
        curlAnimId = requestAnimationFrame(step);
      } else {
        curlAnimId = null;
        if (onDone) onDone();
      }
    };
    curlAnimId = requestAnimationFrame(step);
  }

  function runWithPageTurn(dir, mutateAndRender, flipHeader = false, kind = 'curl') {
    const mainEl = $('main');
    const oldTab = $('.tab.active');
    if (!mainEl || !oldTab || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      mutateAndRender();
      return;
    }
    destroyCurlStage();
    const oldHtml = oldTab.innerHTML;
    mutateAndRender();
    const newTab = $('.tab.active');
    const newHtml = newTab ? newTab.innerHTML : '';
    const stageObj = createCurlStage(oldHtml, newHtml, dir, kind);
    if (!stageObj) return;

    if (flipHeader) {
      const mt = $('#monthTitle');
      if (mt) { void mt.offsetWidth; mt.classList.add(dir >= 0 ? 'hdr-flip-next' : 'hdr-flip-prev'); }
    }
    animateCurlProgress(stageObj, dir, 0, 1, kind === 'slide' ? 240 : 380, destroyCurlStage);
  }

  function shiftMonth(delta) {
    haptic(10);
    runWithPageTurn(delta, () => {
      cur.setMonth(cur.getMonth() + delta);
      render();
    }, true, 'curl');
  }

  function switchTab(nextTab) {
    if (!nextTab || nextTab === tab) return;
    haptic(10);
    const oldIdx = TAB_ORDER.indexOf(tab);
    const newIdx = TAB_ORDER.indexOf(nextTab);
    const dir = newIdx >= oldIdx ? 1 : -1;
    runWithPageTurn(dir, () => {
      tab = nextTab;
      render();
    }, false, 'slide');
  }

  // 휴대폰 터치 + PC 마우스 실시간 드래그 슬라이드 (중간에서 멈추면 반투명 대각선 컬 유지!)
  (() => {
    const mainEl = $('main');
    if (!mainEl) return;
    let state = null, suppressClickUntil = 0;
    mainEl.addEventListener('click', e => {
      if (performance.now() < suppressClickUntil) { e.stopPropagation(); e.preventDefault(); }
    }, true);

    const getPoint = e => (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;

    const startTrack = e => {
      if (e.type === 'mousedown' && e.button !== 0) return;
      if (e.touches && e.touches.length !== 1) return;
      if (e.target.closest('input, textarea, select, button, .chips, a')) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const pt = getPoint(e);
      const touchTarget = e.type === 'touchstart' ? e.target : null;
      state = {
        sx: pt.clientX, sy: pt.clientY, lastX: pt.clientX, lastY: pt.clientY, startT: performance.now(), lastT: performance.now(), vx: 0,
        dragging: false, aborted: false, dir: 0, mode: tab === 'calendar' ? 'month' : 'tab',
        savedTime: cur.getTime(), savedTab: tab, oldHtml: '', stageObj: null, touchTarget
      };
      // iOS WebKit: render()로 innerHTML이 교체되어 touchstart 대상 노드가 DOM에서 분리돼도
      // touchmove/touchend가 끊기지 않도록 대상 노드에 직접 리스너 바인딩
      if (touchTarget && touchTarget !== mainEl) {
        touchTarget.addEventListener('touchmove', moveTrack, { passive: false });
        touchTarget.addEventListener('touchend', endTrack, { passive: true });
        touchTarget.addEventListener('touchcancel', endTrack, { passive: true });
      }
    };

    const detachTarget = st => {
      if (st && st.touchTarget && st.touchTarget !== mainEl) {
        st.touchTarget.removeEventListener('touchmove', moveTrack);
        st.touchTarget.removeEventListener('touchend', endTrack);
        st.touchTarget.removeEventListener('touchcancel', endTrack);
      }
    };

    const moveTrack = e => {
      if (!state || state.aborted || e.__trkHandled) return;
      e.__trkHandled = true;
      const pt = getPoint(e);
      if (!pt) return;
      const dx = pt.clientX - state.sx;
      const dy = pt.clientY - state.sy;
      state.lastX = pt.clientX;
      state.lastY = pt.clientY;

      if (!state.dragging) {
        if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { state.aborted = true; return; }
        if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.15) return;

        const dir = dx < 0 ? 1 : -1;
        if (state.mode === 'tab') {
          const nextIdx = TAB_ORDER.indexOf(state.savedTab) + dir;
          if (nextIdx < 0 || nextIdx >= TAB_ORDER.length) { state.aborted = true; return; }
        }
        destroyCurlStage();
        const oldTab = $('.tab.active');
        state.oldHtml = oldTab ? oldTab.innerHTML : '';
        state.dir = dir;
        state.dragging = true;

        // 목표 달/탭을 아래에 미리 렌더링
        if (state.mode === 'month') {
          const base = new Date(state.savedTime);
          cur = new Date(base.getFullYear(), base.getMonth() + dir, 1);
        } else {
          tab = TAB_ORDER[TAB_ORDER.indexOf(state.savedTab) + dir];
        }
        render();
        const newTab = $('.tab.active');
        state.stageObj = createCurlStage(state.oldHtml, newTab ? newTab.innerHTML : '', dir, state.mode === 'month' ? 'curl' : 'slide');
        if (state.stageObj) renderCurlFrame(state.stageObj, dir >= 0 ? 0 : 1, dir, 0);
      }

      if (state.dragging && state.stageObj) {
        if (e.cancelable) e.preventDefault();
        const now = performance.now();
        const dt = Math.max(1, now - state.lastT);
        state.vx = (pt.clientX - (state.prevX ?? state.sx)) / dt;
        state.prevX = pt.clientX; state.lastT = now;

        const w = Math.max(240, mainEl.clientWidth * 0.82);
        const rawP = (state.dir === 1 ? -dx : dx) / w;
        const p = Math.max(0, Math.min(0.98, rawP));
        state.progress = p;
        // rAF 스로틀링으로 드래그 버벅임 제거 (초당 60프레임 고정)
        if (!state.rafPending) {
          state.rafPending = true;
          const stRef = state;
          requestAnimationFrame(() => {
            stRef.rafPending = false;
            if (!stRef.dragging || !stRef.stageObj) return;
            const cp = stRef.progress || 0;
            const q = stRef.dir >= 0 ? cp : (1 - cp);
            renderCurlFrame(stRef.stageObj, q, stRef.dir, cp);
            if (stRef.mode === 'tab') {
              const targetTab = TAB_ORDER[TAB_ORDER.indexOf(stRef.savedTab) + stRef.dir];
              if (targetTab) syncNavPillLerp(stRef.savedTab, targetTab, cp);
            }
          });
        }
      }
    };

    const endTrack = e => {
      if (!state || (e && e.__trkHandled)) return;
      if (e) e.__trkHandled = true;
      const st = state;
      state = null;
      detachTarget(st);
      const wasDragging = st.dragging;
      st.dragging = false;

      const pt = e ? getPoint(e) : null;
      const endX = pt && typeof pt.clientX === 'number' ? pt.clientX : st.lastX;
      const endY = pt && typeof pt.clientY === 'number' ? pt.clientY : st.lastY;
      const finalDx = endX - st.sx;
      const finalDy = endY - st.sy;

      // 아주 빠르게 쓱 넘겨서 touchmove에서 dragging이 시작되기 전에 손가락을 뗀 경우도 처리
      if (!wasDragging || !st.stageObj) {
        if (!st.aborted && Math.abs(finalDx) >= 32 && Math.abs(finalDx) > Math.abs(finalDy) * 1.2) {
          suppressClickUntil = performance.now() + 180;
          const dir = finalDx < 0 ? 1 : -1;
          if (st.mode === 'month') shiftMonth(dir);
          else {
            const nextTab = TAB_ORDER[TAB_ORDER.indexOf(st.savedTab) + dir];
            if (nextTab) switchTab(nextTab);
          }
        }
        return;
      }
      suppressClickUntil = performance.now() + 180;

      const w = Math.max(240, mainEl.clientWidth * 0.82);
      const finalP = Math.max(0, Math.min(0.98, (st.dir === 1 ? -finalDx : finalDx) / w));
      const p = Math.max(st.progress || 0, finalP);
      const overallVx = finalDx / Math.max(1, performance.now() - st.startT);
      const flickCommit = (st.dir === 1 && (st.vx < -0.18 || overallVx < -0.15)) || (st.dir === -1 && (st.vx > 0.18 || overallVx > 0.15));
      const shouldCommit = p >= 0.16 || (Math.abs(finalDx) >= 28 && flickCommit);

      if (shouldCommit) {
        syncNavPill(false);
        if (st.mode === 'month') {
          const mt = $('#monthTitle');
          if (mt) { void mt.offsetWidth; mt.classList.add(st.dir >= 0 ? 'hdr-flip-next' : 'hdr-flip-prev'); }
        }
        const remMs = Math.max(140, Math.round((1 - p) * 280));
        animateCurlProgress(st.stageObj, st.dir, p, 1, remMs, () => {
          destroyCurlStage();
          render();
          syncNavPill(false);
        });
      } else {
        // 중간에서 놓거나 되돌리면 다시 원래 페이지로 부드럽게 펴짐
        pendingCurlRollback = () => {
          cur = new Date(st.savedTime);
          tab = st.savedTab;
        };
        const backMs = Math.max(120, Math.round(p * 240));
        animateCurlProgress(st.stageObj, st.dir, p, 0, backMs, () => {
          pendingCurlRollback = null;
          cur = new Date(st.savedTime);
          tab = st.savedTab;
          destroyCurlStage();
          render();
          syncNavPill(false);
        });
      }
    };

    mainEl.addEventListener('touchstart', startTrack, { passive: true });
    mainEl.addEventListener('touchmove', moveTrack, { passive: false });
    mainEl.addEventListener('touchend', endTrack, { passive: true });
    mainEl.addEventListener('touchcancel', endTrack, { passive: true });
    mainEl.addEventListener('mousedown', startTrack);
    window.addEventListener('mousemove', moveTrack);
    window.addEventListener('mouseup', endTrack);
  })();

  // ---------- 🔒 앱 잠금 (4자리 PIN + 지문/Face ID · 3회 실패 시 PIN 자동 전환) ----------
  function hashPin(pin) {
    let h = 2166136261;
    const s = 'malkok_pin_v1:' + String(pin || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }

  async function checkBiometricSupport() {
    const bio = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.BiometricLock;
    if (bio) {
      try {
        const r = await bio.isAvailable();
        return r.available ? { ok: true, kind: 'native' } : { ok: false, reason: '휴대폰 설정에 지문 또는 얼굴인식이 등록되어 있지 않아요' };
      } catch (e) { return { ok: false, reason: '생체인증 확인 실패' }; }
    }
    if (window.isSecureContext && window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
      try {
        const ok = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        return ok ? { ok: true, kind: 'webauthn' } : { ok: false, reason: '이 기기에서 Face ID/지문을 지원하지 않아요' };
      } catch (e) { }
    }
    return { ok: false, reason: '웹(HTTP)에서는 4자리 PIN 잠금을 이용해 주세요 (안드로이드 앱·HTTPS에서 지문/Face ID 지원)' };
  }

  async function runBiometricAuth(title, subtitle, enrollIfNeeded = false) {
    const bio = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.BiometricLock;
    if (bio) {
      try {
        return await bio.authenticate({ title, subtitle, negativeText: 'PIN 번호로 입력', maxFails: 3 });
      } catch (e) {
        return { authenticated: false, fallbackToPin: true, reason: e.message || 'PIN 번호로 입력해 주세요' };
      }
    }
    // HTTPS 환경(아이폰 Safari 등) WebAuthn Face ID
    if (window.isSecureContext && window.PublicKeyCredential) {
      try {
        const chal = crypto.getRandomValues(new Uint8Array(32));
        if (enrollIfNeeded || !(S.settings.lock && S.settings.lock.webAuthnId)) {
          const cred = await navigator.credentials.create({
            publicKey: {
              challenge: chal,
              rp: { name: '말콕' },
              user: { id: new Uint8Array([1, 2, 3, 4]), name: 'malkok-user', displayName: '말콕 사용자' },
              pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
              authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
              timeout: 30000
            }
          });
          if (cred && cred.rawId) {
            S.settings.lock ||= {};
            S.settings.lock.webAuthnId = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
            save();
            return { authenticated: true };
          }
        } else {
          const rawId = Uint8Array.from(atob(S.settings.lock.webAuthnId), c => c.charCodeAt(0));
          const assertion = await navigator.credentials.get({
            publicKey: { challenge: chal, allowCredentials: [{ id: rawId, type: 'public-key' }], userVerification: 'required', timeout: 30000 }
          });
          if (assertion) return { authenticated: true };
        }
      } catch (e) {
        return { authenticated: false, fallbackToPin: true, reason: '생체인증 취소 · PIN 번호로 입력해 주세요' };
      }
    }
    return { authenticated: false, fallbackToPin: true, reason: 'PIN 번호로 입력해 주세요' };
  }

  const PIN_GUARD_KEY = 'malkok_pin_guard_v1';
  const loadPinGuard = () => { try { return JSON.parse(localStorage.getItem(PIN_GUARD_KEY)) || { fails: 0, lockedUntil: 0 }; } catch (e) { return { fails: 0, lockedUntil: 0 }; } };
  const savePinGuard = g => { try { localStorage.setItem(PIN_GUARD_KEY, JSON.stringify(g)); } catch (e) { } };
  const clearPinGuard = () => savePinGuard({ fails: 0, lockedUntil: 0 });

  let lockActive = false;
  let pinLockTimer = null;
  function openLockScreen(opts = {}) {
    const mode = opts.mode || 'unlock'; // 'unlock' | 'verify' | 'set1' | 'set2'
    const screen = $('#lockScreen');
    if (!screen) return;
    lockActive = true;
    clearInterval(pinLockTimer);
    let buf = '';
    const canCancel = mode !== 'unlock';
    const showBioBtn = (mode === 'unlock') && !!(S.settings.lock && S.settings.lock.biometric);

    const renderPinView = () => {
      screen.innerHTML = `<div class="lock-card">
        <img src="logo.png" alt="말콕" onerror="this.style.display='none'">
        <h3>${esc(opts.title || '말콕 잠금 해제')}</h3>
        <p id="lockMsg" class="lock-msg">${esc(opts.msg || '4자리 PIN 번호를 입력해 주세요')}</p>
        <div class="pin-dots" id="pinDots"><i></i><i></i><i></i><i></i></div>
        <div class="pin-pad" id="pinPad">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-k="${n}">${n}</button>`).join('')}
          <button type="button" class="fn" id="pinLeft">${showBioBtn ? '👆 생체' : (canCancel ? '취소' : '')}</button>
          <button type="button" data-k="0">0</button>
          <button type="button" class="fn" data-k="del">⌫</button>
        </div>
        ${mode === 'unlock' ? '<button type="button" class="lock-forgot" id="pinForgot">🔑 PIN을 잊으셨나요?</button>' : ''}
      </div>`;
      bindPinView();
    };

    const closeLock = () => { clearInterval(pinLockTimer); lockActive = false; screen.classList.add('hidden'); screen.innerHTML = ''; };
    const syncDots = () => {
      screen.querySelectorAll('#pinDots i').forEach((dot, i) => dot.classList.toggle('on', i < buf.length));
    };
    const showErr = msg => {
      haptic([30, 50, 30]);
      const m = $('#lockMsg'); if (m) { m.textContent = msg; m.classList.add('err'); }
      const d = $('#pinDots'); if (d) { d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); }
      buf = ''; setTimeout(syncDots, 260);
    };

    const isPinLockedOut = () => {
      const g = loadPinGuard();
      return g.lockedUntil > Date.now() ? Math.ceil((g.lockedUntil - Date.now()) / 1000) : 0;
    };
    const startLockoutCountdown = () => {
      clearInterval(pinLockTimer);
      const tick = () => {
        const rem = isPinLockedOut();
        const m = $('#lockMsg');
        if (rem > 0) {
          if (m) { m.textContent = `PIN 5회 오류로 ${rem}초 동안 잠겼어요`; m.classList.add('err'); }
        } else {
          clearInterval(pinLockTimer);
          if (m) { m.textContent = '4자리 PIN 번호를 다시 입력해 주세요'; m.classList.remove('err'); }
        }
      };
      tick();
      pinLockTimer = setInterval(tick, 1000);
    };

    const tryBio = async () => {
      const m = $('#lockMsg'); if (m) { m.textContent = '👆 지문 또는 얼굴을 인증해 주세요...'; m.classList.remove('err'); }
      const r = await runBiometricAuth('말콕 잠금 해제', '등록된 지문 또는 얼굴로 인증해 주세요 (3회 실패 시 PIN 전환)', false);
      if (!lockActive) return;
      if (r && r.authenticated) {
        haptic(18);
        clearPinGuard();
        closeLock();
        if (opts.onSuccess) opts.onSuccess();
      } else {
        const msgEl = $('#lockMsg');
        if (msgEl) { msgEl.textContent = (r && r.reason) || 'PIN 번호 4자리를 입력해 주세요'; msgEl.classList.toggle('err', !!(r && r.failCount >= 3)); }
      }
    };

    const openForgotRecovery = async () => {
      clearInterval(pinLockTimer);
      // 1) 로그인된 계정이 있으면 계정 비밀번호로 본인 확인 → 새 PIN 재설정
      if (AUTH.token && AUTH.user) {
        screen.innerHTML = `<div class="lock-card">
          <img src="logo.png" alt="말콕" onerror="this.style.display='none'">
          <h3>🔑 PIN 재설정 (본인 확인)</h3>
          <p id="recMsg" class="lock-msg"><b>${esc(AUTH.user.username)}</b> 계정의 비밀번호를 입력하면 새 PIN을 설정할 수 있어요.</p>
          <div class="lock-recovery">
            <input id="recPw" type="password" placeholder="계정 비밀번호 입력">
            <div class="btns">
              <button type="button" class="btn gray" id="recBack">뒤로</button>
              <button type="button" class="btn" id="recGo">확인</button>
            </div>
          </div>
          <button type="button" class="lock-forgot" id="recLogout">비밀번호도 잊으셨나요? 로그아웃 후 이메일로 찾기</button>
        </div>`;
        $('#recBack').onclick = renderPinView;
        $('#recLogout').onclick = async () => {
          if (!confirm('로그아웃하고 로그인 화면에서 이메일 인증으로 비밀번호를 찾으시겠어요?')) return;
          try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch (e) { }
          const srv = getServerUrl();
          clearTimeout(syncTimer);
          AUTH = { serverUrl: srv }; saveAuth();
          resetLocalState(); clearPinGuard();
          closeLock(); render(); openAuthModal(true);
        };
        $('#recGo').onclick = async () => {
          const pw = $('#recPw').value;
          if (!pw) return toast('계정 비밀번호를 입력해 주세요');
          try {
            await apiFetch('/api/auth/verify-password', { method: 'POST', body: JSON.stringify({ password: pw }) });
            clearPinGuard();
            closeLock();
            toast('본인 확인 완료! 새 4자리 PIN을 설정해 주세요 ✨');
            startPinSetupFlow();
          } catch (e) {
            haptic([30, 50, 30]);
            const rm = $('#recMsg'); if (rm) { rm.textContent = e.message; rm.classList.add('err'); }
          }
        };
        setTimeout(() => $('#recPw')?.focus(), 60);
        return;
      }
      // 2) 비로그인(게스트) 모드: 생체인증이 켜져 있으면 생체인증으로 재설정 허용
      if (S.settings.lock && S.settings.lock.biometric) {
        const r = await runBiometricAuth('PIN 재설정 본인 확인', '등록된 지문/얼굴로 인증하면 새 PIN을 설정할 수 있어요', false);
        if (r && r.authenticated) {
          clearPinGuard();
          closeLock();
          toast('생체인증 확인 완료! 새 PIN을 설정해 주세요 ✨');
          startPinSetupFlow();
          return;
        }
      }
      toast('비로그인 상태에서는 계정 비밀번호 확인이 불가해요. 생체인증으로 해제하거나 로그인 후 이용해 주세요.', 4000);
    };

    const bindPinView = () => {
      if (mode === 'unlock' && isPinLockedOut() > 0) startLockoutCountdown();
      $('#pinLeft').onclick = () => {
        if (showBioBtn) tryBio();
        else if (canCancel) closeLock();
      };
      if ($('#pinForgot')) $('#pinForgot').onclick = openForgotRecovery;
      $('#pinPad').onclick = e => {
        const b = e.target.closest('[data-k]'); if (!b) return;
        if (mode === 'unlock' && isPinLockedOut() > 0) { haptic([20, 40]); return; }
        haptic(8);
        const k = b.dataset.k;
        if (k === 'del') { buf = buf.slice(0, -1); syncDots(); return; }
        if (buf.length >= 4) return;
        buf += k; syncDots();
        if (buf.length === 4) {
          const entered = buf;
          setTimeout(() => {
            if (mode === 'set1') {
              closeLock();
              openLockScreen({ mode: 'set2', firstPin: entered, title: 'PIN 한 번 더 확인', msg: '같은 4자리 PIN을 다시 입력해 주세요', onSuccess: opts.onSuccess });
            } else if (mode === 'set2') {
              if (entered === opts.firstPin) {
                haptic(20);
                closeLock();
                if (opts.onSuccess) opts.onSuccess(entered);
              } else {
                showErr('PIN 번호가 일치하지 않아요. 다시 입력해 주세요');
              }
            } else {
              if (S.settings.lock && hashPin(entered) === S.settings.lock.pinHash) {
                haptic(18);
                clearPinGuard();
                closeLock();
                if (opts.onSuccess) opts.onSuccess();
              } else {
                if (mode === 'unlock') {
                  const g = loadPinGuard();
                  g.fails = (g.fails || 0) + 1;
                  if (g.fails >= 5) {
                    g.fails = 0;
                    g.lockedUntil = Date.now() + 60000;
                    savePinGuard(g);
                    showErr('PIN 5회 오류로 60초 동안 잠겼어요');
                    startLockoutCountdown();
                    return;
                  }
                  savePinGuard(g);
                  showErr(`PIN 번호가 틀렸어요 (${g.fails}/5회)`);
                } else {
                  showErr('PIN 번호가 틀렸어요. 다시 시도해 주세요');
                }
              }
            }
          }, 90);
        }
      };
    };

    screen.classList.remove('hidden');
    renderPinView();
    if (showBioBtn) setTimeout(tryBio, 180);
  }

  function startPinSetupFlow() {
    openLockScreen({
      mode: 'set1',
      title: '새 PIN 4자리 설정',
      msg: '생체인증 실패 시 사용할 4자리 PIN을 먼저 설정해요',
      onSuccess: async pin => {
        S.settings.lock = { enabled: true, pinHash: hashPin(pin), biometric: !!(S.settings.lock && S.settings.lock.biometric) };
        save();
        const avail = await checkBiometricSupport();
        if (avail.ok && !S.settings.lock.biometric && confirm('지문 / Face ID 생체인식도 함께 켤까요?\n(앱 실행 시 지문을 먼저 확인하고, 3회 실패 시 PIN으로 전환됩니다)')) {
          const ok = await runBiometricAuth('말콕 생체인식 등록', '지문 또는 얼굴을 인증해 주세요', true);
          if (ok && ok.authenticated) { S.settings.lock.biometric = true; save(); }
        }
        renderSettings();
        toast(S.settings.lock.biometric ? '🔒 PIN + 지문/Face ID 잠금이 설정됐어요!' : '🔒 4자리 PIN 잠금이 설정됐어요!');
      }
    });
  }

  // ---------- 모바일 키보드 대응 (iOS visualViewport 여백 보정 + 입력칸 자동 중앙 스크롤) ----------
  (function initKeyboardGuard() {
    let baseH = window.innerHeight;
    const isInputEl = el => !!(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(checkbox|radio|button|submit|file)$/i.test(el.type || ''));
    const syncKb = () => {
      const vv = window.visualViewport;
      const vvKb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
      if (vvKb > 80) {
        document.documentElement.style.setProperty('--kb', vvKb + 'px');
      } else {
        document.documentElement.style.setProperty('--kb', '0px');
      }
      // 안드로이드(adjustResize)에서는 innerHeight 자체가 줄어들고, iOS에서는 vvKb가 커짐
      const curH = vv ? vv.height : window.innerHeight;
      if (window.innerHeight > baseH) baseH = window.innerHeight;
      const kbOpen = (vvKb > 80) || (isInputEl(document.activeElement) && (baseH - curH > 120));
      document.body.classList.toggle('kb-open', kbOpen);
      if (kbOpen && isInputEl(document.activeElement)) {
        const el = document.activeElement;
        setTimeout(() => { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { } }, 60);
      }
    };
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncKb);
      window.visualViewport.addEventListener('scroll', syncKb);
    }
    window.addEventListener('resize', syncKb);
    document.addEventListener('focusin', e => {
      if (!isInputEl(e.target)) return;
      const el = e.target;
      setTimeout(() => {
        syncKb();
        try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (err) { }
      }, 280);
    });
    document.addEventListener('focusout', () => {
      setTimeout(() => {
        if (!isInputEl(document.activeElement)) {
          document.documentElement.style.setProperty('--kb', '0px');
          document.body.classList.remove('kb-open');
        }
      }, 120);
    });
  })();

  // 백그라운드 10초 이상 경과 후 복귀 시 자동 재잠금
  let bgLeftAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      bgLeftAt = Date.now();
    } else if (document.visibilityState === 'visible') {
      if (!lockActive && S.settings.lock && S.settings.lock.enabled && S.settings.lock.pinHash && bgLeftAt && (Date.now() - bgLeftAt > 10000)) {
        openLockScreen({ mode: 'unlock' });
      }
    }
  });

  // ---------- 📱 홈 화면 위젯 브릿지 (음성 자동 저장 큐 + 직접입력 바로 열기) ----------
  let pendingWidgetManual = false;
  let drainingWidget = false;
  function triggerWidgetManual() {
    if (lockActive) { pendingWidgetManual = true; return; }
    setTimeout(() => openForm(), 120);
  }
  async function drainWidgetQueue() {
    const wb = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.WidgetBridge;
    if (!wb || drainingWidget) return;
    drainingWidget = true;
    try {
      const res = await wb.consumePending();
      if (res && Array.isArray(res.voices) && res.voices.length) {
        res.voices.forEach(v => { if (v && v.text) handleVoice(v.text); });
      }
      if (res && res.action === 'manual') triggerWidgetManual();
    } catch (e) { }
    finally { drainingWidget = false; }
  }
  function initWidgetBridge() {
    const wb = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.WidgetBridge;
    if (!wb) return;
    wb.addListener('widgetAction', ev => { if (ev && ev.action === 'manual') triggerWidgetManual(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') setTimeout(drainWidgetQueue, 120);
    });
    window.addEventListener('focus', () => setTimeout(drainWidgetQueue, 120));
    // 비로그인/오프라인 모드면 즉시 큐 비우기 (로그인 상태는 syncFromServer().finally에서 실행해 덮어쓰기 방지!)
    if (!AUTH.token || !getServerUrl()) setTimeout(drainWidgetQueue, 250);
  }

  // ---------- ✨ 애플 스타일 풀스크린 웰컴 온보딩 (인사 → 사용법 → 로그인/회원가입) ----------
  function openWelcomeIntro(fromSettings = false) {
    const el = $('#welcomeIntro');
    if (!el) { if (!fromSettings) openAuthModal(true); return; }
    let idx = 0;
    const slides = [
      {
        hero: true,
        title: '안녕하세요.',
        sub: '말로 콕 집어 기록하는 가계부, 말콕입니다.',
        cta: '사용법 보기 →'
      },
      {
        icon: '🎤',
        title: '말 한마디로\n1초 기록',
        sub: '일상 말투로 말하면 자동 분류돼요.',
        cards: [
          { ic: '🍜', t: '다건 자동 분리', d: '“떡볶이 만원, 카페 오천원”' },
          { ic: '🤝', t: '더치페이 내 몫 계산', d: '“회식 10만원 4명 더치페이”' },
          { ic: '💱', t: '외화 분리 기록', d: '“점심 25달러 · 라멘 1200엔”' }
        ],
        cta: '다음 →'
      },
      {
        icon: '🗣️',
        title: '질문·저축·설정도\n음성으로',
        sub: '오프라인에서도 바로 답해줘요.',
        cards: [
          { ic: '🏆', t: '과소비 · 지출 순위 질문', d: '“이번 달 뭐에 제일 많이 썼어?”' },
          { ic: '📊', t: '기간별 지출 질문', d: '“지난달 식비” · “10~14일 지출 얼마야?”' },
          { ic: '🏦', t: '저축 · 카드 별명 설정', d: '“10만원 저축했어” · “삼성카드 별명 삼성이”' }
        ],
        cta: '다음 →'
      },
      {
        icon: '📷',
        title: '영수증 스캔 &\n원터치 · 알림',
        sub: '오프라인에서도 빠르게 기록해요.',
        cards: [
          { ic: '🧾', t: '오프라인 영수증 OCR', d: '사진 한 장으로 금액·상호 인식' },
          { ic: '⚡', t: '1초 원터치 즐겨찾기', d: '자주 쓰는 항목 탭 한 번에 기록' },
          { ic: '🔁', t: '고정비 오전 9시 알림', d: '결제일 자동 기록 + 알림 안내' }
        ],
        cta: '다음 →'
      },
      {
        icon: '🌟',
        title: '나만의 굿 소비 &\n안전한 공유',
        sub: '글씨체·크기·잠금까지 내 취향대로.',
        cards: [
          { ic: '🎯', t: '일·주·월 굿 소비', d: '내가 정한 한도로 연속 기록 도전' },
          { ic: '👨‍👩‍👧', t: '가족 공유 & PIN 잠금', d: '내역만 안전하게 공유하고 보호' }
        ],
        cta: fromSettings ? '닫고 가계부로 돌아가기' : '로그인 · 회원가입하고 시작하기',
        isLast: true
      }
    ];

    const closeIntro = (nextAction) => {
      S.settings.introDone = true;
      save();
      el.classList.add('hidden');
      el.innerHTML = '';
      if (nextAction === 'auth') openAuthModal(true);
      else if (nextAction === 'guest') {
        S.settings.guestStarted = true;
        save(); render();
        toast('이 기기에 자동 저장돼요! 우측 상단에서 언제든 로그인할 수 있어요 ✨');
      }
    };

    let touchX = 0;
    const renderSlide = () => {
      const s = slides[idx];
      const dots = slides.map((_, i) => `<i class="${i === idx ? 'on' : ''}"></i>`).join('');
      const bodyHtml = s.hero
        ? `<div class="wi-slide wi-hero">
            <img class="wi-logo" src="logo.png" alt="말콕" onerror="this.style.display='none'">
            <h1 class="wi-hello">${esc(s.title)}</h1>
            <p class="wi-sub">${esc(s.sub).replace(/\n/g, '<br>')}</p>
          </div>`
        : `<div class="wi-slide">
            <div class="wi-icon">${s.icon}</div>
            <h2 class="wi-title">${esc(s.title).replace(/\n/g, '<br>')}</h2>
            <p class="wi-sub">${esc(s.sub).replace(/\n/g, '<br>')}</p>
            <div class="wi-cards">${(s.cards || []).map(c => `<div class="wi-card"><div class="wi-ic">${c.ic}</div><div><b>${esc(c.t)}</b><small>${esc(c.d)}</small></div></div>`).join('')}</div>
          </div>`;
      el.classList.toggle('wi-hero-on', !!s.hero);
      el.innerHTML = `
        <div class="wi-top">
          ${!s.isLast ? `<button type="button" class="wi-skip" id="wiSkip">${fromSettings ? '닫기' : 'Skip'}</button>` : ''}
        </div>
        <div class="wi-body" id="wiSwipeArea">${bodyHtml}</div>
        <div class="wi-foot">
          <div class="wi-dots">${dots}</div>
          <button type="button" class="wi-cta" id="wiNext">${esc(s.cta)}</button>
          ${s.isLast && !fromSettings ? '<button type="button" class="wi-ghost" id="wiGuest">로그인 없이 이 폰에서만 바로 시작하기 →</button>' : (idx > 0 ? '<button type="button" class="wi-ghost" id="wiPrev">← 이전으로</button>' : '<span style="height:26px"></span>')}
        </div>`;
      if ($('#wiSkip')) $('#wiSkip').onclick = () => { haptic(8); closeIntro(fromSettings ? null : 'auth'); };
      $('#wiNext').onclick = () => {
        haptic(12);
        if (idx < slides.length - 1) { idx++; renderSlide(); }
        else closeIntro(fromSettings ? null : 'auth');
      };
      if ($('#wiPrev')) $('#wiPrev').onclick = () => { haptic(8); idx--; renderSlide(); };
      if ($('#wiGuest')) $('#wiGuest').onclick = () => { haptic(12); closeIntro('guest'); };
      const sw = $('#wiSwipeArea');
      if (sw) {
        sw.ontouchstart = e => { touchX = e.touches[0].clientX; };
        sw.ontouchend = e => {
          const dx = e.changedTouches[0].clientX - touchX;
          if (dx < -45 && idx < slides.length - 1) { haptic(8); idx++; renderSlide(); }
          else if (dx > 45 && idx > 0) { haptic(8); idx--; renderSlide(); }
        };
      }
    };

    el.classList.remove('hidden');
    renderSlide();
  }

  document.querySelectorAll('nav button').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
  $('#prevM').onclick = () => shiftMonth(-1);
  $('#nextM').onclick = () => shiftMonth(1);
  render();
  initWidgetBridge();
  if (S.settings.lock && S.settings.lock.enabled && S.settings.lock.pinHash) {
    openLockScreen({ mode: 'unlock', onSuccess: () => { if (pendingWidgetManual) { pendingWidgetManual = false; setTimeout(() => openForm(), 120); } } });
  } else if (!AUTH.token && !S.settings.guestStarted) {
    if (!S.settings.introDone) openWelcomeIntro(false);
    else setTimeout(() => openAuthModal(true), 120);
  }
})();
