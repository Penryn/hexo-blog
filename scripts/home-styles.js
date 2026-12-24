"use strict";

// Inline only the two render-blocking styles on the first page. Other pages
// still share the normal cached CSS files. Leave relative asset URLs intact.
hexo.extend.filter.register("after_generate", async function () {
  if (hexo.env.cmd !== "generate") return;
  async function read(path) {
    const stream = hexo.route.get(path);
    if (!stream) return "";
    const chunks = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString("utf8");
  }

  const home = await read("index.html");
  let html = home;
  for (const path of ["lib/bootstrap/4.6.1/css/bootstrap-lite.min.css", "css/main.css"]) {
    const tag = html.match(/<link\b[^>]*>/gi)?.find(link =>
      link.includes(`href="/${path}"`) && link.includes(`rel="stylesheet"`));
    if (!tag) continue;
    const css = await read(path);
    if (!css || css.length > 64000 || /@import|<\/style|url\(\s*(?!data:)/i.test(css)) continue;
    html = html.replace(tag, () => `<style data-source="${path}">${css}</style>`);
  }
  if (home !== html) hexo.route.set("index.html", html);
}, 100);
