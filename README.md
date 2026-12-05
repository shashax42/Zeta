# 🎣 떡밥 회수기 for zeta

> 지나간 대화를 요약하는 대신, **아직 끝나지 않은 이야기**를 붙잡아 두는 크롬 익스텐션

긴 대화에서 캐릭터가 지나가듯 한 약속("다음에 바다 보러 가자"), 털어놓은 비밀, 흘린 복선은 금방 묻힙니다. 유저도 잊고, 캐릭터도 잊습니다.
떡밥 회수기는 이런 문장을 **후보로 표시**하고, 유저가 **떡밥으로 확정**하면 계속 지켜보다가, 20턴 넘게 아무도 꺼내지 않으면 **💤 잠든 떡밥**으로 알려 줍니다. **꺼내기**를 누르면 그 떡밥을 다시 꺼내는 문장이 입력창에 들어갑니다. 보내기는 유저가 직접 누릅니다.

![잠든 떡밥 알림](docs/shot-2-sleeping.png)

## 설치

1. 이 저장소를 내려받습니다. `git clone https://github.com/shashax42/Zeta.git` 또는 Code → Download ZIP 후 압축 해제
2. 크롬 주소창에 `chrome://extensions` 입력
3. 오른쪽 위 **개발자 모드** 켜기
4. **압축해제된 확장 프로그램을 로드합니다** → 이 폴더(`manifest.json`이 있는 폴더) 선택
5. https://zeta-ai.io 에서 채팅방에 들어가면 오른쪽 아래에 🎣 버튼이 생깁니다.

## 사용법

| 동작 | 설명 |
|---|---|
| 🎣 버튼 | 패널 열기/닫기. 숫자는 살아 있는 떡밥 수, 💤는 잠든 떡밥 수 |
| 떡밥 후보 → **떡밥 맞아요** | 자동으로 찾은 후보를 떡밥 노트로 확정 |
| 떡밥 후보 → **아니에요** | 후보 버리기 |
| **꺼내기** | 떡밥을 다시 꺼내는 문장을 입력창에 넣기 (전송은 직접) |
| **회수 완료** | 이야기 안에서 회수된 떡밥을 정리 |
| **말풍선 학습** | 채팅을 잘못 읽을 때, 누르고 말풍선 하나를 클릭하면 그 목록을 채팅으로 기억 |

## 구조

```
manifest.json        MV3, zeta-ai.io 에서만 동작, 권한은 storage 하나
src/detector.js      떡밥 감지 규칙 (순수 함수, DOM 없음 → node로 테스트)
src/store.js         채팅방(URL)별 떡밥 노트 저장 (chrome.storage.local)
src/content.js       채팅 영역 찾기 → 새 메시지 읽기 → 패널 그리기 → 입력창에 넣기
src/panel.css        패널 스타일 (Shadow DOM 안에서만 적용)
test/detector.test.js  감지 규칙 단위 테스트
test/e2e.test.js       익스텐션을 실제로 크롬에 올려 목업 채팅에서 전체 흐름 확인
test/mock-zeta.html    테스트용 채팅 목업
```

흐름: `MutationObserver`가 화면 변화 감지 → 0.7초 뒤 `scan()` → 메시지 자리별 해시로 새·바뀐 메시지만 처리 → `detector.detect()`로 후보 생성 → 확정된 떡밥은 `detector.mentions()`로 재언급 추적 → `render()`

## 테스트

```bash
node test/detector.test.js                 # 감지 규칙
npm i -D playwright && npx playwright install chromium
node test/e2e.test.js                      # 후보 감지 → 확정 → 💤 → 꺼내기 → 재언급 → 리롤 → 새로고침 후 유지
```

## 고치기 쉬운 곳

- 잠드는 기준 턴 수: `src/content.js` 의 `SLEEP_AFTER`
- 새 떡밥 종류 추가: `src/detector.js` 의 `RULES` 배열에 `{ type, emoji, re }` 한 줄
- 꺼내기 문장: `src/content.js` 의 `pullLine()`

## 개인정보

대화 내용은 브라우저의 `chrome.storage.local`에만 저장되고, 어떤 서버로도 보내지 않습니다. 네트워크 요청이 없습니다.

## 한계

- 규칙 기반 감지라 은유적인 복선은 놓칠 수 있습니다. 그래서 자동 감지는 "후보"로만 올리고 확정은 사람이 합니다.
- 제타의 화면 구조가 바뀌면 자동 추정이 틀릴 수 있습니다. 그때는 **말풍선 학습**으로 다시 알려 주면 됩니다.
