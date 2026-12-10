"""Browser integration checks. Run against npm run dev with Python Playwright and Chromium installed."""
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('GRIDLINE_URL', 'http://localhost:5173')
OUT = Path('test-results')
OUT.mkdir(exist_ok=True)
mode = sys.argv[1] if len(sys.argv) > 1 else 'all'

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    errors = []

    def client(small=False, peer=False):
        ctx = browser.new_context(viewport={'width': 390 if small else 900 if peer else 1366, 'height': 844 if small else 620 if peer else 900})
        if peer:
            ctx.add_init_script("""if(!localStorage.getItem('gridline.racing.v1'))localStorage.setItem('gridline.racing.v1',JSON.stringify({settings:{quality:'low',resolution:'0.5',shadows:0,particles:'off',drawDistance:200,antialias:false}}))""")
        page = ctx.new_page()
        page.set_default_timeout(30000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(BASE, wait_until='domcontentloaded')
        expect(page.locator('#garage-view canvas')).to_be_visible(timeout=90000)
        page.wait_for_timeout(700)
        return page

    def shot(page, name):
        page.screenshot(path=str(OUT / (name+'.png')), timeout=60000)

    def click(p, sel):
        p.locator(sel).click()

    def dismiss(p):
        click(p, 'dialog[open] [data-close]')

    def low(p):
        click(p, '[data-act=settings]')
        p.locator('[data-key=quality]').select_option('low')
        dismiss(p)

    def inspect(p):
        shot(p, 'garage')
        click(p, '[aria-label="Signal orange paint"]')
        click(p, '[aria-label="Next car"]')
        expect(p.locator('#studio-caption')).to_contain_text('Corvette C8')
        low(p)
        click(p, '[data-act=controls]')
        click(p, '[data-action=nitro]')
        p.keyboard.press('KeyX')
        dismiss(p)
        p.reload(wait_until='domcontentloaded')
        expect(p.locator('#studio-caption')).to_contain_text('Corvette C8')
        click(p, '[data-act=controls]')
        expect(p.locator('[data-action=nitro]')).to_contain_text('X')
        dismiss(p)
        click(p, '[data-act=settings]')
        expect(p.locator('[data-key=quality]')).to_have_value('low')
        click(p, '[data-tab=Audio]')
        p.locator('[data-key=master]').fill('0.42')
        click(p, '[data-tab=Input]')
        p.locator('[data-key=touch]').select_option('on')
        p.locator('[data-key=layout]').select_option('pad')
        click(p, '[data-tab=Driving]')
        p.locator('[data-key=devUnlock]').check()
        dismiss(p)
        click(p, '[data-act=setup]')
        p.locator('[data-field=laps]').select_option('1')
        p.locator('[data-field=opponents]').select_option('1')
        dismiss(p)
        p.reload(wait_until='domcontentloaded')
        saved=p.evaluate("JSON.parse(localStorage.getItem('gridline.racing.v1'))")
        assert saved['settings']['master']==.42 and saved['settings']['devUnlock']
        p.evaluate("""async () => {
            const url=performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname==='/src/ui/GarageScene.ts').name;
            const {GarageScene}=await import(url),draw=GarageScene.prototype.draw;
            GarageScene.prototype.draw=function(renderer,dt){draw.call(this,renderer,dt);window.memory={...renderer.info.memory}}
        }""")
        p.wait_for_function('window.memory?.geometries>0')
        baseline=p.evaluate('window.memory')
        for circuit in ['sunset-coast','canyon-switchbacks','metro-harbor']:
            click(p, '[data-act=setup]')
            click(p, '[data-act=track][data-value='+circuit+']')
            dismiss(p)
            click(p, '[data-act=start]')
            expect(p.locator('[data-read=speed]')).to_have_text('0',timeout=90000)
            expect(p.locator('[data-drive=pad]')).to_be_visible()
            p.wait_for_timeout(3500)
            p.keyboard.down('w')
            p.wait_for_function("Number(document.querySelector('[data-read=speed]')?.textContent)>12",timeout=30000)
            p.keyboard.up('w')
            click(p, '[data-hud-act=cameraCycle]')
            if circuit=='sunset-coast':shot(p,'race')
            click(p, '[data-hud-act=resetCar]')
            click(p, '[data-hud-act=pause]')
            click(p, '[data-garage]')
            expect(p.locator('#garage-view canvas')).to_be_visible()
            p.wait_for_timeout(450)
            memory=p.evaluate('window.memory')
            assert memory['geometries']<=baseline['geometries']+2 and memory['textures']<=baseline['textures']+1,(baseline,memory)
        print('Solo, three circuits, controls, audio, touch and persistence passed.',flush=True)

    def telemetry(p):
        p.evaluate("""async () => {
          const url=performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname==='/src/entities/CarEntity.ts').name;
          const {CarEntity}=await import(url);
          const update=CarEntity.prototype.update;
          window.poses={};
          CarEntity.prototype.update=function(s){window.poses[s.id]=s.position;return update.call(this,s)}
        }""")

    def endurance(p):
        # Only the test driver supplies AI controls after verifying guest keyboard input.
        # Run extra ordinary 1/60 steps to exercise checkpoints and finish at CI speeds.
        p.evaluate("""async () => {
          const loaded=path=>performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname===path).name;
          const {Race}=await import(loaded('/src/core/Race.ts')),{AIDriver}=await import(loaded('/src/ai/AIDriver.ts'));
          const step=Race.prototype.step;
          Race.prototype.step=function(inputs,dt){
            this.vehicles.forEach((d,i)=>{d.ai??=new AIDriver(i,'Medium',false)});
            for(let i=0;i<12;i++)step.call(this,inputs,dt)
          }
        }""")

    def party(kind):
        a,b=client(peer=True),client(peer=True)
        print(kind+' clients loaded',flush=True)
        for i,p in enumerate([a,b]):
            telemetry(p)
            click(p,'.head-actions [data-act=lobby]')
            p.locator('[data-field=name]').fill(['Host','Guest'][i])
            p.locator('[data-field=name]').press('Tab')
        if kind=='lan':
            click(a,'[data-lobby=create]')
            expect(a.locator('.room-code strong')).to_have_text(__import__('re').compile('^[A-Z]{4}$'))
            b.locator('[data-draft=room]').fill(a.locator('.room-code strong').inner_text())
            click(b,'[data-lobby=join]')
        else:
            for p in [a,b]:click(p,'[data-mode="Manual exchange"]')
            click(a,'[data-lobby=offer]')
            offer=a.locator('[data-output]').input_value()
            click(b,'[data-role=join]')
            b.locator('[data-draft=sdp]').fill(offer)
            click(b,'[data-lobby=answer]')
            answer=b.locator('[data-output]').input_value()
            a.locator('[data-draft=sdp]').fill(answer)
            click(a,'[data-lobby=accept]')
        expect(a.locator('.roster li')).to_have_count(2,timeout=60000)
        print(kind+' channels connected',flush=True)
        b.locator('[data-draft=chat]').fill('Grid ready')
        click(b,'[data-lobby=chat]')
        expect(a.locator('.chat-log')).to_contain_text('Grid ready')
        a.locator('dialog [data-field=laps]').select_option('1')
        click(b,'[data-lobby=ready]')
        expect(a.locator('.roster')).to_contain_text('Ready')
        click(a,'[data-lobby=start]')
        for p in [a,b]:
            expect(p.locator('[data-read=grid]')).to_have_text('/ 2',timeout=60000)
        b.wait_for_timeout(3400)
        before=b.evaluate('window.poses')
        b.keyboard.down('w')
        b.wait_for_function("Number(document.querySelector('[data-read=speed]')?.textContent)>20",timeout=60000)
        b.keyboard.up('w')
        after=b.evaluate('window.poses')
        assert any(sum(abs(x-y) for x,y in zip(pos,before[k]))>1 for k,pos in after.items() if k in before),(before,after)
        assert len(b.evaluate('window.poses'))==2
        endurance(a)
        print(kind+' keyboard and replication verified; running finish',flush=True)
        for p in [a,b]:
            expect(p.locator('dialog[open] .results-table tbody tr')).to_have_count(2,timeout=180000)
            assert p.evaluate("JSON.parse(localStorage.getItem('gridline.racing.v1')).credits")>0
        assert a.locator('.results-table tr:first-child td:nth-child(3)').inner_text()==b.locator('.results-table tr:first-child td:nth-child(3)').inner_text()
        # Seed a funded profile, then exercise the real purchase and reload flow.
        click(a,'dialog [data-garage]')
        a.evaluate("""() => {const k='gridline.racing.v1',p=JSON.parse(localStorage.getItem(k));p.credits=3000;p.car='tarmac-rally';localStorage.setItem(k,JSON.stringify(p))}""")
        a.reload(wait_until='domcontentloaded')
        click(a,'[data-act=unlock]')
        a.reload(wait_until='domcontentloaded')
        profile=a.evaluate("JSON.parse(localStorage.getItem('gridline.racing.v1'))")
        assert 'tarmac-rally' in profile['unlocked'] and profile['credits']==600
        for p in [a,b]:p.context.close()
        print(kind+' WebRTC room, countdown, guest driving, replicated poses, finish and rewards passed.',flush=True)

    if mode in ['inspect','all']:
        page=client()
        inspect(page)
        page.context.close()
        p=client(True)
        shot(p,'mobile')
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        p.context.close()
    if mode=='shot':
        p=client()
        shot(p,'garage')
        print(p.locator('body').inner_text()[:400])
    for kind in ['lan','manual']:
        if mode in [kind,'all']:party(kind)
    browser.close()
    assert not errors,errors

