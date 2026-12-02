const assert = require('assert');
const P = require('./parser.js');

const cards = [
  { id: '1', name: 'america express', company: '삼성카드', nickname: '삼성이' },
  { id: '2', name: 'LOCA', company: '롯데카드', nickname: '롯데이' }
];
const ctx = {
  cards,
  salary: 3000000,
  defaultCardId: '1',
  keywords: { 헌금: ['교회', '십일조'] },
  now: new Date('2026-11-24T12:00:00') // 화요일
};

const cases = [
  ['내가 어제 쿠팡에서 삼성 2 삼만원짜리 충전기 삿어', { amount: 30000, date: '2026-11-23', category: '쇼핑', memo: '쿠팡 충전기', cardId: '1' }],
  ['11월 10일 삼성이로 커피 오천원', { amount: 5000, date: '2026-11-10', category: '식비', memo: '커피', cardId: '1' }],
  ['점심 제육볶음 만원 주고 먹었어', { amount: 10000, date: '2026-11-24', category: '식비', memo: '점심 제육볶음', cardId: '1' }],
  ['커피 사천오백', { amount: 4500, category: '식비', memo: '커피' }],
  ['점심 만이천', { amount: 12000, category: '식비', memo: '점심' }],
  ['택시 3.5만원', { amount: 35000, category: '교통', memo: '택시' }],
  ['아이폰 17 150만원 12개월 할부로 샀어', { amount: 1500000, category: '쇼핑', memo: '아이폰 17', installment: 12 }],
  ['GS25 3,900원', { amount: 3900, category: '식비', memo: 'GS25' }],
  ['일요일에 교회 11조 이십만원 냈어', { amount: 200000, date: '2026-11-22', category: '헌금', memo: '교회 십일조' }],
  ['월급 들어왔어', { type: 'income', amount: 3000000, category: '급여', cardId: null }],
  ['롯데이로 영화 일만오천원', { amount: 15000, category: '문화여가', cardId: '2' }],
  ['스타 벅스 4500 현금', { amount: 4500, category: '식비', memo: '스타벅스', payment: 'cash', cardId: null }]
];

for (const [input, expected] of cases) {
  const r = P.parseTransaction(input, ctx);
  for (const [k, v] of Object.entries(expected)) {
    assert.strictEqual(r[k], v, `"${input}" -> expected ${k}=${v}, got ${r[k]}`);
  }
  console.log('PASS:', input, '=>', JSON.stringify(r));
}

assert.strictEqual(P.inferCategory('스타벅스 아메리카노', ctx.keywords, 'expense'), '식비');
assert.strictEqual(P.inferCategory('교회 주일헌금', ctx.keywords, 'expense'), '헌금');

// 다건 복합 문장 분리 테스트
const multi1 = P.parseTransactions('떡볶이 만원어치 현금으로 먹고 카페가서 오천원 더 썻어', ctx);
assert.strictEqual(multi1.length, 2);
assert.deepStrictEqual(
  multi1.map(x => ({ memo: x.memo, amount: x.amount, payment: x.payment, cardId: x.cardId, category: x.category })),
  [
    { memo: '떡볶이', amount: 10000, payment: 'cash', cardId: null, category: '식비' },
    { memo: '카페', amount: 5000, payment: 'card', cardId: '1', category: '식비' }
  ]
);

const multi2 = P.parseTransactions('어제 택시 만이천원 타고 스타벅스 사천오백원 쿠팡 충전기 삼만원 샀어', ctx);
assert.strictEqual(multi2.length, 3);
assert.deepStrictEqual(
  multi2.map(x => ({ date: x.date, memo: x.memo, amount: x.amount, category: x.category })),
  [
    { date: '2026-11-23', memo: '택시', amount: 12000, category: '교통' },
    { date: '2026-11-23', memo: '스타벅스', amount: 4500, category: '식비' },
    { date: '2026-11-23', memo: '쿠팡 충전기', amount: 30000, category: '쇼핑' }
  ]
);

const multi3 = P.parseTransactions('만원짜리 충전기랑 오천원짜리 케이블 샀어', ctx);
assert.strictEqual(multi3.length, 2);
assert.strictEqual(multi3[0].amount, 10000);
assert.strictEqual(multi3[1].amount, 5000);

// 단건에서 '타고' 등이 있어도 금액이 하나면 1건 유지
const singleWithConn = P.parseTransactions('택시 타고 만원 냈어', ctx);
assert.strictEqual(singleWithConn.length, 1);
assert.strictEqual(singleWithConn[0].amount, 10000);
assert.strictEqual(singleWithConn[0].memo, '택시');

// 음성인식이 숫자를 '5,000원' 형태로 천 단위 쉼표를 넣어도 다건 분리가 깨지지 않아야 함
const commaMulti = P.parseTransactions('떡볶이 만원 현금으로 먹고 카페 5,000원 썼어', ctx);
assert.strictEqual(commaMulti.length, 2);
assert.deepStrictEqual(
  commaMulti.map(x => ({ memo: x.memo, amount: x.amount, payment: x.payment })),
  [
    { memo: '떡볶이', amount: 10000, payment: 'cash' },
    { memo: '카페', amount: 5000, payment: 'card' }
  ]
);

const commaSepMulti = P.parseTransactions('떡볶이 10,000원, 카페 5,000원', ctx);
assert.strictEqual(commaSepMulti.length, 2);
assert.strictEqual(commaSepMulti[0].amount, 10000);
assert.strictEqual(commaSepMulti[1].amount, 5000);

// 매달 고정비 음성 파싱 테스트
const rec1 = P.parseTransaction('매달 보험비로 96800원 지출있어', ctx);
assert.strictEqual(rec1.isRecurring, true);
assert.strictEqual(rec1.amount, 96800);
assert.strictEqual(rec1.memo, '보험비');
assert.strictEqual(rec1.category, '생활');
assert.strictEqual(rec1.recurringDayMode, 'cardPayDay');
assert.strictEqual(rec1.cardId, '1');

const rec2 = P.parseTransaction('매달 1일 넷플릭스 17000원', ctx);
assert.strictEqual(rec2.isRecurring, true);
assert.strictEqual(rec2.amount, 17000);
assert.strictEqual(rec2.memo, '넷플릭스');
assert.strictEqual(rec2.category, '문화여가');
assert.strictEqual(rec2.recurringDayMode, 'custom');
assert.strictEqual(rec2.recurringDay, 1);

const rec3 = P.parseTransaction('매월 말일 월세 50만원 현금', ctx);
assert.strictEqual(rec3.isRecurring, true);
assert.strictEqual(rec3.amount, 500000);
assert.strictEqual(rec3.payment, 'cash');
assert.strictEqual(rec3.recurringDayMode, 'custom');
assert.strictEqual(rec3.recurringDay, 31);

// 유이자 · 수수료율 · 부분무이자(슬림할부) 음성 파싱 테스트
const paidInst = P.parseTransaction('노트북 120만원 6개월 유이자 연 15% 할부로 샀어', ctx);
assert.strictEqual(paidInst.amount, 1200000);
assert.strictEqual(paidInst.installment, 6);
assert.strictEqual(paidInst.interestFree, false);
assert.strictEqual(paidInst.interestMode, 'paid');
assert.strictEqual(paidInst.interestRate, 15);
assert.strictEqual(paidInst.memo, '노트북');

const slimInst = P.parseTransaction('아이패드 100만원 10개월 앞 3회차 무이자 할부로 샀어', ctx);
assert.strictEqual(slimInst.amount, 1000000);
assert.strictEqual(slimInst.installment, 10);
assert.strictEqual(slimInst.interestMode, 'partial');
assert.strictEqual(slimInst.freeMonths, 3);
assert.strictEqual(slimInst.memo, '아이패드');

// 발음 오인식 자동 교정 ('유의자' -> '유이자', '무의자' -> '무이자') 및 실시간 말바꾸기('~가 아니라 ~', '~ 말고 ~') 테스트
const typoPaid = P.parseTransaction('노트북 120만원 6개월 유의자로 샀어', ctx);
assert.strictEqual(typoPaid.interestMode, 'paid');
assert.strictEqual(typoPaid.memo, '노트북');

const corr1 = P.parseTransaction('노트북 120만원 6개월 유의자로 샀어 아 유의자가 아니라 유이자', ctx);
assert.strictEqual(corr1.interestMode, 'paid');
assert.strictEqual(corr1.memo, '노트북');

const corr2 = P.parseTransaction('노트북 120만원 6개월 무이자로 샀어 아 무이자가 아니라 유이자', ctx);
assert.strictEqual(corr2.interestMode, 'paid');
assert.strictEqual(corr2.memo, '노트북');

const corr3 = P.parseTransaction('떡볶이 만원 먹었어 아 만원이 아니라 만오천원', ctx);
assert.strictEqual(corr3.amount, 15000);
assert.strictEqual(corr3.memo, '떡볶이');

const corr4 = P.parseTransaction('점심으로 김밥 말고 라면 만원 먹었어', ctx);
assert.strictEqual(corr4.amount, 10000);
assert.strictEqual(corr4.memo, '점심 라면');

// '현금 주고 먹고', '만원 주고 라면도 먹었어' 등 복합 구어체 메모 군더더기('주고', '~에', '~도') 제거 검증
const jugoMulti1 = P.parseTransactions('내가 점심에 김밥 5,000원 현금 주고 먹고 만 원 주고 라면도 먹었어', ctx);
assert.strictEqual(jugoMulti1.length, 2);
assert.deepStrictEqual(
  jugoMulti1.map(x => ({ memo: x.memo, amount: x.amount, payment: x.payment })),
  [
    { memo: '점심 김밥', amount: 5000, payment: 'cash' },
    { memo: '라면', amount: 10000, payment: 'card' }
  ]
);

const jugoMulti2 = P.parseTransactions('5000원 주고 김밥 먹고 만원 주고 라면 먹었어', ctx);
assert.deepStrictEqual(
  jugoMulti2.map(x => ({ memo: x.memo, amount: x.amount })),
  [
    { memo: '김밥', amount: 5000 },
    { memo: '라면', amount: 10000 }
  ]
);

const jugoMulti3 = P.parseTransactions('점심에 5000원 주고 김밥 만원 주고 라면 먹었어', ctx);
assert.deepStrictEqual(
  jugoMulti3.map(x => ({ memo: x.memo, amount: x.amount })),
  [
    { memo: '점심 김밥', amount: 5000 },
    { memo: '라면', amount: 10000 }
  ]
);

// 더치페이(N빵) · 내 몫 · 정산 차감 음성 테스트
const dp1 = P.parseTransaction('회식 10만원 삼성이로 결제하고 4명 엔빵했어', ctx);
assert.strictEqual(dp1.amount, 100000);
assert.strictEqual(dp1.splitCount, 4);
assert.strictEqual(dp1.myShare, 25000);
assert.strictEqual(dp1.cardId, '1');

const dp2 = P.parseTransactions('저녁 10만원 긁었는데 내 몫은 3만원', ctx);
assert.strictEqual(dp2.length, 1);
assert.strictEqual(dp2[0].amount, 100000);
assert.strictEqual(dp2[0].myShare, 30000);

const dp3 = P.parseTransactions('저녁 10만원 긁었는데 7만원 돌려받았어', ctx);
assert.strictEqual(dp3.length, 1);
assert.strictEqual(dp3[0].amount, 100000);
assert.strictEqual(dp3[0].myShare, 30000);

// 음성 명령어 테스트 (카테고리 예산 / 전체 예산 / 월급날 시작일)
assert.deepStrictEqual(P.parseVoiceCommand('식비 예산 50만원으로 설정해줘', {}), { kind: 'setCatBudget', category: '식비', amount: 500000 });
assert.deepStrictEqual(P.parseVoiceCommand('이번 달 예산 150만원으로 설정', {}), { kind: 'setBudget', amount: 1500000 });
assert.deepStrictEqual(P.parseVoiceCommand('월급날 25일로 바꿔줘', {}), { kind: 'setMonthStartDay', day: 25 });

// 안드로이드 결제 알림(푸시/SMS) 자동 파싱 테스트
const notif1 = P.parsePaymentNotification('삼성카드', '[삼성카드] 11/29 14:22 스타벅스 4,500원 일시불 승인', ctx);
assert.strictEqual(notif1.ok, true);
assert.strictEqual(notif1.amount, 4500);
assert.strictEqual(notif1.memo, '스타벅스');
assert.strictEqual(notif1.cardId, '1');
assert.strictEqual(notif1.category, '식비');

const notif2 = P.parsePaymentNotification('현대카드', '[현대카드] 승인 120,000원 3개월 쿠팡', ctx);
assert.strictEqual(notif2.amount, 120000);
assert.strictEqual(notif2.installment, 3);
assert.strictEqual(notif2.memo, '쿠팡');
assert.strictEqual(notif2.category, '쇼핑');

const notif3 = P.parsePaymentNotification('신한카드', '[신한카드] 승인취소 15,000원 올리브영', ctx);
assert.strictEqual(notif3.isCancel, true);
assert.strictEqual(notif3.type, 'income');
assert.strictEqual(notif3.amount, 15000);

// 소비 감정(충동구매 / 잘 씀) 및 저축 목표 음성 명령 테스트
const imp = P.parseTransaction('충동구매로 옷 5만원 샀어', ctx);
assert.strictEqual(imp.mood, 'impulse');
assert.strictEqual(imp.amount, 50000);
assert.strictEqual(imp.memo, '옷');

const goodTx = P.parseTransaction('가성비 치킨 만오천원 잘 샀어', ctx);
assert.strictEqual(goodTx.mood, 'good');
assert.strictEqual(goodTx.amount, 15000);

assert.deepStrictEqual(P.parseVoiceCommand('일본 여행 100만원 목표 설정해줘', {}), { kind: 'addGoal', name: '일본 여행', target: 1000000 });

// 가족 구성원 음성 지정 테스트
const famCtx = { ...ctx, members: [{ userId: 'u1', displayName: '남편', emoji: '👨' }, { userId: 'u2', displayName: '아내', emoji: '👩' }] };
const famTx = P.parseTransaction('아내가 마트 5만원 썼어', famCtx);
assert.strictEqual(famTx.memberId, 'u2');
assert.strictEqual(famTx.memberName, '아내');
assert.strictEqual(famTx.amount, 50000);
assert.strictEqual(famTx.memo, '마트');

// 상품권 · 기프티콘 결제 테스트
const vTx = P.parseTransaction('백화점 상품권으로 신발 10만원 결제했어', ctx);
assert.strictEqual(vTx.payment, 'voucher');
assert.strictEqual(vTx.cardId, null);
assert.strictEqual(vTx.amount, 100000);
assert.strictEqual(vTx.memo, '신발');

const gTx = P.parseTransaction('스타벅스 기프티콘으로 아메리카노 4500원 사용했어', ctx);
assert.strictEqual(gTx.payment, 'gifticon');
assert.strictEqual(gTx.cardId, null);
assert.strictEqual(gTx.amount, 4500);

console.log('MULTI-TX TESTS PASSED!', JSON.stringify(multi1));
console.log('ALL TESTS PASSED!');
