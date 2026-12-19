export type ProductStatus = 'Draft' | 'Published' | 'Archived';
export interface Variant { id: string; sku: string; name: string; hex: string; quantity: number }
export interface ImageInput { mediaId: string; alt: string }
export interface ProductImage extends ImageInput { assetId: string; publicId: string; url: string; width: number; height: number; bytes: number; format: string; version: number }
export interface ProductInput {
  name: string; slug: string; sku: string; description: string; categoryId: string;
  pricePaise: number; originalPricePaise: number | null;
  images: ImageInput[]; coverMediaId: string;
  inventory: { mode: 'simple' | 'variants'; quantity?: number; variants?: Variant[] };
  lowStockThreshold: number; fabric: string; weaveType: string; zariType: string;
  colorName: string; colorHex: string; sareeLength: string; blouseIncluded: boolean;
  blouseDetails: string; careInstructions: string; weightGrams: number | null;
  featured: boolean; newArrival: boolean; status: ProductStatus; videoUrl?: string;
}
export interface ProductRecord extends Omit<ProductInput, 'images'> {
  id: string; images: ProductImage[]; revision: number; createdAt: number; updatedAt: number; categoryName: string;
}
export type PublicProductImage=Pick<ProductImage,'mediaId'|'alt'|'url'|'width'|'height'>;
export type PublicProductRecord=Omit<ProductRecord,'revision'|'updatedAt'|'images'|'inventory'> & {
  images:PublicProductImage[];
  inventory:{mode:'simple'|'variants';quantity?:number;variants?:Omit<Variant,'sku'>[]};
};
export class ProductError extends Error {
  constructor(public code: string, message: string, public fields: Record<string,string> = {}) { super(message); }
}
export const MAX_IMAGES = 8;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const productFields = ['name','slug','sku','description','categoryId','pricePaise','originalPricePaise','images','coverMediaId','inventory','lowStockThreshold','fabric','weaveType','zariType','colorName','colorHex','sareeLength','blouseIncluded','blouseDetails','careInstructions','weightGrams','featured','newArrival','status','videoUrl'] as const;
export function emptyProduct(): ProductInput { return { name:'',slug:'',sku:'',description:'',categoryId:'',pricePaise:0,originalPricePaise:null,images:[],coverMediaId:'',inventory:{mode:'simple',quantity:0},lowStockThreshold:2,fabric:'',weaveType:'',zariType:'',colorName:'',colorHex:'#780D24',sareeLength:'',blouseIncluded:false,blouseDetails:'',careInstructions:'',weightGrams:null,featured:false,newArrival:false,status:'Draft',videoUrl:'' }; }
export function productInput(record: ProductRecord): ProductInput { const input = Object.fromEntries(productFields.map(key=>[key,record[key]])) as unknown as ProductInput; return {...input,images:record.images.map(({mediaId,alt})=>({mediaId,alt}))}; }
export function quantity(product: {inventory:{mode:'simple'|'variants';quantity?:number;variants?:{quantity:number}[]}}): number { return product.inventory.mode === 'simple' ? product.inventory.quantity||0 : (product.inventory.variants||[]).reduce((total,variant)=>total+variant.quantity,0); }
export function discount(product: Pick<ProductInput,'pricePaise'|'originalPricePaise'>) { const {pricePaise:price,originalPricePaise:mrp}=product;return Number.isSafeInteger(price)&&price>0&&Number.isSafeInteger(mrp)&&mrp!>price?Number((BigInt(mrp!)-BigInt(price))*100n/BigInt(mrp!)):0; }
export function normalizeHex(value:string,required=false){const v=value.trim();if(!v&&!required)return '';if(/^#[a-f\d]{3}$/i.test(v))return '#'+v.slice(1).split('').map(c=>c+c).join('').toUpperCase();if(/^#[a-f\d]{6}$/i.test(v))return v.toUpperCase();throw new ProductError('invalid','Enter a hex colour such as #780D24 or #F0A.');}
export function productVideoUrl(value:unknown){if(value===undefined||value==='')return '';if(typeof value!=='string'||value.length>1000||/[\x00-\x20\\]/.test(value))throw new ProductError('invalid','Use a supported HTTPS Instagram, Facebook or YouTube video link.');let u:URL;try{u=new URL(value);}catch{throw new ProductError('invalid','Enter a valid video URL.');}const host=u.hostname.toLowerCase();if(u.protocol!=='https:'||u.username||u.password||u.port||!['instagram.com','www.instagram.com','facebook.com','www.facebook.com','m.facebook.com','fb.watch','youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(host)||u.pathname==='/')throw new ProductError('invalid','Use a supported HTTPS Instagram, Facebook or YouTube video link.');return u.href;}
export function safeProductVideo(value:unknown){try{return productVideoUrl(value);}catch{return '';}}
export function rupeesToPaise(value: string) { if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return NaN; const [whole,fraction=''] = value.split('.'); return Number(whole)*100 + Number(fraction.padEnd(2,'0')); }
function object(value: unknown): value is Record<string,unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
export const normalizeProductCode=(code:string)=>code.trim().toUpperCase();
export function validateProduct(value: unknown,{allowMissingCode=false}:{allowMissingCode?:boolean}={}): ProductInput {
  if (!object(value) || Object.keys(value).some(key=>!productFields.includes(key as typeof productFields[number]))) throw new ProductError('invalid','Unknown or malformed product fields.');
  const errors: Record<string,string> = {};
  const text = (key: string,max: number) => { const raw = value[key]; if(typeof raw !== 'string' || raw.length>max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(raw)) {errors[key]=`Use text of at most ${max} characters.`; return '';} return raw.trim(); };
  const integer = (key:string,max:number) => { const n=value[key]; if(!Number.isSafeInteger(n) || (n as number)<0 || (n as number)>max) { errors[key]='Use a nonnegative whole number within the allowed range.';return 0; } return n as number; };
  const result = emptyProduct();
  for(const key of ['name','slug','sku','description','categoryId','fabric','weaveType','zariType','colorName','colorHex','sareeLength','blouseDetails','careInstructions','coverMediaId'] as const) result[key]=text(key,key==='description'?6000:key==='careInstructions'?1500:key==='blouseDetails'?500:key==='name'?160:key==='slug'?100:120);
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(result.slug)) errors.slug='Choose a permanent lowercase URL slug.';
  if(result.categoryId && !/^[A-Za-z0-9]{20}$/.test(result.categoryId)) errors.categoryId='Select an existing category.';
  if(result.sku && !/^[A-Za-z0-9._-]{1,64}$/.test(result.sku)) errors.sku='Use up to 64 letters, numbers, dots, hyphens or underscores.';
  try{result.colorHex=normalizeHex(result.colorHex);}catch{errors.colorHex='Enter a hex colour such as #780D24, or leave it blank.';}
  try{result.videoUrl=productVideoUrl(typeof value.videoUrl==='string'?value.videoUrl.trim():value.videoUrl);}catch{errors.videoUrl='Use a valid HTTPS Instagram, Facebook or YouTube video link.';}
  result.pricePaise=integer('pricePaise',100000000);
  result.originalPricePaise=value.originalPricePaise===null?null:integer('originalPricePaise',100000000);
  if(result.originalPricePaise!==null && result.originalPricePaise<result.pricePaise) errors.originalPricePaise='Original price cannot be below the selling price; otherwise leave it empty.';
  result.lowStockThreshold=integer('lowStockThreshold',1000000);
  result.weightGrams=value.weightGrams===null?null:integer('weightGrams',100000);
  for(const key of ['blouseIncluded','featured','newArrival'] as const) { if(typeof value[key]!=='boolean') errors[key]='Choose Yes or No.'; else result[key]=value[key]; }
  if(!['Draft','Published','Archived'].includes(value.status as string)) errors.status='Choose a valid publication status.'; else result.status=value.status as ProductStatus;
  if(!Array.isArray(value.images) || value.images.length>MAX_IMAGES) errors.images=`Use at most ${MAX_IMAGES} images.`;
  else { const ids=new Set<string>(); result.images=value.images.map((image: unknown)=>{if(!object(image) || Object.keys(image).some(k=>!['mediaId','alt'].includes(k)) || typeof image.mediaId!=='string' || !/^[a-f0-9]{32}$/.test(image.mediaId) || ids.has(image.mediaId) || typeof image.alt!=='string' || image.alt.length>200) {errors.images='Use distinct verified images and alt text up to 200 characters.';return {mediaId:'',alt:''};}ids.add(image.mediaId);return {mediaId:image.mediaId,alt:image.alt.trim()};}); }
  if(result.coverMediaId && !result.images.some(image=>image.mediaId===result.coverMediaId)) errors.images='Choose a cover from the saved images.';
  const inv=value.inventory;
  if(!object(inv) || Object.keys(inv).some(k=>!['mode','quantity','variants'].includes(k)) || !['simple','variants'].includes(inv.mode as string)) errors.inventory='Choose one stock quantity or stock by colour.';
  else if(inv.mode==='simple') {
    if(!Number.isSafeInteger(inv.quantity) || (inv.quantity as number)<0 || (inv.quantity as number)>1000000 || (inv.variants!==undefined && (!Array.isArray(inv.variants)||inv.variants.length))) errors.inventory='Enter one whole stock quantity. Colour stock must be empty in this mode.';
    else result.inventory={mode:'simple',quantity:inv.quantity as number};
  } else {
    // Accept the previous zero/empty representation when reading old records,
    // but write only the active source. Never discard contradictory quantities.
    const variants:Variant[]=[],ids=new Set<string>(),skus=new Set<string>();
    if((inv.quantity!==undefined&&inv.quantity!==0) || !Array.isArray(inv.variants) || !inv.variants.length || inv.variants.length>20) errors.inventory='Add at least one colour and enter its stock. Do not enter a separate total.';
    else for(const variant of inv.variants) {
      if(!object(variant) || Object.keys(variant).some(k=>!['id','sku','name','hex','quantity'].includes(k)) || typeof variant.id!=='string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(variant.id) || ids.has(variant.id) || typeof variant.sku!=='string' || !/^[A-Za-z0-9._-]{1,64}$/.test(variant.sku) || skus.has(variant.sku.toLowerCase()) || typeof variant.name!=='string' || !variant.name.trim() || variant.name.length>80 || typeof variant.hex!=='string' || !Number.isSafeInteger(variant.quantity) || (variant.quantity as number)<0 || (variant.quantity as number)>1000000) {errors.inventory='Each colour needs a different code, a name, a valid hex colour and a whole stock quantity.';break;}
      let hex:string;try{hex=normalizeHex(variant.hex,true);}catch{errors.inventory='Each colour needs a valid hex value such as #780D24.';break;}
      ids.add(variant.id);skus.add(variant.sku.toLowerCase());variants.push({...variant,hex} as unknown as Variant);
    }
    result.inventory={mode:'variants',variants};
  }
  if(result.status==='Published') {
    if(!allowMissingCode&&!result.sku) errors.sku='Enter a product code before publishing.';
    for(const key of ['name','description','categoryId'] as const) if(!result[key]) errors[key]='Required before publishing.';
    if(result.name.length<2) errors.name='Use a product name of at least two characters.';
    if(result.pricePaise<=0) errors.pricePaise='Publishing requires a positive selling price.';
    if(!result.coverMediaId || !result.images.length || result.images.some(image=>!image.alt)) errors.images='Publishing requires a verified cover image and alt text for every image.';
  }
  if(Object.keys(errors).length) throw new ProductError('invalid','Check the highlighted fields.',errors);
  return result;
}
