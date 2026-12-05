// E2E: 실제로 익스텐션을 크롬에 올리고, zeta-ai.io 주소를 목업 페이지로 바꿔 끼워 흐름 전체를 확인한다.
// 실행: npm i -D playwright && npx playwright install chromium && node test/e2e.test.js
// 크롬 실행 파일을 직접 지정하려면: CHROME_PATH=<chrome.exe 경로> node test/e2e.test.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const fails = [];
const check = (name, ok, got) => { console.log(`${ok ? '✔' : '✘'} ${name}${ok ? '' : `  (실제: ${JSON.stringify(got)})`}`); if (!ok) fails.push(name); };
(async () => {
  const ext = path.resolve(__dirname, '..');
  let html = fs.readFileSync(ext + '/test/mock-zeta.html', 'utf8').replace(/<script src="\.\.\/src\/[^"]+"><\/script>/g, ''); // 익스텐션이 직접 주입하게
  const ctx = await chromium.launchPersistentContext(path.join(os.tmpdir(), 'ddk-profile-' + Date.now()), {
    headless: false, executablePath: process.env.CHROME_PATH || undefined,
    args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`], viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://zeta-ai.io' });
  // 실제 제타 채팅방(/rooms/…)은 메시지와 입력창을 frame.pingpong.ai 프레임 안에 그린다. 프레임 주소의 run= 은 새로고침마다 바뀐다.
  const roomShell = () => `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000"><main><iframe style="width:520px;height:880px;border:0" src="https://frame.pingpong.ai/v1/index.html#run=${Math.random().toString(16).slice(2)}&host=https%3A%2F%2Fzeta-ai.io"></iframe></main></body>`;
  await ctx.route('https://zeta-ai.io/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  const p = ctx.pages()[0] || await ctx.newPage(); await p.bringToFront();
  p.on('console', m => { if (m.type() === 'error') console.log('console error:', m.text()); });
  await p.goto('https://zeta-ai.io/ko/chats/test-room');
  await p.waitForTimeout(1500);
  const injected = await p.evaluate(() => !!document.getElementById('ddeokbap-root'));
  console.log('extension injected:', injected);
  if (!injected) { await ctx.close(); process.exit(1); }
  const sh = sel => p.locator('#ddeokbap-root').locator(sel);
  const shot = name => p.screenshot({ path: path.join(ext, 'docs', name) });

  // ===================== 🎣 떡밥 (기존 흐름) =====================
  // 대사 진행: mock의 '다음 대사' 버튼 클릭
  for (let k = 0; k < 6; k++) { await p.click('#next'); }
  await p.waitForTimeout(1200);
  await sh('button.fab').click();
  await p.waitForTimeout(300);
  const cands = await sh('.card.cand .q').allTextContents();
  console.log('candidates:', cands);
  check('떡밥 후보 3개', cands.length === 3, cands);
  check('패널 제목 "떡밥 관제탑"', (await sh('header b').textContent()) === '떡밥 관제탑', await sh('header b').textContent());
  await shot('shot-1-candidates.png');
  // 첫 후보(바다) 확정, 두번째(비밀) 확정, 세번째 무시
  await sh('.card.cand button[data-act="confirm"]').last().click(); await p.waitForTimeout(200);
  await sh('.card.cand button[data-act="confirm"]').last().click(); await p.waitForTimeout(200);
  const hooks = await sh('.card.hook .q').allTextContents();
  console.log('hooks:', hooks);
  check('떡밥 확정 2개', hooks.length === 2, hooks);
  check('살아 있는 떡밥은 🟢', (await sh('.card.hook .meta').allTextContents()).every(m => m.startsWith('🟢')));
  // 바다 재언급 → last 갱신 확인용
  await p.evaluate(() => window.__addMany(22));
  await p.waitForTimeout(3000);
  console.log('rows:', await p.locator('#log > div').count(), 'header:', await sh('header span').allTextContents());
  const metaSleep = await sh('.card.hook .meta').allTextContents();
  console.log('meta:', metaSleep);
  check('잠든 떡밥은 🟡 + 💤', metaSleep.length === 2 && metaSleep.every(m => m.startsWith('🟡') && m.includes('💤')), metaSleep);
  const banner = await sh('.banner').allTextContents();
  console.log('banner:', banner);
  check('잠든 떡밥 배너', banner.some(b => b.includes('💤 잠든 떡밥 2개')), banner);
  await shot('shot-2-sleeping.png');
  await sh('.card.hook button[data-act="pull"]').first().click();
  await p.waitForTimeout(400);
  const pulled = await p.inputValue('textarea');
  console.log('textarea:', pulled);
  check('textarea에 꺼내기 문장', pulled === '우리 전에 「다음에 바다 보러 가자.」라고 했던 거 기억나?', pulled);
  await shot('shot-3-pull.png');
  // 재언급: 캐릭터가 바다 얘기를 다시 꺼내면 잠든 상태가 풀려야 한다
  await p.evaluate(() => { const r=document.createElement('div'); r.className='c'; r.innerHTML='<p>바다 얘기 기억나? 나 아직 가고 싶어.</p>'; document.getElementById('log').appendChild(r); });
  await p.waitForTimeout(1500);
  const metaRe = await sh('.card.hook .meta').allTextContents();
  console.log('after re-mention:', metaRe);
  check('재언급 후 🟢 "마지막 언급"', metaRe.some(m => m.startsWith('🟢') && m.includes('약속') && m.includes('마지막 언급')), metaRe);
  // 리롤: 마지막 메시지 내용을 바꾸면 그 메시지에서 나온 후보만 사라져야 한다
  await p.evaluate(() => { const r=document.createElement('div'); r.className='c'; r.innerHTML='<p>나중에 너한테 보여줄게, 내 작업실.</p>'; document.getElementById('log').appendChild(r); });
  await p.waitForTimeout(1500);
  const before = await sh('.card.cand .q').allTextContents();
  console.log('cands before reroll:', before);
  await p.evaluate(() => { document.querySelector('#log > div:last-child p').textContent = '오늘은 그냥 쉬자.'; });
  await p.waitForTimeout(1500);
  const after = await sh('.card.cand .q').allTextContents();
  console.log('cands after reroll:', after);
  check('리롤 후 후보 2개 → 1개', before.length === 2 && after.length === 1, { before, after });
  await shot('shot-4-remention.png');

  // ===================== 📌 설정 → 🔴 충돌 =====================
  const fcands = await sh('.card.fcand .q').allTextContents();
  console.log('fact candidates:', fcands);
  check('설정 후보에 "고양이 · 무서워함"', fcands.some(t => t.includes('고양이 · 무서워함')), fcands);
  await sh('.card.fcand').filter({ hasText: '고양이 · 무서워함' }).locator('button[data-act="fconfirm"]').click();
  await p.waitForTimeout(300);
  const facts = await sh('.card.fact').allTextContents();
  console.log('facts:', facts.map(t => t.replace(/\s+/g, ' ').trim()));
  check('설정 확정 1개 (🟢)', facts.length === 1 && facts[0].includes('🟢'), facts);
  check('확정 전에는 충돌 없음', (await sh('.card.conflict').count()) === 0);
  // 충돌 장면: 내가 "길고양이" 얘기 → 캐릭터가 "우리 집 고양이 귀엽지?"
  await p.evaluate(() => window.__playConflict());
  await p.waitForTimeout(1500);
  const conflicts = await sh('.card.conflict .q').allTextContents();
  console.log('conflicts:', conflicts);
  check('🔴 충돌 의심 1개 (내 말 "길고양이"는 제외)', conflicts.length === 1 && conflicts[0].includes('우리 집 고양이 귀엽지?'), conflicts);
  check('설정 카드가 🔴로 바뀜', (await sh('.card.fact .meta').textContent()).startsWith('🔴'));
  check('🎣 버튼에 🔴1', (await sh('button.fab').textContent()).includes('🔴1'), await sh('button.fab').textContent());
  await sh('.panel').evaluate(el => el.scrollTop = 0);
  await shot('shot-5-conflict.png');
  // 충돌 꺼내기: 입력창에만 넣고 전송은 하지 않는다
  await p.fill('textarea', '');
  await sh('.card.conflict button[data-act="cpull"]').click();
  await p.waitForTimeout(400);
  const cpulled = await p.inputValue('textarea');
  console.log('textarea (conflict):', cpulled);
  check("충돌 꺼내기 문장 「어? 전에 '…'라고 했잖아」", cpulled === "어? 전에 '이건 비밀인데, 나 사실 고양이를 무서워해'라고 했잖아.", cpulled);
  check('메시지는 자동 전송되지 않음', (await p.locator('#log > div').count()) === 35);

  // ===================== 📋 리포트 =====================
  await sh('button[data-act="report"]').click();
  await p.waitForTimeout(500);
  const rep = await sh('.report pre').textContent();
  console.log('report:\n' + rep);
  for (const line of ['전체 상태: 🔴', '🎣 오늘 열린 떡밥: 2', '✅ 오늘 회수한 떡밥: 0', '📈 회수율 (이 방 누적): 0% (0/2)', '🟡 잠든 떡밥: 0', '📌 확정 설정: 1', '🔴 충돌 의심: 1'])
    check(`리포트: ${line}`, rep.includes(line), rep);
  // Windows 클립보드는 줄바꿈을 \r\n 으로 바꿔 저장하므로 맞춰서 비교한다.
  const clip = (await p.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
  check('리포트가 클립보드에 복사됨', clip === rep, clip);
  await sh('.panel').evaluate(el => el.scrollTop = 0);
  await shot('shot-6-report.png');
  await sh('.report button[data-act="report"]').click(); // 닫기

  // 의도된 변화: 충돌을 지우고 설정을 새 말 기준으로 갱신
  await sh('.card.conflict button[data-act="intended"]').click();
  await p.waitForTimeout(300);
  const factNow = (await sh('.card.fact .q').textContent()).replace(/\s+/g, ' ');
  console.log('after intended:', factNow);
  check('의도된 변화 → 충돌 0개', (await sh('.card.conflict').count()) === 0);
  check('설정이 "고양이 · 키움"으로 갱신, 🟢', factNow.includes('고양이 · 키움') && (await sh('.card.fact .meta').textContent()).startsWith('🟢'), factNow);

  // ===================== 저장 유지 =====================
  // 새로고침 후에도 떡밥·설정이 남는지
  await p.reload(); await p.waitForTimeout(1500); await sh('button.fab').click(); await p.waitForTimeout(300);
  const keptHooks = (await sh('.card.hook .q').allTextContents()).length;
  console.log('after reload hooks:', keptHooks);
  check('새로고침 후 떡밥 2개 유지', keptHooks === 2, keptHooks);
  check('새로고침 후 설정 1개 유지', (await sh('.card.fact').count()) === 1);
  // 회수 완료 1개 → 리포트 회수율 50%
  await sh('.card.hook button[data-act="done"]').first().click(); await p.waitForTimeout(300);
  await sh('button[data-act="report"]').click(); await p.waitForTimeout(300);
  const rep2 = await sh('.report pre').textContent();
  check('회수 완료 후 리포트: 오늘 회수 1, 회수율 50%', rep2.includes('✅ 오늘 회수한 떡밥: 1') && rep2.includes('50% (1/2)'), rep2);

  await ctx.close();

  // ===================== 실제 제타 구조: 채팅이 다른 도메인 프레임 안에 있음 =====================
  // Playwright는 deviceScaleFactor 2 에서 다른 도메인 프레임 안 요소의 클릭 좌표를 못 잡아서, 이 부분만 배율 1 로 따로 띄운다.
  const ctx2 = await chromium.launchPersistentContext(path.join(os.tmpdir(), 'ddk-profile-frame-' + Date.now()), {
    headless: false, executablePath: process.env.CHROME_PATH || undefined,
    args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`], viewport: { width: 1100, height: 900 } });
  await ctx2.route('https://zeta-ai.io/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: roomShell() }));
  await ctx2.route('https://frame.pingpong.ai/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  const q = ctx2.pages()[0] || await ctx2.newPage();
  await q.goto('https://zeta-ai.io/ko/rooms/frame-room');
  await q.waitForTimeout(2500);
  const fr = q.frameLocator('iframe');
  const fsh = sel => fr.locator('#ddeokbap-root').locator(sel);
  check('[프레임] 최상위 페이지의 🎣는 숨김', (await q.locator('#ddeokbap-root').locator('button.fab').count()) === 0);
  check('[프레임] 채팅 프레임 안에 🎣', (await fsh('button.fab').count()) === 1);
  for (let k = 0; k < 6; k++) await fr.locator('#next').click();
  await q.waitForTimeout(1500);
  await fsh('button.fab').click(); await q.waitForTimeout(300);
  const fc = await fsh('.card.cand .q').allTextContents();
  check('[프레임] 떡밥 후보 3개', fc.length === 3, fc);
  check('[프레임] 턴 수 9턴째', (await fsh('header span').textContent()) === '9턴째', await fsh('header span').textContent());
  await fsh('.card.cand button[data-act="confirm"]').last().click(); await q.waitForTimeout(300);
  await q.screenshot({ path: path.join(ext, 'docs', 'shot-7-frame.png') });
  // 새로고침하면 프레임 주소(run=)가 바뀌어도, 최상위 페이지가 알려 준 방 주소로 저장해 둔 떡밥이 남아야 한다
  await q.reload(); await q.waitForTimeout(3000);
  await fsh('button.fab').click(); await q.waitForTimeout(300);
  const fh = await fsh('.card.hook .q').allTextContents();
  check('[프레임] 새로고침 후 떡밥 1개 유지', fh.length === 1 && fh[0].includes('바다'), fh);
  await ctx2.close();
  console.log(fails.length ? `\n✘ 실패 ${fails.length}개: ${fails.join(' / ')}` : '\n✔ e2e 전부 통과');
  process.exit(fails.length ? 1 : 0);
})();
