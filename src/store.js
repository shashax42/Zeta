// 채팅방(URL 경로)마다 떡밥 노트를 따로 저장한다. chrome.storage.local 이 없으면(목업 테스트) localStorage 사용.
(function (root) {
  const hasChrome = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  const keyOf = () => "ddeokbap:" + location.pathname;

  async function load() {
    // facts: 확정 설정, fcands: 설정 후보, conflicts: 충돌 의심. 예전 버전으로 저장된 방도 빈 배열로 채워진다.
    const empty = { turn: 0, msgs: {}, candidates: [], hooks: [], facts: [], fcands: [], conflicts: [] };
    if (hasChrome) {
      const r = await chrome.storage.local.get(keyOf());
      return Object.assign(empty, r[keyOf()] || {});
    }
    try { return Object.assign(empty, JSON.parse(localStorage.getItem(keyOf())) || {}); } catch { return empty; }
  }

  async function save(state) {
    if (hasChrome) return chrome.storage.local.set({ [keyOf()]: state });
    try { localStorage.setItem(keyOf(), JSON.stringify(state)); } catch {}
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
