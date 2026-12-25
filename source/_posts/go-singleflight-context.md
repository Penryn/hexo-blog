---
title: Go 并发实战：当 Singleflight 遇上 Context 取消
date: 2026-11-27 20:56:33
keywords:
  - "Go"
  - "singleflight"
  - "context.Canceled"
  - "请求合并"
updated: 2026-11-27 20:56:33
description: "请求 A 取消后，刚进来的 B 也收到了 context.Canceled。用两个 channel 复现这段时序，看看共享查询该在什么时候退出。"
categories: 开发
tags:
  - golang
  - 并发
  - singleflight
---

最近给一个查询接口做并发优化时，我碰到了一个取消请求引起的问题。拿查天气举个例子：A 想查上海的天气，还没等到结果就关了页面。B 随后也来查上海的天气，却收到了 `context.Canceled`。

B 自己的 `ctx.Err()` 是 `nil`，下游一次都没调。这个错误是哪来的？

**B 收到的是上一次查询的错误。** A 走了，查询还在做清理。就在这时，`singleflight` 把 B 合并到了这次即将结束的查询里。

## A 走了，查询还没结束

假设两个人同时查上海的实时天气，服务只需要向天气接口发一次请求。用 Go 的 `singleflight` 就能把这两次查询合并起来：两个人用同一个 key（`weather:shanghai`），只要第一次查询还没结束，后来的人就一起等。查到了，大家拿到同一份数据；报错了，大家也收到同一个错误。

查不同城市用的是不同的 key，没法合并。为了限制同时发给天气接口的请求数，我们让没拿到并发名额的查询先排队。要是排着排着，查上海天气的人都关了页面，这次查询就可以放弃了。

问题就出在放弃查询的那一刻：

1. A 来查上海的天气。并发名额已满，查询开始排队。
2. A 关了页面。现在没人等，查询准备返回 `context.Canceled`，返回前还得执行 `defer` 里的资源清理逻辑。
3. 清理还没做完，B 用同一个 key 调用了 `DoChan`。`singleflight` 发现旧函数还没返回，就让 B 等它的结果。
4. 清理完成，旧函数返回。B 收到 `context.Canceled`，自己传进去的查询函数根本没执行。

我在业务代码里统计的是「还有几个人在等」，`singleflight` 判断的是「这个函数返回了没有」。**等待人数已经归零，函数却还没返回。** B 恰好赶上了这段时间差。

## 修复：先看查询发出去没有

我希望 A 关掉页面后，B 还能正常拿到数据。至于 B 要不要重新查，取决于 A 离开时，查询走到了哪一步。

| 最后一个等待者离开时 | 旧查询怎么处理 | B 这时加入怎么办 |
| --- | --- | --- |
| 还在排队 | 放弃，不调用下游 | 重新查一次 |
| 已经发给下游 | 在超时前继续执行 | 等这次查询的结果 |

### 已经发出：让 A 单独退出

如果查询直接用 A 的 `ctx`，A 一取消，下游也可能跟着停。我让每个请求用自己的 `ctx` 决定等多久，给共享查询单独设一个超时。先看省略排队逻辑的写法：

```go
ch := group.DoChan(key, func() (any, error) {
    shared, cancel := context.WithTimeout(context.WithoutCancel(ctx), budget)
    defer cancel()
    return query(shared, key)
})

select {
case <-ctx.Done():
    return nil, ctx.Err()
case r := <-ch:
    return r.Val, r.Err
}
```

这样 A 可以从 `select` 直接返回，B 仍然能等到查询结果。

这里两个函数各管一件事。Go 1.21 引入的 `WithoutCancel` 去掉了 A 的取消信号和截止时间，`WithTimeout` 才给共享查询设定新的时限。排队和调用下游都算在这段时间里。

`WithoutCancel` 会保留上下文里的值。如果查询结果跟租户或权限有关，合并用的 key 也要区分这些范围。

### 还在排队：告诉 B 这次根本没查

开头的例子里，共享查询已经用了 `WithoutCancel`。那个 `context.Canceled` 是我在排队逻辑里主动返回的，意思是「没人等了，这次就不查了」。可下游也可能返回同一个错误，B 没法据此判断能不能重试。

于是我给「还没发出去就放弃了」单独定义了一个错误：

```go
var errNoWaiters = errors.New("no waiters before dispatch")
```

服务按 key 记录这一轮有多少人在等。最后一个人离开时，关闭这一轮的 `noWaiters` 通道。排队时收到这个信号就返回 `errNoWaiters`。拿到名额后再检查一次，防止名额空出来时 `noWaiters` 也刚好关闭。

B 收到结果后，只在下面这个条件成立时回到循环开头，再调一次 `DoChan`：

```go
if !retried && errors.Is(r.Err, errNoWaiters) && ctx.Err() == nil {
    continue
}
```

外层循环在第二轮把 `retried` 设为 `true`，所以最多重试一次。B 自己已经取消，或者下游真的报了错，都不会触发这次重试。

在 `x/sync v0.20.0` 里，`singleflight` 先移除旧任务，再分发结果。等 B 收到 `errNoWaiters`，它就可以用原来的 key 重新查了。如果这时已经有人发起新查询，B 也可以直接加入。

## 回归测试：B 成功了，还得看下游查了几次

我考虑过一个更简单的办法：A 取消时调用 `Forget(key)`，让 B 直接发起新查询。可 `Forget` 不会停止旧查询。要是下游已经在查了，B 就会再查一遍。

所以我给两种情况各写了一个测试：

- **还在排队**：占满并发名额，取消 A，等旧任务开始清理再让 B 加入。旧任务调用下游 0 次，B 重新查 1 次。
- **已经发出**：等下游收到请求，取消 A，让 B 加入后再让下游返回。原来的查询调用下游 1 次，B 新增 0 次。

两个用例里，B 都应该拿到数据，下游总共都只查一次。只检查 B 有没有报错，就漏掉了 `Forget` 带来的重复查询。

## 附：用两个 channel 复现 B 收到取消错误

下面的测试省略了排队逻辑，也不用真的调用天气接口。用 A 取消模拟最后一个等待者离开，再用两个 channel 控制 B 加入的时机：

- `cleaning` 通知测试：旧任务已经进入 `defer`。
- `release` 让旧任务停在这里，等 B 的 `DoChan` 返回后再放行。

```go
package demo

import (
    "context"
    "errors"
    "testing"

    "golang.org/x/sync/singleflight"
)

func TestLateJoin(t *testing.T) {
    var g singleflight.Group
    a, cancelA := context.WithCancel(context.Background())
    defer cancelA()
    b := context.Background()
    cleaning := make(chan struct{})
    release := make(chan struct{})

    g.DoChan("weather:shanghai", func() (any, error) {
        defer func() {
            close(cleaning)
            <-release // 模拟资源还没清理完
        }()
        <-a.Done()
        return nil, context.Canceled
    })

    cancelA()
    <-cleaning
    ch := g.DoChan("weather:shanghai", func() (any, error) {
        return 42, nil
    })
    close(release)

    r := <-ch
    t.Logf("B: ctx.Err()=%v, result.Err=%v, shared=%v", b.Err(), r.Err, r.Shared)
    if b.Err() != nil || !errors.Is(r.Err, context.Canceled) || !r.Shared {
        t.Fatalf("没有复现旧任务的取消结果: %+v", r)
    }
}
```

在空目录里把代码保存为 `flight_test.go`，我用的是 Go 1.25.8：

```bash
go mod init demo
go get golang.org/x/sync@v0.20.0
go test -v -race -count=100 -timeout=30s .
```

这里的 `PASS` 表示成功复现了问题。B 传进去的函数写着 `return 42, nil`，实际收到的是：

```text
B: ctx.Err()=<nil>, result.Err=context canceled, shared=true
```

`-race` 检查的是数据竞争。这里即使每次读写都加了锁，B 也能在旧函数返回前加入。两个 channel 固定了这个顺序，不用靠 `time.Sleep` 碰运气。

<!-- auto-internal-links -->
## 延伸阅读
- [文章归档](/archives/)
- [分类导航](/categories/)
- [标签导航](/tags/)
- [同分类更多内容](/categories/%E5%BC%80%E5%8F%91/)
