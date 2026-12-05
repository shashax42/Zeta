// 떡밥 감지기: 메시지 한 개를 받아 "떡밥 후보"를 돌려주는 순수 함수 모음.
// DOM이나 chrome API를 쓰지 않아서 node로 바로 테스트할 수 있다. (test/detector.test.js)

(function (root) {
  // 규칙은 일부러 단순한 정규식으로 둔다. 확신하지 못하면 "후보"로만 올리고, 확정은 유저가 한다.
  const RULES = [
    { type: "약속", emoji: "🤙",
      re: /(다음에|나중에|언젠가|다음번에|조만간|내일|모레|주말에|이번\s?주|다음\s?주)[^.!?\n]{0,30}?(하자|가자|먹자|보자|놀자|해\s?줄게|할게|갈게|줄게|알려\s?줄게|보여\s?줄게|데려갈게)/ },
    { type: "약속", emoji: "🤙", re: /약속(할게|해|이야|한 거|했잖아)/ },
    { type: "비밀", emoji: "🤫", re: /(비밀이|비밀인데|아무한테도|너한테만|말 못 했|말 안 했|숨기고 있|숨겨 왔)/ },
    { type: "복선", emoji: "🔮", re: /(언젠가 알게|아직은 말할 수 없|아직 말 못|때가 되면|나중에 말해\s?줄게|사실은 말이야|모르는 게 나아)/ },
  ];

  const JOSA = /(에서|으로|한테|에게|께서|까지|부터|처럼|보다|이랑|랑|은|는|이|가|을|를|에|로|와|과|도|만|의|야|아)$/;
  const STOP = new Set(["다음", "나중", "언젠가", "다음번", "조만간", "내일", "모레", "주말", "우리", "정말", "진짜", "그냥", "너한테만", "약속", "아무한테도", "비밀", "사실", "아직", "때가", "되면", "이건", "그건", "저건", "말할", "나는", "너는"]);
  // 동사·어미로 끝나는 말은 키워드에서 뺀다 (보러, 가자, 줄게, 싶어 ...)
  const VERBISH = /(러|자|게|어|요|고|서|면|네|지|해|했|까|래|데|며)$/;

  // 문장 하나만 잘라낸다. (떡밥 카드에 보여 줄 짧은 인용)
  function sentenceAround(text, index) {
    const start = Math.max(text.lastIndexOf(".", index), text.lastIndexOf("!", index), text.lastIndexOf("?", index), text.lastIndexOf("\n", index)) + 1;
    const ends = [".", "!", "?", "\n"].map((c) => text.indexOf(c, index)).filter((i) => i >= 0);
    const end = ends.length ? Math.min(...ends) + 1 : text.length;
    return text.slice(start, end).trim().slice(0, 80);
  }

  // 나중에 "이 떡밥이 다시 언급됐나"를 확인할 때 쓰는 키워드. 조사를 떼고 긴 단어 3개만 남긴다.
  function keywordsOf(sentence) {
    const words = (sentence.match(/[가-힣A-Za-z0-9]{2,}/g) || [])
      .map((w) => w.replace(JOSA, ""))
      .filter((w) => w.length >= 2 && !STOP.has(w) && !VERBISH.test(w));
    return [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, 3);
  }

  function detect(text) {
    const found = [];
    for (const rule of RULES) {
      const m = rule.re.exec(text);
      if (!m) continue;
      const quote = sentenceAround(text, m.index);
      if (found.some((f) => f.quote === quote)) continue; // 같은 문장은 한 번만
      found.push({ type: rule.type, emoji: rule.emoji, quote, keywords: keywordsOf(quote) });
    }
    return found;
  }

  // 새 메시지가 기존 떡밥을 다시 건드렸는지: 키워드 중 하나라도 나오면 "언급됨"
  function mentions(text, keywords) {
    return keywords.some((k) => k.length >= 2 && text.includes(k));
  }

  const api = { detect, mentions, keywordsOf, RULES };
  if (typeof module !== "undefined") module.exports = api;
  else root.Ddeokbap = Object.assign(root.Ddeokbap || {}, { detector: api });
})(typeof window !== "undefined" ? window : globalThis);
