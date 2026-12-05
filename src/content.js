// 떡밥 회수기 content script
// 흐름: 채팅 영역 찾기 → 새 메시지 읽기 → 떡밥 후보 감지 → 유저가 확정 → 오래 잠든 떡밥 알림 → "꺼내기"로 입력창에 문장 넣기
(function () {
  const { detector, store } = window.Ddeokbap;
  const SLEEP_AFTER = 20; // 이 턴 수 동안 다시 언급되지 않으면 "잠든 떡밥"
  const ROOT_ID = "ddeokbap-root";

  let state = null;
  let room = location.pathname;
  let teach = null;
  let teaching = false;
  let open = false;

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
      if (state.msgs[i] !== undefined) state.candidates = state.candidates.filter((c) => c.from !== i);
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
    });

    render();
    if (changed) await store.save(state);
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

  function render() {
    if (!shadow || !state) return;
    const live = state.hooks.filter((h) => !h.done);
    const sleeping = live.filter((h) => state.turn - h.last >= SLEEP_AFTER);
    const done = state.hooks.filter((h) => h.done);
    const fab = `<button class="fab ${sleeping.length ? "alert" : ""}" data-act="toggle">🎣<b>${live.length}</b>${sleeping.length ? `<i>💤${sleeping.length}</i>` : ""}</button>`;
    if (!open) { shadow.querySelector(".wrap").innerHTML = fab; return; }

    const card = (x, kind) => {
      const gap = state.turn - (x.last ?? x.from);
      const zz = kind === "hook" && gap >= SLEEP_AFTER;
      return `<li class="card ${kind} ${zz ? "zz" : ""}">
        <div class="meta">${x.emoji} ${x.type} · ${esc(x.who)} · ${x.from + 1}턴${kind === "hook" ? ` · ${zz ? `💤 ${gap}턴째 잠듦` : `마지막 언급 ${gap}턴 전`}` : ""}</div>
        <div class="q">“${esc(x.quote)}”</div>
        <div class="btns">${
          kind === "cand" ? `<button data-act="confirm" data-id="${x.id}">떡밥 맞아요</button><button class="ghost" data-act="dismiss" data-id="${x.id}">아니에요</button>`
          : kind === "hook" ? `<button data-act="pull" data-id="${x.id}">꺼내기</button><button class="ghost" data-act="done" data-id="${x.id}">회수 완료</button>`
          : ""}</div></li>`;
    };

    shadow.querySelector(".wrap").innerHTML = `${fab}
      <section class="panel">
        <header><b>떡밥 회수기</b><span>${state.turn}턴째</span><button class="ghost sm" data-act="teach">${teaching ? "말풍선을 클릭하세요…" : "말풍선 학습"}</button></header>
        ${sleeping.length ? `<p class="banner">💤 잠든 떡밥 ${sleeping.length}개. ${SLEEP_AFTER}턴 넘게 아무도 꺼내지 않았어요.</p>` : ""}
        <h4>떡밥 노트 <small>${live.length}</small></h4>
        <ul>${live.sort((a, b) => a.last - b.last).map((h) => card(h, "hook")).join("") || `<li class="empty">확정한 떡밥이 아직 없어요.</li>`}</ul>
        <h4>떡밥 후보 <small>${state.candidates.length}</small><em>자동으로 찾고, 확정은 내가</em></h4>
        <ul>${state.candidates.slice(-8).reverse().map((c) => card(c, "cand")).join("") || `<li class="empty">대화가 이어지면 후보가 여기에 떠요.</li>`}</ul>
        ${done.length ? `<h4>회수 완료 <small>${done.length}</small></h4><ul>${done.slice(-5).map((d) => card(d, "done")).join("")}</ul>` : ""}
      </section>`;
  }

  async function onPanelClick(e) {
    const b = e.target.closest("button");
    if (!b) return;
    const { act, id } = b.dataset;
    if (act === "toggle") { open = !open; return render(); }
    if (act === "teach") { teaching = true; return render(); }
    if (act === "confirm") {
      const c = state.candidates.find((x) => x.id === id);
      state.candidates = state.candidates.filter((x) => x.id !== id);
      if (c) state.hooks.push({ ...c, last: c.from, done: false });
    }
    if (act === "dismiss") state.candidates = state.candidates.filter((x) => x.id !== id);
    if (act === "done") state.hooks.forEach((h) => { if (h.id === id) h.done = true; });
    if (act === "pull") { const h = state.hooks.find((x) => x.id === id); if (h) insertIntoInput(pullLine(h)); }
    await store.save(state);
    render();
  }

  function toast(msg, copy) {
    if (copy && navigator.clipboard) navigator.clipboard.writeText(copy).catch(() => {});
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
    state = await store.load();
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
    try { await scan(); } catch (e) { console.warn("[떡밥 회수기]", e); } finally { scanning = false; }
  }
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(safeScan, 700);
  })
    .observe(document.body, { childList: true, subtree: true, characterData: true });

  setInterval(async () => {
    if (location.pathname !== room) { room = location.pathname; state = null; return boot(); }
    // 안전망: 화면 변화 감지를 놓쳐도 2초에 한 번은 다시 읽는다 (바뀐 메시지가 없으면 하는 일 없음)
    if (++tick % 2 === 0) safeScan();
  }, 1000);

  boot();
})();
