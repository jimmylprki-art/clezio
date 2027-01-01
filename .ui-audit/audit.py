"""Auditoria de layout: abre cada tela e janela em várias larguras e confere corte, rolagem lateral e botões cobertos."""
import json,os,re,subprocess,sys,time,datetime
from collections import OrderedDict
from playwright.sync_api import sync_playwright
engine=sys.argv[1]; sizes=[tuple(map(int,s.split('x'))) for s in sys.argv[2].split(',')]; out=sys.argv[3]; exe=os.environ.get('CHROME_BIN') if engine=='chromium' and not os.environ.get('CI') else None
os.makedirs(out,exist_ok=True)
D=lambda n:(datetime.date.today()+datetime.timedelta(days=n)).isoformat()
long='Distribuidora de Alimentos e Bebidas Catarinense Ltda'
EXTRA=dict(
 people=[dict(id='p1',name='Maria Aparecida dos Santos Oliveira',kind='employee',role='Cozinheira',pixKey='maria.aparecida.oliveira@exemplo.com.br',pixKeyType='email',phone='48999990000',agreedAmount=1850.5,recurring=True,frequency='weekly',weekday=5,startDate=D(0)),
         dict(id='p2',name=long,kind='supplier',pixKey='00000000000191',pixKeyType='cnpj',document='00.000.000/0001-91',requiresInvoice=True,agreedAmount=12500)],
 customCategories=[dict(id='c1',name='Aluguel e contas da casa da praia',direction='pay',fields=[dict(id='f1',label='Número do contrato',type='text')]),dict(id='c2',name='Me devem',direction='receive',fields=[])],
 receivables=[dict(id='r1',creditor='James Roberto da Silva Sauro',category='Me devem',totalAmount=123456.78,dueDate=D(-3),customCategoryId='c2')],
 events=[dict(id='e1',title='Reunião com o contador sobre o imposto do MEI',date=D(1),time='09:30')])
BILLS=[dict(id='b1',creditor=long,category='Moradia',totalAmount=123456.78,paidAmount=1000,dueDate=D(-4),barcode='2'*47),
 dict(id='b2',creditor='Aluguel',category='Aluguel e contas da casa da praia',customCategoryId='c1',totalAmount=2300,dueDate=D(0),extra=dict(f1='A-123')),
 dict(id='b3',creditor=long,category='Equipe',payeeId='p2',totalAmount=12500,paidAmount=12500,dueDate=D(-1),invoiceRequired=True,invoicePendingSince=D(-5),payments=[dict(date=D(-5)+'T10:00:00',amount=12500)])]
SEED="""([x,b,big])=>{const k='clezio.state.v1';const s=JSON.parse(localStorage.getItem(k));Object.assign(s,x);s.bills=[...b,...s.bills];s.settings.bigText=big;s.settings.income=8500;s.updatedAt=Date.now()+1e6;return JSON.stringify(s)}"""
CHECK=r"""()=>{
 const issues=[];const vw=document.documentElement.clientWidth,vh=innerHeight;
 const dlg=[...document.querySelectorAll('[role=dialog],nav[aria-label=Menu]')].pop();const root=dlg||document.body;
 const name=e=>`${e.tagName.toLowerCase()}"${(e.getAttribute('aria-label')||e.innerText||e.placeholder||e.type||'').trim().replace(/\s+/g,' ').slice(0,45)}"`;
 const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>1&&r.height>1&&c.visibility!=='hidden'&&c.opacity!=='0'};
 const scroller=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const o=getComputedStyle(p).overflowX;if(p!==dlg&&(o==='auto'||o==='scroll'||o==='hidden'))return p}return null};
 if(document.documentElement.scrollWidth>vw+1)issues.push(`PAGINA rola para o lado ${document.documentElement.scrollWidth}>${vw}`);
 if(dlg){const r=dlg.getBoundingClientRect();if(r.top<-1||r.bottom>vh+1||r.left<-1||r.right>vw+1)issues.push(`JANELA fora da tela topo=${Math.round(r.top)} base=${Math.round(r.bottom)}/${vh} dir=${Math.round(r.right)}/${vw}`);if(dlg.scrollWidth>dlg.clientWidth+1)issues.push(`JANELA rola para o lado ${dlg.scrollWidth}>${dlg.clientWidth}`)}
 for(const e of root.querySelectorAll('*')){if(!vis(e)||e.closest('svg')&&e.tagName!=='svg')continue;const r=e.getBoundingClientRect();
  if((r.right>vw+1||r.left<-1)&&!scroller(e)&&!e.closest('.sr-only'))issues.push(`FORA ${name(e)} ${Math.round(r.left)}..${Math.round(r.right)}`);
 }
 for(const e of root.querySelectorAll('.amount')){if(!vis(e))continue;const r=e.getBoundingClientRect(),q=e.parentElement.getBoundingClientRect();if(r.right>q.right+1.5||r.left<q.left-1.5)issues.push(`VALOR SAI DO QUADRO ${name(e)} ${Math.round(r.right-q.right)}px`)}
 for(const e of root.querySelectorAll('.amount'))if(vis(e)&&e.scrollWidth>e.clientWidth+1&&e.clientWidth)issues.push(`VALOR NAO CABE ${name(e)} ${e.scrollWidth}>${e.clientWidth}`);
 const sel='button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button]';
 for(const e of root.querySelectorAll(sel)){if(!vis(e)||e.disabled||e.closest('[aria-hidden=true]')||e.closest('.sr-only')||e.classList.contains('sr-only'))continue;
  if(e.getAttribute('aria-label')==='Fechar'&&e.className.includes('absolute inset-0'))continue;
  e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});const r=e.getBoundingClientRect();
  const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);
  const lab=e.closest('label');
  if(!hit||!(e.contains(hit)||hit.contains(e)&&hit===lab||lab&&lab.contains(hit)))issues.push(`COBERTO ${name(e)} por ${hit?name(hit):'nada'} em ${Math.round(x)},${Math.round(y)}`);
  if(e.classList.contains('tap')){for(const dy of[-14,14]){const t=document.elementFromPoint(x,y+dy);if(!t||!e.contains(t))issues.push(`TOQUE ${name(e)} ${dy}: ${t&&name(t)}`)}continue}
  const box=(e.type==='checkbox'||e.type==='radio')&&lab?lab.getBoundingClientRect():r;
  if(box.height<28||box.width<28)issues.push(`PEQUENO ${name(e)} ${Math.round(box.width)}x${Math.round(box.height)}`);
  if(e.tagName==='BUTTON'&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).textOverflow!=='ellipsis')issues.push(`TEXTO CORTADO ${name(e)} ${e.scrollWidth}>${e.clientWidth}`);
 }
 scrollTo(0,0);if(dlg)dlg.scrollTop=0;return [...new Set(issues)]}"""
srv=subprocess.Popen(['npx','vite','preview','--port','4199','--strictPort'],stdout=subprocess.DEVNULL,start_new_session=True);time.sleep(4)
found=OrderedDict();views=0;errs=set()
SECS=['Boletos','Cartões','Contas','Eu pago','Me devem','Comprovantes']
def go(pg,v):
  pg.goto('http://localhost:4199/');pg.locator('nav button').first.wait_for()
  if v in SECS:
    pg.locator('nav button',has_text='Financeiro').click();pg.locator('main .grid button',has_text=re.compile('^'+v+'$')).first.click()
  elif v=='Menu': pg.get_by_label('Abrir menu').click()
  elif v=='Preferências': pg.locator('header').get_by_label('Preferências').click()
  else: pg.locator('nav button',has_text=v).click()
  pg.wait_for_timeout(120)
def rec(pg,tag,cfg):
  global views;views+=1
  for i in pg.evaluate(CHECK): found.setdefault(re.sub(r'\d+','#',tag+' | '+i),[]).append((cfg,i))
SKIP=re.compile(r'sair|apagar|excluir|remover|reiniciar|zerar|baixar|exportar|compartilhar|copiar|lixeira|foto|câmera|galeria|microfone|falar|ativar|testar|google',re.I)
try:
 with sync_playwright() as p:
  b=getattr(p,engine).launch(**({'executable_path':exe,'args':['--no-sandbox']} if exe else {}))
  for (w,h) in sizes:
   for big in (False,True):
    cfg=f'{w}x{h}{"+grande" if big else ""}'
    ctx=b.new_context(viewport=dict(width=w,height=h),has_touch=True,locale='pt-BR',timezone_id='America/Sao_Paulo',service_workers='block')
    if os.environ.get('WIDE'): ctx.add_init_script("document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent=\"*{font-family:'DejaVu Sans'!important}\";document.head.append(s)})")
    pg=ctx.new_page();pg.set_default_timeout(4000);pg.on('pageerror',lambda e:errs.add(str(e)[:200]))
    pg.goto('http://localhost:4199/');
    for _ in range(40):
      if pg.evaluate("localStorage.getItem('clezio.state.v1')"): break
      pg.wait_for_timeout(200)
    seed=pg.evaluate(SEED,[EXTRA,BILLS,big]);ctx.add_init_script("localStorage.setItem('clezio.state.v1',%s)"%json.dumps(seed))
    for v in ['Início','Secretário',*SECS,'Pix','Menu','Preferências']:
      go(pg,v);rec(pg,v,cfg);pg.screenshot(path=f'{out}/{engine}-{cfg}-{v}.png')
      scope='[role=dialog] button' if v in('Menu','Preferências') else 'main button'
      labels=pg.eval_on_selector_all(scope,"es=>es.map(e=>(e.getAttribute('aria-label')||e.innerText||'').trim().replace(/\\s+/g,' '))")
      seen=set()
      for i,l in enumerate(labels):
        k=re.sub(r'\d+','',l)
        if not l or k in seen or SKIP.search(l) or l in SECS or l=='Fechar' or len(seen)>22: continue
        seen.add(k)
        try:
          go(pg,v);t=pg.locator(scope).nth(i)
          if t.is_disabled(): continue
          before=pg.locator('[role=dialog]').count();t.click();pg.wait_for_timeout(150)
          rec(pg,f'{v} > {l[:40]}',cfg)
          if pg.locator('[role=dialog]').count() and w in(360,390): pg.screenshot(path=f'{out}/{engine}-{cfg}-{v}-{re.sub(r"[^A-Za-zÀ-ú]+","_",l)[:25]}.png')
        except Exception as e: found.setdefault(f'{v} > {l[:40]} | CLIQUE FALHOU',[]).append((cfg,str(e).split(chr(10))[0][:160]))
    ctx.close();print('ok',engine,cfg,flush=True)
  b.close()
finally: os.killpg(srv.pid,15)
print(f'== {engine}: {views} telas; {len(found)} problemas distintos; erros JS: {sorted(errs)}')
for k,l in found.items(): print(f'{len(l):3}x {l[0][0]:16} {k.split(" | ")[0]} | {l[0][1]}')
json.dump({k:v for k,v in found.items()},open(f'{out}/{engine}.json','w'),ensure_ascii=False)
sys.exit(1 if found or errs else 0)
