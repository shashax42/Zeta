// 실행: node test/detector.test.js
const assert = require("assert");
const { detect, mentions } = require("../src/detector.js");

const cases = [
  ["다음에 바다 보러 가자. 너랑 꼭 가 보고 싶어.", "약속"],
  ["이건 비밀인데, 나 사실 고양이를 무서워해.", "비밀"],
  ["아직은 말할 수 없어. 때가 되면 알려줄게.", "복선"],
  ["약속할게. 절대 혼자 두지 않을 거야.", "약속"],
];
for (const [text, type] of cases) {
  const r = detect(text);
  assert.ok(r.length >= 1, `감지 실패: ${text}`);
  assert.strictEqual(r[0].type, type, `${text} → ${r[0].type}`);
}
// 떡밥이 아닌 평범한 대사는 비어 있어야 한다
assert.deepStrictEqual(detect("오늘 날씨 좋네. 밥은 먹었어?"), []);
// 키워드로 재언급 확인
const [hook] = detect("다음에 바다 보러 가자.");
assert.ok(hook.keywords.includes("바다"), JSON.stringify(hook.keywords));
assert.ok(mentions("바다 생각나서 연락했어", hook.keywords));
assert.ok(!mentions("오늘 회사 너무 바빴어", hook.keywords));
console.log("detector: 떡밥 테스트 통과 ✔", hook.keywords);

// ---------- 📌 설정 감지 ----------
const { detectFacts, conflictOf } = require("../src/detector.js");
const fact = (text) => { const r = detectFacts(text); assert.strictEqual(r.length, 1, `설정 1개여야 함: ${text} → ${JSON.stringify(r)}`); return r[0]; };
const factCases = [
  ["이건 비밀인데, 나 사실 고양이를 무서워해.", { kind: "취향", target: "고양이", pol: "-" }],
  ["나 고양이 키워.", { kind: "취향", target: "고양이", pol: "+" }],
  ["나 당근 싫어해.", { kind: "취향", target: "당근", pol: "-" }],
  ["나 오이 못 먹어.", { kind: "취향", target: "오이", pol: "-" }],
  ["나 매운 거 못 먹어.", { kind: "취향", target: "매운 거", pol: "-" }],
  ["나 당근 안 좋아해.", { kind: "취향", target: "당근", pol: "-" }], // "안"은 극성을 뒤집는다
  ["나 22살이야.", { kind: "나이", value: "22살" }],
  ["내 생일은 3월 14일이야.", { kind: "생일", value: "3월 14일" }],
];
for (const [text, want] of factCases) {
  const f = fact(text);
  for (const k of Object.keys(want)) assert.strictEqual(f[k], want[k], `${text} → ${k}=${f[k]}`);
}

// ---------- 📌 오탐 나면 안 되는 평범한 문장 ----------
for (const text of [
  "오늘 날씨 좋네. 밥은 먹었어?", "오늘 날씨 좋아.", "그 영화 진짜 무서워.", "너 고양이 좋아해?", "나 무서워",
  "동생은 10살이야.", "엄마 생일은 5월 8일이야.", "좋아!! 진짜 가는 거다", "다음에 바다 보러 가자.", "피곤하면 일찍 자",
]) assert.deepStrictEqual(detectFacts(text), [], `오탐: ${text}`);

// ---------- 🔴 극성 충돌 ----------
const cat = fact("이건 비밀인데, 나 사실 고양이를 무서워해.");
for (const text of ["우리 집 고양이 귀엽지? 어제도 같이 잤어.", "나 고양이 좋아해", "나 고양이 안 무서워"]) {
  const c = conflictOf(text, cat);
  assert.ok(c && c.pol === "+", `충돌이어야 함: ${text} → ${JSON.stringify(c)}`);
}
assert.strictEqual(conflictOf("당근 좋아해 원래", fact("나 당근 싫어해.")).pol, "+", "싫어해 ↔ 좋아해");
// 충돌이 아니어야 하는 말: 같은 극성 / 대상 없음 / 상대에게 묻는 말 / 다른 대상의 긍정
for (const text of ["고양이는 아직도 무서워.", "강아지 귀엽지?", "너 고양이 좋아해?", "고양이는 무서운데 강아지는 좋아", "오늘 퇴근길에 길고양이 봤어"])
  assert.strictEqual(conflictOf(text, cat), null, `충돌 아님: ${text}`);

// ---------- 🔴 숫자 충돌 ----------
const age = fact("나 22살이야.");
assert.strictEqual(conflictOf("나 25살이야", age).value, "25살");
assert.strictEqual(conflictOf("나 22살 맞아", age), null);
assert.strictEqual(conflictOf("동생은 10살이야", age), null);
const bday = fact("내 생일은 3월 14일이야.");
assert.strictEqual(conflictOf("내 생일은 4월 1일이야", bday).value, "4월 1일");
assert.strictEqual(conflictOf("엄마 생일은 4월 1일이야", bday), null);
console.log("detector: 설정·충돌 테스트 통과 ✔");

// ---------- 📋 운영 리포트 ----------
const { stats, reportText } = require("../src/report.js");
const now = new Date(2026, 11, 5, 21, 0).getTime(), yesterday = now - 86400000;
const state = {
  turn: 40,
  hooks: [
    { quote: "다음에 바다 보러 가자.", last: 5, done: false, openedAt: now },            // 오늘 열림, 35턴째 잠듦
    { quote: "때가 되면 알려줄게.", last: 30, done: false, openedAt: now },              // 오늘 열림, 살아 있음
    { quote: "약속할게.", last: 2, done: true, openedAt: yesterday, doneAt: now },     // 어제 열고 오늘 회수
  ],
  facts: [{ id: "f1", kind: "취향", target: "고양이", quote: "나 고양이 무서워해." }],
  conflicts: [{ factId: "f1", quote: "우리 집 고양이 귀엽지?" }],
};
const s = stats(state, { now, sleepAfter: 20 });
assert.deepStrictEqual([s.openedToday, s.closedToday, s.rate, s.sleeping.length, s.facts, s.conflicts.length], [2, 1, 33, 1, 1, 1]);
const text = reportText(state, { now, sleepAfter: 20 });
for (const line of ["(2026-12-05)", "전체 상태: 🔴", "🎣 오늘 열린 떡밥: 2", "✅ 오늘 회수한 떡밥: 1", "33% (1/3)", "🟡 잠든 떡밥: 1", "📌 확정 설정: 1", "🔴 충돌 의심: 1", "「다음에 바다 보러 가자.」 35턴째 잠듦"])
  assert.ok(text.includes(line), `리포트에 "${line}" 없음:\n${text}`);
assert.ok(reportText({ turn: 0, hooks: [] }, { now }).includes("전체 상태: 🟢 정상"));
console.log("report: 리포트 테스트 통과 ✔");
