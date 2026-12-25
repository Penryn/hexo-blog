'use strict';

const { createHash } = require('node:crypto');

// Hash the rendered assets after the home page has inlined its critical CSS.
hexo.extend.filter.register('after_generate', async function () {
  if (hexo.env.cmd !== 'generate') return;
  const paths = hexo.route.list();
  const versions = new Map();
  // These files are assigned to script.src after load, outside HTML attributes.
  const dynamic = new Set(['site-pet-config.js', 'js/site-pet-loader.js', 'scripts/speed-insights.js']);
  for (const path of paths.filter(path => dynamic.has(path) || /^(js|css)\/[^/]+\.(js|css)$/.test(path))) {
    const hash = createHash('sha256');
    for await (const chunk of hexo.route.get(path)) hash.update(chunk);
    versions.set('/' + path, hash.digest('hex').slice(0, 12));
  }
  for (const path of paths.filter(path => path.endsWith('.html'))) {
    const chunks = [];
    for await (const chunk of hexo.route.get(path)) chunks.push(Buffer.from(chunk));
    const html = Buffer.concat(chunks).toString('utf8');
    let updated = html.replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=["'])(\/(?:js|css)\/[^"'?]+)(?=["'])/gi,
      (match, prefix, url) => versions.has(url) ? prefix + url + '?v=' + versions.get(url) : match);
    updated = updated.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, script =>
      script.replace(/(["'])(\/[^"'\s?]+\.js)\1/g, (match, quote, url) =>
        dynamic.has(url.slice(1)) && versions.has(url)
          ? quote + url + '?v=' + versions.get(url) + quote
          : match));
    if (updated !== html) hexo.route.set(path, updated);
  }
}, 110);
