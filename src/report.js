// 📋 오늘의 이야기 운영 리포트: 저장된 상태(state)만 보고 "장애 리포트" 형식 글을 만든다.
// DOM이나 chrome API를 쓰지 않아서 node로 바로 테스트할 수 있다. (test/detector.test.js)
(function (root) {
  const dayOf = (ts) => new Date(ts).toDateString();
  const ymd = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  // 리포트에 들어가는 숫자들. 항목을 추가하려면 여기와 아래 ROWS 에 한 줄씩.
  function stats(state, { now = Date.now(), sleepAfter = 20 } = {}) {
    const hooks = state.hooks || [];
    const today = (ts) => !!ts && dayOf(ts) === dayOf(now);
    const live = hooks.filter((h) => !h.done);
    const done = hooks.filter((h) => h.done);
    return {
      openedToday: hooks.filter((h) => today(h.openedAt)).length,
      closedToday: done.filter((h) => today(h.doneAt)).length,
      done: done.length,
      total: hooks.length,
      rate: hooks.length ? Math.round((done.length / hooks.length) * 100) : 0,
      sleeping: live.filter((h) => state.turn - h.last >= sleepAfter),
      facts: (state.facts || []).length,
      conflicts: state.conflicts || [],
    };
  }

  const ROWS = [
    ["🎣 오늘 열린 떡밥", (s) => s.openedToday],
    ["✅ 오늘 회수한 떡밥", (s) => s.closedToday],
    ["📈 회수율 (이 방 누적)", (s) => `${s.rate}% (${s.done}/${s.total})`],
    ["🟡 잠든 떡밥", (s) => s.sleeping.length],
    ["📌 확정 설정", (s) => s.facts],
    ["🔴 충돌 의심", (s) => s.conflicts.length],
  ];

  function reportText(state, opts = {}) {
    const now = opts.now ?? Date.now();
    const s = stats(state, { ...opts, now });
    const level = s.conflicts.length ? "🔴 주의 — 설정 충돌 의심" : s.sleeping.length ? "🟡 관찰 — 잠든 떡밥 있음" : "🟢 정상";
    const facts = state.facts || [];
    const actions = [
      ...s.conflicts.map((c) => {
        const f = facts.find((x) => x.id === c.factId);
        return `- 🔴 ${f ? f.target : "설정"}: 「${f ? f.quote : "?"}」 ↔ 「${c.quote}」 → 확인 필요`;
      }),
      ...s.sleeping.map((h) => `- 🟡 「${h.quote}」 ${state.turn - h.last}턴째 잠듦 → 꺼내기 권장`),
    ];
    return [
      `📋 오늘의 이야기 운영 리포트 (${ymd(now)})`,
      `전체 상태: ${level}`,
      "────────────",
      ...ROWS.map(([label, get]) => `${label}: ${get(s)}`),
      "────────────",
      "조치 필요",
      ...(actions.length ? actions : ["- 없음"]),
    ].join("\n");
  }

  const api = { stats, reportText, ROWS };
  if (typeof module !== "undefined") module.exports = api;
  else root.Ddeokbap = Object.assign(root.Ddeokbap || {}, { report: api });
})(typeof window !== "undefined" ? window : globalThis);
