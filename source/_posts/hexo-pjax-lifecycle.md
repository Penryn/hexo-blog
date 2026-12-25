---
title: 给 Hexo 接入 PJAX 后，我重新理解了页面生命周期
date: 2026-12-25 16:50:22
keywords:
  - "Hexo"
  - "Fluid"
  - "PJAX"
  - "AbortController"
  - "页面生命周期"
updated: 2026-12-24 22:50:22
description: "文章切走了，挂在 body 上的阅读进度条还在，上一页的评论脚本也可能刚刚加载完。我在 Hexo 的 Fluid 主题里用两套 AbortController 分别管理导航和页面。"
categories: 博客
tags:
  - hexo
  - Fluid
  - PJAX
  - JavaScript
---

给博客接入 PJAX 时，我发现自己以前写的阅读进度条有个很有意思的地方：我只写了怎么把它加到页面上，压根没写怎么把它删掉。

这段代码用了挺久，也没什么问题。点开文章，顶部出现一条进度条，往下滚，它就跟着走。点回首页，进度条自然就没了。

直到我把跳转改成了局部刷新。

```js
const bar = document.createElement('div');
bar.id = 'reading-progress';
document.body.appendChild(bar);
```

我替换的是 `main`，进度条挂在 `body` 上。把整篇文章删掉，也碰不到它。

以前每次跳转，浏览器都会把整份文档换掉。现在我想让桌宠留在原地，浏览器也顺便把进度条留给了我。

## 一篇文章活多久

这个博客用 Hexo 生成静态页面，主题是 Fluid。文章、首页和归档都有各自完整的 HTML。接入 PJAX 以后，点开文章，浏览器依然会请求那份 HTML，只是接下来的工作交给了 JavaScript：解析新文档，取出横幅和正文，更新地址栏和标题，再把文章需要的功能挂上去。

拿「首页 → 文章 A → 文章 B → 首页」走一遍，就能看出哪些东西该留下。

| 功能 | 首页 | 文章 A | 文章 B | 回到首页 |
| --- | --- | --- | --- | --- |
| 桌宠 | 加载 | 保留 | 保留 | 保留 |
| 阅读进度条 | 无 | 按 A 计算 | 按 B 重新计算 | 移除 |
| 文章目录 | 无 | 读取 A 的标题 | 读取 B 的标题 | 销毁 |
| 评论区 | 无 | 加载 A 的评论 | 加载 B 的评论 | 销毁或放弃初始化 |

我一开始想按 DOM 的位置来分，`main` 里面的跟着文章换，外面的保留。进度条已经是一个反例，搜索框又给了我一个方向相反的例子。

搜索弹窗就在 `main` 里面，但我想复用原来的节点。于是替换正文之前，先把旧弹窗移到新页面预留的位置：

```js
const main = next.querySelector('main');
const search = document.getElementById('modalSearch');
if (search) main.querySelector('#modalSearch')?.replaceWith(search);
document.querySelector('main').replaceWith(main);
```

后来再加功能，我会先想一件事：**从文章 A 切到文章 B，这个实例还能接着用吗？**

进度条的脚本可以接着用，脚本里拿到的那篇文章不行。

## 删掉进度条，旧文章还在被读取

进度条要知道文章有多高，还得知道窗口滚到了哪里。把计算细节省掉，最早的写法大概是这样：

```js
const article = document.querySelector('.post-content');
const onChange = () => render(article, bar);

window.addEventListener('scroll', onChange);
window.addEventListener('resize', onChange);
```

即使我在切页时补上 `bar.remove()`，滚动窗口时，`window` 仍然会调用旧的 `onChange`。这个函数又引用了 `article`，于是已经离开文档的文章节点也跟着留了下来。

更容易漏掉的是，进度条已经看不见了。只看页面，很难判断旧回调还在不在跑。

可以逐个调用 `removeEventListener`，前提是每次都能拿到注册时的函数引用。主题里还有视差滚动、返回顶部按钮等功能，我干脆给每一页分配一个 `AbortController`，让属于同一页的监听器使用同一个 `signal`。

```js
// 首次加载主题时创建
Fluid.page = new AbortController();
```

进度条挂载时，记住当前页的信号。下面这几行就是它的清理逻辑：

```js
const { signal } = Fluid.page;

window.addEventListener('scroll', onChange, { passive: true, signal });
window.addEventListener('resize', onChange, { signal });
signal.addEventListener('abort', () => bar.remove(), { once: true });
```

新文章准备好以后，先结束旧页，再给新页创建一个控制器：

```js
Fluid.page.abort();
Fluid.page = new AbortController();
```

浏览器会移除注册时传了这个 `signal` 的事件监听器。进度条节点归我管，所以我在 `abort` 回调里手动移除它。

这两行代码也有管不到的地方。比如进度条已经通过 `requestAnimationFrame` 排好了下一次绘制，移除滚动监听并不会撤销那一帧。现在的绘制函数只更新自己创建的 `bar`，最多再写一次已经移除的节点。如果回调要修改全局状态，就得在执行前检查信号，或者保存帧 ID，在切页时取消。

## 评论区还没创建，页面就走了

进度条的问题是走的时候忘了删。评论区更麻烦一点，走的时候可能还没东西可删。

之前写过一篇 [在 Fluid 主题里接入 Waline](/2024/08/25/waline-using/)。现在文章里的评论区按需加载，等读者滚到附近，再动态导入 Waline。假设网络慢一点，可能出现这样的顺序：

```text
文章 A 滚到评论区，开始 import()
切换到文章 B，A 的评论容器随正文移除
文章 B 也有一个 id="waline" 的容器
文章 A 的 import() 完成，回调开始执行
```

如果回调只检查 `document.querySelector('#waline')`，结果还真能找到。两个页面用的是同一套模板，连 ID 都一样。

这里我需要知道的是，发起加载的那一页还在不在。下面是评论模板里跟切页有关的部分，省掉了样式和参数拼装：

```js
const signal = Fluid.page.signal;

Fluid.utils.loadComments('#waline', () => {
  import(walineUrl).then(({ init }) => {
    if (signal.aborted) return;

    const instance = init(options);
    signal.addEventListener('abort', () => instance?.destroy?.(), { once: true });
  });
});
```

我觉得这段代码里最值得单独拿出来讲的是第一行。把它挪到 `then` 里面，意思就变了。

```js
// 回调执行时，Fluid.page 可能已经指向 B
if (Fluid.page.signal.aborted) return;
```

B 刚挂载，自己的信号当然没有取消。A 的回调拿着 B 的信号检查了一遍，顺利通过，然后跑到 B 的页面上初始化评论。

所以我在 A 发起加载前就把它的 `signal` 存下来。切页时如果模块还没加载完，等它回来再看一眼 A 的信号，直接退出。如果评论实例已经创建，就调用它的 `destroy()`。同一个信号，处理了切页发生在初始化前后的两种情况。

## 点了下一篇，当前页先别急着销毁

有了 `Fluid.page.abort()` 之后，还得决定把它放在哪儿。最顺手的位置是点击链接的那一刻，但这时候新页面可能连响应头都没回来。

比如我正在读文章 A，点了归档，发现点错了，又马上点了标签。网速慢的时候，屏幕上一直显示着 A。我还可以继续往下滚，阅读进度条也应该跟着动。

这时应该取消的是去归档的那次请求。等标签页的 HTML 和样式都准备好，确定要替换内容了，才轮到 A 退出。

所以主题里最后留了两个控制器：`pending` 管正在进行的导航，`Fluid.page` 管屏幕上已经挂载的页面。下面把导航代码缩到只剩这两个控制器的关系：

```js
let pending;

async function navigate(url) {
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  const { signal } = controller;

  try {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error('导航失败');
    const next = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (signal.aborted) return;
    await loadStyles(next, signal);
    if (signal.aborted) return;
    mount(next, url); // 在这里结束旧页，替换内容并挂载新页
  } catch {
    if (pending === controller) location.assign(url.href);
  } finally {
    if (pending === controller) pending = null;
  }
}
```

我给这段逻辑写的测试里，先点归档，再点标签，最后故意让标签页的请求失败。预期浏览器只做一次普通跳转，目标是标签页。

如果 `catch` 里少了 `pending === controller`，归档请求被主动取消后，也会触发一次普通跳转。明明第二次点击已经改了主意，浏览器还是可能把人带回归档。

`finally` 里的判断也不能省。旧请求结束得晚一点，就可能把新请求保存在 `pending` 里的控制器清空。等到第三次点击，已经找不到该取消谁了。

## 只重新执行属于这篇文章的脚本

切页时还有个很诱人的做法：把新 HTML 里的 `script` 全找出来，挨个执行一遍。这样文章目录有了，评论也有了，桌宠加载器和统计脚本也跟着又跑了一遍。

我在 Fluid 模板里给需要随页面执行的初始化代码加了 `data-fluid-page` 标记。导航时只取出标记过的内联模块，等新正文挂载完成，再创建新的 `script` 执行它们。

```js
const modules = next.querySelectorAll(
  'script[data-fluid-page][type="module"]:not([src])'
);
```

文章目录、代码工具栏、评论和 Mermaid 图表走这条路径。桌宠加载器留在原来的文档里。阅读进度条稍微特殊一点，第一次从首页进文章时才加载脚本，之后切到另一篇文章，直接调用已经存在的 `Fluid.mountProgress()`。

碰到拿不准的页面，我保留了普通跳转。比如目标页的 PJAX 脚本版本跟当前页不同，或者 `main` 里出现了没标记的脚本，就让浏览器重新加载整页。这样我更新主题以后，读者开着的旧标签页也有机会换到新版本。

留言板和关于页目前也走普通跳转。尤其是留言板，有自己的一套全屏弹幕交互。为了让它跟文章共用一次局部切换，还得单独处理弹幕的启动和退出。我暂时没给它接 PJAX。

## 我现在这样验收一次切页

直接刷新文章，只能看到第一次初始化的结果。我更喜欢从首页点进一篇长文，滚到评论区，再点另一篇，最后连续后退两次。这一趟能同时检查首次加载、重复挂载和历史记录恢复。

在开发者工具里可以先存下当前页的信号和进度条，点进另一篇文章后，再执行第二段。选两篇不同的普通文章，别经过留言板，也别刷新页面。

```js
// 在文章 A 的控制台执行
window.oldPage = {
  signal: Fluid.page.signal,
  bar: document.getElementById('reading-progress')
};
```

```js
// 在文章 B 挂载后执行
console.table({
  '旧页面已退出': oldPage.signal.aborted,
  '旧进度条已移除': oldPage.bar?.isConnected === false,
  '当前只有一个进度条': document.querySelectorAll('#reading-progress').length === 1,
  '新页面仍然有效': !Fluid.page.signal.aborted
});
delete window.oldPage;
```

四项都应该是 `true`。如果 `oldPage` 整个没了，先去 Network 面板看看是不是发生了整页跳转。刷新页面也能让旧进度条消失，但那就没测到我自己写的清理逻辑了。

至于开头那根进度条，我现在还会多走一步：从文章点回首页，再滚一下鼠标滚轮。给旧的 `onChange` 打个断点，它应该一次都不再进来。

<!-- auto-internal-links -->
## 延伸阅读
- [文章归档](/archives/)
- [分类导航](/categories/)
- [标签导航](/tags/)
- [同分类更多内容](/categories/%E5%8D%9A%E5%AE%A2/)
