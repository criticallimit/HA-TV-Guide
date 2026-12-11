const serveLogo=require('./logo-fixtures.cjs');
/* Perceived startup and save latency with deliberately delayed guide responses. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium,webkit}=require('playwright');
const root=path.resolve('custom_components/tv_guide/frontend');
const countryOptions=Object.entries(JSON.parse(fs.readFileSync(path.join(root,'../countries.json'),'utf8'))).map(([code,item])=>({code,name:item.name,language:item.language}));
const spainChannels=JSON.parse(fs.readFileSync(path.join(root,'../catalogs/channels_es.json'),'utf8')).channels;
const polandChannels=JSON.parse(fs.readFileSync(path.join(root,'../catalogs/channels_pl.json'),'utf8')).channels;
const italyChannels=JSON.parse(fs.readFileSync(path.join(root,'../catalogs/channels_it.json'),'utf8')).channels;
const engine=process.env.TVG_ENGINE||'chromium';
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(serveLogo(url,res))return;
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html');res.end('<style>body{margin:0}</style>');return;}
  const file=path.resolve(root,url.pathname.slice('/tv_guide/frontend/'.length));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',({'.js':'application/javascript','.svg':'image/svg+xml','.ttf':'font/ttf'})[path.extname(file)]||'text/plain');res.end(fs.readFileSync(file));
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const browser=await({chromium,webkit}[engine]).launch({headless:true,...(process.env.TVG_BROWSER_PATH?{executablePath:process.env.TVG_BROWSER_PATH}:{})});
  const errors=[],failures=[];
  async function mount(scenario){
    const page=await browser.newPage({viewport:{width:1100,height:1000},timezoneId:'Europe/Berlin'});
    page.on('pageerror',e=>errors.push(e.message));page.on('crash',()=>errors.push('Page crashed'));
    await page.goto(base);await page.clock.setFixedTime(new Date('2026-10-14T18:00:00Z'));
    if(scenario==='new-language') {
      await page.route('**/translations.js?*',route=>route.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(root,'app/translations.js'),'utf8').replace('export const translations = {','export const translations = {"pt":{"Einstellungen":"Ajustes"},').replace('export const languageRegistry = {','export const languageRegistry = {"pt":{"name":"Português"},')}));
    }
    await page.addScriptTag({url:base+'/tv_guide/frontend/'+(scenario==='panel'?'tv-guide-panel.js':'tv-guide-card.js'),type:'module'});
    await page.evaluate(({scenario,countryOptions,italyChannels,spainChannels,polandChannels})=>{
      if(scenario==='new-country')countryOptions.push({code:'zz',name:'New country',language:'en'});
      const now=Date.now();
      window.settings={country:'de',language:'de',default_view:'now',theme_mode:'auto',columns_desktop:5,max_channels:0,refresh_minutes:180,notification_service:'persistent_notification.create'};
      const channels=['a','b'].map((id,index)=>({id,name:'Station '+id,source_country:'de',country_name:'Deutschland',logo_normalized_light:'/tv_guide/logo/logos/channels/de/ard-light.svg',logo_normalized_dark:'/tv_guide/logo/logos/channels/de/ard-dark.svg',programs:Array.from({length:7},(_,i)=>({id:id+i,title:'Programme '+id+i,start:new Date(now+(i+(index===0&&scenario!=='cache-contiguous'?2:0))*3600000).toISOString(),end:new Date(now+(i+1+(index===0&&scenario!=='cache-contiguous'?2:0))*3600000).toISOString()}))}));
      window.model={revision:'ux',country:'de',channels,main_channel_ids:['a','b'],custom_channel_ids:['a','b'],ui:{...settings},refresh_running:false};
      if(scenario==='compact'){model.channels.push({...channels[0],id:'de:a',source_channel_id:'a'});model.custom_channel_ids=['de:a'];}
      if(scenario==='personal'){
        channels.forEach(ch=>{ch.id='de:'+ch.id;ch.source_country='de';});
        channels.push({...structuredClone(channels[0]),id:'at:a',name:'Austria station',source_country:'at',country_name:'Österreich'});
        model.main_channel_ids=['de:a','de:b'];model.custom_channel_ids=['de:a'];
      }
      if(scenario==='italy'||scenario==='spain'||scenario==='poland'){
        const spanish=scenario==='spain',polish=scenario==='poland',country=polish?'pl':spanish?'es':'it',catalog=polish?polandChannels:spanish?spainChannels:italyChannels;
        Object.assign(settings,{country,language:country});
        const template=structuredClone(channels[1]);
        channels.splice(0,channels.length,...catalog.map(channel=>({...template,id:channel.id,name:channel.name,source_country:country,country_name:polish?'Polska':spanish?'España':'Italia',logo_normalized_light:'/tv_guide/logo/logos/channels/'+country+'/'+channel.id+'-light.svg',logo_normalized_dark:'/tv_guide/logo/logos/channels/'+country+'/'+channel.id+'-dark.svg'})));
        Object.assign(model,{country,ui:{...settings},main_channel_ids:channels.map(c=>c.id),custom_channel_ids:channels.map(c=>c.id)});
      }
      window.savedReads=0;window.order=scenario==='personal'?['de:a']:['a','b'];window.countries=['de'];window.settingsSaved=false;window.resetSaved=false;
      window.delayGuide=scenario.startsWith('cache');window.guideRequests=[];window.heldGuides=[];window.holdGuides=false;window.holdSettings=false;window.settingsPosts=0;window.notifications=[];window.holdNotification=false;window.holdSettingsReads=false;
      if(scenario.startsWith('cache'))sessionStorage.setItem('tv-guide-first-paint-v2',JSON.stringify({version:2,at:now-60000,guide:{...structuredClone(model),_preview:true}}));
      window.preparation=scenario==='preparation'?{installation_id:'ux-first',first_install:true,complete:false,logos:{completed:1,total:2,running:true,ready:false,error:false},programmes:{ready:true,running:false,sources_completed:1,error:false}}:{complete:true};
      window.hass={language:'de',themes:{darkMode:true,themes:{}},services:{tv_guide:{guide_request:{}},notify:{mobile_app_test:{}}},async callService(domain,service,payload){notifications.push({domain,service,payload});if(holdNotification)await new Promise(resolve=>window.releaseNotification=resolve);},async callWS(message){
        if(message.service==='get_ui_settings')return {response:structuredClone(settings)};
        if(message.service==='get_saved_programmes'){savedReads++;if(scenario==='saved-read')await new Promise(resolve=>window.releaseSaved=resolve);return {response:{bookmarks:[],reminders:[]}};}
        if(message.service==='get_preparation_status')return {response:structuredClone(preparation)};
        if(message.service!=='guide_request')throw Error('Unexpected UX service');
        const {endpoint,method,body}=message.service_data;
        if(endpoint==='settings'){
          if(method==='POST'){settingsPosts++;if(scenario==='held-settings'||holdSettings)await new Promise(resolve=>window.releaseSave=resolve);if(window.failSave)throw Error('Save failed');Object.assign(settings,body);model.ui={...settings};if(scenario==='switching'){model.country=settings.country;model.channels.forEach(ch=>ch.name=settings.country+' station '+ch.id);}settingsSaved=true;delayGuide=true;return {response:{ok:true,settings:structuredClone(settings)}};}
          if(holdSettingsReads)await new Promise(resolve=>window.releaseSettingsRead=resolve);
          if(window.failSettingsRead)throw Error('Settings unavailable');
          return {response:{...structuredClone(settings),...(scenario==='xmltv-menu'?{country_choices:countryOptions}:{countries:countryOptions})}};
        }
        if(endpoint==='personal-channels'){
          if(scenario==='personal'){
            if(method==='POST'){
              order=[...body.order];countries=[...body.countries];model.custom_channel_ids=[...order];
              return {response:{ok:true,order:[...order],countries:[...countries]}};
            }
            return {response:{channels:structuredClone(channels),order:[...order],countries:[...countries],supported_countries:[{code:'de',name:'Deutschland'},{code:'at',name:'Österreich'}]}};
          }
          if(method==='POST'){if(scenario==='held-channels')await new Promise(resolve=>window.releaseSave=resolve);if(window.failSave)throw Error('Save failed');order=['a'];resetSaved=true;delayGuide=true;return {response:{ok:true,order,countries:['de']}};}
          return {response:{channels:structuredClone(channels),order:[...order],countries:['de'],supported_countries:[{code:'de',name:'Deutschland'}]}};
        }
        if(endpoint!=='guide')throw Error('Unexpected UX endpoint');
        guideRequests.push(message.service_data);
        if(window.failGuide)throw Error('Guide unavailable');
        if(scenario==='switching'){
          const response=structuredClone(model);
          if(holdGuides)return new Promise(resolve=>heldGuides.push(()=>resolve({response})));
          return {response};
        }
        if(delayGuide)await new Promise(resolve=>window.releaseGuide=resolve);
        if(scenario==='compact'){
          const response=structuredClone(model);response.programme_sets={a:response.channels[0].programs,b:response.channels[1].programs};
          response.channels=response.channels.map((channel,index)=>{const {programs,...metadata}=channel;return {...metadata,programme_set:index===1?'b':'a'};});
          return {response};
        }
        return {response:structuredClone(model)};
      }};
      if(scenario==='panel'){
        window.panel=document.createElement('tv-guide-panel');
        panel.hass=hass;document.body.append(panel);
        window.card=panel.shadowRoot.querySelector('tv-guide-card');
      }else{
        window.card=document.createElement('tv-guide-card');card.hass=hass;document.body.append(card);
      }
    },{scenario,countryOptions,italyChannels,spainChannels,polandChannels});
    return page;
  }
  async function check(name,test){try{await test();console.log('PASS',engine,name);}catch(error){failures.push(name+': '+error.message);console.error('FAIL',engine,name,error.message);}}
  await check('sidebar panel opens native HA navigation without changing dashboard card',async()=>{
    const page=await mount('panel');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      const button=page.locator('tv-guide-panel .navigation button');
      assert.equal(await button.isVisible(),false);
      await page.setViewportSize({width:390,height:844});
      await page.evaluate(()=>{
        window.menuEvents=[];
        document.addEventListener('hass-toggle-menu',event=>menuEvents.push({bubbles:event.bubbles,composed:event.composed}));
        panel.narrow=true;
      });
      assert.equal(await button.isVisible(),true);
      assert.equal(await page.evaluate(()=>card._config.height),788);
      await button.click();
      await button.focus();
      await page.keyboard.press('Enter');
      assert.deepEqual(await page.evaluate(()=>menuEvents),[{bubbles:true,composed:true},{bubbles:true,composed:true}]);
      await page.setViewportSize({width:1100,height:1000});
      await page.evaluate(()=>panel.narrow=false);
      assert.equal(await button.isVisible(),false);
      await page.evaluate(()=>{panel.hass={...hass,dockedSidebar:'always_hidden'};});
      assert.equal(await button.isVisible(),true);
      await page.evaluate(()=>{panel.hass={...hass,dockedSidebar:'docked'};});
      assert.equal(await button.isVisible(),false);
      assert.equal(await page.locator('tv-guide-card .navigation button').count(),0);
    }finally{await page.close();}
  });
  for (const country of [
    {code:'pl',name:'Poland',scenario:'poland',channels:polandChannels,now:'Teraz',save:'Zapisz',label:'Polska'},
    {code:'es',name:'Spain',scenario:'spain',channels:spainChannels,now:'Ahora',save:'Guardar',label:'España'}
  ]) await check(country.name+' renders all channels with contrasting downloaded logos and translated settings',async()=>{
    const page=await mount(country.scenario);try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      assert.equal(await page.locator('.channel-card').count(),country.channels.length);
      assert.equal(await page.locator('[data-mode="now"]').textContent(),country.now);
      for(const theme of ['light','dark']){
        const failed=await page.evaluate(async({ids,theme,code})=>{
          const linear=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};
          const luminance=rgb=>.2126*linear(rgb[0])+.7152*linear(rgb[1])+.0722*linear(rgb[2]);
          const background=luminance(theme==='light'?[244,245,247]:[29,32,37]);
          return (await Promise.all(ids.map(async id=>{
            const image=new Image();image.src='/tv_guide/logo/logos/channels/'+code+'/'+id+'-'+theme+'.svg';await image.decode();
            const canvas=document.createElement('canvas');canvas.width=260;canvas.height=64;
            const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,260,64).data;
            let visible=0;
            for(let y=0;y<4;y++)for(let x=0;x<260;x++)if(pixels[(y*260+x)*4+3])throw Error(id+' has a background plate');
            for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>200){const ink=luminance(pixels.slice(i,i+3));if((Math.max(ink,background)+.05)/(Math.min(ink,background)+.05)>=2)visible++;}
            return visible<20?id+': '+visible:null;
          }))).filter(Boolean);
        },{ids:country.channels.map(channel=>channel.id),theme,code:country.code});
        assert.deepEqual(failed,[],theme+' logos must have readable artwork');
      }
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingCountry').inputValue(),country.code);
      assert.equal(await page.locator('#settingCountry option[value="'+country.code+'"]').textContent(),country.label);
      assert.equal(await page.locator('#settingLanguage').inputValue(),country.code);
      assert.equal(await page.locator('#saveAppSettings').textContent(),country.save);
      await page.setViewportSize({width:360,height:800});
      assert.equal(await page.locator('#appSettingsDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    }finally{await page.close();}
  });
  await check('Italy renders all 45 main channels with decoded logos in both themes',async()=>{
    const page=await mount('italy');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      assert.equal(await page.locator('.channel-card').count(),45);
      for(const theme of ['light','dark']){
        const decoded=await page.evaluate(async({ids,theme})=>Promise.all(ids.map(async id=>{
          const image=new Image();image.src='/tv_guide/logo/logos/channels/it/'+id+'-'+theme+'.svg';await image.decode();
          if(theme==='dark'){
            const canvas=document.createElement('canvas');canvas.width=260;canvas.height=64;
            const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,260,64).data;
            // A full-width light plate used to reach these padding rows.
            for(let y=0;y<4;y++)for(let x=0;x<260;x++)if(pixels[(y*260+x)*4+3]!==0)throw Error(id+' has an opaque background');
            let ink=0;
            for(let i=3;i<pixels.length;i+=4)if(pixels[i]>200)ink++;
            if(ink<20)throw Error(id+' lost its visible artwork');
            if(id==='it_rai1'){
              let white=0,coloured=0;
              for(let y=4;y<60;y++)for(let x=147;x<174;x++){
                const i=(y*260+x)*4;if(pixels[i+3]>220){if(Math.min(...pixels.slice(i,i+3))>240)white++;else coloured++;}
              }
              if(white<15||coloured)throw Error('Rai 1 digit must use white ink');
              const brand=ctx.getImageData(100,10,1,1).data;
              if(brand[3]<220||brand[2]<=brand[0])throw Error('Rai 1 coloured brand panel was lost');
            }
            if(id==='it_tv2000')for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>200&&Math.min(...pixels.slice(i,i+3))<240)throw Error('TV2000 must use white ink');
          }
          return image.naturalWidth>0;
        })),{ids:italyChannels.map(c=>c.id),theme});
        assert.ok(decoded.every(Boolean));
      }
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingCountry').inputValue(),'it');
      assert.equal(await page.locator('#settingLanguage').inputValue(),'it');
    }finally{await page.close();}
  });
  await check('compact transport retains shared timelines, complete cards and local time navigation',async()=>{
    const page=await mount('compact');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      assert.equal(await page.locator('.channel-card').count(),2);
      const shared=await page.evaluate(async()=>{
        const guide=await card._request({endpoint:'guide',method:'GET'});
        return guide.channels[0].programs===guide.channels[2].programs && !guide.programme_sets;
      });
      assert.equal(shared,true);
      assert.equal(await page.evaluate(()=>guideRequests.every(request=>request.body.compact===true)),true);
      const before=await page.evaluate(()=>guideRequests.length);
      await page.locator('.tab[data-mode="2015"]').click();
      await page.locator('.tab[data-mode="now"]').click();
      assert.equal(await page.locator('.channel-card').count(),2);
      assert.equal(await page.evaluate(()=>guideRequests.length),before);
    }finally{await page.close();}
  });
  await check('useful cached guide with one schedule gap',async()=>{
    const page=await mount('cache');try{
      await page.waitForFunction(()=>typeof releaseGuide==='function');
      assert.equal(await page.locator('.channel-card').count(),2,'A programme gap on one sender must not discard the useful first paint');
      await page.evaluate(()=>{window.firstCards=[...card.shadowRoot.querySelectorAll('.channel-card')];delayGuide=false;releaseGuide();});
      await page.waitForFunction(()=>card._app.lastGuideLoadedAt>0);
      assert.equal(await page.evaluate(()=>firstCards.every((node,i)=>card.shadowRoot.querySelectorAll('.channel-card')[i]===node)),true,'The matching live guide must retain cached station DOM');
    }finally{await page.close();}
  });
  await check('cached first paint skips redundant preview request',async()=>{
    const page=await mount('cache-contiguous');try{
      await page.waitForFunction(()=>typeof releaseGuide==='function');
      assert.equal(await page.locator('.channel-card').count(),2);
      assert.notEqual(await page.evaluate(()=>guideRequests[0].body?.preview),true,'An already visible cache must fetch full timelines directly');
      await page.evaluate(()=>{delayGuide=false;releaseGuide();});
    }finally{await page.close();}
  });
  await check('cached preview requests full schedules when changing time',async()=>{
    const page=await mount('cache-contiguous');try{
      await page.waitForFunction(()=>typeof releaseGuide==='function');
      const before=await page.evaluate(()=>guideRequests.length);
      await page.locator('.tab[data-mode="1800"]').click();
      await page.waitForFunction(before=>guideRequests.length>before,before,{timeout:1500});
      assert.equal(await page.locator('.channel-card').count(),2,'Keep the station cards visible while requesting the missing timelines');
      assert.equal(await page.evaluate(()=>guideRequests.at(-1).body?.known_revision),undefined);
      await page.evaluate(()=>{delayGuide=false;releaseGuide();});
      await page.waitForFunction(()=>card._app.lastGuideLoadedAt>0);
    }finally{await page.close();}
  });
  await check('detached preview requests full schedules when changing time',async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.evaluate(()=>{delayGuide=true;card.remove();document.body.append(card);});
      await page.waitForFunction(()=>typeof releaseGuide==='function');
      const before=await page.evaluate(()=>guideRequests.length);
      await page.locator('.tab[data-mode="2200"]').click();
      await page.waitForFunction(before=>guideRequests.length>before,before,{timeout:1500});
      await page.evaluate(()=>{delayGuide=false;releaseGuide();});
      await page.waitForFunction(()=>card._app.lastGuideLoadedAt>0);
    }finally{await page.close();}
  });
  await check('fresh settings replace a stale cached default view',async()=>{
    const page=await mount('cache-contiguous');try{
      await page.waitForFunction(()=>typeof releaseGuide==='function');
      assert.equal(await page.evaluate(()=>card._app.mode),'now');
      await page.evaluate(()=>{model.ui.default_view='2015';delayGuide=false;releaseGuide();});
      await page.waitForFunction(()=>card._app.lastGuideLoadedAt>0);
      assert.equal(await page.evaluate(()=>card._app.mode),'2015','The saved default must win over an older first-paint cache');
    }finally{await page.close();}
  });
  await check('fresh default settings do not override an explicit time choice',async()=>{
    const page=await mount('cache-contiguous');try{
      await page.waitForFunction(()=>typeof releaseGuide==='function');
      await page.locator('.tab[data-mode="2200"]').click();
      await page.evaluate(()=>{model.ui.default_view='2015';delayGuide=false;releaseGuide();});
      await page.waitForFunction(()=>card._app.lastGuideLoadedAt>0);
      assert.equal(await page.evaluate(()=>card._app.mode),'2200');
    }finally{await page.close();}
  });
  await check('saved display settings apply before delayed guide',async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{card.shadowRoot.querySelector('#settingLanguage').value='en';card.shadowRoot.querySelector('#settingColumns').value='4';});
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>settingsSaved&&typeof releaseGuide==='function');
      const state=await page.evaluate(()=>({language:card.shadowRoot.querySelector('.guide-root').lang,columns:card.shadowRoot.querySelector('.guide-root').style.getPropertyValue('--desktop-columns'),saveDisabled:card.shadowRoot.querySelector('#saveAppSettings').disabled}));
      assert.deepEqual(state,{language:'en',columns:'4',saveDisabled:true},'Persisted settings must apply immediately and prevent duplicate saves');
      await page.locator('#appSettingsDialog').waitFor({state:'hidden',timeout:2000});
      await page.locator('#settingsLoading .settings-loading-scrim').waitFor({state:'visible'});
      assert.match(await page.locator('#settingsLoadingLabel').textContent(),/Updating view/);
      assert.equal(await page.locator('#grid').getAttribute('aria-busy'),'true');
      const geometry=await page.evaluate(()=>{const r=card.shadowRoot;return {overlay:r.querySelector('.settings-loading-scrim').getBoundingClientRect().height,card:r.querySelector('.guide-root').clientHeight};});
      assert.equal(geometry.overlay,geometry.card);
      await page.screenshot({path:'work/settings-loading-implemented.png'});
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await page.locator('.settings-loading-spinner').evaluate(el=>getComputedStyle(el).animationName),'none');
      await page.evaluate(()=>{delayGuide=false;releaseGuide();});
      await page.locator('#settingsLoading .settings-loading-scrim').waitFor({state:'hidden'});
      assert.equal(await page.locator('#grid').getAttribute('aria-busy'),null);
    }finally{await page.close();}
  });
  await check('cached country programmes appear without waiting for background refresh',async()=>{
    const page=await mount('switching');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{model.refresh_running=true;card.shadowRoot.querySelector('#settingCountry').value='es';});
      await page.locator('#saveAppSettings').click();
      await page.waitForFunction(()=>card._app.guide.country==='es');
      await page.locator('#settingsLoading .settings-loading-scrim').waitFor({state:'hidden'});
      assert.ok(await page.locator('.program-link').count()>0);
      assert.equal(await page.evaluate(()=>card._app.guide.refresh_running),true);
    }finally{await page.close();}
  });
  await check('a later country save by another client releases the pending view',async()=>{
    const page=await mount('switching');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{model.refresh_running=true;model.channels.forEach(ch=>ch.programs=[]);card.shadowRoot.querySelector('#settingCountry').value='it';});
      await page.locator('#saveAppSettings').click();
      await page.locator('#settingsLoading .settings-loading-scrim').waitFor({state:'visible'});
      assert.equal(await page.evaluate(()=>card._app.guide.country),'de');
      await page.evaluate(async()=>{model.country='fr';model.ui.country='fr';model.ui.language='fr';model.refresh_running=false;await card._app.loadGuide();});
      await page.locator('#settingsLoading .settings-loading-scrim').waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>card._app.guide.country),'fr');
    }finally{await page.close();}
  });
  await check('preparation and missing programme titles follow the registered UI language',async()=>{
    const page=await mount('preparation');try{
      await page.locator('#preparationDialog').waitFor({state:'visible'});
      await page.evaluate(async()=>{model.ui.language='es';model.channels.forEach(ch=>ch.programs.forEach(p=>p.title=''));await card._app.loadGuide();});
      assert.equal(await page.locator('#preparationTitle').textContent(),'Preparando TV Guide');
      assert.equal(await page.locator('#preparationClose').textContent(),'Cerrar');
      assert.equal(await page.locator('.program-link').first().getAttribute('title'),'Sin título');
      await page.locator('#preparationClose').click();
      await page.locator('.program-link').first().click();
      assert.equal(await page.locator('#detail h2').textContent(),'Sin título');
      await page.evaluate(async()=>{model.ui.language='en';await card._app.loadGuide();});
      assert.equal(await page.locator('#preparationTitle').textContent(),'Preparing TV Guide');
      assert.equal(await page.locator('.program-link').first().getAttribute('title'),'Untitled');
      assert.equal(await page.locator('#detail h2').textContent(),'Untitled');
    }finally{await page.close();}
  });
  await check('country preparation keeps the old view and recovers after a failed guide request',async()=>{
    const page=await mount('switching');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{model.refresh_running=true;model.channels.forEach(ch=>ch.programs=[]);card.shadowRoot.querySelector('#settingCountry').value='it';});
      await page.locator('#saveAppSettings').click();
      await page.locator('#appSettingsDialog').waitFor({state:'hidden'});
      await page.locator('#settingsLoading .settings-loading-scrim').waitFor({state:'visible'});
      assert.equal(await page.evaluate(()=>card._app.guide.country),'de');
      await page.evaluate(async()=>{failGuide=true;await card._app.loadGuide().catch(()=>{});});
      assert.match(await page.locator('#settingsLoadingLabel').textContent(),/Verbindung unterbrochen/);
      await page.evaluate(()=>{failGuide=false;model.refresh_running=false;model.channels.forEach(ch=>ch.programs=[]);});
      // The existing automatic retry must finish even for an empty final feed.
      await page.locator('#settingsLoading .settings-loading-scrim').waitFor({state:'hidden',timeout:10000});
      assert.equal(await page.evaluate(()=>card._app.guide.country),'it');
      await page.evaluate(()=>{holdGuides=true;void card._app.loadGuide();});
      await page.waitForFunction(()=>heldGuides.length===1);
      assert.equal(await page.locator('#settingsLoading .settings-loading-scrim').isVisible(),false,'Ordinary background refreshes stay unobtrusive');
      await page.evaluate(()=>heldGuides.shift()());
    }finally{await page.close();}
  });
  await check('rapid country and language commits survive out-of-order guide responses',async()=>{
    const page=await mount('switching');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.evaluate(()=>{holdGuides=true;void card._app.loadGuide();});
      await page.waitForFunction(()=>heldGuides.length===1);
      for(const [country,language,resolved] of [['at','en','en'],['fr','fr','fr'],['es','es','es'],['pl','pl','pl'],['gb','auto','de']]){
        await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
        await page.evaluate(({country,language})=>{const root=card.shadowRoot;root.querySelector('#settingCountry').value=country;root.querySelector('#settingLanguage').value=language;},{country,language});
        await page.locator('#saveAppSettings').click();
        await page.waitForFunction(country=>settings.country===country,country);
        await page.waitForFunction(resolved=>card.shadowRoot.querySelector('.guide-root').lang===resolved,resolved,{timeout:1500});
        await page.locator('#appSettingsDialog').waitFor({state:'hidden',timeout:2000});
      }
      await page.waitForFunction(()=>heldGuides.length===6);
      await page.locator('#settingsLoading .settings-loading-scrim').waitFor({state:'visible'});
      await page.evaluate(()=>heldGuides.pop()());
      await page.waitForFunction(()=>card._app.guide.country==='gb');
      await page.locator('#settingsLoading .settings-loading-scrim').waitFor({state:'hidden'});
      await page.evaluate(()=>{for(const release of heldGuides.splice(0))release();});
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(()=>card._app.guide.country),'gb');
      assert.match(await page.locator('.channel-card').first().textContent(),/gb station/);
      assert.equal(await page.evaluate(()=>card.shadowRoot.querySelector('.guide-root').lang),'de');
      await page.evaluate(()=>{card.hass={...hass,locale:{language:'nb-NO'}};});
      await page.waitForFunction(()=>card.shadowRoot.querySelector('.guide-root').lang==='nb');
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingCountry').inputValue(),'gb');
      assert.equal(await page.locator('#settingLanguage').inputValue(),'auto');
    }finally{await page.close();}
  });
  await check('a guide from the previous country cannot apply during a newer save',async()=>{
    const page=await mount('switching');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.evaluate(()=>{holdGuides=true;});
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{card.shadowRoot.querySelector('#settingCountry').value='at';card.shadowRoot.querySelector('#settingLanguage').value='en';});
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>heldGuides.length===1);
      await page.locator('#appSettingsDialog').waitFor({state:'hidden'});
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{holdSettings=true;card.shadowRoot.querySelector('#settingCountry').value='fr';card.shadowRoot.querySelector('#settingLanguage').value='fr';});
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>typeof releaseSave==='function');
      await page.evaluate(()=>heldGuides.shift()());await page.waitForTimeout(100);
      assert.equal(await page.evaluate(()=>card._app.guide.country),'de','An older response must not replace the visible guide during a newer settings transaction');
      await page.evaluate(()=>{holdGuides=false;holdSettings=false;releaseSave();});
      await page.waitForFunction(()=>card._app.guide.country==='fr'&&card.shadowRoot.querySelector('.guide-root').lang==='fr');
    }finally{await page.close();}
  });
  await check('late settings acknowledgements cannot undo a newer country and language',async()=>{
    const page=await mount('switching');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.evaluate(()=>{
        const original=hass.callWS;
        hass.callWS=async message=>{
          const result=await original(message);
          if(message.service_data?.endpoint==='settings'&&message.service_data.method==='POST'&&message.service_data.body.country==='at'){
            await new Promise(resolve=>window.releaseAcknowledgement=resolve);
          }
          return result;
        };
      });
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{card.shadowRoot.querySelector('#settingCountry').value='at';card.shadowRoot.querySelector('#settingLanguage').value='en';});
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>typeof releaseAcknowledgement==='function');
      await page.locator('#cancelAppSettings').click();
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{card.shadowRoot.querySelector('#settingCountry').value='fr';card.shadowRoot.querySelector('#settingLanguage').value='fr';});
      await page.locator('#saveAppSettings').click();
      await page.waitForFunction(()=>card._app.guide.country==='fr'&&card.shadowRoot.querySelector('.guide-root').lang==='fr');
      await page.evaluate(()=>releaseAcknowledgement());await page.waitForTimeout(100);
      assert.equal(await page.evaluate(()=>card._app.guide.country),'fr');
      assert.equal(await page.evaluate(()=>card.shadowRoot.querySelector('.guide-root').lang),'fr');
    }finally{await page.close();}
  });
  for(const [name,id,key,value] of [
    ['language','settingLanguage','language','en'],['columns','settingColumns','columns_desktop',3],
    ['theme','settingTheme','theme_mode','light'],['station limit','settingMaxChannels','max_channels',1],
    ['all stations','settingMaxChannels','max_channels',0],['default view','settingDefaultView','default_view','2015'],
    ['refresh interval','settingRefresh','refresh_minutes',720],['notification recipient','settingNotificationService','notification_service','notify.mobile_app_test']
  ])await check('settings round trip: '+name,async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(({id,value})=>{card.shadowRoot.querySelector('#'+id).value=String(value);},{id,value});
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>settingsSaved&&typeof releaseGuide==='function');
      assert.equal(await page.evaluate(key=>settings[key],key),value);
      if(key==='language')assert.equal(await page.evaluate(()=>card.shadowRoot.querySelector('.guide-root').lang),value);
      if(key==='columns_desktop')assert.equal(await page.evaluate(()=>card.shadowRoot.querySelector('.guide-root').style.getPropertyValue('--desktop-columns')),String(value));
      if(key==='theme_mode')assert.equal(await page.evaluate(()=>card.shadowRoot.querySelector('.guide-root').dataset.haTheme),value);
      if(key==='max_channels')assert.equal(await page.locator('.channel-card').count(),value||2,'Apply the station limit before a slow guide response');
      await page.locator('#appSettingsDialog').waitFor({state:'hidden',timeout:2000});
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#'+id).inputValue(),String(value));
      await page.locator('#cancelAppSettings').click();
      await page.evaluate(()=>{delayGuide=false;releaseGuide();});
      if(key==='default_view'){
        await page.evaluate(()=>{card.remove();card=document.createElement('tv-guide-card');card.hass=hass;document.body.append(card);});
        await page.waitForFunction(()=>card._app?.mode==='2015');
      }
    }finally{await page.close();}
  });
  await check('notification test uses draft recipient and language without saving',async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{const root=card.shadowRoot;root.querySelector('#settingNotificationService').value='notify.mobile_app_test';root.querySelector('#settingLanguage').value='fr';root.querySelectorAll('#appSettingsDialog details')[2].open=true;});
      await page.locator('#testNotification').click();await page.waitForFunction(()=>notifications.length===1);
      const sent=await page.evaluate(()=>notifications[0]);
      assert.equal(sent.domain,'notify');assert.equal(sent.service,'mobile_app_test');
      assert.match(sent.payload.title,/rappel/i);
      assert.equal(await page.evaluate(()=>settingsPosts),0,'Testing must not save other draft settings');
      assert.equal(await page.evaluate(()=>card.shadowRoot.querySelector('.guide-root').lang),'de','Testing a draft language must not change the saved UI language');
    }finally{await page.close();}
  });
  await check('notification test cannot run while settings are loading',async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.evaluate(()=>{holdSettingsReads=true;});
      await page.locator('#showAppSettings').click();await page.waitForFunction(()=>typeof releaseSettingsRead==='function');
      assert.equal(await page.locator('#testNotification').isEnabled(),false);
      await page.evaluate(()=>releaseSettingsRead());await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#testNotification').isEnabled(),true);
    }finally{await page.close();}
  });
  await check('late notification result cannot overwrite a reopened settings dialogue',async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{holdNotification=true;card.shadowRoot.querySelectorAll('#appSettingsDialog details')[2].open=true;});
      await page.locator('#testNotification').click();await page.waitForFunction(()=>typeof releaseNotification==='function');
      await page.evaluate(()=>{card.shadowRoot.querySelector('#settingColumns').value='4';});
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>settingsSaved&&card.shadowRoot.querySelector('.guide-root').style.getPropertyValue('--desktop-columns')==='4');
      await page.locator('#appSettingsDialog').waitFor({state:'hidden',timeout:2000});
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingColumns').inputValue(),'4');
      assert.equal(await page.locator('#testNotificationStatus').textContent(),'');
      assert.equal(await page.locator('#testNotification').isEnabled(),false);
      await page.evaluate(()=>releaseNotification());await page.waitForFunction(()=>!card.shadowRoot.querySelector('#testNotification').disabled);
      assert.equal(await page.locator('#testNotificationStatus').textContent(),'');
    }finally{await page.close();}
  });
  await check('failed settings load recovers on reopening without a write',async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.evaluate(()=>{failSettingsRead=true;});
      await page.locator('#showAppSettings').click();await page.waitForFunction(()=>card.shadowRoot.querySelector('#appSettingsStatus').textContent==='Settings unavailable');
      assert.equal(await page.locator('#saveAppSettings').isEnabled(),false);
      await page.locator('#cancelAppSettings').click();await page.evaluate(()=>{failSettingsRead=false;});
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.evaluate(()=>settingsPosts),0);
    }finally{await page.close();}
  });
  await check('cancelling draft settings leaves display and saved values unchanged',async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{const root=card.shadowRoot;root.querySelector('#settingLanguage').value='fr';root.querySelector('#settingColumns').value='3';root.querySelector('#settingTheme').value='light';});
      await page.locator('#cancelAppSettings').click();
      assert.equal(await page.evaluate(()=>settingsPosts),0);
      assert.equal(await page.evaluate(()=>card.shadowRoot.querySelector('.guide-root').lang),'de');
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingLanguage').inputValue(),'de');
      assert.equal(await page.locator('#settingColumns').inputValue(),'5');
      assert.equal(await page.locator('#settingTheme').inputValue(),'auto');
    }finally{await page.close();}
  });
  await check('every registered language is selectable and applies without navigation or reload',async()=>{
    const registry=JSON.parse(fs.readFileSync(path.join(root,'../languages.json'),'utf8'));
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      for(const code of Object.keys(registry)) {
        await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
        await page.locator('.settings-disclosure').first().evaluate(node=>node.open=true);
        await page.locator('#settingLanguage').selectOption(code);
        await page.locator('#saveAppSettings').click();
        await page.waitForFunction(code=>card.shadowRoot.querySelector('.guide-root').lang===code,code);
        assert.equal(await page.evaluate(()=>settings.language),code);
      }
      const values=await page.evaluate(async()=>{
        const {normalizeLanguage}=await import('/tv_guide/frontend/app/translations.js?v=native-25');
        return ['FR_ca','no_NO','nb-no','EN-us','unknown'].map(value=>normalizeLanguage(value));
      });
      assert.deepEqual(values,['fr','nb','nb','en','en']);
    }finally{await page.close();}
  });
  await check('new registered language populates the menu and supports regional and English fallback',async()=>{
    const page=await mount('new-language');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingLanguage option[value="pt"]').textContent(),'Português');
      await page.locator('.settings-disclosure').first().evaluate(node=>node.open=true);
      await page.locator('#settingLanguage').selectOption('pt');await page.locator('#saveAppSettings').click();
      await page.waitForFunction(()=>card.shadowRoot.querySelector('.guide-root').lang==='pt');
      const values=await page.evaluate(async()=>{
        const {createI18n}=await import('/tv_guide/frontend/app/i18n.js?v=native-25');
        const locale=createI18n({},()=>({locale:{language:'pt_BR'}}));
        return {language:locale.language,translated:locale.t('Einstellungen'),fallback:locale.t('Speichern')};
      });
      assert.deepEqual(values,{language:'pt',translated:'Ajustes',fallback:'Save'});
    }finally{await page.close();}
  });
  await check('long translated settings labels fit a narrow viewport',async()=>{
    const page=await mount('new-language');try{
      await page.setViewportSize({width:360,height:800});
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{
        const root=card.shadowRoot;
        root.querySelector('#settingLanguage option[value="pt"]').textContent='Español con una descripción regional muy larga';
        root.querySelector('#settingLanguage').closest('label').querySelector('small').textContent='Esta es una descripción más larga de la configuración del idioma. '.repeat(5);
        root.querySelector('.settings-disclosure').open=true;
      });
      assert.equal(await page.evaluate(()=>{
        const dialog=card.shadowRoot.querySelector('.app-settings-dialog');
        return dialog.scrollWidth<=dialog.clientWidth+1;
      }),true);
      await page.locator('#settingLanguage').selectOption('pt');
      assert.equal(await page.locator('#settingLanguage').inputValue(),'pt');
    }finally{await page.close();}
  });
  await check('registered country language fallback works without country branches and respects HA profile',async()=>{
    const page=await mount('settings');try{
      const values=await page.evaluate(async()=>{
        const {createI18n}=await import('/tv_guide/frontend/app/i18n.js?v=native-25');
        const profile={locale:{}};
        const locale=createI18n({},()=>profile);
        locale.configure({language:'auto',country:'zz',countries:[{code:'zz',language:'fr'}]});
        const initial=locale.language;
        const draft=locale.resolve({language:'auto',country:'zz'});
        profile.locale.language='nl';locale.configure({language:'auto',country:'zz',country_language:'fr'});
        const ha=locale.language;
        locale.configure({language:'de',country:'zz'});
        return {initial,draft,ha,explicit:locale.language};
      });
      assert.deepEqual(values,{initial:'fr',draft:'fr',ha:'nl',explicit:'de'});
    }finally{await page.close();}
  });
  await check('new registered country appears and saves without frontend country code changes',async()=>{
    const page=await mount('new-country');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.deepEqual((await page.locator('#settingCountry option').evaluateAll(options=>options.map(option=>option.value))).sort(),[...countryOptions.map(item=>item.code),'zz'].sort());
      await page.locator('#settingCountry').evaluate(select=>select.closest('details').open=true);
      await page.selectOption('#settingCountry','zz');
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>settingsSaved);
      assert.equal(await page.evaluate(()=>settings.country),'zz');
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingCountry').inputValue(),'zz');
    }finally{await page.close();}
  });
  for(const [scenario,unsupported] of [['settings',true],['xmltv-menu',false]])await check('XMLTV country option capability: '+scenario,async()=>{
    const page=await mount(scenario);try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      const feedOption=page.locator('#settingCountry option[value=""]');
      assert.equal(await feedOption.count(),unsupported?0:1);
      if(!unsupported){
        assert.equal(await feedOption.textContent(),'Alle Sender des eigenen Feeds');
        await page.locator('#settingCountry').evaluate(select=>select.closest('details').open=true);
        await page.selectOption('#settingCountry','');
        await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>settingsSaved);
        assert.equal(await page.evaluate(()=>settings.country),'');
      }
    }finally{await page.close();}
  });
  await check('existing custom refresh interval survives unrelated settings saves',async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.evaluate(()=>{settings.refresh_minutes=90;});
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingRefresh').inputValue(),'90');
      await page.evaluate(()=>{card.shadowRoot.querySelector('#settingColumns').value='4';});
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>settingsSaved);
      assert.equal(await page.evaluate(()=>settings.refresh_minutes),90);
      await page.locator('#appSettingsDialog').waitFor({state:'hidden'});
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingRefresh').inputValue(),'90');
    }finally{await page.close();}
  });
  for(const editDraft of [false,true])await check('late successful save reconciles a UI timeout; draft edits='+editDraft,async()=>{
    const page=await mount('switching');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0&&card._pending.size===0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{
        holdSettings=true;
        const nativeTimeout=window.setTimeout;
        window.settingsTimeouts=[];
        window.setTimeout=(callback,delay,...args)=>{if(delay===15000)settingsTimeouts.push(callback);return nativeTimeout(callback,delay,...args);};
        card.shadowRoot.querySelector('#settingColumns').value='4';
      });
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>typeof releaseSave==='function');
      await page.evaluate(()=>settingsTimeouts[0]());
      await page.waitForFunction(()=>card.shadowRoot.querySelector('#appSettingsStatus').textContent==='Home Assistant request timed out');
      assert.equal(await page.locator('#saveAppSettings').isEnabled(),true);
      await page.evaluate(edit=>{if(edit)card.shadowRoot.querySelector('#settingColumns').value='6';holdSettings=false;releaseSave();},editDraft);
      await page.waitForFunction(()=>settings.columns_desktop===4);
      await page.waitForFunction(()=>card.shadowRoot.querySelector('.guide-root').style.getPropertyValue('--desktop-columns')==='4',null,{timeout:1500});
      if(editDraft){
        assert.equal(await page.locator('#appSettingsDialog').isVisible(),true);
        assert.equal(await page.locator('#settingColumns').inputValue(),'6','A late acknowledgement must preserve an unsaved newer draft');
        assert.equal(await page.locator('#saveAppSettings').isEnabled(),true);
      }else await page.locator('#appSettingsDialog').waitFor({state:'hidden',timeout:2000});
    }finally{await page.close();}
  });
  await check('invalid numeric settings do not commit and can be corrected',async()=>{
    const page=await mount('settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();await page.locator('#saveAppSettings:not([disabled])').waitFor();
      for(const [id,value] of [['settingColumns',''],['settingColumns','6.5'],['settingMaxChannels','501']]){
        await page.evaluate(({id,value})=>{const root=card.shadowRoot;root.querySelector('#settingColumns').value='5';root.querySelector('#settingMaxChannels').value='0';root.querySelector('#'+id).value=value;},{id,value});
        await page.locator('#saveAppSettings').click();
        assert.equal(await page.evaluate(()=>settingsPosts),0,'Invalid number fields must never start a settings write');
        assert.equal(await page.locator('#saveAppSettings').isEnabled(),true);
      }
      await page.evaluate(()=>{card.shadowRoot.querySelector('#settingColumns').value='4';card.shadowRoot.querySelector('#settingMaxChannels').value='1';});
      await page.locator('#saveAppSettings').click();await page.waitForFunction(()=>settingsSaved);
      assert.equal(await page.evaluate(()=>settings.columns_desktop),4);
      assert.equal(await page.locator('.channel-card').count(),1);
    }finally{await page.close();}
  });
  await check('reset controls recover before delayed guide',async()=>{
    const page=await mount('reset');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showChannelSettings').click();await page.locator('#resetChannelSettings:not([disabled])').waitFor();
      await page.locator('#resetChannelSettings').click();await page.waitForFunction(()=>resetSaved&&typeof releaseGuide==='function');
      assert.equal(await page.locator('#resetChannelSettings').isEnabled(),true,'A committed reset must not lock the dialogue until guide loading finishes');
      assert.match(await page.locator('#channelSettingsStatus').textContent(),/wiederhergestellt/);
      await page.evaluate(()=>{delayGuide=false;releaseGuide();});
    }finally{await page.close();}
  });
  await check('first installation completes without an extra close action',async()=>{
    const page=await mount('preparation');try{
      await page.locator('#preparationDialog').waitFor({state:'visible'});
      await page.evaluate(()=>{preparation.complete=true;preparation.logos={completed:2,total:2,running:false,ready:true,error:false};document.dispatchEvent(new Event('visibilitychange'));});
      await page.locator('#preparationDialog').waitFor({state:'hidden',timeout:2500});
      assert.equal(await page.locator('#preparationBadge').isVisible(),false);
    }finally{await page.close();}
  });
  await check('failed initial download stays open with retry',async()=>{
    const page=await mount('preparation');try{
      await page.locator('#preparationDialog').waitFor({state:'visible'});
      await page.evaluate(()=>{preparation.logos.error='download_failed';preparation.logos.running=false;document.dispatchEvent(new Event('visibilitychange'));});
      await page.locator('#preparationRetry').waitFor({state:'visible'});
      await page.waitForTimeout(1200);
      assert.equal(await page.locator('#preparationDialog').isVisible(),true);
      assert.equal(await page.locator('#preparationRetry').isEnabled(),true);
    }finally{await page.close();}
  });
  await check('mixed-country selection, buttons, drag order, save, reopen and removal',async()=>{
    const page=await mount('personal');try{
      await page.locator('.channel-card').first().waitFor();
      await page.locator('#showChannelSettings').click();
      await page.locator('#saveChannelSettings:not([disabled])').waitFor();
      await page.locator('#channelCountryFilters input[value="at"]').check();
      await page.locator('#availableChannelsList [data-channel-id="at:a"] input').check();
      await page.locator('#availableChannelsList [data-channel-id="de:b"] input').check();
      await page.locator('#channelSettingsList [data-channel-id="at:a"] .move-up').click();
      assert.deepEqual(await page.locator('#channelSettingsList .channel-settings-row').evaluateAll(rows=>rows.map(row=>row.dataset.channelId)),['at:a','de:a','de:b']);
      await page.evaluate(()=>{
        const root=card.shadowRoot,source=root.querySelector('#channelSettingsList [data-channel-id="de:b"]'),target=root.querySelector('#channelSettingsList [data-channel-id="at:a"]');
        const dataTransfer=new DataTransfer();dataTransfer.setData('text/plain',source.dataset.channelId);
        target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer,clientY:target.getBoundingClientRect().top}));
      });
      await page.locator('#channelCountryFilters input[value="at"]').uncheck();
      await page.locator('#saveChannelSettings').click();
      await page.locator('#channelSettingsDialog').waitFor({state:'hidden'});
      await page.waitForFunction(()=>card.shadowRoot.querySelectorAll('.channel-card').length===3);
      assert.deepEqual(await page.locator('.channel-card').evaluateAll(rows=>rows.map(row=>row.dataset.channelId)),['de:b','at:a','de:a']);
      await page.locator('#showChannelSettings').click();
      await page.locator('#saveChannelSettings:not([disabled])').waitFor();
      assert.deepEqual(await page.locator('#channelSettingsList .channel-settings-row').evaluateAll(rows=>rows.map(row=>row.dataset.channelId)),['de:b','at:a','de:a']);
      assert.equal(await page.locator('#channelCountryFilters input[value="at"]').isChecked(),false);
      await page.locator('#channelSettingsList [data-channel-id="de:a"] .move-remove').click();
      await page.locator('#saveChannelSettings').click();
      await page.locator('#channelSettingsDialog').waitFor({state:'hidden'});
      await page.waitForFunction(()=>card.shadowRoot.querySelectorAll('.channel-card').length===2);
      assert.deepEqual(await page.locator('.channel-card').evaluateAll(rows=>rows.map(row=>row.dataset.channelId)),['de:b','at:a']);
    }finally{await page.close();}
  });
  await check('settings cannot accept unsaved edits during a pending commit',async()=>{
    const page=await mount('held-settings');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showAppSettings').click();
      await page.locator('#saveAppSettings:not([disabled])').waitFor();
      await page.locator('#saveAppSettings').click();
      await page.waitForFunction(()=>typeof releaseSave==='function');
      assert.equal(await page.locator('#settingCountry').isDisabled(),true);
      assert.equal(await page.locator('#settingLanguage').isDisabled(),true);
      await page.evaluate(()=>releaseSave());
      await page.locator('#appSettingsDialog').waitFor({state:'hidden'});
      await page.locator('#showAppSettings').click();
      await page.locator('#saveAppSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#settingCountry').isEnabled(),true);
    }finally{await page.close();}
  });
  await check('channel selection cannot accept unsaved edits during a pending commit',async()=>{
    const page=await mount('held-channels');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showChannelSettings').click();
      await page.locator('#saveChannelSettings:not([disabled])').waitFor();
      await page.locator('#saveChannelSettings').click();
      await page.waitForFunction(()=>typeof releaseSave==='function');
      assert.equal(await page.evaluate(()=>{
        const root=card.shadowRoot;
        return root.querySelector('#channelSearch').disabled &&
          ['channelCountryFilters','availableChannelsList','channelSettingsList'].every(id=>root.querySelector('#'+id).inert);
      }),true);
      await page.evaluate(()=>releaseSave());
      await page.locator('#channelSettingsDialog').waitFor({state:'hidden'});
      await page.locator('#showChannelSettings').click();
      await page.locator('#saveChannelSettings:not([disabled])').waitFor();
      assert.equal(await page.locator('#channelSearch').isEnabled(),true);
      assert.equal(await page.evaluate(()=>card.shadowRoot.querySelector('#channelSettingsList').inert),false);
    }finally{await page.close();}
  });
  for(const kind of ['settings','channels'])await check(kind+' editing recovers after a failed commit',async()=>{
    const page=await mount(kind==='settings'?'held-settings':'held-channels');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      const settings=kind==='settings';
      const open=settings?'#showAppSettings':'#showChannelSettings';
      const save=settings?'#saveAppSettings':'#saveChannelSettings';
      const dialog=settings?'#appSettingsDialog':'#channelSettingsDialog';
      await page.locator(open).click();await page.locator(save+':not([disabled])').waitFor();
      await page.evaluate(()=>window.failSave=true);
      await page.locator(save).click();await page.waitForFunction(()=>typeof releaseSave==='function');
      await page.evaluate(()=>releaseSave());
      await page.locator(save+':not([disabled])').waitFor();
      assert.equal(await page.locator(settings?'#settingCountry':'#channelSearch').isEnabled(),true);
      if(!settings)assert.equal(await page.evaluate(()=>card.shadowRoot.querySelector('#channelSettingsList').inert),false);
      await page.evaluate(()=>{failSave=false;window.releaseSave=null;});
      await page.locator(save).click();await page.waitForFunction(()=>typeof releaseSave==='function');
      await page.evaluate(()=>releaseSave());
      await page.locator(dialog).waitFor({state:'hidden'});
    }finally{await page.close();}
  });
  await check('bookmark and reminder refresh share one saved-state request',async()=>{
    const page=await mount('saved-read');try{
      await page.waitForFunction(()=>typeof releaseSaved==='function');
      assert.equal(await page.evaluate(()=>savedReads),1);
      await page.evaluate(()=>releaseSaved());
    }finally{await page.close();}
  });
  await check('reordering retains catalogue rows and decoded logos',async()=>{
    const page=await mount('personal');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showChannelSettings').click();await page.locator('#saveChannelSettings:not([disabled])').waitFor();
      await page.locator('#channelCountryFilters input[value="at"]').check();
      await page.locator('#availableChannelsList [data-channel-id="at:a"] input').check();
      await page.evaluate(()=>window.catalogueRows=[...card.shadowRoot.querySelector('#availableChannelsList').children]);
      await page.locator('#channelSettingsList [data-channel-id="at:a"] .move-up').click();
      assert.equal(await page.evaluate(()=>catalogueRows.every((row,i)=>card.shadowRoot.querySelector('#availableChannelsList').children[i]===row)),true);
    }finally{await page.close();}
  });
  await check('adding and removing stations retains catalogue logos and focus',async()=>{
    const page=await mount('personal');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      await page.locator('#showChannelSettings').click();await page.locator('#saveChannelSettings:not([disabled])').waitFor();
      await page.evaluate(()=>{
        window.catalogueRows=[...card.shadowRoot.querySelector('#availableChannelsList').children];
        window.catalogueImages=[...card.shadowRoot.querySelectorAll('#availableChannelsList img')];
      });
      const checkbox=page.locator('#availableChannelsList [data-channel-id="de:b"] input');
      await checkbox.check();
      assert.equal(await checkbox.evaluate(node=>node===node.getRootNode().activeElement),true,'Keep keyboard focus on the selected station');
      assert.equal(await page.evaluate(()=>catalogueRows.every((row,i)=>card.shadowRoot.querySelector('#availableChannelsList').children[i]===row)),true,'Adding a station must not rebuild the catalogue');
      await page.locator('#channelSettingsList [data-channel-id="de:b"] .move-remove').click();
      assert.equal(await checkbox.isChecked(),false);
      assert.equal(await page.evaluate(()=>catalogueImages.every((image,i)=>card.shadowRoot.querySelectorAll('#availableChannelsList img')[i]===image)),true,'Removing a station must retain decoded catalogue logos');
    }finally{await page.close();}
  });
  await check('post-save state does not reuse an older in-flight read',async()=>{
    const page=await mount('personal');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      const result=await page.evaluate(async()=>{
        let reads=0,release;
        const original=hass.callWS;
        hass.callWS=async message=>{
          if(message.service!=='get_saved_programmes')return original(message);
          reads++;
          if(reads===1)return await new Promise(resolve=>release=()=>resolve({response:{bookmarks:[],reminders:[]}}));
          return {response:{bookmarks:[{id:'new'}],reminders:[]}};
        };
        hass.callService=async()=>{};
        const first=card._request({endpoint:'bookmarks',method:'GET'});
        const saved=await card._request({endpoint:'bookmarks',method:'POST',body:{action:'upsert',id:'new',channelId:'de:a',title:'New',channel:'Station',start:'2026-10-14T19:00:00Z',end:'2026-10-14T20:00:00Z'}});
        const later=card._request({endpoint:'reminders',method:'GET'});
        release();await first;const refreshed=await later;
        return {reads,ids:saved.bookmarks.map(item=>item.id),refreshed:refreshed.bookmarks.map(item=>item.id)};
      });
      assert.deepEqual(result,{reads:3,ids:['new'],refreshed:['new']});
    }finally{await page.close();}
  });
  await check('saved-state refresh recovers after a shared read times out',async()=>{
    const page=await mount('personal');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0&&card._pending.size===0);
      const result=await page.evaluate(async()=>{
        let reads=0,release;
        const original=hass.callWS,nativeTimeout=window.setTimeout,callbacks=[];
        hass.callWS=async message=>{
          if(message.service!=='get_saved_programmes')return original(message);
          reads++;
          if(reads===1)return await new Promise(resolve=>release=()=>resolve({response:{bookmarks:[],reminders:[]}}));
          return {response:{bookmarks:[{id:'recovered'}],reminders:[]}};
        };
        window.setTimeout=(callback,delay,...args)=>{if(delay===15000)callbacks.push(callback);return nativeTimeout(callback,delay,...args);};
        try{
          const first=card._request({endpoint:'bookmarks',method:'GET'}).then(()=>false,()=>true);
          callbacks[0]();const timedOut=await first;
          const next=card._request({endpoint:'reminders',method:'GET'});
          release();const response=await next;
          return {reads,timedOut,ids:response.bookmarks.map(item=>item.id)};
        }finally{window.setTimeout=nativeTimeout;}
      });
      assert.deepEqual(result,{reads:2,timedOut:true,ids:['recovered']});
    }finally{await page.close();}
  });
  await check('background logo revision replaces images while keeping programmes mounted',async()=>{
    const page=await mount('personal');try{
      await page.waitForFunction(()=>card._app?.lastGuideLoadedAt>0);
      const result=await page.evaluate(async()=>{
        const section=card.shadowRoot.querySelector('.channel-card');
        const image=section.querySelector('img'),programme=section.querySelector('.program');
        model.revision='logos-updated';
        model.channels.forEach(channel=>{
          channel.logo_normalized_light+='?v=logos-updated';
          channel.logo_normalized_dark+='?v=logos-updated';
        });
        await card._app.loadGuide();
        return {sameCard:section===card.shadowRoot.querySelector('.channel-card'),
          sameProgramme:programme===section.querySelector('.program'),
          newImage:image!==section.querySelector('img'),url:section.querySelector('img').src};
      });
      assert.equal(result.sameCard,true);assert.equal(result.sameProgramme,true);assert.equal(result.newImage,true);
      assert.match(result.url,/v=logos-updated/);
    }finally{await page.close();}
  });
  await browser.close();server.close();assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
})().catch(error=>{console.error(error);server.close();process.exit(1);});
