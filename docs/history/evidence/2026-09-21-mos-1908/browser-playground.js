const observations = [];
const observe = async (step) => observations.push({step, ...await page.eval(`() => {
  const paper = document.querySelector('.MuiDrawer-paper.open');
  const active = document.activeElement;
  return {
    heading: paper?.querySelector('h1,h2')?.textContent ?? null,
    activeTag: active?.tagName,
    activeText: active?.textContent?.trim().slice(0,70),
    activeLabel: active?.getAttribute('aria-label'),
    activeId: active?.id,
    headingFocused: !!paper && active === paper.querySelector('h1,h2'),
    inside: !!paper && paper.contains(active),
    role: paper?.getAttribute('role'),
    modal: paper?.getAttribute('aria-modal'),
    count: document.querySelectorAll('.MuiDrawer-paper').length,
    triggerFocused: active === document.querySelector('#storybook-root > .App > button'),
  };
}`)});
await page.open('http://localhost:10051/iframe.html?id=components-drawers--playground&viewMode=story');
await page.wait('#storybook-root > .App > button');
await page.click('#storybook-root > .App > button');
await page.wait('.MuiDrawer-paper.open h1');
await page.wait(400);
await observe('pointer-open');
await page.press('Tab');
await observe('tab-after-open');
await page.fill('#foo-input', 'keep-focus');
await page.wait(300);
await observe('edit-does-not-steal-focus');
await page.click('.MuiDrawer-paper.open button[aria-label="Open new form"]');
await page.wait(600);
await observe('nested-open');
await page.click('.MuiDrawer-paper.open button[aria-label="Cancel"]');
await page.wait(600);
await observe('nested-close');
await page.click('.MuiDrawer-paper.open button[aria-label="Cancel"]');
await page.wait(600);
await observe('outer-close');
await page.press('Enter');
await page.wait(600);
await observe('keyboard-reopen');
await page.press('Escape');
await page.wait(400);
await observe('escape-separate-MOS-1905');
await page.click('.MuiDrawer-paper.open button[aria-label="Cancel"]');
await page.wait(600);
await observe('final-close');
console.log(JSON.stringify({url:'http://localhost:10051/iframe.html?id=components-drawers--playground&viewMode=story',observations},null,2));
