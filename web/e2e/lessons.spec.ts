import { test, expect } from '@playwright/test';
for (const width of [1440, 820, 355]) test(`lesson library at ${width}`, async ({page}) => {
  await page.setViewportSize({width,height: width === 355 ? 680 : 900});
  await page.goto('/#lesson-library');
  await expect(page.getByRole('heading',{name:'Lesson library'})).toBeVisible();
  await expect(page.getByText(/No lessons have been published/)).toBeVisible();
  await expect(page.getByRole('link',{name:/Open lesson designer/})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('intercepted revisions keep withdrawal and launch separate', async ({page}) => {
 const row = {id:'sample',revision:1,title:'Sample',tags:['Nibiru'],guide:'Deck',variants:['Line'],requirements:[123],missing:[],length:22,sha256:'a'.repeat(64),withdrawn:false,successor:null};
 await page.route('**/generated/lessons/index.json', route => route.fulfill({json:{format:'ygolesson-index',version:1,lessons:[row,{...row,revision:2,withdrawn:true}]}}));
 await page.goto('/#lesson-library');
 await expect(page.getByText('Withdrawn')).toBeVisible();
 await page.getByText('Older revisions').click();
 await expect(page.getByRole('link',{name:'Open lesson',exact:true})).toHaveAttribute('href','ygolesson://open/sample?revision=1');
});
test('download remains available when external app launch is blocked', async ({page}) => {
 const row = {id:'sample',revision:1,title:'Sample',tags:[],guide:'Deck',starters:['Named starter'],interactions:[],deck:'Deck',variants:[],requirements:[123],missing:[],length:5,sha256:'a'.repeat(64),withdrawn:false,successor:null};
 await page.route('**/generated/lessons/index.json', route => route.fulfill({json:{format:'ygolesson-index',version:1,lessons:[row]}}));
 await page.route('**/generated/lessons/sample/1.ygolesson', route => route.fulfill({body:'draft',contentType:'application/octet-stream'}));
 await page.goto('/#lesson-library');
 await page.getByLabel('Search lessons').fill('Named starter');
 await expect(page.getByText('Sample',{exact:true})).toBeVisible();
 await page.evaluate(() => document.addEventListener('click', event => { const link = (event.target as Element).closest('a'); if (link?.href.startsWith('ygolesson:')) event.preventDefault(); }));
 await page.getByRole('link',{name:'Open lesson',exact:true}).click();
 const download = page.waitForEvent('download');
 await page.getByRole('link',{name:'Download lesson',exact:true}).click();
 expect((await download).suggestedFilename()).toBe('1.ygolesson');
});
