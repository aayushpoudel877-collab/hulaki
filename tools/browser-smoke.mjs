import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
const port = 4173
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port)], {stdio:'inherit'})
const base = 'http://127.0.0.1:'+port
const out = 'artifacts/browser'
const report = []
let browser
try {
  await mkdir(out,{recursive:true})
  for(let i=0;i<60;i++) {
    try {if((await fetch(base)).ok) break} catch {}
    if(i===59) throw Error('Preview server did not start')
    await new Promise(r=>setTimeout(r,500))
  }
  browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:960,height:540}})
  await page.goto(base)
  await page.getByRole('heading',{name:'Hulaki',exact:true}).waitFor()
  await page.screenshot({path:out+'/menu.png'})
  await page.close()
  // Urban mode: render an actual street, accelerate, brake and enter/exit the vehicle.
  const urban=await browser.newPage({viewport:{width:1280,height:720}})
  const urbanErrors=[]
  urban.on('pageerror',e=>urbanErrors.push(e.message));urban.on('console',m=>{if(m.type()==='error')urbanErrors.push(m.text())})
  try{
    await urban.goto(base+'/?fly=phewa&mode=city&q=low&steady&weather=clear',{waitUntil:'domcontentloaded'})
    await urban.locator('#city-hud').waitFor({state:'visible',timeout:180000})
    await urban.waitForFunction(()=>window.city?.traffic?.length>0&&window.city?.player?.modelReady===true&&window.e?.r?.info.render.calls>0,{},{timeout:90000})
    await urban.screenshot({path:out+'/city-driving.png',timeout:90000})
    await urban.keyboard.press('c');await urban.waitForFunction(()=>window.city.cameraMode===1,{}, {timeout:30000})
    await urban.keyboard.press('c');await urban.waitForFunction(()=>window.city.cameraMode===2,{}, {timeout:30000})
    await urban.screenshot({path:out+'/city-dash.png',timeout:90000})
    await urban.keyboard.press('c');await urban.waitForFunction(()=>window.city.cameraMode===0,{}, {timeout:30000})
    await urban.keyboard.press('h');await urban.waitForFunction(()=>document.body.classList.contains('clean-view'))
    await urban.keyboard.press('h')
    await urban.locator('#atlas-toggle').click();await urban.locator('#city-atlas').waitFor({state:'visible'});await urban.locator('#atlas-destination').selectOption('1');await urban.locator('#atlas-close').click();await urban.waitForFunction(()=>document.getElementById('route-status').textContent.includes('Hallan Chowk'),{}, {timeout:30000})
    const start=await urban.evaluate(()=>window.city.pos.toArray())
    await urban.keyboard.down('w')
    try{await urban.waitForFunction(start=>Math.hypot(window.city.pos.x-start[0],window.city.pos.z-start[2])>.35,start,{timeout:90000})}finally{await urban.keyboard.up('w')}
    await urban.waitForFunction(()=>window.city.rpm>=850&&Number.isFinite(window.city.speed)&&document.getElementById('city-gear').textContent.length>0,{},{timeout:30000})
    await urban.keyboard.down('Space')
    try{await urban.waitForFunction(()=>Math.abs(window.city.speed)<.4,{},{timeout:60000})}finally{await urban.keyboard.up('Space')}
    await urban.keyboard.press('f')
    await urban.waitForFunction(()=>window.city.driving===false,{},{timeout:30000})
    await urban.screenshot({path:out+'/city-on-foot.png',timeout:90000})
    await urban.keyboard.press('f')
    await urban.waitForFunction(()=>window.city.driving===true,{},{timeout:30000})
    report.push({region:'city',traffic:await urban.evaluate(()=>window.city.traffic.length),movement:true,licensedCar:true,gearAndRpm:true,enterExit:true,cameras:true,captureHud:true,satelliteAtlas:true,errors:urbanErrors})
  }catch(error){report.push({region:'city',failure:String(error),errors:urbanErrors});await urban.screenshot({path:out+'/city-failure.png',timeout:15000}).catch(()=>{})}
  finally{await urban.close()}
  for(const region of (process.argv.includes('--city-only')?[]:['phewa','bhaktapur','kagbeni','langtang','khumbu'])) {
    const p=await browser.newPage({viewport:{width:960,height:540}})
    const errors=[]
    p.on('pageerror',err=>errors.push(err.message))
    p.on('console',msg=>{if(msg.type()==='error') errors.push(msg.text())})
    try {
      await p.goto(base+'/?fly='+region+'&q=low&steady'+'&mode=story&skipintro&weather=clear',{waitUntil:'domcontentloaded'})
      await p.locator('#hud').waitFor({state:'visible',timeout:180000})
      await p.waitForFunction(()=>window.e?.r?.info.render.calls>0,{},{timeout:90000})
      if(region==='phewa'){
        await p.waitForFunction(()=>window.walker?.person?.group?.getObjectByName('head')!==undefined,{},{timeout:90000})
        const start=await p.evaluate(()=>window.walker.pos.toArray())
        await p.keyboard.down('w')
        try{await p.waitForFunction(start=>Math.hypot(window.walker.pos.x-start[0],window.walker.pos.z-start[2])>.15,start,{timeout:90000})}
        finally{await p.keyboard.up('w')}
      }
      const info=await p.evaluate(()=>({drawCalls:window.e.r.info.render.calls,triangles:window.e.r.info.render.triangles,frameMs:window.e.ms,water:window.w.group.getObjectByName('Mapped lakes and rivers')?.children.length??0}))
      await p.screenshot({path:out+'/'+region+'.png',timeout:90000})
      // Deterministic interaction QA: stage the courier near the recipient to verify UI,
      // saved delivery and chapter transitions without automating the entire hiking route.
      await p.evaluate(()=>{const [x,z]=window.campaign.chapter.route.goal;window.walker.pos.x=x+2;window.walker.pos.z=z})
      await p.locator('#interact').waitFor({state:'visible',timeout:90000})
      await p.locator('#interact').click()
      await p.locator('#dialogue').waitFor({state:'visible',timeout:30000})
      await p.screenshot({path:out+'/'+region+'-letter.png',timeout:90000})
      await p.locator('#dialogue-actions button').first().click()
      await p.locator('#dialogue-actions button').first().click()
      const delivered=await p.evaluate(()=>JSON.parse(localStorage.getItem('hulaki-campaign-v1')).completed)
      if(delivered!==['phewa','bhaktapur','kagbeni','langtang','khumbu'].indexOf(region)+1)throw Error('Delivery was not saved')
      report.push({region,...info,delivered,errors})
      console.log(region,info,errors)
      if(errors.length) throw Error(region+': '+errors.join('; '))
    } catch(error) {
      report.push({region,failure:String(error),errors})
      await p.screenshot({path:out+'/'+region+'-failure.png',timeout:15000}).catch(()=>{})
    } finally {await p.close()}
  }
  if(report.some(r=>r.failure||r.errors?.length)) throw Error('One or more regional checks failed; see artifact.')
} finally {
  await writeFile(out+'/report.json',JSON.stringify(report,null,2)).catch(()=>{})
  await browser?.close()
  server.kill()
}
