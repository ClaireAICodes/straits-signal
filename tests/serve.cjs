const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const prefix = '/straits-signal/';
const root = path.resolve(__dirname,'..');
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.webmanifest':'application/manifest+json'};
function serve(port = 0, override = () => undefined) {
  const server = http.createServer(async (req,res) => {
    try {
      const pathname = new URL(req.url,'http://localhost').pathname;
      if (!pathname.startsWith(prefix)) throw new Error('Outside repository');
      const relative = decodeURIComponent(pathname.slice(prefix.length)) || 'index.html';
      const file = path.resolve(root,relative);
      if (!file.startsWith(root+path.sep) || !types[path.extname(file)]) throw new Error('Unsupported path');
      const body = await override(relative) ?? await fs.readFile(file);
      res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-store'}).end(body);
    } catch { res.writeHead(404).end('Not found'); }
  });
  return new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port,'localhost',()=>resolve({server,url:`http://localhost:${server.address().port}${prefix}`}));
  });
}
module.exports = {serve};
if (require.main === module) serve(Number(process.argv[2] || 8765)).then(({url})=>console.log(url));