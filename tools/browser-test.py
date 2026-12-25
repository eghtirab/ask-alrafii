"""Real browser acceptance test. Run where Chromium is installed."""
import subprocess, time, os, re
def strip(s):return re.sub(r"[\u064b-\u065f\u0670]", "", s)
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
server=subprocess.Popen(['python','-m','http.server','8765','--bind','127.0.0.1'],cwd=root,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
 time.sleep(.5)
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
  context=browser.new_context(viewport={'width':393,'height':852},device_scale_factor=1)
  page=context.new_page();errors=[];external=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('request',lambda r:external.append(r.url) if not r.url.startswith('http://127.0.0.1:8765/') else None)
  page.goto('http://127.0.0.1:8765/',wait_until='domcontentloaded')
  page.wait_for_function("!document.querySelector('#go').disabled",timeout=90000)
  page.locator('#q').fill('لماذا أشعر بالوحدة رغم وجود الكثير من الناس حولي؟')
  page.locator('#go').click()
  page.wait_for_function("!document.querySelector('#go').disabled",timeout=30000)
  cards=page.locator('.card');assert 1<=cards.count()<=5
  assert 'شعور بالوحدة والعزلة حتى مع الناس' in strip(page.locator('#out').inner_text())
  cards.first.locator('button:has-text("السياق")').click()
  page.locator('.nearby .current').wait_for()
  cards.first.get_by_role('button',name='الفصل كاملًا').click()
  page.locator('.chapter-highlight').wait_for()
  assert len(page.locator('.chapter-reader').first.inner_text())>len(page.locator('.chapter-highlight').first.inner_text())
  cards.first.locator('.refine').click();page.wait_for_function("!document.querySelector('#go').disabled",timeout=30000)
  assert 'استكشاف المعنى' in page.locator('#meta').inner_text()
  page.wait_for_function("document.querySelector('#offline-status').textContent.includes('محفوظة')",timeout=90000)
  context.set_offline(True);page.reload(wait_until='domcontentloaded')
  page.wait_for_function("!document.querySelector('#go').disabled",timeout=90000)
  page.locator('#q').fill('أخشى الأقدار حين أخافها مع أن الرجاء يجعلها بعيدة عني')
  page.locator('#go').click();page.wait_for_function("!document.querySelector('#go').disabled",timeout=30000)
  assert 'والإنسان حين يرجو الأقدار' in strip(page.locator('#out').inner_text())
  assert not errors,errors;assert not external,external
  page.screenshot(path='/tmp/rafii-mobile-v3.png',full_page=True)
  print('PASS: full mobile UI, refinement, offline reload/search, no external requests.')
  browser.close()
finally:server.terminate()
