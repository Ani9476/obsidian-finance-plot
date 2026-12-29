# Finance Plot

Finance Plot is a mouse-first diagramming plugin for finance & accounting. Unlike formula-based plot plugins, you don't need to write functions or expressions — just point, click and sketch with your mouse to visualize the underlying logic of financial concepts.

在 Obsidian 笔记与画布（Canvas）中**用鼠标直接画金融/财务简图**的插件：无需写函数式，点两下就能画弧线、波浪线、标注点、箭头与文字，把财务知识的底层逻辑画出来看；时间轴现金流与函数曲线作为补充。为理解服务，不为精确制图服务。

## Preview

![Capital Market Line example drawn with fplot-sketch](assets/cml-example.svg)

*A Capital Market Line (CML) diagram drawn entirely with an `fplot-sketch` block inside a Canvas text card: axes, efficient-set arcs, a wavy line, solid marker shapes, colored arrows and labels. Full source in [examples/cml.md](examples/cml.md).*

## Installation

### Obsidian Community plugins

1. Open **Settings → Community plugins → Browse**.
2. Search for **Finance Plot** and click **Install**.
3. Enable the plugin.

### BRAT

Install the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin, run **BRAT: Add a beta plugin for testing**, and enter `Ani9476/obsidian-finance-plot`.

### Manual installation

Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/Ani9476/obsidian-finance-plot/releases), put them into `<vault>/.obsidian/plugins/finance-plot/`, then enable **Finance Plot** under Settings → Community plugins.

Requirements: Obsidian 0.15.0 or newer. Works on desktop and mobile.

## Usage

### 1. Interactive sketch — `fplot-sketch`

Run **Finance Plot: Draw finance sketch** from the command palette, or click any rendered sketch to open the editor again.

- Background: axes (six quadrant layouts) · timeline / number line (pick 自定义范围 and enter a..b, e.g. 0..14 for 15 forward ticks, -3..3, or -10..4; negative ranges get an arrow on the left too) · blank
- Tools: line · arrow · dashed line · wavy line · arc · dashed arc · marker · text · box · link · move · recolor · delete
- Box: transparent-fill shape (rect / rounded / ellipse / cylinder / diamond / parallelogram) with centered text — use it for entities in a relationship diagram
- Link: click two points to draw an arrow; add a relation label on the arrow (e.g. "transferred 500W", "guarantee")
- Marker: pick a solid shape from the toolbar dropdown (dot, triangle, inverted triangle, star, diamond, square, hexagon), click the canvas to place it, and optionally type a label
- Color: choose red / blue / green / purple / orange / amber / gray from the color dropdown; new lines, arcs, wavy lines, markers and text use it, and the **recolor** tool changes existing elements on click
- Wavy line: click points like the line tool (double-click or right-click to finish); every segment becomes a sine wave — handy for volatility, uncertainty or omission
- Arc: click start → click end → move the mouse to bend → click to finalize; drag the middle of the arc with the Move tool to re-bend it later
- 5px snapping, double-click / right-click to end a line, undo supported
- The drawing is stored as JSON in a `fplot-sketch` code block and rendered as SVG; click the picture to edit it again

~~~markdown
```fplot-sketch
{"bg":{"k":"axis","q":"1"},"els":[{"k":"poly","pts":[[100,200],[300,200]],"arrow":true},{"k":"mark","x":300,"y":200,"shape":"star","s":"M","color":"#dc2626"}]}
```
~~~

### 2. Cash-flow timeline — `fplot-timeline`

Describe cash flows in a code block to render an arrow timeline (inflows up, outflows down, dashed discounting arcs):

~~~markdown
```fplot-timeline
title: PV of an annuity (i=5%, 5 periods, 100 each)
axis: 0..5
point: 0 "PV = ?"
flow: 1 -100
flow: 5 -1100
discount: 5 -> 0 "×(1+5%)⁻⁵"
```
~~~

### 3. Function curve — `fplot-curve`

Plot formulas with multiple curves, horizontal reference lines and marked points:

~~~markdown
```fplot-curve
title: Bond value vs. remaining maturity (premium bond)
x: 0..10
f(t) = 1000*1.05^(-t) + 60*(1-1.05^(-t))/0.05 ["V(t)"]
hline: 1000 ["Face value"]
mark: t = 3
```
~~~

Expressions support `+ - * / ^`, implicit multiplication (`2t`), `exp/ln/log/sqrt/abs/sin/cos/tan/min/max/pow`, and constants `pi/e`. It uses a small built-in interpreter — no `eval`.

### Using in Canvas

All three ways work: paste a code block directly into a Canvas text card (rendered inside the card); embed a note that contains the code block as a Canvas card; or click a rendered sketch's image to edit it. Saving from a Canvas text card writes the JSON straight back into the `.canvas` file.

## 功能（中文）

### 1. 交互式简图 `fplot-sketch`（主打）

命令面板执行「**绘制财务简图**」，或点击已渲染的简图进入绘制器：

- 工具栏彩带式分区：布局（坐标轴/数轴/空白）· 线条 · 图形文字 · 操作
- 背景：坐标轴（四象限 / 一象限 / 一四 / 一二 / 二三 / 三四象限可选）· 时间轴/数轴（下拉选「自定义范围」输入起止刻度，如 0..14 正向 15 个刻度、-3..3、-10..4；含负数时左端自动加箭头）· 空白（透明底）
- 工具：连线 · 箭头 · 虚线（折现辅助线）· 波浪线 · 弧线 · 弧虚线 · 荧光笔 · 标注点 · 文字 · 主体框 · 主体箭头 · 移动 · 改色 · 删除
- 荧光笔：按住鼠标拖动涂抹，画出半透明浅色区域（垫在文字/线条下方，不遮挡内容），默认荧光黄，可配合颜色下拉换色
- 主体框：透明底、彩色边框的方框/圆角/椭圆/圆柱/菱形/平行四边形，框内居中写主体名称（可多行）。点画布时在弹窗里选「框形」并填文字；在「主体框」工具下点击已有主体框可修改文字与框形；用「移动」工具拖右下角蓝色手柄可手动拉大/拉小
- 主体箭头：依次点两个主体框画带箭头的连线，可在箭头上写关系标注（如「转让500W」「提供担保」）——用来画主体之间的经济关系
- 波浪线：操作同连线（逐点点击，双击/右键结束），相邻落点间自动生成正弦波浪，可改色，用来示意波动、不确定、省略
- 标注点：点画布时在弹窗里选实心图形（圆点 / 三角形 / 倒三角 / 五角星 / 菱形 / 正方形 / 六边形）并填标注文字（留空只放图形）；在「标注点」工具下点击已有标注点可修改图形与文字
- 文字：点画布输入（可多行，回车换行，Ctrl+Enter 确定）；在「文字」工具下点击已有文字可直接编辑
- 颜色：工具栏「颜色」下拉选 默认/红/蓝/绿/紫/橙/琥珀/灰，新建的线・弧・标注点・文字都带此颜色；「改色」工具点击已有元素即可换色
- 弧线三点交互：点起点 → 点终点 → 移动鼠标实时弯弧 → 再点一下定型；定型后「移动」工具按住弧线中段可继续拖弯
- 落点 5px 吸附、双击/右键结束一条线、支持撤销
- 完成后以 JSON 形式存进 `fplot-sketch` 代码块，图面以 SVG 渲染；再次点击图片即可重新编辑

### 2. 时间轴现金流 `fplot-timeline`

代码块描述现金流，自动渲染成带箭头的时间轴（流入向上、流出向下、折现虚线弧）：

~~~markdown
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

~~~markdown
```fplot-curve
title: 债券价值 vs 剩余到期时间（溢价债券）
x: 0..10
f(t) = 1000*1.05^(-t) + 60*(1-1.05^(-t))/0.05 ["V(t)"]
hline: 1000 ["面值"]
mark: t = 3
```
~~~

### 在画布中使用

三种方式均可：画布文本卡直接粘贴代码块（渲染在卡片内）；把含代码块的笔记以卡片嵌入画布；嵌入的简图点击图片即可打开绘制器修改。

## 更新日志

- **1.8.0** 界面改版与功能更新：四行功能区布局与统一配色；新增主体框、主体箭头、荧光笔；文字/标注点支持多行与点击修改；主体框可缩放手柄；时间轴支持负数刻度；输出自动裁剪留白
- **1.5.0** 时间轴背景升级为「时间轴/数轴」下拉：选「自定义范围」输入起止刻度，支持负数（如 -3..3、-10..0）及正向 15 个刻度（0..14）；含负数时左端自动加箭头
- **1.4.1** 修复简图保存写回：来源文件找不到或内容对不上时按最近修改扫描匹配文件；画布卡片/笔记匹配同时容忍转义、换行差异；同图连续编辑不再因旧源过期保存失败；保存后即时重绘
- **1.4.0** 新增波浪线工具（逐点连线自动生成正弦波浪，可移动端点、删除、改色）
- **1.3.1** 修复画布（.canvas）文本卡片内简图保存时无法直接写回的问题：支持匹配 JSON 转义后的代码块并写回
- **1.3.0** 新增标注点工具（实心图形下拉：圆点/三角/倒三角/五角星/菱形/正方形/六边形，可附文字）；新增颜色下拉与改色工具，线/弧/标注点/文字可着色
- **1.2.0** 坐标轴支持象限布局下拉（四象限/一象限/一四/一二/二三/三四，负半轴）
- **1.1.1** 弧线固定带箭头；去掉控制手柄，改为按住弧线中段拖动调整弯度
- **1.1.0** 新增弧线/弧虚线工具（三点交互）
- **1.0.0** 首个版本：fplot-sketch 交互简图、fplot-timeline 时间轴、fplot-curve 函数曲线

## License

MIT
