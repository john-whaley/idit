# MTF 多右侧 K 线指标用户手册

## 1. 指标用途

这个 TradingView 指标用于在同一张图上显示当前周期、EMA、K 线编号和多个更高周期：

- 左侧正常图表：显示 EMA20、EMA220，以及每日本地时间 21:30 重置的 K 线编号。
- 左边：TradingView 原生图表 K 线，也就是你当前切换到的周期，例如 1 分钟、3 分钟、5 分钟。
- 右边：脚本额外绘制的多个高周期 K 线模块，例如 5 分钟、15 分钟、1 小时、4 小时。

例如你把图表切到 `1m`，右侧可以同时显示：

`5m` 模块、`15m` 模块、`1H` 模块、`4H` 模块。

## 2. 文件位置

指标脚本文件：

`D:\MyProjects\idit\mtf_right_side_candles.pine`

## 3. 如何安装到 TradingView

1. 打开 TradingView 图表。
2. 打开底部的 `Pine Editor`。
3. 新建一个指标脚本。
4. 打开 `mtf_right_side_candles.pine`，复制里面的全部代码。
5. 粘贴到 Pine Editor。
6. 点击 `Save` 保存。
7. 点击 `Add to chart` 添加到图表。

## 4. 默认设置

当前版本默认：

- 左侧显示 EMA20 黑线。
- 左侧显示 EMA220 蓝线。
- 左侧显示 K 线编号，默认每隔 2 根显示一次，按东八区 21:30 重置。
- 上涨 K 线：红色。
- 下跌 K 线：绿色。
- 第 1 个右侧模块开启，默认周期 `5m`。
- 第 2 到第 4 个右侧模块默认关闭，可以手动打开。
- 当前 K 线到右侧第一个模块的距离：`10`。
- 右侧模块之间的距离：`10`。

## 5. 多个右侧模块怎么用

打开指标设置，找到 `Right Side Timeframes`：

- `Show 1`：开启第 1 个右侧模块，默认 `5m`。
- `Show 2`：开启第 2 个右侧模块，默认 `15m`。
- `Show 3`：开启第 3 个右侧模块，默认 `60`，也就是 1 小时。
- `Show 4`：开启第 4 个右侧模块，默认 `240`，也就是 4 小时。

你可以按自己的需要勾选多个模块。

举例：

如果当前图表是 `1m`，你可以这样设置：

| 模块 | 是否开启 | 周期 |
| --- | --- | --- |
| Show 1 | 开启 | 5 |
| Show 2 | 开启 | 15 |
| Show 3 | 开启 | 60 |
| Show 4 | 关闭或开启 | 240 |

右侧就会依次显示 5 分钟、15 分钟、1 小时、4 小时的 K 线模块。

## 6. 周期规则

每一个右侧模块的周期都必须大于当前图表周期。

例如：

| 当前图表周期 | 可以显示在右侧的周期 |
| --- | --- |
| 1m | 5m / 15m / 1H / 4H |
| 3m | 5m / 15m / 1H / 4H |
| 5m | 15m / 1H / 4H / 1D |
| 15m | 1H / 4H / 1D |
| 1H | 4H / 1D / 1W |

如果右侧周期小于或等于当前图表周期，该模块不会显示。

## 7. 参数说明

### Left Chart EMA

`Show EMA lines`

是否显示 EMA 线。

`EMA fast length`

快线长度，默认 `20`，默认颜色黑色。

`EMA slow length`

慢线长度，默认 `220`，默认颜色蓝色。

### Left Chart Numbering

`Show reset numbering`

是否显示 K 线编号。

`Show every N bars`

每隔 N 根显示一次编号。默认 `2`，也就是显示 2、4、6、8 这样的编号。

`Only keep last N labels`

只保留最近 N 个编号标签，避免 TradingView 标签数量超限。

`Number size`

编号文字大小。

### Numbering Reset Time

默认按东八区 `21:30` 重置编号。

`Local timezone offset from UTC` 默认 `8`。

`Daily reset hour` 默认 `21`。

`Daily reset minute` 默认 `30`。

### Right Side Timeframes

`Show 1 / Show 2 / Show 3 / Show 4`

控制对应的右侧模块是否显示。

`5 / 15 / 60 / 240`

对应模块的周期。TradingView 里 `60` 表示 1 小时，`240` 表示 4 小时，`1D` 表示日线。

`Show timeframe labels`

是否显示周期标签，例如 `Chart: 1m`、`HTF: 5m`。

### Layout

`Candles per module`

每个右侧模块显示多少根高周期 K 线。

`Distance from current candles`

当前图表最后一根 K 线到右侧第一个模块的距离。现在默认是 `10`。

`Distance between right modules`

多个右侧模块之间的距离。现在默认是 `10`。

`HTF candle width`

右侧高周期 K 线的宽度。

`Gap between HTF candles`

同一个模块内部，K 线之间的间距。

`Show divider`

是否显示当前图表和右侧模块之间的分隔虚线。

`Shade HTF areas`

是否给右侧模块加浅色背景。

### Style

默认是红涨绿跌：

- `Bull body`：上涨实体颜色。
- `Bull border`：上涨边框颜色。
- `Bear body`：下跌实体颜色。
- `Bear border`：下跌边框颜色。
- `Wicks`：影线颜色。

## 8. 如何调成你要的效果

如果你想要左边 1 分钟，右边多个高周期：

1. TradingView 图表周期切到 `1m`。
2. 指标设置里开启 `Show 1`，周期设 `5`。
3. 开启 `Show 2`，周期设 `15`。
4. 开启 `Show 3`，周期设 `60`。
5. `Distance from current candles` 保持 `10`。
6. `Distance between right modules` 保持 `10`，或者按视觉需要调大。

## 9. 常见问题

### 为什么某个右侧模块不显示？

通常是因为这个模块的周期没有大于当前图表周期。比如当前图表是 `15m`，右侧模块设成 `5m` 或 `15m`，它就不会显示。

### 为什么右侧模块挤在一起？

把 `Distance between right modules` 调大。

### 为什么右侧内容跑到屏幕外？

右侧模块太多，或者每个模块显示的 K 线太多。可以减少 `Candles per module`，或增加 TradingView 图表右侧留白。

### 这个指标能不能真的分屏？

不能。Pine Script 不能创建真正的多个独立窗口。这个指标是在同一张图表右侧绘制多个高周期 K 线模块，从视觉上实现多周期并排显示。
