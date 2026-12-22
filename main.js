/* Finance Plot — Obsidian 插件
 * 在代码块中渲染财务图示（静态 SVG，明暗主题自适应，画布文本卡可用）：
 *   ```fplot-timeline  时间轴箭头图（现值/终值、现金流折现）
 *   ```fplot-curve     函数曲线（债券价值 vs 剩余到期时间等）
 *
 * 语法（每行一条，# 或 // 开头为注释）：
 *   fplot-timeline:
 *     title: 标题
 *     axis: 0..5                        时间轴刻度范围
 *     point: 0 "PV = ?"                 时点强调标注
 *     flow: 5 -1100 ["备注"]            现金流：正值向上箭头（流入），负值向下（流出）
 *     discount: 5 -> 0 "×(1+i)⁻ⁿ"      时点间虚线弧形箭头（折现/复利）
 *
 *   fplot-curve:
 *     title: 标题
 *     x: 0..10                          横轴范围
 *     y: 900..1100                      纵轴范围（省略则自动）
 *     f(t) = 1000*1.05^(-t) ["V(t)"]    函数定义，可多条；["标签"、颜色、dashed]
 *     hline: 1000 ["面值"]              水平参考虚线
 *     mark: t = 3                       在 t 处打点并标注函数值
 *
 * 表达式支持：+ - * / ^ 括号、隐式乘法（2t、2(t+1)）、exp/ln/log/sqrt/abs/
 * sin/cos/tan/min/max/pow、常量 pi/e。不使用 eval，纯解释器求值。
 */
'use strict';

const COLOR_CYCLE = ['#2563eb', '#dc2626', '#059669', '#7c3aed', '#ea580c'];
const ACCENT = '#b45309'; // 折现/复利箭头
const REF = '#94a3b8'; // 参考线

/* ================= 通用工具 ================= */

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(v, digits) {
  if (!isFinite(v)) return '—';
  const d = digits === undefined ? 2 : digits;
  return String(Math.round(v * Math.pow(10, d)) / Math.pow(10, d));
}

function fmtAmount(v) {
  return fmtNum(v, 2).replace('-', '−');
}

// 文字底衬（描边）保证在网格线上仍可读
const HALO =
  'paint-order="stroke" stroke="var(--background-primary)" stroke-width="4" stroke-linejoin="round"';

function parseLines(src) {
  return String(src)
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+(?:#|\/\/).*$/, '').trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));
}

function stripQuotes(s) {
  s = s.trim();
  if (
    s.length >= 2 &&
    ((s[0] === '"' && s.charAt(s.length - 1) === '"') ||
      (s[0] === "'" && s.charAt(s.length - 1) === "'"))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function parseRange(s) {
  const m = String(s).match(/(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)/);
  if (!m) throw new Error('范围格式应为 a..b，收到: ' + s);
  const a = parseFloat(m[1]);
  const b = parseFloat(m[2]);
  if (!(b > a)) throw new Error('范围上界必须大于下界: ' + s);
  return [a, b];
}

// 提取行尾 [...] 修饰：["标签"]、颜色名、dashed
function takeMods(s) {
  s = String(s);
  const mods = { label: '', color: '', dashed: false };
  const m = s.match(/\[([^\]]*)\]\s*$/);
  if (!m) return [s.trim(), mods];
  const rest = s.slice(0, m.index).trim();
  const inner = m[1];
  const lm = inner.match(/"([^"]*)"|'([^']*)'/);
  if (lm) mods.label = lm[1] !== undefined ? lm[1] : lm[2];
  const cm = inner.match(/\b(blue|red|green|purple|orange|gray|amber)\b/i);
  if (cm) {
    const map = {
      blue: '#2563eb',
      red: '#dc2626',
      green: '#059669',
      purple: '#7c3aed',
      orange: '#ea580c',
      gray: '#6b7280',
      amber: '#d97706',
    };
    mods.color = map[cm[1].toLowerCase()];
  }
  if (/dashed|dotted/i.test(inner)) mods.dashed = true;
  return [rest, mods];
}

/* ================= 简图代码块写回定位 ================= */

const FPLOT_FENCE_RE = /```fplot-sketch[ \t]*\r?\n/g;

function normalizeSketchSrc(s) {
  return String(s).replace(/\r\n?/g, '\n').trim();
}

// 在 Markdown 文本（普通笔记原文，或画布节点的 text 字段）中把旧的 fplot-sketch 代码块内容替换为 newSrc；
// 找不到返回 null。allowSingle=true 时，文本里只有一个 fplot-sketch 块且内容对不上（如旧 src 已过期）也直接替换。
function replaceSketchInMarkdown(text, oldSrc, newSrc, allowSingle) {
  const re = /(```fplot-sketch[ \t]*\r?\n)([\s\S]*?)(\r?\n```[ \t]*(?=\r?\n|$))/g;
  const want = normalizeSketchSrc(oldSrc);
  let m;
  let count = 0;
  let single = null;
  while ((m = re.exec(text))) {
    count++;
    single = m;
    if (m[2] === oldSrc || normalizeSketchSrc(m[2]) === want) {
      return text.slice(0, m.index) + m[1] + newSrc + m[3] + text.slice(m.index + m[0].length);
    }
  }
  if (allowSingle && count === 1 && single) {
    return (
      text.slice(0, single.index) + single[1] + newSrc + single[3] +
      text.slice(single.index + single[0].length)
    );
  }
  // 非标准围栏等罕见情况：退回按原文直接替换
  const i = text.indexOf(oldSrc);
  if (i >= 0) return text.slice(0, i) + newSrc + text.slice(i + oldSrc.length);
  return null;
}

// 在 .canvas 原文中替换包含 fplot-sketch 的文本节点（节点 text 在文件里是 JSON 转义串）；
// 找不到返回 null。
function replaceSketchInCanvas(text, oldSrc, newSrc, allowSingle) {
  let j;
  try {
    j = JSON.parse(text);
  } catch (e) {
    return null;
  }
  const nodes = Array.isArray(j.nodes) ? j.nodes : [];
  let blockCount = 0;
  for (const n of nodes) {
    if (n && typeof n.text === 'string' && n.text.indexOf('fplot-sketch') >= 0) {
      blockCount += (n.text.match(FPLOT_FENCE_RE) || []).length;
    }
  }
  for (const n of nodes) {
    if (!n || typeof n.text !== 'string' || n.text.indexOf('fplot-sketch') < 0) continue;
    let nt = replaceSketchInMarkdown(n.text, oldSrc, newSrc, false);
    if (nt === null && allowSingle && blockCount === 1) {
      nt = replaceSketchInMarkdown(n.text, oldSrc, newSrc, true);
    }
    if (nt === null || nt === n.text) continue;
    const oldEnc = JSON.stringify(n.text).slice(1, -1);
    const newEnc = JSON.stringify(nt).slice(1, -1);
    const idx = text.indexOf(oldEnc);
    if (idx >= 0) {
      return text.slice(0, idx) + newEnc + text.slice(idx + oldEnc.length);
    }
    // 非常规转义（如 \uXXXX）时退回整体重写 JSON
    n.text = nt;
    return JSON.stringify(j, null, '\t');
  }
  return null;
}

/* ================= 数学表达式解析（Pratt，无 eval） ================= */

const FN1 = {
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  log10: Math.log10,
  sqrt: Math.sqrt,
  abs: Math.abs,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
};
const FN2 = { min: Math.min, max: Math.max, pow: Math.pow };

function tokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src.charAt(i);
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = src.slice(i).match(/^\d*\.?\d+/);
      if (!m) throw new Error('非法数字: ' + src.slice(i, i + 10));
      toks.push({ t: 'num', v: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }
    if (c === 'π') {
      toks.push({ t: 'id', v: 'pi' });
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = src.slice(i).match(/^[A-Za-z_][A-Za-z_0-9]*/);
      toks.push({ t: 'id', v: m[0] });
      i += m[0].length;
      continue;
    }
    if ('+-*/^(),'.indexOf(c) >= 0) {
      toks.push({ t: c });
      i++;
      continue;
    }
    throw new Error('表达式无法识别的字符: "' + c + '"');
  }
  return toks;
}

function makeScope(varName, value) {
  const s = {};
  s[varName] = value;
  return s;
}

// 返回 (scope) => number 的闭包
function parseExpr(src) {
  const toks = tokenize(String(src));
  let pos = 0;
  const peek = () => toks[pos];
  const next = () => toks[pos++];

  function parsePrimary() {
    const tk = peek();
    if (!tk) throw new Error('表达式意外结束: ' + src);
    if (tk.t === 'num') {
      next();
      return () => tk.v;
    }
    if (tk.t === '(') {
      next();
      const e = parseBinary(0);
      if (!peek() || peek().t !== ')') throw new Error('缺少右括号: ' + src);
      next();
      return e;
    }
    if (tk.t === '-') {
      next();
      const e = parseUnary();
      return (s) => -e(s);
    }
    if (tk.t === '+') {
      next();
      return parseUnary();
    }
    if (tk.t === 'id') {
      next();
      const raw = tk.v;
      const name = raw.toLowerCase();
      // 已知函数才按函数调用处理；未知标识符后跟 "(" 走隐式乘法
      if (peek() && peek().t === '(' && ((FN1[name] && 1) || (FN2[name] && 2))) {
        next();
        const args = [parseBinary(0)];
        while (peek() && peek().t === ',') {
          next();
          args.push(parseBinary(0));
        }
        if (!peek() || peek().t !== ')') throw new Error('函数 ' + name + ' 缺少右括号');
        next();
        if (FN1[name] && args.length === 1) {
          const f = FN1[name];
          const a = args[0];
          return (s) => f(a(s));
        }
        if (FN2[name] && args.length === 2) {
          const f = FN2[name];
          const a = args[0];
          const b = args[1];
          return (s) => f(a(s), b(s));
        }
        throw new Error('函数参数个数不对: ' + name);
      }
      if (name === 'pi') return () => Math.PI;
      if (name === 'e') return () => Math.E;
      return (s) => {
        if (!(raw in s)) throw new Error('未知变量: ' + raw);
        return s[raw];
      };
    }
    throw new Error('意外的符号: ' + (tk.v !== undefined ? tk.v : tk.t));
  }

  // 幂运算在 postfix 层处理，保证 -t^2 = -(t^2)、2^3^2 右结合
  function parsePostfix() {
    let e = parsePrimary();
    while (peek() && peek().t === '^') {
      next();
      const r = parseUnary();
      const l = e;
      e = (s) => Math.pow(l(s), r(s));
    }
    return e;
  }

  function parseUnary() {
    const tk = peek();
    if (tk && tk.t === '-') {
      next();
      const e = parseUnary();
      return (s) => -e(s);
    }
    if (tk && tk.t === '+') {
      next();
      return parseUnary();
    }
    return parsePostfix();
  }

  function parseBinary(minPrec) {
    let left = parseUnary();
    for (;;) {
      const tk = peek();
      if (!tk) break;
      let op = null;
      let prec = 0;
      let consume = true;
      if (tk.t === '+' || tk.t === '-') {
        op = tk.t;
        prec = 1;
      } else if (tk.t === '*' || tk.t === '/') {
        op = tk.t;
        prec = 2;
      } else if (tk.t === 'num' || tk.t === 'id' || tk.t === '(') {
        // 隐式乘法：2t、2(t+1)、(a)(b)。当前 token 本身就是右操作数起点，不消费
        op = '*';
        prec = 2;
        consume = false;
      } else {
        break; // ',' ')' 留给上层
      }
      if (prec < minPrec) break;
      if (consume) next();
      const right = parseBinary(prec + 1);
      const l = left;
      const r = right;
      if (op === '+') left = (s) => l(s) + r(s);
      else if (op === '-') left = (s) => l(s) - r(s);
      else if (op === '*') left = (s) => l(s) * r(s);
      else left = (s) => l(s) / r(s);
    }
    return left;
  }

  const root = parseBinary(0);
  if (pos < toks.length) {
    const tk = toks[pos];
    throw new Error('表达式末尾有多余内容: ' + (tk.v !== undefined ? tk.v : tk.t));
  }
  return (scope) => root(scope);
}

/* ================= SVG 基元 ================= */

function svgOpen(w, h) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" width="100%" style="max-width:' +
    w +
    'px;display:block;margin:0 auto" role="img" font-family="var(--font-text)" class="fplot-svg">'
  );
}

function arrowMarkerId(color) {
  return 'fp-head-c-' + String(color).replace(/[^a-zA-Z0-9]/g, '');
}

function defs(extraColors) {
  const head = (id, fill, size, orient) =>
    '<marker id="' + id + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="' + size +
    '" markerHeight="' + size + '" orient="' + (orient || 'auto') + '"><path d="M 0 1 L 9 5 L 0 9 z" fill="' + fill + '"/></marker>';
  let out =
    '<defs>' +
    head('fp-head', 'var(--text-muted)', 7) +
    head('fp-head-start', 'var(--text-muted)', 7, 'auto-start-reverse') +
    head('fp-head-flow', 'var(--text-normal)', 6.5) +
    head('fp-head-acc', ACCENT, 6.5);
  // 自定义颜色的箭头 marker 按需生成（每色一个）
  for (const c of extraColors || []) out += head(arrowMarkerId(c), esc(c), 6.5);
  return out + '</defs>';
}

function txt(x, y, s, opts) {
  opts = opts || {};
  const size = opts.size || 12;
  const weight = opts.weight || 'normal';
  const fill = opts.fill || 'var(--text-normal)';
  const anchor = opts.anchor || 'middle';
  return (
    '<text x="' + x + '" y="' + y + '" font-size="' + size + '" font-weight="' + weight +
    '" fill="' + fill + '" text-anchor="' + anchor + '" ' + HALO + '>' + esc(s) + '</text>'
  );
}

/* ================= 时间轴箭头图 ================= */

function renderTimeline(src) {
  const flows = [];
  const points = [];
  const discounts = [];
  let axisRange = null;
  let title = '';

  for (const raw of parseLines(src)) {
    const ci = raw.indexOf(':');
    if (ci < 0) throw new Error('无法识别的行: ' + raw);
    const key = raw.slice(0, ci).trim().toLowerCase();
    const rest = raw.slice(ci + 1).trim();
    if (key === 'title') {
      title = stripQuotes(rest);
    } else if (key === 'axis') {
      axisRange = parseRange(rest);
    } else if (key === 'point') {
      const m = rest.match(/^(-?\d+(?:\.\d+)?)\s*(.*)$/);
      if (!m) throw new Error('point 行格式: point: 时点 "标注" — ' + raw);
      points.push({ t: parseFloat(m[1]), label: stripQuotes(m[2]) });
    } else if (key === 'flow') {
      const m = rest.match(/^(-?\d+(?:\.\d+)?)\s+(-?\d[\d,]*(?:\.\d+)?)\s*(.*)$/);
      if (!m) throw new Error('flow 行格式: flow: 时点 金额 ["备注"] — ' + raw);
      const amount = parseFloat(m[2].replace(/,/g, ''));
      if (!isFinite(amount)) throw new Error('金额无法解析: ' + raw);
      flows.push({
        t: parseFloat(m[1]),
        amount: amount,
        label: m[3] ? stripQuotes(m[3]) : fmtAmount(amount),
      });
    } else if (key === 'discount') {
      const m = rest.match(/^(-?\d+(?:\.\d+)?)\s*->\s*(-?\d+(?:\.\d+)?)\s*(.*)$/);
      if (!m) throw new Error('discount 行格式: discount: 起 -> 止 "标注" — ' + raw);
      discounts.push({ from: parseFloat(m[1]), to: parseFloat(m[2]), label: stripQuotes(m[3]) });
    } else {
      throw new Error('未知指令 "' + key + '"（支持: title / axis / point / flow / discount）');
    }
  }

  if (!axisRange) {
    const ts = flows.map((f) => f.t).concat(points.map((p) => p.t));
    if (!ts.length) throw new Error('请提供 axis: 行，或至少一个 flow/point 时点');
    let mx = -Infinity;
    for (const t of ts) mx = Math.max(mx, t);
    axisRange = [0, Math.ceil(mx)];
  }
  const a = axisRange[0];
  const b = axisRange[1];

  // 固定布局：上方留折现箭头带，下方留流出标签
  const W = 760;
  const padL = 46;
  const padR = 46;
  const axisY = 210;
  const upTipY = axisY - 46;
  const upLabelY = upTipY - 10;
  const downTipY = axisY + 46;
  const downLabelY = downTipY + 17;
  const band0 = 116; // 第一条折现弧线所在高度
  const bandStep = 32;
  const H = downLabelY + 30;
  const x = (t) => padL + ((t - a) / (b - a)) * (W - padL - padR);

  const s = [svgOpen(W, H), defs()];
  if (title) s.push(txt(W / 2, 26, title, { size: 15, weight: 'bold' }));

  // 主轴与刻度
  s.push(
    '<line x1="' + (padL - 14) + '" y1="' + axisY + '" x2="' + (W - padR + 12) + '" y2="' + axisY +
    '" stroke="var(--text-muted)" stroke-width="1.4" marker-end="url(#fp-head)"/>'
  );
  const step = Math.max(1, Math.ceil((b - a) / 14));
  for (let i = Math.ceil(a); i <= b + 1e-9; i += step) {
    const xi = x(i);
    s.push(
      '<line x1="' + xi + '" y1="' + (axisY - 5) + '" x2="' + xi + '" y2="' + (axisY + 5) +
      '" stroke="var(--text-muted)" stroke-width="1"/>'
    );
    s.push(txt(xi, axisY + 20, String(i), { size: 11.5, fill: 'var(--text-muted)' }));
  }

  // 时点强调（如 PV = ? / FV = ?）
  for (const p of points) {
    const xi = x(p.t);
    s.push('<circle cx="' + xi + '" cy="' + axisY + '" r="4" fill="#2563eb"/>');
    if (p.label) s.push(txt(xi, axisY - 80, p.label, { size: 13, weight: 'bold', fill: '#2563eb' }));
  }

  // 现金流：流入向上、流出向下
  for (const f of flows) {
    const xi = x(f.t);
    const up = f.amount >= 0;
    s.push(
      '<line x1="' + xi + '" y1="' + axisY + '" x2="' + xi + '" y2="' + (up ? upTipY : downTipY) +
      '" stroke="var(--text-normal)" stroke-width="1.5" marker-end="url(#fp-head-flow)"/>'
    );
    s.push(txt(xi, up ? upLabelY : downLabelY, f.label, { size: 12.5, weight: 'bold' }));
  }

  // 折现/复利虚线弧形箭头
  discounts.forEach((d, i) => {
    const x1 = x(d.from);
    const x2 = x(d.to);
    const band = band0 - i * bandStep;
    const mx = (x1 + x2) / 2;
    const peak = band - 16;
    s.push(
      '<path d="M ' + x1 + ' ' + band + ' Q ' + mx + ' ' + peak + ' ' + x2 + ' ' + band +
      '" fill="none" stroke="' + ACCENT + '" stroke-width="1.5" stroke-dasharray="6 4" marker-end="url(#fp-head-acc)"/>'
    );
    if (d.label) s.push(txt(mx, band + 15, d.label, { size: 12, fill: ACCENT }));
  });

  s.push('</svg>');
  return s.join('');
}

/* ================= 函数曲线图 ================= */

function niceTicks(lo, hi, target) {
  const span = hi - lo;
  if (span <= 0) return [];
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const stepN = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10;
  const step = stepN * mag;
  const i0 = Math.ceil(lo / step - 1e-9);
  const i1 = Math.floor(hi / step + 1e-9);
  const out = [];
  for (let i = i0; i <= i1; i++) out.push(Math.round(i * step * 1e6) / 1e6);
  return out;
}

function renderCurve(src) {
  let xr = null;
  let yr = null;
  let title = '';
  const curves = [];
  const hlines = [];
  const marks = [];

  for (const raw of parseLines(src)) {
    // 函数定义行（不含冒号）：f(t) = ... ["标签"]
    const fm = raw.match(/^([A-Za-z])\s*\(\s*([A-Za-z])\s*\)\s*=\s*(.+)$/);
    if (fm) {
      const mods = takeMods(fm[3]);
      const varName = fm[2];
      curves.push({
        name: fm[1],
        varName: varName,
        fn: parseExpr(mods[0]),
        label: mods[1].label || fm[1] + '(' + varName + ')',
        color: mods[1].color || COLOR_CYCLE[curves.length % COLOR_CYCLE.length],
        dashed: mods[1].dashed,
      });
      continue;
    }
    const ci = raw.indexOf(':');
    if (ci < 0) throw new Error('无法识别的行: ' + raw);
    const key = raw.slice(0, ci).trim().toLowerCase();
    const rest = raw.slice(ci + 1).trim();
    if (key === 'title') {
      title = stripQuotes(rest);
    } else if (key === 'x') {
      xr = parseRange(rest);
    } else if (key === 'y') {
      yr = parseRange(rest);
    } else if (key === 'hline') {
      const mods = takeMods(rest);
      const v = parseFloat(mods[0]);
      if (!isFinite(v)) throw new Error('hline 数值无法解析: ' + raw);
      hlines.push({ v: v, label: mods[1].label });
    } else if (key === 'mark') {
      const m = rest.match(/([A-Za-z])\s*=\s*(-?\d+(?:\.\d+)?)/);
      if (!m) throw new Error('mark 行格式: mark: t = 3 — ' + raw);
      marks.push(parseFloat(m[2]));
    } else {
      throw new Error('未知指令 "' + key + '"（支持: title / x / y / hline / mark 或 f(t)=...）');
    }
  }

  if (!curves.length) throw new Error('至少需要一条函数定义，如 f(t) = 1000*1.05^(-t)');
  if (!xr) xr = [0, 10];
  for (const mt of marks) {
    if (mt < xr[0] - 1e-9 || mt > xr[1] + 1e-9) {
      throw new Error('mark 的 t=' + mt + ' 超出 x 范围 [' + xr[0] + ', ' + xr[1] + ']');
    }
  }

  // 采样并确定纵轴自动范围
  const N = 300;
  let lo = Infinity;
  let hi = -Infinity;
  const samples = curves.map((c) => {
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const t = xr[0] + ((xr[1] - xr[0]) * i) / N;
      let v;
      try {
        v = c.fn(makeScope(c.varName, t));
      } catch (e) {
        v = NaN;
      }
      pts.push([t, v]);
      if (isFinite(v)) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    return pts;
  });
  for (const h of hlines) {
    if (h.v < lo) lo = h.v;
    if (h.v > hi) hi = h.v;
  }
  if (!isFinite(lo) || !isFinite(hi)) throw new Error('函数没有产生有效数值（检查表达式与变量名）');
  if (hi - lo < 1e-9) {
    hi += 1;
    lo -= 1;
  }
  if (!yr) {
    const pad = (hi - lo) * 0.08;
    yr = [lo - pad, hi + pad];
  }

  const W = 760;
  const H = 440;
  const padL = 58;
  const padR = 26;
  const padT = 56;
  const padB = 40;
  const pw = W - padL - padR;
  const ph = H - padT - padB;
  const sx = (t) => padL + ((t - xr[0]) / (xr[1] - xr[0])) * pw;
  const sy = (v) => padT + (1 - (v - yr[0]) / (yr[1] - yr[0])) * ph;

  const s = [svgOpen(W, H), defs()];
  s.push(
    '<defs><clipPath id="fp-clip"><rect x="' + padL + '" y="' + padT + '" width="' + pw + '" height="' + ph +
    '"/></clipPath></defs>'
  );
  if (title) s.push(txt(W / 2, 26, title, { size: 14.5, weight: 'bold' }));

  // 图例
  let lx = padL;
  const ly = 44;
  for (const c of curves) {
    s.push(
      '<line x1="' + lx + '" y1="' + (ly - 4) + '" x2="' + (lx + 22) + '" y2="' + (ly - 4) +
      '" stroke="' + c.color + '" stroke-width="2.5"' + (c.dashed ? ' stroke-dasharray="6 4"' : '') + '/>'
    );
    s.push(txt(lx + 27, ly, c.label, { size: 11.5, fill: c.color, anchor: 'start' }));
    lx += 27 + c.label.length * 11 + 18;
  }

  // 网格
  const xTicks = niceTicks(xr[0], xr[1], 8);
  const yTicks = niceTicks(yr[0], yr[1], 6);
  for (const t of xTicks) {
    const X = sx(t);
    s.push(
      '<line x1="' + X + '" y1="' + padT + '" x2="' + X + '" y2="' + (padT + ph) +
      '" stroke="var(--background-modifier-border)" stroke-width="1" stroke-dasharray="2 3"/>'
    );
  }
  for (const v of yTicks) {
    const Y = sy(v);
    s.push(
      '<line x1="' + padL + '" y1="' + Y + '" x2="' + (padL + pw) + '" y2="' + Y +
      '" stroke="var(--background-modifier-border)" stroke-width="1" stroke-dasharray="2 3"/>'
    );
  }

  // 坐标轴（画布边界）与刻度值
  s.push(
    '<line x1="' + padL + '" y1="' + (padT + ph) + '" x2="' + (padL + pw + 8) + '" y2="' + (padT + ph) +
    '" stroke="var(--text-muted)" stroke-width="1.3" marker-end="url(#fp-head)"/>'
  );
  s.push(
    '<line x1="' + padL + '" y1="' + (padT + ph) + '" x2="' + padL + '" y2="' + (padT - 8) +
    '" stroke="var(--text-muted)" stroke-width="1.3" marker-end="url(#fp-head)"/>'
  );
  for (const t of xTicks) {
    s.push(txt(sx(t), padT + ph + 17, fmtNum(t, 2), { size: 11, fill: 'var(--text-muted)' }));
  }
  for (const v of yTicks) {
    s.push(txt(padL - 7, sy(v) + 4, fmtNum(v, 2), { size: 11, fill: 'var(--text-muted)', anchor: 'end' }));
  }

  // 水平参考线
  for (const h of hlines) {
    const Y = sy(h.v);
    s.push(
      '<line x1="' + padL + '" y1="' + Y + '" x2="' + (padL + pw) + '" y2="' + Y +
      '" stroke="' + REF + '" stroke-width="1.2" stroke-dasharray="7 4"' +
      (h.label ? ' clip-path="url(#fp-clip)"' : '') + '/>'
    );
    if (h.label) {
      s.push(txt(padL + pw, Y - 5, h.label, { size: 11, fill: '#64748b', anchor: 'end' }));
    }
  }

  // 曲线
  samples.forEach((pts, ci) => {
    const c = curves[ci];
    let d = '';
    let pen = false;
    for (const p of pts) {
      if (!isFinite(p[1])) {
        pen = false;
        continue;
      }
      d += (pen ? ' L ' : ' M ') + sx(p[0]).toFixed(2) + ' ' + sy(p[1]).toFixed(2);
      pen = true;
    }
    if (d) {
      s.push(
        '<path d="' + d + '" fill="none" stroke="' + c.color + '" stroke-width="2"' +
        (c.dashed ? ' stroke-dasharray="6 4"' : '') + ' clip-path="url(#fp-clip)"/>'
      );
    }
  });

  // mark 打点与函数值标注
  for (const mt of marks) {
    const X = sx(mt);
    s.push(
      '<line x1="' + X + '" y1="' + (padT + ph) + '" x2="' + X + '" y2="' + padT +
      '" stroke="var(--text-faint)" stroke-width="1" stroke-dasharray="3 3"/>'
    );
    curves.forEach((c, ci) => {
      let v;
      try {
        v = c.fn(makeScope(c.varName, mt));
      } catch (e) {
        v = NaN;
      }
      if (!isFinite(v)) return;
      const Y = sy(v);
      s.push('<circle cx="' + X + '" cy="' + Y + '" r="3.5" fill="' + c.color + '"/>');
      const rightSide = X < padL + pw - 150;
      const lx2 = rightSide ? X + 8 : X - 8;
      const ly2 = Math.max(padT + 12, Y - 8 - ci * 15);
      s.push(
        txt(lx2, ly2, c.name + '(' + fmtNum(mt, 2) + ') ≈ ' + fmtNum(v, 2), {
          size: 11.5,
          fill: c.color,
          anchor: rightSide ? 'start' : 'end',
        })
      );
    });
  }

  s.push('</svg>');
  return s.join('');
}

/* ================= 简图（fplot-sketch）渲染 ================= */
/* 数据结构（代码块内容为 JSON）：
 *   {"bg":{"k":"axis","q":"4"}|{"k":"timeline","a":-3,"b":3}|{"k":"timeline","n":5}|null,
 *    "els":[{"k":"poly","pts":[[x,y],...],"arrow":true,"dash":false},
 *           {"k":"arc","a":[x,y],"b":[x,y],"c":[x,y],"arrow":true,"dash":false},
 *           {"k":"wave","pts":[[x,y],...],"amp":9,"dash":false},
 *           {"k":"mark","x":..,"y":..,"shape":"star","s":"标注","color":"#dc2626"},
 *           {"k":"text","x":..,"y":..,"s":"标注"}]}
 * mark：实心标注点，shape 取值见 MARK_SHAPES（circle/triangle/invtri/star/diamond/square/hexagon），
 * s 为可选标注文字（显示在图形右侧），省略则只画图形。
 * color：可选颜色（poly/arc/wave/mark/text 均可带），省略则跟随主题色。
 * wave：波浪线，pts 为点击落点（同连线），相邻两点之间自动生成正弦波；amp 省略按段长自适应。
 * timeline 的 a..b 为刻度起止（可含负数，如数轴 -3..3，含负数时左端也带箭头）；旧数据 n 等价于 a=0, b=n。
 * axis 的 q（象限布局）：4=四象限(原点居中)、1=一象限(原点左下,默认)、14=一四象限(y轴居左)、
 * 12=一二象限(x轴居底)、23=二三象限(y轴居右,x负向)、34=三四象限(x轴居顶,y负向)。
 * arc：二次贝塞尔弧，a/b 为两端点，c 为控制点（不可见；编辑时按住弧线中段拖动即可改变弯度）。
 * 画布逻辑尺寸固定 800×480。 */

// 弧线：给定两端点与"弧应经过的点"，反解二次贝塞尔控制点（弧中点恰好过该点）
function arcControlFromThrough(a, e, m) {
  return [2 * m[0] - (a[0] + e[0]) / 2, 2 * m[1] - (a[1] + e[1]) / 2];
}

// 弧线默认控制点：两端点中点上方 50px（上弓弧）
function arcDefaultControl(a, e) {
  return [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2 - 50];
}

function arcPath(e) {
  return 'M ' + e.a[0] + ' ' + e.a[1] + ' Q ' + e.c[0] + ' ' + e.c[1] + ' ' + e.b[0] + ' ' + e.b[1];
}

// 弧线采样点（用于命中检测）
function arcSamples(el, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const mt = 1 - t;
    out.push([
      mt * mt * el.a[0] + 2 * mt * t * el.c[0] + t * t * el.b[0],
      mt * mt * el.a[1] + 2 * mt * t * el.c[1] + t * t * el.b[1],
    ]);
  }
  return out;
}

// 标注点可选实心图形（下拉菜单 option 文本直接带符号预览）
const MARK_SHAPES = [
  ['circle', '● 圆点'],
  ['triangle', '▲ 三角形'],
  ['invtri', '▼ 倒三角'],
  ['star', '★ 五角星'],
  ['diamond', '◆ 菱形'],
  ['square', '■ 正方形'],
  ['hexagon', '⬢ 六边形'],
];

// 标注点图形：以 (x, y) 为中心的实心形状；color 省略时跟随主题文字色
function markShapeSVG(shape, x, y, color) {
  const fill = esc(color || 'var(--text-normal)');
  const poly = (pts) =>
    '<polygon points="' + pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') +
    '" fill="' + fill + '" stroke="' + fill + '" stroke-width="1" stroke-linejoin="round"/>';
  if (shape === 'triangle') {
    return poly([[x, y - 10], [x + 9, y + 7], [x - 9, y + 7]]);
  }
  if (shape === 'invtri') {
    return poly([[x, y + 10], [x + 9, y - 7], [x - 9, y - 7]]);
  }
  if (shape === 'star') {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 11 : 4.6;
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push([x + r * Math.cos(ang), y + r * Math.sin(ang)]);
    }
    return poly(pts);
  }
  if (shape === 'diamond') {
    return poly([[x, y - 10], [x + 8, y], [x, y + 10], [x - 8, y]]);
  }
  if (shape === 'square') {
    return (
      '<rect x="' + (x - 7) + '" y="' + (y - 7) + '" width="14" height="14" rx="1.5" fill="' + fill +
      '" stroke="' + fill + '" stroke-width="1"/>'
    );
  }
  if (shape === 'hexagon') {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 3;
      pts.push([x + 10 * Math.cos(ang), y + 10 * Math.sin(ang)]);
    }
    return poly(pts);
  }
  return '<circle cx="' + x + '" cy="' + y + '" r="7.5" fill="' + fill + '"/>';
}

// 相邻两点之间的正弦波采样（端点恰在 a、b 上，便于与 poly 共用落点逻辑）
function waveSegPoints(a, b, amp) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const cycles = Math.max(1, Math.round(len / 28));
  const n = cycles * 10;
  const nx = -dy / len;
  const ny = dx / len;
  const A = amp != null ? amp : Math.min(9, Math.max(3, len / 8));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s = A * Math.sin(t * cycles * Math.PI * 2);
    out.push([a[0] + dx * t + nx * s, a[1] + dy * t + ny * s]);
  }
  return out;
}

// 波浪线采样点（整条，多段首尾相接）
function waveSamples(el) {
  const out = [];
  const pts = el.pts || [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const seg = waveSegPoints(pts[i], pts[i + 1], el.amp);
    for (let j = i === 0 ? 0 : 1; j < seg.length; j++) out.push(seg[j]);
  }
  return out;
}

// 波浪线 SVG path
function wavePathD(pts, amp) {
  const flat = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const seg = waveSegPoints(pts[i], pts[i + 1], amp);
    for (let j = i === 0 ? 0 : 1; j < seg.length; j++) flat.push(seg[j]);
  }
  if (!flat.length) return '';
  return 'M ' + flat.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L ');
}

// 时间轴 / 数轴刻度范围：优先 a..b，兼容旧数据 n（等价 0..n）
function timelineRange(bg) {
  if (bg && isFinite(bg.a) && isFinite(bg.b) && Number(bg.b) > Number(bg.a)) {
    return [Number(bg.a), Number(bg.b)];
  }
  const n = Math.max(1, Math.min(30, Math.floor((bg && bg.n) || 5)));
  return [0, n];
}

function buildSketchSVG(data, opt) {
  const W = 800;
  const H = 480;
  const usedColors = [];
  for (const e of data.els || []) {
    if (e.color && (e.k === 'poly' || e.k === 'arc') && usedColors.indexOf(e.color) < 0) {
      usedColors.push(e.color);
    }
  }
  const s = [svgOpen(W, H), defs(usedColors)];

  // 背景
  const bg = data.bg || null;
  if (bg && bg.k === 'axis') {
    for (let gx = 80; gx <= 720; gx += 40) {
      for (let gy = 60; gy <= 420; gy += 40) {
        s.push('<circle cx="' + gx + '" cy="' + gy + '" r="1" fill="var(--background-modifier-border)"/>');
      }
    }
    // 象限布局：o=原点；x/y=[线起点,线终点]（终点带箭头，即正方向端）；zero=原点"0"标签偏移
    const AX_LAYOUTS = {
      '1': { o: [60, 400], x: [60, 748], y: [400, 52], zero: [-12, 16] },
      '4': { o: [400, 240], x: [60, 748], y: [428, 52], zero: [-12, 16] },
      '14': { o: [60, 240], x: [60, 748], y: [428, 52], zero: [-12, 16] },
      '12': { o: [400, 400], x: [60, 748], y: [400, 52], zero: [-12, 16] },
      '23': { o: [748, 240], x: [748, 60], y: [428, 52], zero: [13, 16] },
      '34': { o: [400, 52], x: [60, 748], y: [52, 428], zero: [-12, 16] },
    };
    const L = AX_LAYOUTS[bg.q] || AX_LAYOUTS['1'];
    s.push(
      '<line x1="' + L.x[0] + '" y1="' + L.o[1] + '" x2="' + L.x[1] + '" y2="' + L.o[1] +
      '" stroke="var(--text-muted)" stroke-width="1.4" marker-end="url(#fp-head)"/>'
    );
    s.push(
      '<line x1="' + L.o[0] + '" y1="' + L.y[0] + '" x2="' + L.o[0] + '" y2="' + L.y[1] +
      '" stroke="var(--text-muted)" stroke-width="1.4" marker-end="url(#fp-head)"/>'
    );
    s.push(txt(L.o[0] + L.zero[0], L.o[1] + L.zero[1], '0', { size: 11, fill: 'var(--text-muted)' }));
  } else if (bg && bg.k === 'timeline') {
    const rr = timelineRange(bg);
    const ta = rr[0];
    const tb = rr[1];
    const hasNeg = ta < 0;
    s.push(
      '<line x1="' + (hasNeg ? 44 : 60) + '" y1="300" x2="748" y2="300" stroke="var(--text-muted)" stroke-width="1.4"' +
      (hasNeg ? ' marker-start="url(#fp-head-start)"' : '') + ' marker-end="url(#fp-head)"/>'
    );
    // 负数范围（如数轴 -3..3）时左侧也画箭头，刻度按跨度自动取步长
    const x0 = 120;
    const span = tb - ta;
    const step = Math.max(1, Math.ceil(span / 20));
    const first = Math.ceil(ta / step - 1e-9) * step;
    const count = Math.floor((tb - first) / step + 1e-9);
    for (let i = 0; i <= count; i++) {
      const t = first + i * step;
      const X = x0 + ((t - ta) / span) * 600;
      s.push('<line x1="' + X + '" y1="295" x2="' + X + '" y2="305" stroke="var(--text-muted)" stroke-width="1"/>');
      s.push(txt(X, 320, String(Math.round(t * 100) / 100), { size: 11.5, fill: 'var(--text-muted)' }));
    }
  }

  // 元素
  for (const e of data.els || []) {
    if (e.k === 'poly' && Array.isArray(e.pts) && e.pts.length >= 2) {
      const ptsStr = e.pts.map((p) => p[0].toFixed(0) + ',' + p[1].toFixed(0)).join(' ');
      const col = e.color || 'var(--text-normal)';
      s.push(
        '<polyline points="' + ptsStr + '" fill="none" stroke="' + esc(col) + '" stroke-width="2"' +
        ' stroke-linejoin="round" stroke-linecap="round"' +
        (e.dash ? ' stroke-dasharray="7 4"' : '') +
        (e.arrow
          ? ' marker-end="url(#' + (e.color ? arrowMarkerId(e.color) : 'fp-head-flow') + ')"'
          : '') + '/>'
      );
      const dotPts = e.arrow ? e.pts.slice(0, -1) : e.pts;
      for (const p of dotPts) {
        s.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3" fill="' + esc(col) + '"/>');
      }
    } else if (e.k === 'arc' && Array.isArray(e.a) && Array.isArray(e.b) && Array.isArray(e.c)) {
      const col = e.color || 'var(--text-normal)';
      s.push(
        '<path d="' + arcPath(e) + '" fill="none" stroke="' + esc(col) + '" stroke-width="2" stroke-linecap="round"' +
        (e.dash ? ' stroke-dasharray="7 4"' : '') +
        (e.arrow
          ? ' marker-end="url(#' + (e.color ? arrowMarkerId(e.color) : 'fp-head-flow') + ')"'
          : '') + '/>'
      );
      s.push('<circle cx="' + e.a[0] + '" cy="' + e.a[1] + '" r="3" fill="' + esc(col) + '"/>');
      if (!e.arrow) s.push('<circle cx="' + e.b[0] + '" cy="' + e.b[1] + '" r="3" fill="' + esc(col) + '"/>');
    } else if (e.k === 'wave' && Array.isArray(e.pts) && e.pts.length >= 2) {
      const col = e.color || 'var(--text-normal)';
      const d = wavePathD(e.pts, e.amp);
      if (d) {
        s.push(
          '<path d="' + d + '" fill="none" stroke="' + esc(col) + '" stroke-width="2" stroke-linecap="round"' +
          (e.dash ? ' stroke-dasharray="7 4"' : '') + '/>'
        );
      }
      for (const p of e.pts) {
        s.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3" fill="' + esc(col) + '"/>');
      }
    } else if (e.k === 'mark' && isFinite(e.x) && isFinite(e.y)) {
      s.push(markShapeSVG(e.shape || 'circle', e.x, e.y, e.color));
      if (e.s) {
        s.push(txt(e.x + 16, e.y + 4.5, e.s, { size: 13, weight: 'bold', anchor: 'start', fill: e.color }));
      }
    } else if (e.k === 'text' && e.s) {
      s.push(txt(e.x, e.y, e.s, { size: 13, weight: 'bold', fill: e.color }));
    }
  }

  // 编辑态：正在画的一条链（蓝色虚线 + 落点圆点 + 跟随鼠标的预览段）
  if (opt && opt.chain && opt.chain.length) {
    const chainPts = opt.chain.slice();
    if (opt.mouse) chainPts.push(opt.mouse);
    if (opt.chainWave) {
      const wd = chainPts.length >= 2 ? wavePathD(chainPts, null) : '';
      if (wd) {
        s.push('<path d="' + wd + '" fill="none" stroke="#2563eb" stroke-width="2" stroke-dasharray="4 3"/>');
      }
    } else {
      const cs = chainPts.map((p) => p[0].toFixed(0) + ',' + p[1].toFixed(0)).join(' ');
      s.push('<polyline points="' + cs + '" fill="none" stroke="#2563eb" stroke-width="2" stroke-dasharray="4 3"/>');
    }
    for (const p of opt.chain) {
      s.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.5" fill="#2563eb"/>');
    }
  }

  // 编辑态：正在弯的一条弧（点完两端后，弧线实时经过鼠标位置）
  if (opt && opt.bend && opt.bend.a) {
    const A = opt.bend.a;
    if (opt.bend.e) {
      const E = opt.bend.e;
      const C = opt.bend.mouse ? arcControlFromThrough(A, E, opt.bend.mouse) : arcDefaultControl(A, E);
      s.push(
        '<path d="M ' + A[0] + ' ' + A[1] + ' Q ' + C[0] + ' ' + C[1] + ' ' + E[0] + ' ' + E[1] +
        '" fill="none" stroke="#2563eb" stroke-width="2" stroke-dasharray="4 3"/>'
      );
      for (const p of [A, E]) {
        s.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.5" fill="#2563eb"/>');
      }
    } else {
      s.push('<circle cx="' + A[0] + '" cy="' + A[1] + '" r="3.5" fill="#2563eb"/>');
    }
  }

  s.push('</svg>');
  return s.join('');
}

function renderSketch(jsonText) {
  let data;
  try {
    data = JSON.parse(String(jsonText));
  } catch (e) {
    throw new Error('简图数据不是合法 JSON: ' + e.message);
  }
  return buildSketchSVG(data, null);
}

/* ================= 错误展示 ================= */

function renderErrorBox(el, msg) {
  const d = document.createElement('div');
  d.style.cssText =
    'color:var(--text-error);border:1px solid var(--background-modifier-border);border-radius:6px;padding:8px 12px;font-size:12px;white-space:pre-wrap;overflow:auto;';
  d.textContent = msg;
  el.appendChild(d);
}

/* ================= 模板 ================= */

const TIMELINE_TEMPLATE = [
  '```fplot-timeline',
  'title: 年金现值（i=5%，5期，每期末100）',
  'axis: 0..5',
  'point: 0 "PV = ?"',
  'flow: 1 -100',
  'flow: 2 -100',
  'flow: 3 -100',
  'flow: 4 -100',
  'flow: 5 -1100',
  'discount: 5 -> 0 "×(1+5%)⁻⁵"',
  'discount: 1 -> 0 "×(1+5%)⁻¹"',
  '```',
  '',
].join('\n');

const CURVE_TEMPLATE = [
  '```fplot-curve',
  'title: 债券价值 vs 剩余到期时间（票面6% > 市场5%，溢价债券）',
  'x: 0..10',
  'f(t) = 1000*1.05^(-t) + 60*(1-1.05^(-t))/0.05 ["V(t)"]',
  'hline: 1000 ["面值"]',
  'mark: t = 3',
  '```',
  '',
].join('\n');

/* ================= 简图绘制编辑器（Obsidian 专用） ================= */

let obsidian = null;
try {
  obsidian = require('obsidian');
} catch (e) {
  /* 测试环境无 obsidian 模块 */
}

const TIMELINE_PRESETS = [
  ['0..14', '时间轴 0..14（15 个刻度）'],
  ['-1..1', '数轴 -1..1'],
  ['-3..3', '数轴 -3..3'],
  ['-10..4', '数轴 -10..4（从 -10 起 15 个刻度）'],
  ['-10..10', '数轴 -10..10'],
];

const SKETCH_COLORS = [
  ['', '默认色'],
  ['#dc2626', '红色'],
  ['#2563eb', '蓝色'],
  ['#059669', '绿色'],
  ['#7c3aed', '紫色'],
  ['#ea580c', '橙色'],
  ['#d97706', '琥珀'],
  ['#6b7280', '灰色'],
];

const SKETCH_TOOLS = [
  ['line', '连线'],
  ['arrow', '箭头'],
  ['dash', '虚线'],
  ['wave', '波浪线'],
  ['arc', '弧线'],
  ['arcDash', '弧虚线'],
  ['mark', '标注点'],
  ['text', '文字'],
  ['move', '移动'],
  ['recolor', '改色'],
  ['del', '删除'],
];
const SKETCH_HINTS = {
  line: '连线：每次点击落一个点，自动连成折线；双击 / 右键结束本条',
  arrow: '箭头：操作同连线，结束时最后一段带箭头',
  dash: '虚线：折现/复利辅助线（虚线 + 箭头），操作同连线',
  wave: '波浪线：操作同连线（每次点击落一个点，双击 / 右键结束）；每段自动画成正弦波浪，常用来示意波动、不确定或省略',
  arc: '弧线：点起点 → 点终点 → 移动鼠标弯出弧度 → 再点一下定型（自动带箭头）；定型后用移动按住弧线中段拖动可继续弯',
  arcDash: '弧虚线：操作同弧线，虚线箭头样式（折现弧常用）',
  mark: '标注点：先在下拉菜单选实心图形（圆点/三角/五角星/菱形/正方形/六边形等），点击画布放置；弹框可输入标注文字，留空则只放图形',
  text: '文字：点击画布任意位置，输入标注内容',
  move: '移动：按住点或文字拖动；按住弧线中段拖动可弯弧',
  recolor: '改色：先在工具栏“颜色”下拉选颜色，再点击一条线/弧/标注点/文字即可改色（选“默认色”恢复主题色）',
  del: '删除：点击点或文字移除；点击线段/弧线中部删除整条',
};

function dist2(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function segDist2(p, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const wx = p[0] - a[0];
  const wy = p[1] - a[1];
  const L2 = vx * vx + vy * vy;
  let t = L2 ? (wx * vx + wy * vy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const dx = p[0] - (a[0] + t * vx);
  const dy = p[1] - (a[1] + t * vy);
  return dx * dx + dy * dy;
}

function dist(a, b) {
  return Math.sqrt(dist2(a, b));
}

if (obsidian) {
  class PromptModal extends obsidian.Modal {
    constructor(app, title, def, onSubmit) {
      super(app);
      this.pTitle = title;
      this.pDef = def;
      this.pOnSubmit = onSubmit;
    }
    onOpen() {
      this.titleEl.setText(this.pTitle);
      const input = this.contentEl.createEl('input', { type: 'text' });
      input.value = this.pDef;
      input.className = 'fplot-prompt-input';
      const row = this.contentEl.createDiv('fplot-btn-row');
      const ok = row.createEl('button', { text: '确定', cls: 'mod-cta' });
      const cancel = row.createEl('button', { text: '取消' });
      const submit = () => {
        const v = input.value.trim();
        this.close();
        this.pOnSubmit(v);
      };
      ok.addEventListener('click', submit);
      cancel.addEventListener('click', () => this.close());
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submit();
      });
      setTimeout(() => {
        input.focus();
        input.select();
      }, 50);
    }
  }

  class SketchEditModal extends obsidian.Modal {
    constructor(plugin, initial, ctx, onComplete) {
      super(plugin.app);
      this.plugin = plugin;
      this.ctx = ctx || null;
      this.onComplete = onComplete || null;
      this.data =
        initial && Array.isArray(initial.els)
          ? JSON.parse(JSON.stringify(initial))
          : { bg: { k: 'axis' }, els: [] };
      this.undoStack = [];
      this.tool = 'line';
      this.chain = [];
      this.arc = null; // 弧线绘制状态：{a:[x,y]} 已点起点 / {a, e} 两端已点、待弯弧定型
      this.mouse = null;
      this.drag = null;
      this.bendDrag = null; // 按住弧线中段弯弧：{ei, off:[dx,dy]}
    }

    onOpen() {
      this.modalEl.addClass('fplot-modal');
      this.titleEl.setText('财务简图绘制');
      const root = this.contentEl;
      root.empty();

      // 背景行
      const bgBar = root.createDiv('fplot-toolbar');
      this.bgButtons = {};
      const axisLabel = bgBar.createEl('span', { text: '坐标轴' });
      axisLabel.className = 'fplot-tb-label';
      this.axisSelect = bgBar.createEl('select');
      this.axisSelect.className = 'fplot-axis-select';
      this.axisSelect.appendChild(new Option('选择象限', ''));
      for (const pair of [
        ['4', '四象限'],
        ['1', '一象限'],
        ['14', '一四象限'],
        ['12', '一二象限'],
        ['23', '二三象限'],
        ['34', '三四象限'],
      ]) {
        this.axisSelect.appendChild(new Option(pair[1], pair[0]));
      }
      this.axisSelect.addEventListener('change', () => {
        if (!this.axisSelect.value) return;
        this.setBg({ k: 'axis', q: this.axisSelect.value });
      });
      const tlLabel = bgBar.createEl('span', { text: '时间轴/数轴' });
      tlLabel.className = 'fplot-tb-label';
      this.timelineSelect = bgBar.createEl('select');
      this.timelineSelect.className = 'fplot-timeline-select';
      this.timelineSelect.appendChild(new Option('选择范围', ''));
      for (const pair of TIMELINE_PRESETS) this.timelineSelect.appendChild(new Option(pair[1], pair[0]));
      this.timelineSelect.appendChild(new Option('自定义范围…', '__range__'));
      this.timelineSelect.addEventListener('change', () => {
        const v = this.timelineSelect.value;
        if (!v) return;
        if (v === '__range__') {
          this.syncBgSelects();
          new PromptModal(this.app, '时间轴/数轴起止刻度（如 -3..3 或 -10..0）', '-3..3', (s) => {
            let r;
            try {
              r = parseRange(s);
            } catch (e) {
              new obsidian.Notice(e.message);
              return;
            }
            this.setBg({ k: 'timeline', a: r[0], b: r[1] });
          }).open();
          return;
        }
        const parts = v.split('..');
        this.setBg({ k: 'timeline', a: parseFloat(parts[0]), b: parseFloat(parts[1]) });
      });
      this.syncBgSelects();
      this.bgButtons['blank'] = this.mkBtn(bgBar, '空白', () => this.setBg(null));
      bgBar.createDiv('fplot-sep');
      this.mkBtn(bgBar, '撤销', () => this.undo());
      this.mkBtn(bgBar, '清空图形', () => {
        if (!this.data.els.length) return;
        this.pushUndo();
        this.data.els = [];
        this.chain = [];
        this.arc = null;
        this.render();
      });

      // 工具行
      const toolBar = root.createDiv('fplot-toolbar');
      this.toolButtons = {};
      for (const pair of SKETCH_TOOLS) {
        const id = pair[0];
        this.toolButtons[id] = this.mkBtn(toolBar, pair[1], () => this.setTool(id));
      }
      const shapeLabel = toolBar.createEl('span', { text: '图形' });
      shapeLabel.className = 'fplot-tb-label';
      this.shapeSelect = toolBar.createEl('select');
      this.shapeSelect.className = 'fplot-shape-select';
      for (const pair of MARK_SHAPES) this.shapeSelect.appendChild(new Option(pair[1], pair[0]));
      const colorLabel = toolBar.createEl('span', { text: '颜色' });
      colorLabel.className = 'fplot-tb-label';
      this.colorSelect = toolBar.createEl('select');
      this.colorSelect.className = 'fplot-color-select';
      for (const pair of SKETCH_COLORS) this.colorSelect.appendChild(new Option(pair[1], pair[0]));

      // 画布
      const wrap = root.createDiv('fplot-canvas-wrap');
      this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this.svg.setAttribute('viewBox', '0 0 800 480');
      wrap.appendChild(this.svg);
      this.bindCanvasEvents();

      // 提示与底部按钮
      this.hintEl = root.createDiv('fplot-hint');
      const row = root.createDiv('fplot-btn-row');
      row.createEl('button', { text: '取消' }).addEventListener('click', () => this.close());
      row.createEl('button', { text: '完成', cls: 'mod-cta' }).addEventListener('click', () => this.finish());

      this.setTool(this.tool);
      this.render();
    }

    mkBtn(bar, label, cb) {
      const b = bar.createEl('button', { text: label });
      b.addEventListener('click', cb);
      return b;
    }

    getColor() {
      return this.colorSelect ? this.colorSelect.value : '';
    }

    withColor(el) {
      const col = this.getColor();
      if (col) el.color = col;
      return el;
    }

    /* ---- 状态操作 ---- */

    syncBgSelects() {
      const bg = this.data.bg;
      if (this.axisSelect) {
        this.axisSelect.value = bg && bg.k === 'axis' ? bg.q || '1' : '';
      }
      if (this.timelineSelect) {
        if (bg && bg.k === 'timeline') {
          const r = timelineRange(bg);
          const key = r[0] + '..' + r[1];
          this.timelineSelect.value = TIMELINE_PRESETS.some((p) => p[0] === key) ? key : '__range__';
        } else {
          this.timelineSelect.value = '';
        }
      }
    }

    setBg(bg) {
      this.pushUndo();
      this.data.bg = bg;
      this.chain = [];
      this.arc = null;
      this.syncBgSelects();
      this.render();
    }

    setTool(id) {
      this.endChain();
      this.endArc();
      this.tool = id;
      for (const pair of SKETCH_TOOLS) {
        this.toolButtons[pair[0]].toggleClass('fplot-active', pair[0] === id);
      }
      this.hintEl.setText(SKETCH_HINTS[id] || '');
      this.render();
    }

    isArcTool(id) {
      return id === 'arc' || id === 'arcDash';
    }

    pushUndo() {
      this.undoStack.push(JSON.stringify(this.data));
      if (this.undoStack.length > 60) this.undoStack.shift();
    }

    undo() {
      if (this.chain.length || this.arc) {
        this.chain = [];
        this.arc = null;
        this.render();
        return;
      }
      const snap = this.undoStack.pop();
      if (snap) this.data = JSON.parse(snap);
      this.render();
    }

    endArc() {
      // 两端已点但还没定型时切走工具/收尾：按默认弧度提交，避免丢工作
      if (this.arc && this.arc.e) {
        this.commitArc(this.arc.a, this.arc.e, this.mouse);
      }
      this.arc = null;
      this.render();
    }

    commitArc(a, e, mouse) {
      this.pushUndo();
      this.data.els.push(
        this.withColor({
          k: 'arc',
          a: [Math.round(a[0]), Math.round(a[1])],
          b: [Math.round(e[0]), Math.round(e[1])],
          c: (mouse ? arcControlFromThrough(a, e, mouse) : arcDefaultControl(a, e)).map(Math.round),
          arrow: true,
          dash: this.tool === 'arcDash',
        })
      );
      this.render();
    }

    endChain() {
      if (this.chain.length >= 2) {
        const isWave = this.tool === 'wave';
        this.pushUndo();
        this.data.els.push(
          this.withColor({
            k: isWave ? 'wave' : 'poly',
            pts: this.chain.map((p) => [Math.round(p[0]), Math.round(p[1])]),
            arrow: !isWave && (this.tool === 'arrow' || this.tool === 'dash'),
            dash: this.tool === 'dash',
          })
        );
      }
      this.chain = [];
      this.render();
    }

    finish() {
      this.endChain();
      if (this.onComplete) this.onComplete(JSON.stringify(this.data), this.ctx);
      this.close();
    }

    /* ---- 画布交互 ---- */

    ptFromEvent(ev) {
      const r = this.svg.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      return [((ev.clientX - r.left) / r.width) * 800, ((ev.clientY - r.top) / r.height) * 480];
    }

    snapPt(p) {
      return [Math.round(p[0] / 5) * 5, Math.round(p[1] / 5) * 5];
    }

    hitTest(p) {
      let best = null;
      this.data.els.forEach((el, ei) => {
        if (el.k === 'poly' || el.k === 'wave') {
          el.pts.forEach((pt, pi) => {
            const d = dist2(p, pt);
            if (d < 144 && (!best || d < best.d)) best = { d: d, type: 'pt', ei: ei, pi: pi };
          });
        } else if (el.k === 'arc') {
          // 只有可见的两端点可拖；弧身留给"按住中段弯弧"
          const kinds = ['a', 'b'];
          [el.a, el.b].forEach((pt, ai) => {
            const d = dist2(p, pt);
            if (d < 144 && (!best || d < best.d)) best = { d: d, type: 'arcPt', ei: ei, key: kinds[ai] };
          });
        } else if (el.k === 'text') {
          const d = dist2(p, [el.x, el.y]);
          if (d < 324 && (!best || d < best.d)) best = { d: d, type: 'text', ei: ei };
        } else if (el.k === 'mark') {
          const d = dist2(p, [el.x, el.y]);
          if (d < 256 && (!best || d < best.d)) best = { d: d, type: 'mark', ei: ei };
        }
      });
      return best;
    }

    arcBendHit(p) {
      // 命中弧身（非端点）：返回最近的弧元素与抓取点坐标
      let best = null;
      this.data.els.forEach((el, ei) => {
        if (el.k !== 'arc') return;
        for (const sp of arcSamples(el, 24)) {
          const d = dist2(p, sp);
          if (d < 100 && (!best || d < best.d)) best = { d: d, ei: ei, sp: sp };
        }
      });
      return best;
    }

    applyBendDrag(p) {
      const el = this.data.els[this.bendDrag.ei];
      if (!el || el.k !== 'arc') return;
      // 弧中点跟随（鼠标-抓取偏移），保证抓取瞬间弧线不跳
      const through = [p[0] - this.bendDrag.off[0], p[1] - this.bendDrag.off[1]];
      el.c = arcControlFromThrough(el.a, el.b, through).map(Math.round);
    }

    pickElement(p) {
      const hit = this.hitTest(p);
      if (hit) return hit.ei;
      let best = null;
      this.data.els.forEach((el, ei) => {
        if (el.k === 'poly') {
          for (let i = 0; i + 1 < el.pts.length; i++) {
            const d = segDist2(p, el.pts[i], el.pts[i + 1]);
            if (d < 49 && (!best || d < best.d)) best = { d: d, ei: ei };
          }
        } else if (el.k === 'wave') {
          const sm = waveSamples(el);
          for (let i = 0; i + 1 < sm.length; i++) {
            const d = segDist2(p, sm[i], sm[i + 1]);
            if (d < 49 && (!best || d < best.d)) best = { d: d, ei: ei };
          }
        } else if (el.k === 'arc') {
          const sm = arcSamples(el, 24);
          for (let i = 0; i + 1 < sm.length; i++) {
            const d = segDist2(p, sm[i], sm[i + 1]);
            if (d < 49 && (!best || d < best.d)) best = { d: d, ei: ei };
          }
        }
      });
      return best ? best.ei : null;
    }

    deleteNear(p) {
      let best = this.hitTest(p);
      if (!best) {
        this.data.els.forEach((el, ei) => {
          if (el.k === 'poly') {
            for (let i = 0; i + 1 < el.pts.length; i++) {
              const d = segDist2(p, el.pts[i], el.pts[i + 1]);
              if (d < 49 && (!best || d < best.d)) best = { d: d, type: 'seg', ei: ei };
            }
          } else if (el.k === 'wave') {
            const sm = waveSamples(el);
            for (let i = 0; i + 1 < sm.length; i++) {
              const d = segDist2(p, sm[i], sm[i + 1]);
              if (d < 49 && (!best || d < best.d)) best = { d: d, type: 'seg', ei: ei };
            }
          } else if (el.k === 'arc') {
            const sm = arcSamples(el, 24);
            for (let i = 0; i + 1 < sm.length; i++) {
              const d = segDist2(p, sm[i], sm[i + 1]);
              if (d < 49 && (!best || d < best.d)) best = { d: d, type: 'seg', ei: ei };
            }
          }
        });
      }
      if (!best) return;
      this.pushUndo();
      const el = this.data.els[best.ei];
      if (best.type === 'pt') {
        el.pts.splice(best.pi, 1);
        if (el.pts.length < 2) this.data.els.splice(best.ei, 1);
      } else {
        this.data.els.splice(best.ei, 1);
      }
      this.render();
    }

    applyDrag(p) {
      const d = this.drag;
      const el = this.data.els[d.ei];
      if (!el) return;
      const q = this.snapPt(p);
      if (d.type === 'pt') {
        if (el.pts && el.pts[d.pi]) el.pts[d.pi] = q;
      } else if (d.type === 'arcPt') {
        if (el.k === 'arc') el[d.key] = q;
      } else if (d.type === 'text') {
        el.x = q[0];
        el.y = q[1];
      } else if (d.type === 'mark') {
        el.x = q[0];
        el.y = q[1];
      }
    }

    onClick(p) {
      const q = this.snapPt(p);
      if (this.isArcTool(this.tool)) {
        if (!this.arc) {
          this.arc = { a: q };
        } else if (!this.arc.e) {
          this.arc.e = q;
        } else {
          // 第三下定型：弧线实时经过鼠标当前位置（未移动过则默认上弓）
          this.commitArc(this.arc.a, this.arc.e, this.mouse);
          this.arc = null;
        }
        this.render();
      } else if (this.tool === 'line' || this.tool === 'arrow' || this.tool === 'dash' || this.tool === 'wave') {
        this.chain.push(q);
        this.render();
      } else if (this.tool === 'mark') {
        const shape = this.shapeSelect ? this.shapeSelect.value : 'circle';
        const col = this.getColor();
        new PromptModal(this.app, '标注文字（留空则只放图形）', '', (v) => {
          this.pushUndo();
          const el = { k: 'mark', x: q[0], y: q[1], shape: shape };
          if (v) el.s = v;
          if (col) el.color = col;
          this.data.els.push(el);
          this.render();
        }).open();
      } else if (this.tool === 'text') {
        const col = this.getColor();
        new PromptModal(this.app, '文字标注', '', (v) => {
          if (v) {
            this.pushUndo();
            const el = { k: 'text', x: q[0], y: q[1], s: v };
            if (col) el.color = col;
            this.data.els.push(el);
            this.render();
          }
        }).open();
      } else if (this.tool === 'recolor') {
        const ei = this.pickElement(p);
        if (ei !== null) {
          const col = this.getColor();
          const el = this.data.els[ei];
          if ((el.color || '') !== col) {
            this.pushUndo();
            if (col) el.color = col;
            else delete el.color;
            this.render();
          }
        }
      } else if (this.tool === 'del') {
        this.deleteNear(p);
      }
    }

    bindCanvasEvents() {
      this.svg.addEventListener('click', (ev) => {
        const p = this.ptFromEvent(ev);
        if (p) this.onClick(p);
      });
      this.svg.addEventListener('dblclick', (ev) => {
        ev.preventDefault();
        if (this.isArcTool(this.tool)) {
          if (this.arc && this.arc.e) {
            this.commitArc(this.arc.a, this.arc.e, this.mouse);
          }
          this.arc = null;
          this.render();
          return;
        }
        if (this.chain.length >= 3 && dist(this.chain[this.chain.length - 1], this.chain[this.chain.length - 2]) < 8) {
          this.chain.pop();
        }
        this.endChain();
      });
      this.svg.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        if (this.isArcTool(this.tool)) {
          if (this.arc && this.arc.e) {
            this.commitArc(this.arc.a, this.arc.e, this.mouse);
          }
          this.arc = null;
          this.render();
          return;
        }
        this.endChain();
      });
      this.svg.addEventListener('mousemove', (ev) => {
        const p = this.ptFromEvent(ev);
        if (!p) return;
        this.mouse = p;
        if (this.drag) this.applyDrag(p);
        else if (this.bendDrag) this.applyBendDrag(p);
        this.render();
      });
      this.svg.addEventListener('mousedown', (ev) => {
        if (this.tool !== 'move') return;
        const p = this.ptFromEvent(ev);
        if (!p) return;
        const hit = this.hitTest(p);
        if (hit) {
          ev.preventDefault();
          this.pushUndo();
          this.drag = hit;
        } else {
          // 没抓到点：试试弧身（按住中段弯弧）
          const bh = this.arcBendHit(p);
          if (bh) {
            ev.preventDefault();
            this.pushUndo();
            this.bendDrag = { ei: bh.ei, off: [p[0] - bh.sp[0], p[1] - bh.sp[1]] };
          }
        }
      });
      const up = () => {
        this.drag = null;
        this.bendDrag = null;
      };
      this.svg.addEventListener('mouseup', up);
      this.svg.addEventListener('mouseleave', () => {
        this.drag = null;
        this.bendDrag = null;
        this.mouse = null;
        this.render();
      });
    }

    render() {
      const chainTools =
        this.tool === 'line' || this.tool === 'arrow' || this.tool === 'dash' || this.tool === 'wave';
      this.svg.innerHTML = buildSketchSVG(this.data, {
        chain: this.chain,
        chainWave: this.tool === 'wave',
        mouse: chainTools && this.mouse ? this.snapPt(this.mouse) : null,
        bend:
          this.isArcTool(this.tool) && this.arc
            ? { a: this.arc.a, e: this.arc.e || null, mouse: this.mouse ? this.snapPt(this.mouse) : null }
            : null,
      });
    }
  }

  class FinancePlotPlugin extends obsidian.Plugin {
    async saveSketch(oldSrc, newSrc, ctx) {
      if (oldSrc === newSrc) return true;
      const path = ctx && ctx.sourcePath;
      const primary = path ? this.app.vault.getAbstractFileByPath(path) : null;
      const isFile = (f) => f && f instanceof obsidian.TFile;

      // 1) 先试来源文件（ctx.sourcePath）
      if (isFile(primary)) {
        const isCanvas = primary.extension === 'canvas';
        let replaced = false;
        await this.app.vault.process(primary, (t) => {
          const r = isCanvas
            ? replaceSketchInCanvas(t, oldSrc, newSrc, true)
            : replaceSketchInMarkdown(t, oldSrc, newSrc, true);
          if (r === null) return t;
          replaced = true;
          return r;
        });
        if (replaced) {
          new obsidian.Notice(isCanvas ? '简图已保存（画布卡片）' : '简图已保存');
          return true;
        }
      }

      // 2) 来源文件找不到或内容对不上（比如画布卡片未提供 sourcePath、文件刚变动）：
      //    按最近修改时间倒序查找能匹配该代码块的文件并写回
      let files = [];
      try {
        files = (this.app.vault.getFiles ? this.app.vault.getFiles() : this.app.vault.getAllLoadedFiles())
          .filter((f) => isFile(f) && (f.extension === 'md' || f.extension === 'canvas'))
          .sort((a, b) => ((b.stat && b.stat.mtime) || 0) - ((a.stat && a.stat.mtime) || 0));
      } catch (e) {
        files = [];
      }
      for (const f of files.slice(0, 60)) {
        if (isFile(primary) && f.path === primary.path) continue;
        let txt;
        try {
          txt = await this.app.vault.read(f);
        } catch (e) {
          continue;
        }
        if (txt.indexOf('fplot-sketch') < 0) continue;
        const isCanvas = f.extension === 'canvas';
        const probe = isCanvas
          ? replaceSketchInCanvas(txt, oldSrc, newSrc, false)
          : replaceSketchInMarkdown(txt, oldSrc, newSrc, false);
        if (probe === null) continue;
        let replaced = false;
        await this.app.vault.process(f, (t) => {
          const r = isCanvas
            ? replaceSketchInCanvas(t, oldSrc, newSrc, false)
            : replaceSketchInMarkdown(t, oldSrc, newSrc, false);
          if (r === null) return t;
          replaced = true;
          return r;
        });
        if (replaced) {
          new obsidian.Notice('简图已保存（' + f.path + '）');
          return true;
        }
      }

      // 3) 仍找不到：复制到剪贴板兜底
      try {
        await navigator.clipboard.writeText(newSrc);
        new obsidian.Notice(
          '未找到原来的 fplot-sketch 代码块（来源: ' + (path || '无') +
          '），无法直接写回；新数据已复制到剪贴板，请手动替换代码块中的 JSON'
        );
      } catch (e) {
        new obsidian.Notice('保存失败: ' + e.message);
      }
      return false;
    }

    onload() {
      const safe = (kind, render) => (src, el) => {
        try {
          el.innerHTML = render(src);
        } catch (e) {
          renderErrorBox(el, kind + ' 代码块渲染失败: ' + e.message + '\n\n' + src);
        }
      };
      this.registerMarkdownCodeBlockProcessor('fplot-timeline', safe('fplot-timeline', renderTimeline));
      this.registerMarkdownCodeBlockProcessor('fplot-curve', safe('fplot-curve', renderCurve));
      this.registerMarkdownCodeBlockProcessor('fplot-sketch', (src, el, ctx) => {
        // 同一张图上多次编辑时，以最近一次成功保存的内容作为当前旧源，避免 DOM 未重建导致 oldSrc 过期
        let liveSrc = src;
        const bindClick = () => {
          const svg = el.querySelector('svg');
          if (!svg) return;
          svg.style.cursor = 'pointer';
          svg.addEventListener('click', () => {
            let data;
            try {
              data = JSON.parse(liveSrc);
            } catch (e) {
              data = { bg: { k: 'axis' }, els: [] };
            }
            new SketchEditModal(this, data, ctx, (json, ctx2) => {
              const prev = liveSrc;
              liveSrc = json;
              this.saveSketch(prev, json, ctx2).then((ok) => {
                if (ok) {
                  try {
                    el.innerHTML = renderSketch(liveSrc);
                    bindClick();
                  } catch (e) {
                    /* 渲染失败时保留旧图 */
                  }
                } else {
                  liveSrc = prev;
                }
              });
            }).open();
          });
        };
        try {
          el.innerHTML = renderSketch(src);
        } catch (e) {
          renderErrorBox(el, 'fplot-sketch 渲染失败: ' + e.message + '\n\n' + src);
          return;
        }
        bindClick();
      });
      this.addCommand({
        id: 'draw-sketch',
        name: '绘制财务简图（鼠标点击连线，完成后插入笔记）',
        editorCallback: (editor) => {
          new SketchEditModal(this, { bg: { k: 'axis' }, els: [] }, null, (json) => {
            editor.replaceSelection('```fplot-sketch\n' + json + '\n```\n');
          }).open();
        },
      });
      this.addCommand({
        id: 'insert-timeline-template',
        name: '插入时间轴图模板（fplot-timeline）',
        editorCallback: (editor) => editor.replaceSelection(TIMELINE_TEMPLATE),
      });
      this.addCommand({
        id: 'insert-curve-template',
        name: '插入函数曲线图模板（fplot-curve）',
        editorCallback: (editor) => editor.replaceSelection(CURVE_TEMPLATE),
      });
    }
  }
  module.exports = FinancePlotPlugin;
  module.exports.__internals = { parseExpr, renderTimeline, renderCurve, renderSketch, buildSketchSVG, arcControlFromThrough, arcDefaultControl, replaceSketchInMarkdown, replaceSketchInCanvas, normalizeSketchSrc };
} else {
  module.exports = { __internals: { parseExpr, renderTimeline, renderCurve, renderSketch, buildSketchSVG, arcControlFromThrough, arcDefaultControl, replaceSketchInMarkdown, replaceSketchInCanvas, normalizeSketchSrc } };
}
