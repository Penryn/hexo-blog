class EasyDanmaku {
  constructor(container, config) {
    this.container = container;
    this.config = config;
    this.messages = [];
    this.active = new Map();
    this.pending = [];
    this.paused = true;
    this.layout();
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(container);
  }

  layout() {
    const { clientWidth: width, clientHeight: height } = this.container;
    const mobile = width < 768;
    const count = Math.max(1, Math.min(this.config.line || 10, mobile ? 5 : 12, Math.floor(height / 54)));
    if (this.width === width && this.lanes?.length === count) return;
    this.width = width;
    // All messages in one lane have the same pixel speed, regardless of text length.
    const speed = Math.max(48, (width + 220) / Math.max(5, this.config.speed || 20));
    const lanes = Array.from({ length: count }, (_, i) => ({
      row: document.createElement('div'),
      top: (i + 0.5) * 100 / count,
      speed: speed * (0.9 + (i * 7 % 5) * 0.05),
      gap: (mobile ? 40 : Math.max(72, width * 0.06)) + (i * 17 % 43)
    }));
    // Start in the banner, then distribute messages over the remaining height.
    const step = Math.max(1, Math.round(count / 3));
    this.lanes = [];
    for (let i = 0; i < step; i++) {
      const offset = (Math.floor(step / 2) + i) % step;
      for (let j = offset; j < count; j += step) this.lanes.push(lanes[j]);
    }
    this.firstBatch = true;
    for (const lane of this.lanes) lane.row.className = 'danmu-lane';
    this.container.replaceChildren(...this.lanes.map(lane => lane.row));
    this.active.clear();
    this.pending = this.messages.slice();
    this.pump();
  }

  update(messages, prioritizeNew = false) {
    if (JSON.stringify(messages) === JSON.stringify(this.messages)) return;
    const previous = new Map(this.messages.map(message => [message.id, message]));
    const current = new Map(messages.map(message => [message.id, message]));
    this.messages = messages;
    for (const [id, item] of this.active) {
      const next = current.get(id);
      if (!next) {
        item.remove();
        this.active.delete(id);
        continue;
      }
      const old = previous.get(id);
      if (old.text !== next.text || old.nick !== next.nick || old.avatar !== next.avatar) {
        // Keep the running animation and its footprint until the next pass.
        item.style.width = item.offsetWidth + 'px';
        this.renderItem(item, next);
        item.title = next.nick + '：' + next.text;
      }
    }
    // Loading another page must not move earlier messages back to the front.
    this.pending = this.pending.map(message => current.get(message.id)).filter(Boolean);
    const additions = messages.filter(message => !previous.has(message.id));
    this.pending = prioritizeNew ? additions.concat(this.pending) : this.pending.concat(additions);
    this.pump();
  }

  setPaused(paused) {
    this.paused = paused;
    this.container.classList.toggle('is-paused', paused);
    this.pump();
  }

  pump() {
    clearTimeout(this.timer);
    if (!this.pending.length || !this.width) return;
    if (this.paused && !this.firstBatch) return;
    // After an overtake the rightmost moving bubble may no longer be the last child.
    const available = this.lanes.filter(({ row, gap }) =>
      Array.from(row.children).every(item =>
        item.matches(':hover, .is-retiring') || item.getBoundingClientRect().right <= this.width - gap));
    // With only a few messages, prefer lanes that are readable across the whole page.
    if (this.messages.length <= this.lanes.length && available.length > this.pending.length) {
      const bounds = this.container.getBoundingClientRect();
      const obstacles = Array.from(document.querySelectorAll('#subtitle, #board'),
        element => element.getBoundingClientRect());
      const blocked = lane => {
        const y = bounds.top + bounds.height * lane.top / 100;
        return obstacles.some(rect => rect.height && y >= rect.top - 24 && y <= rect.bottom + 24);
      };
      available.sort((a, b) => Number(blocked(a)) - Number(blocked(b)));
    }
    const batch = [];
    for (const lane of available) {
      if (!this.pending.length) break;
      const message = this.pending.shift();
      const item = this.createItem(message);
      item.style.top = lane.top + '%';
      this.active.set(message.id, item);
      lane.row.append(item);
      batch.push({ item, lane });
      const finish = () => {
        item.remove();
        if (this.active.get(message.id) !== item) return;
        this.active.delete(message.id);
        if (this.config.loop) {
          const current = this.messages.find(entry => entry.id === message.id);
          if (current) this.pending.push(current);
        }
        this.pump();
      };
      item.addEventListener('animationend', finish, { once: true });
      item.addEventListener('pointerleave', () => {
        if (this.active.get(message.id) !== item || item.matches('.is-retiring')) return;
        const rect = item.getBoundingClientRect();
        const blocked = Array.from(lane.row.children).some(other => {
          if (other === item || other.matches('.is-retiring')) return false;
          const sibling = other.getBoundingClientRect();
          return sibling.left < rect.right + 8 && sibling.right > rect.left - 8;
        });
        // Equal-speed bubbles would stay overlapped forever. Requeue the held one.
        if (blocked) {
          item.classList.add('is-retiring');
          item.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).onfinish = finish;
        }
      });
    }
    // Read widths together before setting durations to avoid reflow for each item.
    const widths = batch.map(({ item }) => item.offsetWidth);
    batch.forEach(({ item, lane }, i) => {
      const duration = (this.width + widths[i]) / lane.speed;
      item.style.animationDuration = duration + 's';
      item.style.animationName = 'danmu-slide';
      if (this.firstBatch) {
        const portion = 0.2 + (i * 0.37 % 0.65);
        const distance = widths[i] + (this.width - widths[i]) * portion;
        item.style.animationDelay = -distance / lane.speed + 's';
      }
    });
    if (batch.length) {
      this.firstBatch = false;
      // Rotate the available lanes so small lists also travel at different heights.
      for (const { lane } of batch) {
        this.lanes.splice(this.lanes.indexOf(lane), 1);
        this.lanes.push(lane);
      }
    }
    if (!this.paused && this.pending.length) this.timer = setTimeout(() => this.pump(), 400);
  }

  createItem(message) {
    const item = document.createElement('div');
    item.className = 'danmaku-item';
    this.renderItem(item, message);
    return item;
  }

  renderItem(item, { nick, text, avatar, tone }) {
    item.dataset.tone = tone;
    if (text.length > 15 || nick.length > 7) item.title = nick + '：' + text;
    const icon = document.createElement('span');
    icon.className = 'danmu-avatar';
    icon.textContent = Array.from(nick)[0];
    if (avatar) {
      const img = document.createElement('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => icon.replaceChildren(img);
      img.src = avatar;
    }
    const name = document.createElement('span');
    name.className = 'danmu-name';
    name.textContent = nick;
    const body = document.createElement('span');
    body.className = 'danmu-text';
    body.textContent = text;
    item.replaceChildren(icon, name, body);
  }
}
