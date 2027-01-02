import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { renderWorkbench } from './build.js';
import { sitePages } from './site.js';

export async function previewPages() {
  return sitePages(await renderWorkbench({ home: true }));
}

export function previewServer(pages) {
  return createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    const path = request.url.split('?')[0];
    if (path === '/app')
      return response.writeHead(308, { Location: '/app/' + request.url.slice(path.length) }).end();
    const page = pages.get(path);
    if (!page) return response.writeHead(404).end('Not found');
    try {
      const body = page.body;
      response.writeHead(200, {
        'Content-Type': page.type,
        'Content-Length': Buffer.byteLength(body),
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      console.error(error.message);
      response.writeHead(500).end('Preview asset unavailable');
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = previewServer(await previewPages());
  server.listen(Number(process.argv[2] ?? 4173), '127.0.0.1', () => {
    console.log('莫建首页本地预览  http://127.0.0.1:' + server.address().port + '/');
  });
}
