// 채팅방마다 떡밥 노트를 따로 저장한다. chrome.storage.local 이 없으면(목업 테스트) localStorage 사용.
// room = 제타 주소의 경로 (예: /ko/rooms/…). 채팅 프레임 안에서는 최상위 페이지가 알려 준 값을 쓴다.
(function (root) {
  const hasChrome = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  const keyOf = (room) => "ddeokbap:" + room;

  async function load(room) {
    // facts: 확정 설정, fcands: 설정 후보, conflicts: 충돌 의심. 예전 버전으로 저장된 방도 빈 배열로 채워진다.
    const empty = { turn: 0, msgs: {}, candidates: [], hooks: [], facts: [], fcands: [], conflicts: [] };
    const key = keyOf(room);
    if (hasChrome) {
      const r = await chrome.storage.local.get(key);
      return Object.assign(empty, r[key] || {});
    }
    try { return Object.assign(empty, JSON.parse(localStorage.getItem(key)) || {}); } catch { return empty; }
  }

  async function save(room, state) {
    const key = keyOf(room);
    if (hasChrome) return chrome.storage.local.set({ [key]: state });
    try { localStorage.setItem(key, JSON.stringify(state)); } catch {}
  }

  // "말풍선 학습" 결과는 채팅방이 아니라 사이트 전체에 한 번만 저장한다.
  const TEACH = "ddeokbap:teach";
  async function loadTeach() {
    if (hasChrome) return (await chrome.storage.local.get(TEACH))[TEACH] || null;
    try { return JSON.parse(localStorage.getItem(TEACH)); } catch { return null; }
  }
  async function saveTeach(t) {
    if (hasChrome) return chrome.storage.local.set({ [TEACH]: t });
    try { localStorage.setItem(TEACH, JSON.stringify(t)); } catch {}
  }

  root.Ddeokbap = Object.assign(root.Ddeokbap || {}, { store: { load, save, keyOf, loadTeach, saveTeach } });
})(window);
