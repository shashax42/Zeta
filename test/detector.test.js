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
console.log("detector: 모든 테스트 통과 ✔", hook.keywords);
