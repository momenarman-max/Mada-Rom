const {chromium}=require('@playwright/test');
const {pathToFileURL}=require('node:url');
const path=require('node:path'), assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({args:['--use-fake-device-for-media-stream']});
 try{
   const page=await browser.newPage({permissions:[],offline:true,serviceWorkers:'block'});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto(pathToFileURL(path.resolve('docs/Angle-Study-10.html')).href);
   const groups=require('../../docs/Angle-Study-10.json');
   let count=0;
   for(const width of [360,1080]){
     await page.setViewportSize({width,height:845});
     for(const [i,g] of groups.entries()){
       await page.selectOption('#group',String(i));
       assert.equal(await page.locator('#joint option').count(),Object.keys(g.data).length);
       for(const [id,data] of Object.entries(g.data)){
         await page.selectOption('#joint',id);
         assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
         assert.equal(await page.locator('.bar').count(),Object.keys(data).length);
         const label=await page.locator('main').innerText();
         assert.ok(!/undefined|NaN|INSERT_DATA/.test(label));
         assert.ok(label.includes(data.guard.maximum.toFixed(2)+'°'));
         count++;
       }
     }
     await page.selectOption('#group','0');
     await page.screenshot({path:'.tools/study10/report'+width+'.png'});
   }
   assert.deepEqual(errors,[]);
   console.log(count,'filter/viewport combinations verified');
 } finally {await browser.close()}
})()
