import {safeDeletion} from './safeDeletion.ts';
import {publicContact} from '../src/contact/model.ts';
import {assertStoreOpen,maintenanceSettings} from './maintenance.ts';
import type {RouteCalculator} from './routes.ts';
import {publicPayment} from '../src/payments/model.ts';
import {couponDiscoveryService} from './couponDiscovery.ts';
import {categoryService} from './categories.ts';
import {loyaltyService} from './loyalty.ts';
import {enquiriesService} from './enquiries.ts';
import {storeSettingsService} from './storeSettings.ts';
import {aboutService} from './about.ts';
import {contactService} from './contact.ts';
import {websiteTextService} from './websiteText.ts';
import {campaignService} from './campaigns.ts';
import { createHash } from 'node:crypto';
import { FieldPath, FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import { MAX_IMAGE_BYTES, ProductError, normalizeProductCode, productFields, emptyProduct, validateProduct, type ProductRecord, type ProductImage } from '../src/products/model.ts';
import type { CloudinaryMedia, UploadTicket } from './cloudinary.ts';
import { CatalogConfigurationError } from './errors.ts';
import {loginAppearanceService} from './loginAppearance.ts';
import {publicProduct} from './publicProduct.ts';
import {shoppingService} from './shopping.ts';
import {deliveryService} from './delivery.ts';
import {newlyLowStock} from '../src/orders/model.ts';
import {sitemap} from './seo.ts';
import {browseService} from './browse.ts';
import {contentService} from './content.ts';
import {businessService} from './business.ts';
import {customerUid} from '../src/admin/customers/model.ts';
import {customerDirectoryService} from './customerDirectory.ts';
import {ordersService} from './orders.ts';
import {shippingService} from './shipping.ts';

type Dependencies={routeCalculator?:RouteCalculator;database:Firestore;auth:Pick<Auth,'verifyIdToken'>&Partial<Pick<Auth,'getUser'>>;media:CloudinaryMedia};
const idPattern=/^[A-Za-z0-9]{20}$/;
function id(value:unknown):string {if(typeof value!=='string'||!idPattern.test(value)) throw new ProductError('invalid','Invalid product ID.');return value;}
function keys(value:Record<string,unknown>,allowed:string[]) {if(Object.keys(value).some(key=>!allowed.includes(key))) throw new ProductError('invalid','Unsupported request fields.');}
function mediaId(value:unknown):string {if(typeof value!=='string'||!/^[a-f0-9]{32}$/.test(value))throw new ProductError('invalid','Invalid media ID.');return value;}

export function catalogService({database:db,auth,media,routeCalculator}:Dependencies) {
  async function authenticate(token:string) {
    let user;
    try { user=await auth.verifyIdToken(token,true); } catch(error) {
      const code=typeof error==='object' && error!==null && 'code' in error ? error.code : '';
      if(['auth/argument-error','auth/invalid-argument','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found'].includes(code as string)) throw new ProductError('unauthorized','Sign in again to continue.');
      if(['app/invalid-credential','auth/invalid-credential','auth/insufficient-permission'].includes(code as string)) throw new CatalogConfigurationError('Firebase token verification is not configured.', 'firebase-auth-configuration', {cause:error});
      throw error;
    }
    if(user.aud!=='parinaya-silks')throw new ProductError('unauthorized','Sign in again to continue.');
    return user;
  }
  async function administrator(token:string) {
    const user=await authenticate(token);
    if(user.admin!==true || (await db.doc(`adminAccess/${user.uid}`).get()).data()?.enabled!==true) throw new ProductError('permission','Active administrator permission is required.');
    return user.uid;
  }
  async function transactionAccess(transaction:Transaction,uid:string) {if((await transaction.get(db.doc(`adminAccess/${uid}`))).data()?.enabled!==true)throw new ProductError('permission','Active administrator permission is required.');}
  const content=contentService(db,transactionAccess,async(doc,name)=>publicProduct(await present(doc,name)),async slug=>{try{await campaigns.publicGet(slug);return true;}catch(e){if((e as {code?:string}).code==='not-found')return false;throw e;}});
  const contacts=contactService(db,transactionAccess);
  const loyalty=loyaltyService(db);
  const enquiries=enquiriesService(db,transactionAccess);
  const storeSettings=storeSettingsService(db,transactionAccess);
  const about=aboutService(db,transactionAccess),aboutMedia=loginAppearanceService(db,media,transactionAccess,'about');
  const websiteText=websiteTextService(db,transactionAccess);
  const homeMedia=loginAppearanceService(db,media,transactionAccess,'home');
  const business=businessService(db,transactionAccess);
  const campaigns=campaignService(db,media,transactionAccess,async(doc,name)=>publicProduct(await present(doc,name)));
  const customers=customerDirectoryService(db,auth);
  const shipping=shippingService(db,transactionAccess);
  const appearance=loginAppearanceService(db,media,transactionAccess);
  const categoryMedia=loginAppearanceService(db,media,transactionAccess,'category'),saveCategory=categoryService(db,transactionAccess);
  async function present(document:FirebaseFirestore.DocumentSnapshot,categoryName?:string):Promise<ProductRecord> {
    const data=document.data()!;
    if(data.schemaVersion!==1) throw new ProductError('schema','This product needs an owner-reviewed schema migration.');
    const optionalDefaults=emptyProduct();
    const optional=new Set(['originalPricePaise','fabric','weaveType','zariType','colorName','colorHex','sareeLength','blouseIncluded','blouseDetails','careInstructions','weightGrams','featured','newArrival','videoUrl']);
    const input=Object.fromEntries(productFields.map(key=>[key,data[key]===undefined&&optional.has(key)?optionalDefaults[key]:data[key]]));
    input.images=(data.images||[]).map(({mediaId,alt}:ProductImage)=>({mediaId,alt}));
    const clean=validateProduct(input,{allowMissingCode:true});
    const images:ProductImage[]=data.images.map((item:ProductImage)=>Object.fromEntries((['mediaId','alt','assetId','publicId','url','width','height','bytes','format','version'] as const).map(key=>[key,item[key]])));
    const category=categoryName ?? (clean.categoryId ? (await db.doc(`categories/${clean.categoryId}`).get()).data()?.name || 'Category unavailable' : 'Unassigned');
    return {...clean,id:document.id,images,revision:data.revision,createdAt:data.createdAt.toMillis(),updatedAt:data.updatedAt.toMillis(),categoryName:category};
  }
  async function list(isAdmin:boolean,cursor?:unknown) {
    let query:FirebaseFirestore.Query=db.collection('products');
    if(!isAdmin)query=query.where('status','==','Published');
    query=query.orderBy('createdAt','desc').orderBy(FieldPath.documentId(),'desc');
    if(cursor) {const after=await db.doc(`products/${id(cursor)}`).get();if(!after.exists)throw new ProductError('invalid','Invalid page cursor.');query=query.startAfter(after);}
    const snapshot=await query.limit(50).get();
    const categoryIds=[...new Set(snapshot.docs.map(doc=>doc.data().categoryId).filter(value=>typeof value==='string' && idPattern.test(value)))];
    const categories=categoryIds.length ? await db.getAll(...categoryIds.map(id=>db.doc(`categories/${id}`))) : [];
    const byId=new Map(categories.map(category=>[category.id,category.data()]));
    const items:ProductRecord[]=[];
    for(const document of snapshot.docs) {
      const category=byId.get(document.data().categoryId);
      if(!isAdmin && category?.enabled!==true)continue;
      items.push(await present(document,category?.name || 'Unassigned'));
    }
    return {items,nextCursor:snapshot.size===50?snapshot.docs.at(-1)!.id:null};
  }
  async function publicGet(slug:unknown) {
    await assertStoreOpen(db);
    if(typeof slug!=='string'||slug.length>100||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw new ProductError('not-found','Product not found.');
    const reservation=await db.doc(`productSlugs/${slug}`).get();
    if(!reservation.exists)throw new ProductError('not-found','Product not found.');
    const document=await db.doc(`products/${id(reservation.data()!.productId)}`).get();
    const data=document.data();
    if(!data || data.status!=='Published' || !idPattern.test(data.categoryId))throw new ProductError('not-found','Product not found.');
    const category=await db.doc(`categories/${data.categoryId}`).get();
    if(category.data()?.enabled!==true)throw new ProductError('not-found','Product not found.');
    return publicProduct(await present(document,category.data()!.name));
  }
  async function save(uid:string,body:Record<string,unknown>) {
    keys(body,['action','id','expectedRevision','operationId','product']);
    const productId=id(body.id), submitted=validateProduct(body.product,{allowMissingCode:true});
    if(!Number.isSafeInteger(body.expectedRevision) || (body.expectedRevision as number)<0 || typeof body.operationId!=='string' || !/^[a-f0-9]{32}$/.test(body.operationId))throw new ProductError('invalid','Invalid save revision or operation.');
    const reference=db.doc(`products/${productId}`),slugRef=db.doc(`productSlugs/${submitted.slug}`);
    await db.runTransaction(async transaction=>{
      await transactionAccess(transaction,uid);
      if((await transaction.get(db.doc('deletedRecords/products_'+productId))).exists)throw new ProductError('conflict','This product identity was permanently retired.');
      const previous=await transaction.get(reference);
      const old=previous.data();
      if(old && old.schemaVersion!==1)throw new ProductError('schema','This product needs an owner-reviewed schema migration.');
      // Reads keep legacy spelling. Only an explicitly changed/new code is normalized.
      const input={...submitted,sku:old?.sku===submitted.sku?submitted.sku:normalizeProductCode(submitted.sku)};
      validateProduct(input,{allowMissingCode:old?.status==='Published'&&!old.sku&&!input.sku});
      const operationHash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
      if(old && old.lastOperationId===body.operationId){if(old.lastOperationHash!==operationHash)throw new ProductError('conflict','This save operation was already used for different changes. Reload before saving.');return;}
      if((old?.revision || 0)!==body.expectedRevision)throw new ProductError('conflict','This product changed in another session. Reload before saving; your edits have been kept.');
      if(old && old.slug!==input.slug)throw new ProductError('invalid','The product URL slug cannot change.',{slug:'The saved URL is permanent.'});
      const slug=await transaction.get(slugRef);
      if(slug.exists && slug.data()!.productId!==productId)throw new ProductError('duplicate','That URL slug is already used.',{slug:'Choose another unique slug.'});
      if(old && !slug.exists)throw new ProductError('schema','The saved product slug reservation is missing. Contact the owner.');
      if(input.categoryId) {const category=await transaction.get(db.doc(`categories/${input.categoryId}`));const retainedDraft=input.status==='Draft'&&old?.categoryId===input.categoryId;if((!category.exists&&!retainedDraft) || (input.status==='Published'&&category.data()?.enabled!==true))throw new ProductError('invalid','Choose an enabled category before publishing.',{categoryId:'This category is missing or disabled.'});}
      const codeChanged=!!input.sku&&normalizeProductCode(input.sku)!==normalizeProductCode(typeof old?.sku==='string'?old.sku:'');
      const codeLock=db.doc('siteSettings/productCodeRevision');
      if(codeChanged){
        // One private coordination document serializes code assignments, including
        // two new products racing for an unused code. No backfill/index is needed.
        await transaction.get(codeLock);
        const codes=await transaction.get(db.collection('products').select('sku'));
        if(codes.docs.some(doc=>doc.id!==productId&&typeof doc.get('sku')==='string'&&normalizeProductCode(doc.get('sku'))===input.sku))throw new ProductError('duplicate','This product code is already assigned to another product.',{sku:'Enter a different unique product code.'});
      }
      const images:ProductImage[]=[];
      for(const image of input.images) {
        const record=await transaction.get(db.doc(`productMedia/${image.mediaId}`));
        const asset=record.data();
        if(!asset || asset.verified!==true || asset.productId!==productId)throw new ProductError('media','Images must finish trusted verification for this product.',{images:'Verify uploads before saving.'});
        images.push({...asset.metadata,mediaId:image.mediaId,alt:image.alt});
      }
      if(codeChanged)transaction.set(codeLock,{revision:FieldValue.increment(1)},{merge:true});
      const data={...input,images,schemaVersion:1,revision:(old?.revision||0)+1,lastOperationId:body.operationId,lastOperationHash:operationHash,updatedAt:FieldValue.serverTimestamp(),...(!old?{createdAt:FieldValue.serverTimestamp()}:{})};
      if(old&&(JSON.stringify(old.inventory)!==JSON.stringify(input.inventory)||old.lowStockThreshold!==input.lowStockThreshold)){transaction.create(db.doc('inventoryAudit/editor_'+body.operationId),{productId,actor:uid,reason:'Product editor inventory or threshold change',before:old.inventory,after:input.inventory,createdAt:FieldValue.serverTimestamp()});if(newlyLowStock(old.inventory,input.inventory,input.lowStockThreshold,old.lowStockThreshold))transaction.create(db.doc('adminNotifications/editor_'+body.operationId),{kind:'stock',target:'/admin/products/edit/'+productId,label:'Stock is low or unavailable',createdAt:FieldValue.serverTimestamp()});}
      if(!slug.exists)transaction.create(slugRef,{productId,createdAt:FieldValue.serverTimestamp()});
      if(previous.exists)transaction.update(reference,data);else transaction.create(reference,data);
    });
    return present(await reference.get());
  }
  async function sign(uid:string,body:Record<string,unknown>) {
    keys(body,['action','productId','mediaId','type','size']);
    const productId=id(body.productId),imageId=mediaId(body.mediaId);
    if(!['image/jpeg','image/png','image/webp'].includes(body.type as string) || !Number.isSafeInteger(body.size) || (body.size as number)<=0 || (body.size as number)>MAX_IMAGE_BYTES)throw new ProductError('invalid','Use JPEG, PNG or WebP images up to 10 MiB.');
    const reference=db.doc(`productMedia/${imageId}`);
    const ticket:UploadTicket={productId,uid,timestamp:Math.floor(Date.now()/1000),publicId:`parinaya-silks/products/${productId}/${imageId}`,verified:false};
    media.sign(ticket); // Missing credentials fail before any write.
    await db.runTransaction(async transaction=>{
      await transactionAccess(transaction,uid);
      const existing=await transaction.get(reference);
      const limitRef=db.doc(`catalogUploadLimits/${uid}_${new Date().toISOString().slice(0,10)}`);
      const limit=await transaction.get(limitRef);
      if(existing.exists) {
        const old=existing.data()!;
        if(old.uid!==uid || old.productId!==productId || old.verified || ticket.timestamp-old.timestamp>600)throw new ProductError('media','This upload attempt expired or completed. Select the image again.');
        Object.assign(ticket,old);
        return;
      }
      if((limit.data()?.count||0)>=100)throw new ProductError('media','Daily upload allowance reached. Contact the owner.');
      transaction.set(limitRef,{count:(limit.data()?.count||0)+1,updatedAt:FieldValue.serverTimestamp()});
      transaction.create(reference,{...ticket,createdAt:FieldValue.serverTimestamp()});
    });
    return {...media.sign(ticket),mediaId:imageId};
  }
  async function verify(uid:string,body:Record<string,unknown>) {
    keys(body,['action','productId','mediaId']);
    const productId=id(body.productId),imageId=mediaId(body.mediaId),ref=db.doc(`productMedia/${imageId}`);
    const document=await ref.get(),ticket=document.data() as UploadTicket|undefined;
    if(!ticket || ticket.productId!==productId || ticket.uid!==uid)throw new ProductError('permission','This upload does not belong to this product/session.');
    if(ticket.verified)return {...document.data()!.metadata,mediaId:imageId,alt:''};
    const metadata=await media.verify(ticket);
    await db.runTransaction(async transaction=>{await transactionAccess(transaction,uid);const current=await transaction.get(ref);if(current.data()?.productId!==productId)throw new ProductError('media','Upload changed.');transaction.update(ref,{verified:true,metadata,verifiedAt:FieldValue.serverTimestamp()});});
    return {...metadata,mediaId:imageId,alt:''};
  }
  const delivery=deliveryService(db,async(document,name)=>publicProduct(await present(document,name)));
  const orders=ordersService(db,transactionAccess,delivery.reviewInTransaction,routeCalculator);
  const availableOffers=couponDiscoveryService(db,orders.review);
  const shopping=shoppingService(db,async(document,name)=>publicProduct(await present(document,name)));
  return {
    paymentContext:{orders,authenticate,administrator},
    publicAvailability:async()=>{const settings=maintenanceSettings((await db.doc('siteSettings/maintenance').get()).data());return {...settings,email:publicContact((await db.doc('siteSettings/storeContent').get()).data()?.contact).email};},
    submitEnquiry:async(...args:Parameters<typeof enquiries.submit>)=>{await assertStoreOpen(db);return enquiries.submit(...args);},publicCoupons:async()=>{await assertStoreOpen(db);return availableOffers.publicList();},
    sitemap:async()=>{await assertStoreOpen(db);return sitemap(db);},
    publicCampaignList:async()=>{await assertStoreOpen(db);return campaigns.publicList();},publicCampaignGet:async(...args:Parameters<typeof campaigns.publicGet>)=>{await assertStoreOpen(db);return campaigns.publicGet(...args);},publicCampaignBrowse:async(...args:Parameters<typeof campaigns.browse>)=>{await assertStoreOpen(db);return campaigns.browse(...args);},
    publicBrowse:async(parameters:Record<string,string>)=>{await assertStoreOpen(db);return browseService(db,async(doc,name)=>publicProduct(await present(doc,name)))(parameters);},
    publicAppearance:async()=>{await assertStoreOpen(db);return appearance.publicGet();},publicContent:async()=>{await assertStoreOpen(db);return content.publicGet();},
    publicList:async(cursor?:unknown)=>{await assertStoreOpen(db);const page=await list(false,cursor);return {...page,items:page.items.map(publicProduct)};},publicGet,
    async privileged(token:string,body:Record<string,unknown>) {
      // Recovery and existing order/payment evidence remain accessible. All shopping and profile operations fail closed.
      if(/^(shopping:|bag:|wishlist:|addresses:|checkout:|profile:)/.test(String(body.action))||['orders:review','coupons:available','loyalty:account','loyalty:customerHistory'].includes(String(body.action)))await assertStoreOpen(db);
      if(body.action==='coupons:available')return availableOffers.personal((await authenticate(token)).uid,body);
      if(['loyalty:account','loyalty:customerHistory'].includes(String(body.action)))return loyalty.action((await authenticate(token)).uid,body);
      if(body.action==='profile:syncDirectory'){keys(body,['action']);return customers.sync((await authenticate(token)).uid);}
      if(body.action==='profile:update')return business.profile((await authenticate(token)).uid,body);
      if(typeof body.action==='string'&&body.action.startsWith('orders:')){const user=await authenticate(token);if(body.action==='orders:place'&&!(await db.doc('customerDirectory/'+user.uid).get()).exists&&(await db.doc('customerProfiles/'+user.uid).get()).exists)await customers.sync(user.uid);return orders.customer(user.uid,user.email||'',body);}
      if(typeof body.action==='string'&&/^(addresses:|checkout:)/.test(body.action))return delivery.action((await authenticate(token)).uid,body);
      if(typeof body.action==='string'&&/^(shopping:|bag:|wishlist:)/.test(body.action))return shopping.action((await authenticate(token)).uid,body);
      const uid=await administrator(token);
      if(body.action==='records:delete')return safeDeletion(db,transactionAccess)(uid,body);
      if(body.action==='maintenance:get'){keys(body,['action']);return maintenanceSettings((await db.doc('siteSettings/maintenance').get()).data());}
      if(body.action==='maintenance:save'){
       keys(body,['action','enabled','expectedRevision','operationId']);if(typeof body.enabled!=='boolean'||!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<0||typeof body.operationId!=='string'||!/^[a-f0-9]{32}$/.test(body.operationId))throw new ProductError('invalid','Invalid availability update.');
       await db.runTransaction(async tx=>{await transactionAccess(tx,uid);const ref=db.doc('siteSettings/maintenance'),old=(await tx.get(ref)).data();if(old&&old.operationId===body.operationId){if(old.enabled!==body.enabled||old.updatedBy!==uid)throw new ProductError('conflict','Operation already used.');return;}const current=maintenanceSettings(old);if(current.revision!==body.expectedRevision)throw new ProductError('conflict','Store availability changed. Reload before saving.');tx.set(ref,{schemaVersion:1,enabled:body.enabled,revision:current.revision+1,operationId:body.operationId,updatedBy:uid,updatedAt:FieldValue.serverTimestamp()});tx.set(db.doc('storefrontAvailability/current'),{schemaVersion:1,enabled:body.enabled,revision:current.revision+1});});return maintenanceSettings((await db.doc('siteSettings/maintenance').get()).data());
      }
      if(['loyalty:adminAccount','loyalty:adminHistory'].includes(String(body.action)))return loyalty.action(uid,body,true);
      if(typeof body.action==='string'&&body.action.startsWith('enquiries:'))return enquiries.admin(uid,body);
      if(typeof body.action==='string'&&body.action.startsWith('campaigns:'))return campaigns.admin(uid,body);
      if(body.action==='dashboard:orders')return orders.admin(uid,body);
      if(body.action==='customers:orders'){keys(body,['action','uid','cursor']);const target=customerUid(body.uid);if(!(await db.doc('customerProfiles/'+target).get()).exists)throw new ProductError('not-found','Customer profile not found.');const page=await orders.admin(uid,{action:'adminOrders:list',view:'history',pageSize:5,customerUid:target,...(body.cursor?{cursor:body.cursor}:{})}) as {items:any[];nextCursor:string|null};return {...page,items:page.items.map(order=>({id:order.id,reference:order.reference,createdAt:order.createdAt,status:order.status,paymentStatus:order.paymentStatus,...(order.payment?{payment:publicPayment(order.payment)}:{}),collectedPaise:order.collectedPaise||0,totalPaise:order.totalPaise,items:Array.isArray(order.items)?order.items.map((item:any)=>({name:item.name,quantity:item.quantity})):null}))};}
      if(typeof body.action==='string'&&body.action.startsWith('customers:')){const result=await customers.admin(body);if(body.action==='customers:list'&&result&&'items' in result){const points=await loyalty.many(result.items.map((v:any)=>v.uid));return {...result,items:result.items.map((v:any,i:number)=>({...v,availablePoints:points[i]}))};}return result;}
      if(typeof body.action==='string'&&/^(dashboard:|coupons:|notifications:|customers:|inventory:|reports:)/.test(body.action))return business.admin(uid,body);
      if(typeof body.action==='string'&&body.action.startsWith('adminOrders:'))return orders.admin(uid,body);
      switch(body.action) {
        case 'categories:normalize':case 'categories:save':return saveCategory(uid,body);
        case 'categories:sign':case 'categories:verify':if(body.device!=='desktop')throw new ProductError('invalid','Choose the category thumbnail.');return body.action==='categories:sign'?categoryMedia.sign(uid,body):categoryMedia.verify(uid,body);
        case 'about:get':keys(body,['action']);return about.get();
        case 'about:save':return about.save(uid,body);
        case 'about:sign':case 'about:verify':if(body.device!=='desktop')throw new ProductError('invalid','Choose the founder portrait.');return body.action==='about:sign'?aboutMedia.sign(uid,body):aboutMedia.verify(uid,body);
        case 'settings:get':keys(body,['action']);return storeSettings.get();
        case 'settings:save':return storeSettings.save(uid,body);
        case 'contact:get':keys(body,['action']);return contacts.get();
        case 'contact:save':return contacts.save(uid,body);
        case 'website:list':keys(body,['action']);return websiteText.list();
        case 'website:get':return websiteText.get(body);
        case 'website:save':return websiteText.save(uid,body);
        case 'banners:get':keys(body,['action']);return content.bannersAdmin();
        case 'banners:save':return content.saveBanners(uid,body);
        case 'banners:preview':return content.preview(uid,body);
        case 'content:get':keys(body,['action']);return content.get();
        case 'content:save':return content.save(uid,body);
        case 'content:sign':return homeMedia.sign(uid,body);
        case 'content:verify':return homeMedia.verify(uid,body);
        case 'shipping:get': keys(body,['action']);return shipping.get();
        case 'shipping:save':return shipping.save(uid,body);
        case 'appearance:get': keys(body,['action']);return appearance.get();
        case 'appearance:sign':return appearance.sign(uid,body);
        case 'appearance:verify':return appearance.verify(uid,body);
        case 'appearance:save':return appearance.save(uid,body);
        case 'list': keys(body,['action','cursor']);return list(true,body.cursor);
        case 'get': {keys(body,['action','id']);const document=await db.doc(`products/${id(body.id)}`).get();if(!document.exists)throw new ProductError('not-found','Product not found.');return present(document);}
        case 'save':return save(uid,body);
        case 'sign':return sign(uid,body);
        case 'verify':return verify(uid,body);
        case 'delete':throw new ProductError('deletion-blocked','Permanent deletion is unavailable until historical references can be verified. Archive this product instead.');
        default:throw new ProductError('invalid','Unsupported catalog operation.');
      }
    },
  };
}
