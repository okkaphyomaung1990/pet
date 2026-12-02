import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdir,readFile,writeFile,unlink} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {api} from './api.js';

const root = new URL('../',import.meta.url);
const storage = new URL('data/',root);
const photos = new URL('photos/',storage);
await mkdir(photos,{recursive:true});
const database = new DatabaseSync(new URL('studio.sqlite',storage));
database.exec(await readFile(new URL('migrations/0001_initial.sql',root),'utf8'));
const env = {...process.env, DB:{
  prepare(sql) {
    const statement = database.prepare(sql);
    return {bind:(...params) => ({
      run:()=>statement.run(...params),
      first:()=>statement.get(...params),
      all:()=>({results:statement.all(...params)})
    })};
  }
}, BUCKET:{
  async put(id,data,{httpMetadata}) {
    await writeFile(new URL(id,photos),Buffer.from(data));
    try { await writeFile(new URL(id + '.type',photos),httpMetadata.contentType); }
    catch (error) { await unlink(new URL(id,photos)); throw error; }
  },
  async delete(id) { await Promise.all([unlink(new URL(id,photos)),unlink(new URL(id+'.type',photos))]); },
  async get(id) {
    try {
      const [body,contentType] = await Promise.all([readFile(new URL(id,photos)),readFile(new URL(id+'.type',photos),'utf8')]);
      return {body,httpMetadata:{contentType}};
    } catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
  }
}};
const contentTypes = {html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',webp:'image/webp',mp4:'video/mp4'};
const server = http.createServer(async (incoming,outgoing) => {
  try {
    const url = new URL(incoming.url,'http://'+incoming.headers.host);
    let response;
    if (url.pathname.startsWith('/api/')) {
      const hasBody = !['GET','HEAD'].includes(incoming.method);
      const protocol = incoming.headers['x-forwarded-proto'] === 'https' ? 'https:' : 'http:';
      url.protocol = protocol;
      response = await api(new Request(url,{method:incoming.method,headers:incoming.headers,...(hasBody ? {body:Readable.toWeb(incoming),duplex:'half'} : {})}),env);
    } else if (url.pathname === '/' || /^\/(?:media\/)?[\w-]+\.(?:js|css|webp|mp4)$/.test(url.pathname)) {
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      response = new Response(await readFile(new URL('public'+path,root)),{headers:{'content-type':contentTypes[path.split('.').at(-1)],'x-content-type-options':'nosniff'}});
    } else response = new Response('Not found',{status:404});
    outgoing.writeHead(response.status,Object.fromEntries(response.headers));
    if (response.body && incoming.method !== 'HEAD') Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch (error) {
    outgoing.writeHead(error.code === 'ENOENT' ? 404 : 500).end(error.code === 'ENOENT' ? 'Not found' : 'Server error');
  }
});
const cliOption = name => process.argv.includes(name) ? process.argv[process.argv.indexOf(name)+1] : undefined;
server.listen(Number(cliOption('--port') ?? process.env.PORT ?? 3000),cliOption('--host') ?? '0.0.0.0');
