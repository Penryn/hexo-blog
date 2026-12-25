const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const Hexo = require('hexo');

const root = path.join(__dirname, '..');
const linksTemplatePath = path.join(root, 'themes', 'fluid', 'layout', 'links.ejs');
const rendererEntry = require.resolve('hexo-renderer-ejs');
const renderEjs = require(path.join(path.dirname(rendererEntry), 'lib', 'renderer'));
const { JSDOM } = require(require.resolve('jsdom', { paths: [require.resolve('hexo-renderer-marked')] }));
const yaml = require(require.resolve('js-yaml', { paths: [require.resolve('hexo')] }));
const read = name => fs.readFileSync(path.join(root, 'public', name), 'utf8');
const applyUrl = 'https://github.com/Penryn/hexo-blog/issues/new?template=friend-link.yml';

test('Fluid escapes applicant-controlled friend-link names and descriptions', () => {
  const html = renderEjs({
    path: linksTemplatePath,
    text: fs.readFileSync(linksTemplatePath, 'utf8')
  }, {
    __: key => key,
    inject_point: () => '',
    page: {},
    theme: {
      links: {
        items: [{
          title: '<img src=x onerror=alert(1)>',
          intro: '<script>alert(2)</script>',
          link: 'https://example.com/',
          avatar: 'https://example.com/avatar.png'
        }],
        onerror_avatar: '/img/avatar.png',
        custom: { enable: false, content: '' },
        comments: { type: 'disqus' }
      }
    },
    url_for: value => value
  });

  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(html, /<script>alert\(2\)<\/script>/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;script&gt;alert\(2\)&lt;\/script&gt;/);
});

test('Hexo loads canonical friend links and the GitHub application entry', async () => {
  const hexo = new Hexo(root, { silent: true });
  try {
    await hexo.init();
    await hexo.load();

    assert.equal(hexo.theme.config.links.items.length, 13);
    assert.equal(hexo.theme.config.links.custom.enable, true);
    assert.equal(hexo.theme.config.links.custom.apply_url, applyUrl);
  } finally {
    await hexo.exit();
  }
});

test('only the links page ships the postcard and its versioned assets', t => {
  const html = read('links/index.html');
  assert.match(html, /\/css\/friend-link\.css\?v=[a-f0-9]{12}/);
  assert.match(html, /\/js\/friend-link\.js\?v=[a-f0-9]{12}/);
  assert.doesNotMatch(read('index.html'), /friend-link\.(css|js)/);
  const { window } = new JSDOM(html);
  t.after(() => window.close());
  const { document } = window;
  const cards = document.querySelectorAll('section.friend-link-apply');
  assert.equal(cards.length, 1);
  const card = cards[0];
  assert.match(document.getElementById(card.getAttribute('aria-labelledby')).textContent, /交换友链/);
  assert.match(card.querySelector('.fl-lead').textContent, /先把本站加到你的友链里/);
  assert.equal(card.querySelector('.fl-avatar img').src, 'https://qiuniu.phlin.cn/bucket/icon.png');
  assert.equal(card.querySelector('.fl-avatar').href, card.querySelector('.fl-avatar img').src);
  assert.equal(card.querySelector('.fl-links a').getAttribute('href'), 'https://blog.phlin.cn');
  assert.equal(card.querySelector('.fl-apply').href, applyUrl);
  assert.match(card.querySelector('.fl-apply').textContent, /去 GitHub 申请/);
  assert.equal(card.querySelector('.fl-copy').hidden, true);
});

test('postcard copies the displayed site, supports Escape and falls back to selected text', async t => {
  const { window } = new JSDOM(read('links/index.html'), { runScripts: 'outside-only' });
  t.after(() => window.close());
  const { document } = window;
  const card = document.querySelector('.friend-link-apply');
  const find = selector => card.querySelector(selector);
  const site = {
    title: find('h3').textContent,
    intro: find('.fl-profile p').textContent,
    link: find('.fl-links a').getAttribute('href'),
    avatar: find('.fl-avatar').href
  };
  let copied;
  window.navigator.clipboard = { writeText: async text => { copied = text; } };
  window.eval(read('js/friend-link.js'));
  assert.equal(find('.fl-copy').hidden, false);
  const toggle = find('[aria-controls]');
  const formats = find('#fl-formats');
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(formats.hidden, false);
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(formats.hidden, true);
  assert.equal(document.activeElement, toggle);

  find('[data-copy="text"]').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(copied, ['名称：' + site.title, '简介：' + site.intro,
    '地址：' + site.link, '头像：' + site.avatar].join('\n'));
  assert.equal(find('[role="status"]').textContent, '已复制本站信息');
  find('[data-copy="avatar"]').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(copied, site.avatar);
  toggle.click();
  find('[data-copy="yaml"]').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(yaml.load(copied), [site]);
  assert.equal(formats.hidden, true);
  toggle.click();
  find('[data-copy="json"]').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(JSON.parse(copied), site);

  window.navigator.clipboard.writeText = async () => { throw new Error('denied'); };
  const dialog = find('dialog');
  dialog.showModal = () => { dialog.open = true; };
  find('[data-copy="avatar"]').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(dialog.open, true);
  assert.equal(find('textarea').value, site.avatar);
  assert.equal(find('textarea').selectionEnd, site.avatar.length);
  assert.equal(find('[role="status"]').textContent, '');
});
