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

  // ======================================================================
  // 📌 설정 노트: "이미 정해진 사실"을 찾고, 나중에 반대되는 말이 나오면 🔴 충돌 의심으로 본다.
  // ======================================================================

  // 설정 감지 규칙. 취향 규칙은 동사(re)를 찾고, 대상은 동사 바로 앞 단어에서 뽑는다.
  // 숫자 규칙은 값(value)을 정규식에서 바로 뽑는다. pol: "+" 가까워지는 쪽, "-" 멀어지는 쪽.
  const FACT_RULES = [
    { kind: "취향", pol: "+", verb: "좋아함", re: /좋아(?:해|하거든|하는데|한다|함)/ },
    { kind: "취향", pol: "+", verb: "키움", re: /키(?:워|우고\s?있|운다|우는데|움)/ },
    { kind: "취향", pol: "-", verb: "싫어함", re: /싫어(?:해|하거든|하는데|한다|함)?/ },
    { kind: "취향", pol: "-", verb: "무서워함", re: /무서워(?:해|하거든|하는데|한다|함)?|무섭거든/ },
    { kind: "취향", pol: "-", verb: "못 먹음", re: /못\s?먹(?:어|거든|는데|는다|음)/ },
    { kind: "나이", re: /(?:^|\s)(?:나|난|나는|저|전|저는|내\s?나이는?|제\s?나이는?)\s?(?:올해\s?)?(\d{1,3})\s?살/, value: (m) => `${m[1]}살` },
    { kind: "생일", re: /(?:^|\s)(?:내|제|나|난)\s?생일은?\s?(\d{1,2})\s?월\s?(\d{1,2})\s?일/, value: (m) => `${m[1]}월 ${m[2]}일` },
  ];

  // 충돌 판정 단서. 확정된 설정의 대상이 나온 구절에서 이 단서로 극성을 읽는다.
  // 위에서부터 처음 맞는 것 하나만 쓰므로 "안 무서워" 같은 부정형을 먼저 둔다.
  const POLARITY_CUES = [
    { pol: "-", verb: "안 좋아함", re: /안\s?좋아|좋아하지\s?않/ },
    { pol: "+", verb: "안 무서워함", re: /안\s?무서|무섭지\s?않|무서워하지\s?않/ },
    { pol: "+", verb: "안 싫어함", re: /안\s?싫|싫지\s?않/ },
    { pol: "-", verb: "무서워함", re: /무서워|무섭|무서운/ },
    { pol: "-", verb: "싫어함", re: /싫어|싫다|질색/ },
    { pol: "-", verb: "못 먹음", re: /못\s?먹|알레르기/ },
    { pol: "+", verb: "키움", re: /키워|키우|우리\s?집|같이\s?살/ },
    { pol: "+", verb: "좋아함", re: /좋아|귀엽|귀여워|사랑|최고|맛있/ },
  ];

  const FIRST_PERSON = /(?:^|[\s,])(?:나|난|나는|나도|저|전|저는|저도|내가|제가)(?=\s)/;
  const SECOND_PERSON = /(?:^|[\s,])(?:너|넌|너는|너도|니가|네가|너네|너희|당신)(?=\s|$)/;
  const ADVERBS = new Set(["진짜", "정말", "너무", "완전", "엄청", "좀", "많이", "제일", "가장", "사실", "되게", "아직", "아직도", "원래", "또", "다", "잘", "별로", "꽤", "특히", "요즘", "항상", "늘"]);
  const PRONOUNS = new Set(["나", "난", "나는", "나도", "저", "전", "저는", "저도", "내가", "제가", "너", "넌", "너는", "너를", "널", "그거", "이거", "저거", "그게", "이게", "그건", "이건", "뭐", "걔", "얘", "그", "이", "우리"]);
  const TARGET_JOSA = /(을|를|은|는|도|가|이랑|랑|만)$/;

  const sentencesOf = (text) => text.split(/(?<=[.!?\n])/).map((s) => s.trim()).filter(Boolean);

  // 동사 바로 앞 단어를 대상으로 뽑는다. 부사는 건너뛰고, "안"이 있으면 극성을 뒤집는다.
  function targetBefore(sentence, idx) {
    const toks = sentence.slice(0, idx).split(/[\s,]+/).filter(Boolean);
    let neg = false;
    while (toks.length) {
      const w = toks.pop().replace(/[^가-힣A-Za-z0-9]/g, "");
      if (!w) continue;
      if (w === "안") { neg = !neg; continue; }
      if (ADVERBS.has(w)) continue;
      if (w === "거" || w === "것") { const prev = toks.pop(); return prev ? { target: `${prev} 거`, neg } : null; }
      if (PRONOUNS.has(w)) return null;
      const t = w.replace(TARGET_JOSA, "");
      return t ? { target: t, neg } : null;
    }
    return null;
  }

  const factKey = (f) => (f.kind === "취향" ? `취향:${f.target}` : f.kind);

  // 메시지 하나에서 설정 후보를 뽑는다. 질문(?)이나 "나"가 없는 취향 문장은 사실로 보지 않는다.
  function detectFacts(text) {
    const found = [];
    for (const s of sentencesOf(text)) {
      if (/\?\s*$/.test(s)) continue;
      for (const rule of FACT_RULES) {
        const m = rule.re.exec(s);
        if (!m) continue;
        let fact;
        if (rule.value) {
          fact = { kind: rule.kind, target: rule.kind, value: rule.value(m) };
        } else {
          const t = targetBefore(s, m.index);
          if (!t || !FIRST_PERSON.test(s.slice(0, m.index)) || SECOND_PERSON.test(s)) continue;
          const pol = t.neg ? (rule.pol === "+" ? "-" : "+") : rule.pol;
          fact = { kind: rule.kind, target: t.target, pol, verb: t.neg ? `안 ${rule.verb}` : rule.verb };
        }
        fact.quote = s.slice(0, 80);
        if (!found.some((f) => factKey(f) === factKey(fact))) found.push(fact);
      }
    }
    return found;
  }

  // 확정된 설정(fact)과 반대되는 말이 text 안에 있는지. 있으면 { quote, pol, verb } 또는 { quote, value }.
  function conflictOf(text, fact) {
    if (fact.kind !== "취향") {
      const other = detectFacts(text).find((f) => f.kind === fact.kind && f.value !== fact.value);
      return other ? { quote: other.quote, value: other.value } : null;
    }
    for (const s of sentencesOf(text)) {
      if (!s.includes(fact.target) || SECOND_PERSON.test(s)) continue;
      // "고양이는 무서운데 강아지는 좋아" 처럼 한 문장에 두 대상이 있을 수 있어 구절 단위로 본다.
      for (const clause of s.split(/(?:데|지만|,)\s/)) {
        if (!clause.includes(fact.target)) continue;
        const cue = POLARITY_CUES.find((c) => c.re.test(clause));
        if (cue && cue.pol !== fact.pol) return { quote: s.slice(0, 80), pol: cue.pol, verb: cue.verb };
      }
    }
    return null;
  }

  const api = { detect, mentions, keywordsOf, RULES, detectFacts, conflictOf, factKey, FACT_RULES, POLARITY_CUES };
  if (typeof module !== "undefined") module.exports = api;
  else root.Ddeokbap = Object.assign(root.Ddeokbap || {}, { detector: api });
})(typeof window !== "undefined" ? window : globalThis);
