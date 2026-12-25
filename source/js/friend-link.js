(() => {
  'use strict';

  const card = document.querySelector('.friend-link-apply');
  if (!card) return;

  const group = card.querySelector('.fl-copy');
  const toggle = group.querySelector('[aria-controls]');
  const formats = group.querySelector('#fl-formats');
  const status = card.querySelector('[role="status"]');
  const dialog = card.querySelector('dialog');
  const value = dialog.querySelector('textarea');
  const site = JSON.parse(group.dataset.site);
  const copies = {
    text: [
      '名称：' + site.title, '简介：' + site.intro,
      '地址：' + site.link, '头像：' + site.avatar
    ].join('\n'),
    avatar: site.avatar,
    json: JSON.stringify(site, null, 2),
    yaml: Object.entries(site).map(([key, val], index) =>
      (index ? '  ' : '- ') + key + ': ' + JSON.stringify(val)
    ).join('\n')
  };
  let timer;

  function showFormats(open) {
    formats.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }

  toggle.addEventListener('click', () => showFormats(formats.hidden));
  function dismiss(event) {
    if (!formats.hidden && !group.contains(event.target)) showFormats(false);
  }
  document.addEventListener('click', dismiss);
  document.addEventListener('focusin', dismiss);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !formats.hidden) {
      showFormats(false);
      toggle.focus();
    }
  });

  for (const button of card.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', async () => {
      if (!formats.hidden) {
        showFormats(false);
        toggle.focus();
      }
      clearTimeout(timer);
      status.textContent = '';
      const text = copies[button.dataset.copy];
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = '已' + button.textContent.trim();
        timer = setTimeout(() => { status.textContent = ''; }, 2200);
      } catch {
        value.value = text;
        dialog.showModal();
        value.select();
      }
    });
  }
  group.hidden = false;
  card.querySelector('[data-copy="avatar"]').hidden = false;
})();
