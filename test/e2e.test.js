// E2E: 실제로 익스텐션을 크롬에 올리고, zeta-ai.io 주소를 목업 페이지로 바꿔 끼워 흐름 전체를 확인한다.
// 실행: npm i -D playwright && npx playwright install chromium && node test/e2e.test.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const ext = path.resolve(__dirname, '..');
  let html = fs.readFileSync(ext + '/test/mock-zeta.html', 'utf8').replace(/<script src="\.\.\/src\/[^"]+"><\/script>/g, ''); // 익스텐션이 직접 주입하게
  const ctx = await chromium.launchPersistentContext('/tmp/ddk-profile-' + Date.now(), {
    headless: false, args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`], viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route('https://zeta-ai.io/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  const p = ctx.pages()[0] || await ctx.newPage(); await p.bringToFront();
  p.on('console', m => { if (m.type() === 'error') console.log('console error:', m.text()); });
  await p.goto('https://zeta-ai.io/ko/chats/test-room');
  await p.waitForTimeout(1500);
  const injected = await p.evaluate(() => !!document.getElementById('ddeokbap-root'));
  console.log('extension injected:', injected);
  if (!injected) { await ctx.close(); process.exit(1); }
  const sh = sel => p.locator('#ddeokbap-root').locator(sel);
  // 대사 진행: mock의 '다음 대사' 버튼 클릭
  for (let k = 0; k < 6; k++) { await p.click('#next'); }
  await p.waitForTimeout(1200);
  await sh('button.fab').click();
  await p.waitForTimeout(300);
  const cands = await sh('.card.cand .q').allTextContents();
  console.log('candidates:', cands);
  await p.screenshot({ path: path.join(ext, 'docs/shot-1-candidates.png') });
  // 첫 후보(바다) 확정, 두번째(비밀) 확정, 세번째 무시
  await sh('.card.cand button[data-act="confirm"]').last().click(); await p.waitForTimeout(200);
  await sh('.card.cand button[data-act="confirm"]').last().click(); await p.waitForTimeout(200);
  console.log('hooks:', await sh('.card.hook .q').allTextContents());
  // 바다 재언급 → last 갱신 확인용
  await p.evaluate(() => window.__addMany(22));
  await p.waitForTimeout(3000);
  console.log('rows:', await p.locator('#log > div').count(), 'header:', await sh('header span').allTextContents());
  console.log('meta:', await sh('.card.hook .meta').allTextContents());
  console.log('banner:', await sh('.banner').allTextContents());
  await p.screenshot({ path: path.join(ext, 'docs/shot-2-sleeping.png') });
  await sh('.card.hook button[data-act="pull"]').first().click();
  await p.waitForTimeout(400);
  console.log('textarea:', await p.inputValue('textarea'));
  await p.screenshot({ path: path.join(ext, 'docs/shot-3-pull.png') });
  // 재언급: 캐릭터가 바다 얘기를 다시 꺼내면 잠든 상태가 풀려야 한다
  await p.evaluate(() => { const r=document.createElement('div'); r.className='c'; r.innerHTML='<p>바다 얘기 기억나? 나 아직 가고 싶어.</p>'; document.getElementById('log').appendChild(r); });
  await p.waitForTimeout(1500);
  console.log('after re-mention:', await sh('.card.hook .meta').allTextContents());
  // 리롤: 마지막 메시지 내용을 바꾸면 그 메시지에서 나온 후보만 사라져야 한다
  await p.evaluate(() => { const r=document.createElement('div'); r.className='c'; r.innerHTML='<p>나중에 너한테 보여줄게, 내 작업실.</p>'; document.getElementById('log').appendChild(r); });
  await p.waitForTimeout(1500);
  console.log('cands before reroll:', await sh('.card.cand .q').allTextContents());
  await p.evaluate(() => { document.querySelector('#log > div:last-child p').textContent = '오늘은 그냥 쉬자.'; });
  await p.waitForTimeout(1500);
  console.log('cands after reroll:', await sh('.card.cand .q').allTextContents());
  await p.screenshot({ path: path.join(ext, 'docs/shot-4-remention.png') });
  // 저장 유지: 새로고침 후에도 떡밥이 남는지
  await p.reload(); await p.waitForTimeout(1500); await sh('button.fab').click(); await p.waitForTimeout(300);
  console.log('after reload hooks:', (await sh('.card.hook .q').allTextContents()).length);
  await ctx.close();
})();
