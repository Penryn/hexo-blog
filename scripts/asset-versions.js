'use strict';

const { createHash } = require('node:crypto');

// Hash the rendered assets after the home page has inlined its critical CSS.
hexo.extend.filter.register('after_generate', async function () {
  if (hexo.env.cmd !== 'generate') return;
  const paths = hexo.route.list();
  const versions = new Map();
  for (const path of paths.filter(path => /^(js|css)\/[^/]+\.(js|css)$/.test(path))) {
    const hash = createHash('sha256');
    for await (const chunk of hexo.route.get(path)) hash.update(chunk);
    versions.set('/' + path, hash.digest('hex').slice(0, 12));
  }
  for (const path of paths.filter(path => path.endsWith('.html'))) {
    const chunks = [];
    for await (const chunk of hexo.route.get(path)) chunks.push(Buffer.from(chunk));
    const html = Buffer.concat(chunks).toString('utf8');
    const updated = html.replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=["'])(\/(?:js|css)\/[^"'?]+)(?=["'])/gi,
      (match, prefix, url) => versions.has(url) ? prefix + url + '?v=' + versions.get(url) : match);
    if (updated !== html) hexo.route.set(path, updated);
  }
}, 110);
