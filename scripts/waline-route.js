'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { version } = require('@waline/client/package.json');

// The browser loads the standalone ESM bundle. Node's require path resolves to UMD.
const dist = path.dirname(require.resolve('@waline/client/style'));
const prefix = 'scripts/vendor/waline/' + version + '/';

hexo.extend.helper.register('waline_asset', name => '/' + prefix + name);
hexo.extend.generator.register('waline_vendor', () =>
  ['waline.js', 'waline.css'].map(name => ({
    path: prefix + name,
    data: fs.readFileSync(path.join(dist, name))
  }))
);
