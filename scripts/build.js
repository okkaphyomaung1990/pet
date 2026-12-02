import {mkdir,readdir,readFile,writeFile,copyFile} from 'node:fs/promises';
const files = await readdir('public',{recursive:true,withFileTypes:true});
const assets = {};
const types = {html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',webp:'image/webp',mp4:'video/mp4'};
for (const file of files.filter(entry => entry.isFile())) {
  const path = file.parentPath + '/' + file.name;
  const extension = file.name.split('.').at(-1);
  if (types[extension]) assets[path === 'public/index.html' ? '/' : path.slice(6)] = [types[extension],(await readFile(path)).toString('base64')];
}
const catalog = (await readFile('public/catalog.js','utf8')).replaceAll('export ','');
const api = (await readFile('src/api.js','utf8')).replace(/^import[^\n]*\n/,'').replaceAll('export ','');
const worker = `
const assets = ${JSON.stringify(assets)};
export default {
  async fetch(request,env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/')) return api(request,env);
    const asset = Object.hasOwn(assets,path) ? assets[path] : null;
    if (!asset) return new Response('Not found',{status:404});
    if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed',{status:405});
    const [type,base64] = asset;
    const bytes = Uint8Array.fromBase64(base64);
    const headers = {'content-type':type,'content-length':bytes.length,'x-content-type-options':'nosniff'};
    if (type === 'video/mp4') {
      headers['accept-ranges'] = 'bytes';
      const range = request.headers.get('range');
      if (range) {
        const match = /^bytes=(\\d*)-(\\d*)$/.exec(range);
        const total = bytes.length;
        if (!match || (!match[1] && !match[2])) return new Response(null,{status:416,headers:{'content-range':'bytes */'+total}});
        const start = match[1] ? Number(match[1]) : Math.max(0,total-Number(match[2]));
        const end = match[1] && match[2] ? Math.min(total-1,Number(match[2])) : total-1;
        if (start >= total || start > end) return new Response(null,{status:416,headers:{'content-range':'bytes */'+total}});
        headers['content-range'] = 'bytes '+start+'-'+end+'/'+total;
        headers['content-length'] = end-start+1;
        return new Response(request.method === 'HEAD' ? null : bytes.slice(start,end+1),{status:206,headers});
      }
    }
    return new Response(request.method === 'HEAD' ? null : bytes,{headers});
  }
};
`;
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js',catalog+'\n'+api+'\n'+worker);
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
