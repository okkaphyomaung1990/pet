import {options} from '../public/catalog.js';

const json = (data, status = 200) => Response.json(data, {status, headers:{'cache-control':'no-store'}});
const formats = {
  'image/jpeg': bytes => bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
  'image/png': bytes => [137,80,78,71,13,10,26,10].every((byte,index) => bytes[index] === byte),
  'image/webp': bytes => String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP'
};
function settings(env) {
  if (!env.SHOPIFY_DOMAIN || !env.SHOPIFY_STOREFRONT_TOKEN || !env.SHOPIFY_VARIANTS) return null;
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(env.SHOPIFY_DOMAIN)) throw new Error('Invalid Shopify domain');
  const variants = JSON.parse(env.SHOPIFY_VARIANTS);
  if (options.some(option => !/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(variants[option.id]))) throw new Error('Incomplete Shopify variant mapping');
  return {domain:env.SHOPIFY_DOMAIN,token:env.SHOPIFY_STOREFRONT_TOKEN,variants,request:env.storefrontFetch ?? fetch};
}

async function shopify(store, query, variables) {
  const response = await store.request('https://' + store.domain + '/api/2026-10/graphql.json', {
    method:'POST', headers:{'content-type':'application/json','X-Shopify-Storefront-Access-Token':store.token},
    body:JSON.stringify({query,variables}), signal:AbortSignal.timeout(12000)
  });
  const result = await response.json();
  if (!response.ok || result.errors || !result.data) throw new Error('Shopify request failed');
  return result.data;
}

export async function api(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === 'POST' && request.headers.has('origin') && request.headers.get('origin') !== url.origin) {
    return json({error:'Origin is not allowed.'},403);
  }
  try {
    if (path === '/api/catalog' && request.method === 'GET') {
      const store = settings(env);
      if (!store) return json({options,checkoutEnabled:false});
      const data = await shopify(store, 'query ($ids:[ID!]!) { nodes(ids:$ids) { ... on ProductVariant { id availableForSale price { amount currencyCode } } } }', {ids:Object.values(store.variants)});
      const byId = new Map(data.nodes.filter(Boolean).map(node => [node.id,node]));
      return json({checkoutEnabled:true,options:options.map(option => {
        const variant = byId.get(store.variants[option.id]);
        return variant ? {...option,amount:Number(variant.price.amount),currency:variant.price.currencyCode,available:variant.availableForSale} : {...option,available:false};
      })});
    }
    if (path === '/api/leads' && request.method === 'POST') {
      const {email} = await request.json();
      const value = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return json({error:'Enter a valid email address.'},400);
      await env.DB.prepare('INSERT INTO leads (email) VALUES (?) ON CONFLICT(email) DO NOTHING').bind(value).run();
      return json({subscribed:true});
    }
    if (path === '/api/commissions' && request.method === 'POST') {
      if (Number(request.headers.get('content-length')) > 8_500_000) return json({error:'Please choose a photo under 8 MB.'},413);
      const form = await request.formData();
      const name = String(form.get('name') ?? '').trim();
      const notes = String(form.get('notes') ?? '').trim();
      const option = options.find(entry => entry.id === form.get('option'));
      const photo = form.get('photo');
      if (!name || name.length > 60 || notes.length > 240 || !option) return json({error:'Check your portrait details.'},400);
      if (!(photo instanceof File) || !Object.hasOwn(formats,photo.type) || !photo.size || photo.size > 8_388_608 || !formats[photo.type](new Uint8Array(await photo.slice(0,12).arrayBuffer()))) {
        return json({error:'Upload a JPEG, PNG or WebP under 8 MB.'},400);
      }
      const id = crypto.randomUUID();
      await env.BUCKET.put(id, await photo.arrayBuffer(), {httpMetadata:{contentType:photo.type}});
      try {
        await env.DB.prepare('INSERT INTO commissions (id, details) VALUES (?, ?)').bind(id,JSON.stringify({option:option.id,name,notes})).run();
      } catch (error) {
        await env.BUCKET.delete(id);
        throw error;
      }
      return json({id},201);
    }
    if (path === '/api/checkout' && request.method === 'POST') {
      const store = settings(env);
      if (!store) return json({error:'Shopify checkout is awaiting store setup. No payment has been taken.'},503);
      const {ids} = await request.json();
      if (!Array.isArray(ids) || !ids.length || ids.length > 10 || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id))) return json({error:'Check the items in your bag.'},400);
      const lines = [];
      for (const id of ids) {
        const record = await env.DB.prepare('SELECT details FROM commissions WHERE id = ?').bind(id).first();
        if (!record) return json({error:'A portrait in your bag has expired. Please add it again.'},404);
        const {option,name,notes} = JSON.parse(record.details);
        const attributes = [{key:'Commission reference',value:id},{key:'Pet name',value:name}];
        if (notes) attributes.push({key:'Artist notes',value:notes});
        lines.push({merchandiseId:store.variants[option],quantity:1,attributes});
      }
      const result = await shopify(store,'mutation ($input:CartInput!) { cartCreate(input:$input) { cart { checkoutUrl totalQuantity } userErrors { message } } }',{input:{lines}});
      const {cart,userErrors} = result.cartCreate;
      if (userErrors.length || !cart?.checkoutUrl || cart.totalQuantity !== lines.length) return json({error:'Shopify could not add every item. Check availability and try again.'},409);
      return json({url:cart.checkoutUrl});
    }
    if (path.startsWith('/api/admin/') && request.method === 'GET') {
      const token = env.ADMIN_ACCESS_TOKEN;
      if (typeof token !== 'string' || token.length < 32) return json({error:'Admin access is unavailable.'},404);
      const provided = request.headers.get('authorization') ?? '';
      const expected = 'Bearer ' + token;
      const digest = async value => new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
      const [left,right] = await Promise.all([digest(provided),digest(expected)]);
      if (left.reduce((difference,value,index) => difference | (value ^ right[index]),0)) return json({error:'Unauthorized.'},401);
      if (path === '/api/admin/leads') {
        const after = url.searchParams.get('after') ?? '';
        const {results} = await env.DB.prepare('SELECT email, consent_at FROM leads WHERE email > ? ORDER BY email LIMIT 500').bind(after).all();
        return json({results,next:results.length === 500 ? results.at(-1).email : null});
      }
      const match = path.match(/^\/api\/admin\/photo\/([0-9a-f-]{36})$/);
      if (match) {
        const photo = await env.BUCKET.get(match[1]);
        if (photo) return new Response(photo.body,{headers:{'content-type':photo.httpMetadata.contentType,'cache-control':'no-store','content-disposition':'attachment','x-content-type-options':'nosniff'}});
      }
    }
    return json({error:'Not found.'},404);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError && /formdata|multipart/i.test(error.message)) return json({error:'Check the submitted information.'},400);
    console.error(error.name, error.message);
    return json({error:'The studio is temporarily unavailable. Please try again.'},503);
  }
}
