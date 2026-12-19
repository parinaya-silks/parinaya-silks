"""Loopback-only product publishing and real touch/pointer gallery acceptance."""
import os,re,subprocess,base64
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
assert os.environ.get('FIRESTORE_EMULATOR_HOST')=='127.0.0.1:8080'
assert os.environ.get('FIREBASE_AUTH_EMULATOR_HOST')=='127.0.0.1:9099'
assert not os.environ.get('VERCEL')
subprocess.run(['node','--import','tsx','scripts/homepage-fixture-control.ts','seed'],check=True,capture_output=True)
origin='http://127.0.0.1:3100'
with sync_playwright() as p:
 browser=p.chromium.launch();ctx=browser.new_context(viewport={'width':390,'height':900},is_mobile=True,has_touch=True,reduced_motion='reduce')
 ctx.route('https://**/*',lambda r:r.abort())
 ctx.route('https://res.cloudinary.com/parinaya-emulator/**',lambda r:r.fulfill(status=200,content_type='image/jpeg',body=Path('public/assets/customer-auth-portrait.jpg').read_bytes()))
 def upload(route):
  match=re.search(b'name="public_id"\r\n\r\n([^\r]+)',route.request.post_data_buffer);assert match
  ctx.request.post('http://127.0.0.1:3200/test/upload',data={'publicId':match.group(1).decode()})
  route.fulfill(status=200,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body='{}')
 ctx.route('https://api.cloudinary.com/v1_1/parinaya-emulator/image/upload',upload)
 page=ctx.new_page();errors=[];saves=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 def observe(request):
  if request.url.endswith('/api/catalog') and request.method=='POST' and request.post_data_json.get('action')=='save':saves.append(request.post_data_json)
 page.on('request',observe)
 page.goto(origin+'/admin/products/new');page.get_by_label('Email',exact=True).fill('parinayasilks.in@gmail.com');page.get_by_label('Password',exact=True).fill(os.environ['PARINAYA_ADMIN_TEST_PASSWORD']);page.get_by_role('button',name='Sign In',exact=True).click()
 expect(page.get_by_role('heading',name='Add Product',exact=True)).to_be_visible()
 expect(page.get_by_label('Product Code',exact=True)).to_have_value('')
 page.get_by_label('Product name',exact=True).fill('Code Free Swipe Saree');page.get_by_role('button',name='Save Draft',exact=True).filter(visible=True).first.click()
 expect(page.get_by_role('heading',name='Edit Product',exact=True)).to_be_visible();assert saves[-1]['product']['sku']==''
 page.get_by_label('Description',exact=True).fill('Synthetic local product for gallery acceptance.')
 page.get_by_label('Category',exact=True).select_option('j'*18+'00')
 page.get_by_label('Selling price (₹)',exact=True).fill('1250');page.get_by_label('Stock quantity',exact=True).fill('3')
 png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1sAAAAASUVORK5CYII=')
 page.get_by_label('Add photos',exact=True).set_input_files([{'name':str(i)+'.png','mimeType':'image/png','buffer':png} for i in range(3)])
 expect(page.get_by_label('Photo 3 description',exact=True)).to_be_visible()
 for i in range(1,4):page.get_by_label(f'Photo {i} description',exact=True).fill(f'Saree photo {i}')
 page.get_by_role('button',name='Publish Product',exact=True).filter(visible=True).first.click();expect(page.get_by_text('Enter a product code before publishing.',exact=True)).to_be_visible()
 page.get_by_label('Product Code',exact=True).fill(' parinaya00410 ');page.get_by_role('button',name='Publish Product',exact=True).filter(visible=True).first.click();expect(page.get_by_text('Product saved.',exact=True)).to_be_visible()
 assert saves[-1]['product']['status']=='Published' and saves[-1]['product']['sku']=='PARINAYA00410'
 print('Manual-code creation and publication passed.',flush=True)
 slug=saves[-1]['product']['slug'];page.reload();expect(page.get_by_label('Product name',exact=True)).to_have_value('Code Free Swipe Saree');expect(page.get_by_label('Product Code',exact=True)).to_have_value('PARINAYA00410')
 page.get_by_label('Description',exact=True).fill('Updated code-free description.');page.get_by_role('button',name='Save Changes',exact=True).filter(visible=True).first.click();expect(page.get_by_text('Product saved.',exact=True)).to_be_visible();assert saves[-1]['product']['sku']=='PARINAYA00410'
 # Give this newly created, verified fixture a historical code. The existing
 # homepage fixture intentionally has no trusted upload record and is read-only.
 product_id=page.url.rsplit('/',1)[1]
 seed_code="""import {initializeApp,deleteApp} from 'firebase-admin/app';import {getFirestore,FieldValue} from 'firebase-admin/firestore';
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.VERCEL)throw Error('Loopback only');
 const app=initializeApp({projectId:'parinaya-silks'});const db=getFirestore(app);await db.doc('products/'+process.argv[1]).update({sku:'PS-xJHpfzzg0EL2T0zvyxDN',revision:FieldValue.increment(1)});await db.terminate();await deleteApp(app);"""
 subprocess.run(['node','--import','tsx','--input-type=module','-e',seed_code,product_id],check=True,capture_output=True)
 page.reload();expect(page.get_by_label('Product name',exact=True)).to_be_visible();expect(page.get_by_label('Product Code',exact=True)).to_have_value('PS-xJHpfzzg0EL2T0zvyxDN')
 page.get_by_label('Description',exact=True).fill('Updated legacy product.');page.get_by_role('button',name='Save Changes',exact=True).filter(visible=True).first.click();expect(page.get_by_text('Product saved.',exact=True)).to_be_visible();assert saves[-1]['product']['sku']=='PS-xJHpfzzg0EL2T0zvyxDN'
 before_code={k:v for k,v in saves[-1]['product'].items() if k!='sku'}
 page.get_by_label('Product Code',exact=True).fill(' parinaya00411 ');page.get_by_role('button',name='Save Changes',exact=True).filter(visible=True).first.click();expect(page.get_by_text('Product saved.',exact=True)).to_be_visible()
 assert {k:v for k,v in saves[-1]['product'].items() if k!='sku'}==before_code
 assert page.url.endswith('/'+product_id);page.reload();expect(page.get_by_label('Product Code',exact=True)).to_have_value('PARINAYA00411')
 page.get_by_label('Product Code',exact=True).fill('home-0');page.get_by_role('button',name='Save Changes',exact=True).filter(visible=True).first.click();expect(page.get_by_text('This product code is already assigned to another product.',exact=True)).to_be_visible()
 page.get_by_label('Product Code',exact=True).fill('PARINAYA00411');page.get_by_role('button',name='Save Changes',exact=True).filter(visible=True).first.click();expect(page.get_by_text('Product saved.',exact=True)).to_be_visible()
 print('Custom-code edits, unchanged legacy spelling and duplicate rejection passed.',flush=True)
 page.goto(origin+'/product/'+slug);frame=page.locator('.product-gallery-frame');expect(frame).to_be_visible();expect(page.locator('.product-information a[href*="wa.me"]')).to_have_attribute('href',re.compile('PARINAYA00411'));expect(page.locator('footer').get_by_text('Website Designed & Developed by Pavan Kumar C',exact=True)).to_be_visible();cdp=ctx.new_cdp_session(page)
 def state(index,total=3):
  expect(frame).to_contain_text(f'{index} / {total}');thumb=page.locator('.product-gallery > div').nth(1).locator('button').nth(index-1)
  assert 'ring-2' in thumb.get_attribute('class');expect(frame.locator('img')).to_have_attribute('src',thumb.locator('img').get_attribute('src'))
 def touch(dx,dy=0,cancel=False):
  frame.scroll_into_view_if_needed();box=frame.bounding_box();x=box['x']+box['width']/2;y=max(120,box['y']+box['height']/2)
  cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
  for n in range(1,6):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+dx*n/5,'y':y+dy*n/5}]})
  cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel' if cancel else 'touchEnd','touchPoints':[]})
 state(1);touch(-100);state(2);touch(-100);state(3);touch(-100);state(3);touch(100);state(2)
 touch(-8);state(2);touch(-100,cancel=True);state(2)
 frame.scroll_into_view_if_needed();before=page.evaluate('scrollY');touch(0,-110);state(2);assert page.evaluate('scrollY')>before,'Vertical swipe must scroll the page'
 thumbs=page.locator('.product-gallery > div').nth(1).locator('button');thumbs.first.click();state(1);touch(100);state(1)
 page.get_by_role('button',name='Zoom image',exact=True).click();expect(page.get_by_alt_text('Enlarged high resolution view',exact=True)).to_be_visible();state(1);page.get_by_role('button',name='Close zoom modal',exact=True).click()
 # Mouse drag exercises the same pointer handlers without native image dragging.
 desktop=browser.new_context(viewport={'width':1440,'height':1000});desktop.route('https://**/*',lambda r:r.abort());tab=desktop.new_page();tab.goto(origin+'/product/'+slug)
 main=tab.locator('.product-gallery-frame');expect(main).to_be_visible();box=main.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
 tab.mouse.move(x,y);tab.mouse.down();tab.mouse.move(x-100,y,steps=5);tab.mouse.up();expect(main).to_contain_text('2 / 3')
 # Actual one-image product, with a legacy saved code kept out of product copy.
 page.goto(origin+'/product/home-saree-0');expect(frame).to_contain_text('1 / 1');touch(-100);expect(frame).to_contain_text('1 / 1');touch(100);expect(frame).to_contain_text('1 / 1');assert 'HOME-0' not in page.locator('main').inner_text()
 for width in [320,390,768,1440]:
  tab.set_viewport_size({'width':width,'height':1000});assert tab.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
 page.goto(origin+'/');expect(page.locator('footer').get_by_text('Website Designed & Developed by Pavan Kumar C',exact=True)).to_be_visible()
 assert not errors,errors
 browser.close()
print('Product codes: manual creation/publication, legacy retention, editable codes and duplicate rejection passed. Both developer credits retained. Gallery: real touch, scroll, boundaries, cancellation, thumbnails, counter, zoom, mouse drag, one image and responsive layouts passed.')
