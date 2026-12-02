import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {api} from '../src/api.js';
import {options} from '../public/catalog.js';

test('commission, newsletter, private photo, and Shopify checkout round trip', async () => {
  const database = new DatabaseSync(':memory:');
  database.exec(readFileSync(new URL('../migrations/0001_initial.sql',import.meta.url),'utf8'));
  const photos = new Map();
  const token = 'mock-admin-token-with-more-than-32-characters';
  const env = {
    ADMIN_ACCESS_TOKEN: token,
    DB:{prepare(sql) {
      const stmt = database.prepare(sql);
      return {bind:(...args) => ({run:()=>stmt.run(...args),first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)})})};
    }},
    BUCKET:{
      put:(id,body,metadata) => photos.set(id,{body,...metadata}),
      get:id => photos.get(id)
    }
  };
  const send = (path,body,headers) => api(new Request('https://store.example/api/'+path,{method:body ? 'POST':'GET',headers,body:body instanceof FormData ? body : body && JSON.stringify(body)}),env);
  const demo = await (await send('catalog')).json();
  assert.equal(demo.checkoutEnabled,false);
  assert.equal(demo.options.length,9);
  assert.equal((await send('checkout',{ids:[]})).status,503);
  assert.equal((await send('leads',{email:'no address'})).status,400);
  assert.equal((await send('leads',{email:'hello@example.test'},{origin:'https://other.example'})).status,403);
  for (const email of ['hello@example.test','HELLO@example.test']) assert.equal((await send('leads',{email})).status,200);
  const headers = {authorization:'Bearer '+token};
  assert.equal((await send('admin/leads')).status,401);
  const leads = await (await send('admin/leads',undefined,headers)).json();
  assert.equal(leads.results.length,1);
  assert.equal(leads.results[0].email,'hello@example.test');
  const form = new FormData();
  form.set('name','Mango');
  form.set('option','oil-1');
  form.set('notes','Keep the collar');
  form.set('photo',new File(['fake'],'mango.webp',{type:'image/webp'}));
  assert.equal((await send('commissions',form)).status,400);
  const photo = readFileSync(new URL('../public/media/oil.webp',import.meta.url));
  form.set('photo',new File([photo],'mango.webp',{type:'image/webp'}));
  const upload = await send('commissions',form);
  assert.equal(upload.status,201);
  const {id} = await upload.json();
  assert.equal((await send('admin/photo/'+id)).status,401);
  const download = await send('admin/photo/'+id,undefined,headers);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()),photo);

  env.SHOPIFY_DOMAIN = 'example.myshopify.com';
  env.SHOPIFY_STOREFRONT_TOKEN = 'mock-storefront-token';
  env.SHOPIFY_VARIANTS = JSON.stringify(Object.fromEntries(options.map((option,index) => [option.id,'gid://shopify/ProductVariant/'+(index+1)])));
  env.storefrontFetch = async (url,init) => {
    assert.equal(new URL(url).hostname,'example.myshopify.com');
    assert.equal(init.headers['X-Shopify-Storefront-Access-Token'],env.SHOPIFY_STOREFRONT_TOKEN);
    const {query,variables} = JSON.parse(init.body);
    if (query.startsWith('query')) {
      return Response.json({data:{nodes:variables.ids.map(variant => ({id:variant,availableForSale:true,price:{amount:'123.50',currencyCode:'USD'}}))}});
    }
    assert.deepEqual(variables.input.lines,[{merchandiseId:'gid://shopify/ProductVariant/1',quantity:1,attributes:[{key:'Commission reference',value:id},{key:'Pet name',value:'Mango'},{key:'Artist notes',value:'Keep the collar'}]}]);
    return Response.json({data:{cartCreate:{cart:{checkoutUrl:'https://example.myshopify.com/checkout/example',totalQuantity:1},userErrors:[]}}});
  };
  const catalog = await (await send('catalog')).json();
  assert.equal(catalog.checkoutEnabled,true);
  assert.equal(catalog.options[0].amount,123.5);
  assert.equal((await send('checkout',{ids:[id,id]})).status,400);
  const checkout = await send('checkout',{ids:[id]});
  assert.equal(checkout.status,200);
  assert.equal((await checkout.json()).url,'https://example.myshopify.com/checkout/example');
});
