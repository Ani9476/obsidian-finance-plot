# Finance Plot

在 Obsidian 笔记与画布（Canvas）中快速绘制**财务示意图**的插件：时间轴现金流、函数曲线，以及无需公式、鼠标点两下就能画的交互式简图。为记忆服务，不为精确制图服务。

Finance Plot helps you sketch finance diagrams — cash-flow timelines, bond-value curves, and freehand relationship sketches — directly inside Obsidian notes and Canvas cards. Built for memory-friendly diagrams, not precision plotting.

## 功能

### 1. 交互式简图 `fplot-sketch`（主打）

命令面板执行「**绘制财务简图**」，或点击已渲染的简图进入绘制器：

- 背景：坐标轴（四象限 / 一象限 / 一四 / 一二 / 二三 / 三四象限可选）· 时间轴（自动刻度 0..n）· 空白
- 工具：连线 · 箭头 · 虚线（折现辅助线）· 弧线 · 弧虚线 · 文字 · 移动 · 删除
- 弧线三点交互：点起点 → 点终点 → 移动鼠标实时弯弧 → 再点一下定型；定型后「移动」工具按住弧线中段可继续拖弯
- 落点 5px 吸附、双击/右键结束一条线、支持撤销
- 完成后以 JSON 形式存进 `fplot-sketch` 代码块，图面以 SVG 渲染；再次点击图片即可重新编辑

### 2. 时间轴现金流 `fplot-timeline`

代码块描述现金流，自动渲染成带箭头的时间轴（流入向上、流出向下、折现虚线弧）：

~~~
```fplot-timeline
title: 年金现值（i=5%，5期，每期末100）
axis: 0..5
point: 0 "PV = ?"
flow: 1 -100
flow: 5 -1100
discount: 5 -> 0 "×(1+5%)⁻⁵"
```
~~~

### 3. 函数曲线 `fplot-curve`

写公式画坐标曲线，支持多条曲线、水平参考线、打点标注：

~~~
```fplot-curve
title: 债券价值 vs 剩余到期时间（溢价债券）
x: 0..10
f(t) = 1000*1.05^(-t) + 60*(1-1.05^(-t))/0.05 ["V(t)"]
hline: 1000 ["面值"]
mark: t = 3
```
~~~

表达式支持 `+ - * / ^`、隐式乘法（`2t`）、`exp/ln/log/sqrt/abs/min/max/pow`、常量 `pi/e`。纯解释器求值，不使用 eval。

## 在画布中使用

三种方式均可：画布文本卡直接粘贴代码块（渲染在卡片内）；把含代码块的笔记以卡片嵌入画布；嵌入的简图点击图片即可打开绘制器修改。

## 安装

- **社区插件市场**：审核通过后直接搜索 Finance Plot
- **BRAT**：安装 BRAT 插件 → Add Beta Plugin → 输入本仓库地址
- **手动**：下载 Release 中的 `main.js`、`manifest.json`、`styles.css`，放入 `<vault>/.obsidian/plugins/finance-plot/` 后在设置中启用

## 更新日志

- **1.2.0** 坐标轴支持象限布局下拉（四象限/一象限/一四/一二/二三/三四，负半轴）
- **1.1.1** 弧线固定带箭头；去掉控制手柄，改为按住弧线中段拖动调整弯度
- **1.1.0** 新增弧线/弧虚线工具（三点交互）
- **1.0.0** 首个版本：fplot-sketch 交互简图、fplot-timeline 时间轴、fplot-curve 函数曲线

## License

MIT
