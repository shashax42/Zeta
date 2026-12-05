// 떡밥 관제탑 content script
// 흐름: 채팅 영역 찾기 → 새 메시지 읽기 → 떡밥·설정 후보 감지 → 유저가 확정
//       → 🟡 잠든 떡밥 / 🔴 설정 충돌 의심 표시 → "꺼내기"로 입력창에 문장 넣기 → 📋 운영 리포트
(function () {
  // 실제 제타 채팅방은 메시지와 입력창을 frame.pingpong.ai 프레임(iframe) 안에 그린다.
  // 그래서 (a) 제타 최상위 페이지 와 (b) 제타 안에 들어 있는 그 채팅 프레임, 두 곳에서만 동작한다.
  const ZETA_ORIGIN = "https://zeta-ai.io";
  const CHAT_ORIGIN = "https://frame.pingpong.ai";
  const IN_CHAT_FRAME = location.origin === CHAT_ORIGIN;
  if (IN_CHAT_FRAME && ![...(location.ancestorOrigins || [])].includes(ZETA_ORIGIN)) return; // 다른 사이트에 붙은 프레임은 무시
  if (!IN_CHAT_FRAME && window !== window.top) return;
  const chatFrame = () => (IN_CHAT_FRAME ? null : document.querySelector(`iframe[src^="${CHAT_ORIGIN}/"]`));

  const { detector, store, report } = window.Ddeokbap;
  const SLEEP_AFTER = 20; // 이 턴 수 동안 다시 언급되지 않으면 "잠든 떡밥"
  const ROOT_ID = "ddeokbap-root";

  let state = null;
  // 방(저장 단위) = 제타 주소의 경로. 채팅 프레임 주소에는 방 정보가 없어서, 최상위 페이지가 알려 줄 때까지 기다린다.
  let room = IN_CHAT_FRAME ? null : location.pathname;
  let teach = null;
  let teaching = false;
  let open = false;
  let reportOpen = false;

  // ---------- 1. 채팅 영역 찾기 ----------
  // 제타의 클래스 이름은 빌드마다 바뀔 수 있어서 클래스에 기대지 않는다.
  // (a) 유저가 "말풍선 학습"으로 알려 준 경로가 있으면 그걸 쓰고
  // (b) 없으면 "글자가 들어 있는 자식이 많이 반복되는 요소"를 채팅 목록으로 추정한다.
  function cssPath(el) {
    const parts = [];
    while (el && el !== document.body) {
      const tag = el.tagName.toLowerCase();
      const same = [...el.parentElement.children].filter((c) => c.tagName === el.tagName);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(el) + 1})` : tag);
      el = el.parentElement;
    }
    return "body > " + parts.join(" > ");
  }

  function guessContainer() {
    let best = null, bestScore = 0;
    for (const el of document.querySelectorAll("main div, main ul, main ol, body div, body ul")) {
      if (el.closest("#" + ROOT_ID) || el.children.length < 3) continue;
      const kids = [...el.children];
      const texts = kids.map((k) => (k.innerText || "").trim()).filter((t) => t.length >= 2);
      if (texts.length < 3 || texts.length / kids.length < 0.6) continue;
      if (kids.filter((k) => k.tagName === "A" || k.querySelector(":scope > a")).length > kids.length / 2) continue; // 카드 목록 제외
      const avg = texts.reduce((s, t) => s + t.length, 0) / texts.length;
      if (avg < 4) continue;
      const score = texts.length * Math.min(avg, 200);
      if (score > bestScore) { best = el; bestScore = score; }
    }
    return best;
  }

  // 한 번 찾은 채팅 목록은 화면에 남아 있는 동안 계속 쓴다. (짧은 대사가 이어져도 추정이 흔들리지 않게)
  let lastBox = null;
  function findChat() {
    if (teach && teach.path) {
      const el = document.querySelector(teach.path);
      if (el) return el;
    }
    if (lastBox && document.contains(lastBox)) return lastBox;
    return (lastBox = guessContainer());
  }

  // 오른쪽에 붙어 있으면 내가 보낸 말, 왼쪽이면 캐릭터 대사로 본다.
  function speakerOf(row, container) {
    const c = container.getBoundingClientRect();
    let widest = row, w = 0;
    row.querySelectorAll("*").forEach((n) => {
      const r = n.getBoundingClientRect();
      if ((n.innerText || "").trim().length > 1 && r.width > w && r.width < c.width * 0.95) { widest = n; w = r.width; }
    });
    const r = widest.getBoundingClientRect();
    return r.left + r.width / 2 > c.left + c.width * 0.6 ? "나" : "캐릭터";
  }

  // ---------- 2. 새 메시지 읽기 ----------
  const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };

  async function scan() {
    if (!state) return;
    if (chatFrame()) return render(); // 채팅이 프레임 안에 있으면 프레임 쪽이 읽는다
    const box = findChat();
    if (!box) return render();
    const rows = [...box.children].filter((r) => !r.closest("#" + ROOT_ID));
    let changed = false;

    rows.forEach((row, i) => {
      const text = (row.innerText || "").trim();
      if (text.length < 2) return;
      const h = hash(text);
      if (state.msgs[i] === h) return;

      // 같은 자리의 메시지가 바뀌었다 = 리롤 또는 답변이 아직 스트리밍 중. 그 메시지에서 나온 "후보"만 지운다.
      if (state.msgs[i] !== undefined) {
        state.candidates = state.candidates.filter((c) => c.from !== i);
        state.fcands = state.fcands.filter((c) => c.from !== i);
        state.conflicts = state.conflicts.filter((c) => c.from !== i);
      }
      state.msgs[i] = h;
      state.turn = Math.max(state.turn, i + 1);
      changed = true;

      const who = speakerOf(row, box);
      for (const d of detector.detect(text)) {
        const dup = [...state.candidates, ...state.hooks].some((x) => x.quote === d.quote);
        if (!dup) state.candidates.push({ ...d, who, from: i, id: `${i}-${h}-${d.type}` });
      }
      // 확정된 떡밥이 다시 나왔는지 확인
      for (const hk of state.hooks) {
        if (!hk.done && i > hk.from && detector.mentions(text, hk.keywords)) hk.last = Math.max(hk.last, i);
      }
      // 📌 설정 후보: 이미 확정된 설정과 같은 대상이면 후보로 올리지 않는다 (반대 말이면 아래 충돌 검사가 잡는다)
      for (const f of detector.detectFacts(text)) {
        const key = detector.factKey(f);
        const dup = [...state.facts, ...state.fcands].some((x) => detector.factKey(x) === key);
        if (!dup) state.fcands.push({ ...f, who, from: i, id: `f${i}-${h}-${key}` });
      }
      // 🔴 확정된 설정과 반대되는 말이 나왔는지
      for (const f of state.facts) checkConflict(f, i, text, who);
    });

    render();
    if (changed) await store.save(room, state);
  }

  // 같은 사람이 나중에 한 말만 본다. (내가 "길고양이 봤어"라고 한 건 캐릭터 설정과 무관)
  function checkConflict(f, i, text, who) {
    if (i <= f.from || who !== f.who) return;
    if (state.conflicts.some((c) => c.factId === f.id && c.from === i)) return;
    const c = detector.conflictOf(text, f);
    if (c) state.conflicts.push({ ...c, factId: f.id, from: i, who, id: `c${f.id}-${i}` });
  }

  // 설정을 확정한 순간, 이미 화면에 있는 뒤쪽 메시지도 한 번 훑어 본다.
  function checkConflictsOnScreen(f) {
    const box = findChat();
    if (!box) return;
    [...box.children].filter((r) => !r.closest("#" + ROOT_ID)).forEach((row, i) => {
      const text = (row.innerText || "").trim();
      if (text.length >= 2) checkConflict(f, i, text, speakerOf(row, box));
    });
  }

  // ---------- 3. 입력창에 문장 넣기 (전송은 유저가 직접) ----------
  function insertIntoInput(text) {
    const inputs = [...document.querySelectorAll("textarea, [contenteditable='true']")]
      .filter((el) => !el.closest("#" + ROOT_ID) && el.offsetParent !== null);
    const input = inputs.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
    if (!input) return toast("입력창을 찾지 못했어요. 문장을 복사해 둘게요.", text);
    input.focus();
    if (input.tagName === "TEXTAREA") {
      // React가 관리하는 입력창은 value만 바꾸면 무시된다. 원래 setter를 부르고 input 이벤트를 보내야 반영된다.
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(input, input.value ? input.value + " " + text : text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      document.execCommand("insertText", false, text);
    }
    toast("입력창에 넣었어요. 다듬어서 직접 보내 주세요.");
  }

  const pullLine = (hk) =>
    hk.type === "비밀" ? `(조심스럽게) 그때 말해 준 비밀 말이야… 「${hk.quote}」 아직 그대로야?`
    : hk.type === "복선" ? `그러고 보니 전에 「${hk.quote}」라고 했잖아. 이제는 말해 줄 수 있어?`
    : `우리 전에 「${hk.quote}」라고 했던 거 기억나?`;

  // 🔴 충돌 카드의 "꺼내기" 문장. f = 확정된 설정, c = 충돌한 말
  const conflictLine = (f, c) => `어? 전에 '${f.quote.replace(/[.!?\s]+$/, "")}'라고 했잖아.`;

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const ta = document.createElement("textarea");
    ta.value = text;
    shadow.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }

  // ---------- 4. 패널 UI (Shadow DOM으로 제타 화면 스타일과 섞이지 않게) ----------
  let shadow;
  function mount() {
    if (document.getElementById(ROOT_ID)) return;
    const host = document.createElement("div");
    host.id = ROOT_ID;
    document.body.appendChild(host);
    shadow = host.attachShadow({ mode: "open" });
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = typeof chrome !== "undefined" && chrome.runtime?.getURL ? chrome.runtime.getURL("src/panel.css") : "../src/panel.css";
    shadow.appendChild(css);
    const wrap = document.createElement("div");
    wrap.className = "wrap";
    shadow.appendChild(wrap);
    shadow.addEventListener("click", onPanelClick);
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  // 상태 표시: 🟢 살아 있음 / 🟡 잠듦 / 🔴 충돌 의심
  const STATUS = { live: "🟢", sleep: "🟡", conflict: "🔴" };
  const factLabel = (f) => (f.kind === "취향" ? `${f.target} · ${f.verb}` : `${f.kind} · ${f.value}`);
  const reportOf = () => report.reportText(state, { sleepAfter: SLEEP_AFTER });

  function render() {
    if (!shadow || !state) return;
    if (chatFrame()) { shadow.querySelector(".wrap").innerHTML = ""; return; } // 🎣 버튼은 채팅 프레임 안에만 하나
    const live = state.hooks.filter((h) => !h.done);
    const sleeping = live.filter((h) => state.turn - h.last >= SLEEP_AFTER);
    const done = state.hooks.filter((h) => h.done);
    const conflicts = state.conflicts;
    const fab = `<button class="fab ${sleeping.length || conflicts.length ? "alert" : ""}" data-act="toggle">🎣<b>${live.length}</b>${sleeping.length ? `<i>💤${sleeping.length}</i>` : ""}${conflicts.length ? `<i class="red">🔴${conflicts.length}</i>` : ""}</button>`;
    if (!open) { shadow.querySelector(".wrap").innerHTML = fab; return; }

    const card = (x, kind) => {
      const gap = state.turn - (x.last ?? x.from);
      const zz = kind === "hook" && gap >= SLEEP_AFTER;
      return `<li class="card ${kind} ${zz ? "zz" : ""}">
        <div class="meta">${kind === "hook" ? `${zz ? STATUS.sleep : STATUS.live} ` : ""}${x.emoji} ${x.type} · ${esc(x.who)} · ${x.from + 1}턴${kind === "hook" ? ` · ${zz ? `💤 ${gap}턴째 잠듦` : `마지막 언급 ${gap}턴 전`}` : ""}</div>
        <div class="q">“${esc(x.quote)}”</div>
        <div class="btns">${
          kind === "cand" ? `<button data-act="confirm" data-id="${x.id}">떡밥 맞아요</button><button class="ghost" data-act="dismiss" data-id="${x.id}">아니에요</button>`
          : kind === "hook" ? `<button data-act="pull" data-id="${x.id}">꺼내기</button><button class="ghost" data-act="done" data-id="${x.id}">회수 완료</button>`
          : ""}</div></li>`;
    };

    // 📌 설정 카드 (확정 fact / 후보 fcand) 와 🔴 충돌 카드
    const factCard = (f, kind) => {
      const red = kind === "fact" && conflicts.some((c) => c.factId === f.id);
      return `<li class="card ${kind} ${red ? "red" : ""}">
        <div class="meta">${kind === "fact" ? `${red ? STATUS.conflict : STATUS.live} ` : ""}📌 ${f.kind} · ${esc(f.who)} · ${f.from + 1}턴</div>
        <div class="q"><b>${esc(factLabel(f))}</b> “${esc(f.quote)}”</div>
        <div class="btns">${kind === "fcand"
          ? `<button data-act="fconfirm" data-id="${f.id}">설정 맞아요</button><button class="ghost" data-act="fdismiss" data-id="${f.id}">아니에요</button>`
          : `<button class="ghost" data-act="fdelete" data-id="${f.id}">지우기</button>`}</div></li>`;
    };
    const conflictCard = (c) => {
      const f = state.facts.find((x) => x.id === c.factId);
      if (!f) return "";
      return `<li class="card conflict">
        <div class="meta">${STATUS.conflict} 충돌 의심 · ${esc(c.who)} · ${c.from + 1}턴 · 📌 ${esc(factLabel(f))}</div>
        <div class="q">“${esc(c.quote)}”</div>
        <div class="was">전에: “${esc(f.quote)}”</div>
        <div class="btns"><button data-act="cpull" data-id="${c.id}">꺼내기</button><button class="ghost" data-act="intended" data-id="${c.id}">의도된 변화예요</button></div></li>`;
    };

    shadow.querySelector(".wrap").innerHTML = `${fab}
      <section class="panel">
        <header><b>떡밥 관제탑</b><span>${state.turn}턴째</span><button class="ghost sm" data-act="report">📋 리포트</button><button class="ghost sm" data-act="teach">${teaching ? "말풍선을 클릭하세요…" : "말풍선 학습"}</button></header>
        <p class="legend">${STATUS.live} 살아 있음 · ${STATUS.sleep} 잠듦 · ${STATUS.conflict} 충돌 의심</p>
        ${sleeping.length ? `<p class="banner">💤 잠든 떡밥 ${sleeping.length}개. ${SLEEP_AFTER}턴 넘게 아무도 꺼내지 않았어요.</p>` : ""}
        ${conflicts.length ? `<p class="banner red">🔴 설정 충돌 의심 ${conflicts.length}개. 확정한 설정과 반대되는 말이 나왔어요.</p>` : ""}
        ${reportOpen ? `<div class="report"><pre>${esc(reportOf())}</pre><div class="btns"><button data-act="copyReport">복사</button><button class="ghost" data-act="report">닫기</button></div></div>` : ""}
        ${conflicts.length ? `<h4>🔴 충돌 의심 <small>${conflicts.length}</small><em>판단은 내가</em></h4><ul>${conflicts.map(conflictCard).join("")}</ul>` : ""}
        <h4>떡밥 노트 <small>${live.length}</small></h4>
        <ul>${live.sort((a, b) => a.last - b.last).map((h) => card(h, "hook")).join("") || `<li class="empty">확정한 떡밥이 아직 없어요.</li>`}</ul>
        <h4>떡밥 후보 <small>${state.candidates.length}</small><em>자동으로 찾고, 확정은 내가</em></h4>
        <ul>${state.candidates.slice(-8).reverse().map((c) => card(c, "cand")).join("") || `<li class="empty">대화가 이어지면 후보가 여기에 떠요.</li>`}</ul>
        <h4>📌 설정 노트 <small>${state.facts.length}</small></h4>
        <ul>${state.facts.map((f) => factCard(f, "fact")).join("") || `<li class="empty">확정한 설정이 아직 없어요.</li>`}</ul>
        <h4>📌 설정 후보 <small>${state.fcands.length}</small><em>이미 정해진 사실</em></h4>
        <ul>${state.fcands.slice(-8).reverse().map((f) => factCard(f, "fcand")).join("") || `<li class="empty">“나 ~ 좋아해”, “N살” 같은 말이 나오면 떠요.</li>`}</ul>
        ${done.length ? `<h4>회수 완료 <small>${done.length}</small></h4><ul>${done.slice(-5).map((d) => card(d, "done")).join("")}</ul>` : ""}
      </section>`;
  }

  async function onPanelClick(e) {
    const b = e.target.closest("button");
    if (!b) return;
    const { act, id } = b.dataset;
    if (act === "toggle") { open = !open; return render(); }
    if (act === "teach") { teaching = true; return render(); }
    if (act === "report") {
      reportOpen = !reportOpen;
      render();
      if (reportOpen) toast((await copyText(reportOf())) ? "리포트를 클립보드에 복사했어요." : "복사하지 못했어요. 카드에서 직접 골라 주세요.");
      return;
    }
    if (act === "copyReport") return toast((await copyText(reportOf())) ? "리포트를 클립보드에 복사했어요." : "복사하지 못했어요.");
    // 🎣 떡밥
    if (act === "confirm") {
      const c = state.candidates.find((x) => x.id === id);
      state.candidates = state.candidates.filter((x) => x.id !== id);
      if (c) state.hooks.push({ ...c, last: c.from, done: false, openedAt: Date.now() });
    }
    if (act === "dismiss") state.candidates = state.candidates.filter((x) => x.id !== id);
    if (act === "done") state.hooks.forEach((h) => { if (h.id === id) { h.done = true; h.doneAt = Date.now(); } });
    if (act === "pull") { const h = state.hooks.find((x) => x.id === id); if (h) insertIntoInput(pullLine(h)); }
    // 📌 설정
    if (act === "fconfirm") {
      const f = state.fcands.find((x) => x.id === id);
      state.fcands = state.fcands.filter((x) => x.id !== id);
      if (f) { state.facts.push({ ...f, confirmedAt: Date.now() }); checkConflictsOnScreen(f); }
    }
    if (act === "fdismiss") state.fcands = state.fcands.filter((x) => x.id !== id);
    if (act === "fdelete") {
      state.facts = state.facts.filter((x) => x.id !== id);
      state.conflicts = state.conflicts.filter((c) => c.factId !== id);
    }
    // 🔴 충돌
    if (act === "cpull") {
      const c = state.conflicts.find((x) => x.id === id);
      const f = c && state.facts.find((x) => x.id === c.factId);
      if (f) insertIntoInput(conflictLine(f, c));
    }
    if (act === "intended") {
      // 의도된 변화: 충돌을 지우고, 설정을 새 말 기준으로 바꾼다.
      const c = state.conflicts.find((x) => x.id === id);
      const f = c && state.facts.find((x) => x.id === c.factId);
      if (f) {
        if (c.value) f.value = c.value;
        else { f.pol = c.pol; f.verb = c.verb; }
        Object.assign(f, { quote: c.quote, from: c.from, changedAt: Date.now() });
        state.conflicts = state.conflicts.filter((x) => x.factId !== f.id);
      }
    }
    await store.save(room, state);
    render();
  }

  function toast(msg, copy) {
    if (copy && navigator.clipboard) navigator.clipboard.writeText(copy).catch(() => {});
    shadow.querySelectorAll(".toast").forEach((old) => old.remove()); // 알림이 겹쳐 보이지 않게
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = msg;
    shadow.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  // ---------- 5. 말풍선 학습: 자동 추정이 틀릴 때, 말풍선 하나만 클릭하면 그 목록을 채팅으로 기억 ----------
  document.addEventListener("click", async (e) => {
    if (!teaching || e.composedPath().some((n) => n.id === ROOT_ID)) return;
    e.preventDefault();
    e.stopPropagation();
    let row = e.target;
    // 같은 태그의 형제가 3개 이상 있는 첫 조상을 "한 줄(메시지)"로 본다.
    while (row && row.parentElement && [...row.parentElement.children].filter((c) => c.tagName === row.tagName).length < 3) row = row.parentElement;
    teaching = false;
    if (!row || !row.parentElement) return toast("채팅 목록을 찾지 못했어요. 다른 말풍선을 눌러 주세요.");
    teach = { path: cssPath(row.parentElement) };
    await store.saveTeach(teach);
    state.msgs = {};
    lastBox = null;
    toast("채팅 목록을 기억했어요.");
    scan();
  }, true);

  // ---------- 6. 시작 + 채팅방 이동 감지(SPA) ----------
  async function boot() {
    if (!room) return; // 채팅 프레임: 방 주소를 아직 못 받음
    state = await store.load(room);
    state.msgs = state.msgs || {};
    teach = await store.loadTeach();
    mount();
    scan();
  }

  let timer = null;
  let tick = 0;
  // 메시지가 스트리밍되는 동안 매번 읽지 않도록, 변화가 생기면 0.7초에 한 번만 읽는다.
  // 스캔이 겹치지 않게 한 번에 하나만 돌린다.
  let scanning = false;
  async function safeScan() {
    if (scanning) return;
    scanning = true;
    try { await scan(); } catch (e) { console.warn("[떡밥 관제탑]", e); } finally { scanning = false; }
  }
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(safeScan, 700);
  })
    .observe(document.body, { childList: true, subtree: true, characterData: true });

  // 최상위 페이지 → 채팅 프레임: "지금 방은 /ko/rooms/…" 라고 알려 준다. (프레임 주소는 새로고침마다 바뀜)
  function tellFrameRoom() {
    const f = chatFrame();
    if (f && f.contentWindow) f.contentWindow.postMessage({ ddeokbap: "room", room: location.pathname }, CHAT_ORIGIN);
  }
  if (IN_CHAT_FRAME) {
    window.addEventListener("message", (e) => {
      if (e.origin !== ZETA_ORIGIN || !e.data || e.data.ddeokbap !== "room" || e.data.room === room) return;
      room = e.data.room;
      state = null;
      boot();
    });
  }

  setInterval(async () => {
    if (!IN_CHAT_FRAME) {
      tellFrameRoom();
      if (location.pathname !== room) { room = location.pathname; state = null; return boot(); }
    }
    // 안전망: 화면 변화 감지를 놓쳐도 2초에 한 번은 다시 읽는다 (바뀐 메시지가 없으면 하는 일 없음)
    if (++tick % 2 === 0) safeScan();
  }, 1000);

  boot();
  tellFrameRoom();
})();
