/* global Fluid, CONFIG */

if (!HTMLElement.prototype.wrap) {
  HTMLElement.prototype.wrap = function(wrapper) {
    this.parentNode.insertBefore(wrapper, this);
    this.parentNode.removeChild(this);
    wrapper.appendChild(this);
  };
}

Fluid.plugins = {

  typing: function(text) {
    if (!('Typed' in window)) { return; }
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }

    var subtitle = document.getElementById('subtitle');
    if (!subtitle) { return; }
    subtitle.innerText = '';

    Fluid.typed = new window.Typed('#subtitle', {
      strings   : [text],
      cursorChar: CONFIG.typing.cursorChar,
      startDelay: CONFIG.typing.startDelay,
      typeSpeed : CONFIG.typing.typeSpeed,
      backDelay : CONFIG.typing.backDelay,
      backSpeed : CONFIG.typing.backSpeed,
      loop      : CONFIG.typing.loop
    });
  },

  fancyBox: function(selector) {
    var jq = window.jQuery;
    if (!CONFIG.image_zoom.enable || !jq || !jq.fancybox) { return; }

    jq(selector || '.markdown-body :not(a) > img, .markdown-body > img').each(function() {
      var $image = jq(this);
      var imageUrl = $image.attr('data-src') || $image.attr('src') || '';
      if (CONFIG.image_zoom.img_url_replace) {
        var rep = CONFIG.image_zoom.img_url_replace;
        var r1 = rep[0] || '';
        var r2 = rep[1] || '';
        if (r1) {
          if (/^re:/.test(r1)) {
            r1 = r1.replace(/^re:/, '');
            var reg = new RegExp(r1, 'gi');
            imageUrl = imageUrl.replace(reg, r2);
          } else {
            imageUrl = imageUrl.replace(r1, r2);
          }
        }
      }
      var $imageWrap = $image.wrap(`
        <a class="fancybox fancybox.image" href="${imageUrl}"
          itemscope itemtype="http://schema.org/ImageObject" itemprop="url"></a>`
      ).parent('a');
      if ($imageWrap.length !== 0) {
        if ($image.is('.group-image-container img')) {
          $imageWrap.attr('data-fancybox', 'group').attr('rel', 'group');
        } else {
          $imageWrap.attr('data-fancybox', 'default').attr('rel', 'default');
        }

        var imageTitle = $image.attr('title') || $image.attr('alt');
        if (imageTitle) {
          $imageWrap.attr('title', imageTitle).attr('data-caption', imageTitle);
        }
      }
    });

    jq.fancybox.defaults.hash = false;
    jq('.fancybox').fancybox({
      loop   : true,
      helpers: {
        overlay: {
          locked: false
        }
      }
    });
  },

  imageCaption: function(selector) {
    if (!CONFIG.image_caption.enable) { return; }

    var imageSelector = selector || `.markdown-body > p > img, .markdown-body > figure > img,
      .markdown-body > p > a.fancybox, .markdown-body > figure > a.fancybox`;
    var targets = imageSelector instanceof HTMLElement ? [imageSelector] : document.querySelectorAll(imageSelector);

    for (const target of targets) {
      var figcaption = target.nextElementSibling;
      if (figcaption && figcaption.tagName === 'FIGCAPTION') {
        figcaption.classList.add('image-caption');
        continue;
      }

      var imageTitle = '';
      if (target.tagName === 'A') {
        imageTitle = target.getAttribute('title') || target.getAttribute('data-caption') || '';
        if (!imageTitle) {
          var childImg = target.querySelector('img');
          if (childImg) {
            imageTitle = childImg.getAttribute('title') || childImg.getAttribute('alt') || '';
          }
        }
      } else {
        imageTitle = target.getAttribute('title') || target.getAttribute('alt') || '';
      }

      if (imageTitle && target.parentNode) {
        var caption = document.createElement('figcaption');
        caption.setAttribute('aria-hidden', 'true');
        caption.className = 'image-caption';
        caption.textContent = imageTitle;
        target.parentNode.insertBefore(caption, target.nextSibling);
      }
    }
  },

  walineImages(root, signal) {
    const selector = '.wl-card > .wl-content img:not(.wl-emoji)';
    const processed = new WeakSet();
    function enhance(image) {
      if (processed.has(image)) return;
      processed.add(image);
      Fluid.plugins.imageCaption(image);
      // Guestbook pages don't load the article's jQuery image viewer.
      if (!CONFIG.image_zoom.enable || image.closest('a, button') || !window.HTMLDialogElement) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'comment-zoom';
      button.setAttribute('aria-label', image.alt || '查看大图');
      image.before(button);
      button.append(image);
      button.addEventListener('click', () => {
        const viewer = document.createElement('dialog');
        const full = document.createElement('img');
        full.alt = image.alt;
        full.src = image.currentSrc || image.src;
        viewer.className = 'comment-viewer';
        viewer.setAttribute('aria-label', image.alt || '查看大图');
        viewer.append(full);
        viewer.addEventListener('click', () => viewer.close());
        viewer.addEventListener('close', () => viewer.remove(), { once: true });
        root.after(viewer);
        viewer.showModal();
      });
    }
    function scan(node) {
      if (node.nodeType !== 1) return;
      if (node.matches(selector)) enhance(node);
      else node.querySelectorAll(selector).forEach(enhance);
    }
    scan(root);
    // Waline appends more cards when the reader loads another page.
    const observer = new MutationObserver(records => {
      for (const record of records) record.addedNodes.forEach(scan);
    });
    observer.observe(root, { childList: true, subtree: true });
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  },

  codeWidget() {
    const paths = {
      code: 'M7 6 1 12l6 6M17 6l6 6-6 6M14 4l-4 16',
      fold: 'm6 9 6 6 6-6',
      copy: 'M8 5V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1M4 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z',
      check: 'm4 12 5 5L20 6',
      expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
      shrink: 'M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6'
    };
    function icon(name) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', paths[name]);
      svg.append(path);
      return svg;
    }

    function button(bar, name, label, action) {
      const control = document.createElement('button');
      control.type = 'button';
      control.append(icon(name), document.createTextNode(label));
      control.addEventListener('click', action);
      bar.append(control);
      return control;
    }

    async function copy(text, control) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        const input = document.createElement('textarea');
        input.value = text;
        input.style.cssText = 'position:fixed;inset:0;opacity:0';
        control.parentNode.append(input);
        input.select();
        try {
          return document.execCommand('copy');
        } catch {
          return false;
        } finally {
          input.remove();
          control.focus({ preventScroll: true });
        }
      }
    }

    document.querySelectorAll('.markdown-body figure.highlight, .markdown-body pre').forEach(block => {
      if (block.closest('.code-panel, .mermaid') || block.querySelector('code.mermaid')) return;
      const figure = block.matches('figure');
      if (!figure && block.closest('figure.highlight')) return;
      const pre = figure ? block.querySelector('td.code pre') : block;
      const code = pre?.querySelector('code') || pre;
      if (!code) return;
      // Hexo emits highlighted spans separated by BRs, with line numbers in a sibling cell.
      const breaks = code.querySelectorAll('br').length;
      const count = breaks ? breaks + (code.lastChild?.nodeName === 'BR' ? 0 : 1)
        : code.textContent.trimEnd().split('\n').length;
      function readCode() {
        if (!breaks) return code.textContent;
        const copy = code.cloneNode(true);
        copy.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
        return copy.textContent;
      }
      const lang = (figure ? block.classList[1] : block.dataset.language ||
        Array.from(code.classList).find(name => name !== 'hljs')) || CONFIG.code_language.default || 'text';

      const panel = document.createElement('div');
      panel.className = 'code-panel';
      const bar = document.createElement('div');
      bar.className = 'code-widget';
      const label = document.createElement('span');
      const language = lang.replace(/^language-/, '').toLowerCase();
      const names = { js: 'JavaScript', ts: 'TypeScript', py: 'Python', sh: 'Shell', go: 'Go', java: 'Java' };
      if (CONFIG.code_language.enable) {
        label.textContent = Object.hasOwn(names, language) ? names[language] : language.toUpperCase();
        bar.append(icon('code'));
      }
      bar.append(label);
      block.before(panel);
      panel.append(bar, block);

      function addCopy(toolbar) {
        if (!CONFIG.copy_btn) return;
        let reset;
        const control = button(toolbar, 'copy', '复制', async () => {
          const copied = await copy(readCode(), control);
          control.classList.toggle('is-copied', copied);
          control.replaceChildren(icon(copied ? 'check' : 'copy'), copied ? '已复制' : '复制失败');
          clearTimeout(reset);
          reset = setTimeout(() => {
            control.classList.remove('is-copied');
            control.replaceChildren(icon('copy'), '复制');
          }, 1800);
        });
        control.setAttribute('aria-live', 'polite');
      }

      if (count > 24) {
        const fold = button(bar, 'fold', '', () => setFolded(!panel.classList.contains('is-folded')));
        function setFolded(value) {
          panel.classList.toggle('is-folded', value);
          fold.setAttribute('aria-expanded', String(!value));
          fold.lastChild.textContent = value ? '展开 ' + count + ' 行' : '收起';
        }
        setFolded(!block.contains(document.querySelector(':target')));
      }
      addCopy(bar);
      if (!window.HTMLDialogElement) return;
      button(bar, 'expand', '全屏', () => {
        const dialog = document.createElement('dialog');
        dialog.className = 'code-view markdown-body';
        dialog.setAttribute('aria-label', lang + ' 代码');
        const toolbar = bar.cloneNode(false);
        if (CONFIG.code_language.enable) toolbar.append(icon('code'));
        toolbar.append(label.cloneNode(true));
        addCopy(toolbar);
        button(toolbar, 'shrink', '退出全屏', () => dialog.close());
        const content = block.cloneNode(true);
        content.removeAttribute('id');
        content.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
        dialog.append(toolbar, content);
        document.body.append(dialog);
        dialog.addEventListener('close', () => dialog.remove(), { once: true });
        dialog.showModal();
      });
    });
  }
};
