// Formula evaluator supporting SUM, AVERAGE, COUNT, IF, cell refs, and ranges

export function colLetter(idx) {
  return String.fromCharCode(65 + idx);
}

export function parseRef(ref) {
  const m = String(ref).trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!m) return null;
  const col = m[1].charCodeAt(0) - 65;
  const row = parseInt(m[2], 10);
  return { col, row };
}

export function expandRange(rangeStr) {
  const parts = String(rangeStr).split(':');
  if (parts.length !== 2) return [rangeStr.trim().toUpperCase()];
  const start = parseRef(parts[0]);
  const end = parseRef(parts[1]);
  if (!start || !end) return [];
  const refs = [];
  const rMin = Math.min(start.row, end.row);
  const rMax = Math.max(start.row, end.row);
  const cMin = Math.min(start.col, end.col);
  const cMax = Math.max(start.col, end.col);
  for (let r = rMin; r <= rMax; r++) {
    for (let c = cMin; c <= cMax; c++) {
      refs.push(`${colLetter(c)}${r}`);
    }
  }
  return refs;
}

function splitArgs(str) {
  const args = [];
  let cur = '';
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"') inQuotes = !inQuotes;
    if (!inQuotes) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) {
        args.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim().length > 0) args.push(cur.trim());
  return args;
}

export function evaluateCell(ref, cells, visited = new Set()) {
  const key = String(ref).toUpperCase();
  const cell = cells[key];
  if (!cell || cell.raw === undefined || cell.raw === null || cell.raw === '') return '';
  const raw = String(cell.raw).trim();
  if (!raw.startsWith('=')) {
    return raw;
  }
  if (visited.has(key)) return '#CYCLE!';
  const nextVisited = new Set(visited);
  nextVisited.add(key);

  try {
    return evalExpr(raw.slice(1).trim(), cells, nextVisited);
  } catch (_) {
    return '#ERR!';
  }
}

function evalRangeValues(argStr, cells, visited) {
  const args = splitArgs(argStr);
  const values = [];
  args.forEach((arg) => {
    if (/^[A-Z]+\d+:[A-Z]+\d+$/i.test(arg)) {
      expandRange(arg).forEach((r) => {
        values.push(evaluateCell(r, cells, visited));
      });
    } else {
      values.push(evalExpr(arg, cells, visited));
    }
  });
  return values;
}

function toNumber(v) {
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  if (s === '') return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function evalExpr(expr, cells, visited) {
  const s = expr.trim();
  if (s === '') return '';

  // Quoted string literal
  if (/^"[^"]*"$/.test(s)) {
    return s.slice(1, -1);
  }

  // Function calls: SUM(...), AVERAGE(...), COUNT(...), IF(...)
  const fnMatch = s.match(/^(SUM|AVERAGE|COUNT|IF)\((.*)\)$/i);
  if (fnMatch) {
    const fn = fnMatch[1].toUpperCase();
    const inner = fnMatch[2];
    if (fn === 'SUM') {
      const nums = evalRangeValues(inner, cells, visited).map(toNumber).filter((n) => !Number.isNaN(n));
      return nums.reduce((a, b) => a + b, 0);
    }
    if (fn === 'AVERAGE') {
      const nums = evalRangeValues(inner, cells, visited).map(toNumber).filter((n) => !Number.isNaN(n));
      return nums.length === 0 ? 0 : nums.reduce((a, b) => a + b, 0) / nums.length;
    }
    if (fn === 'COUNT') {
      const nums = evalRangeValues(inner, cells, visited).map(toNumber).filter((n) => !Number.isNaN(n));
      return nums.length;
    }
    if (fn === 'IF') {
      const args = splitArgs(inner);
      if (args.length < 2) return '#ERR!';
      const cond = evalCondition(args[0], cells, visited);
      return cond ? evalExpr(args[1], cells, visited) : args[2] !== undefined ? evalExpr(args[2], cells, visited) : false;
    }
  }

  // Replace cell references with evaluated values for arithmetic
  const cmpMatch = s.match(/^(.+?)(>=|<=|!=|=|>|<)(.+)$/);
  if (cmpMatch) {
    return evalCondition(s, cells, visited);
  }

  if (/^[A-Z]+\d+$/i.test(s)) {
    const val = evaluateCell(s, cells, visited);
    const num = toNumber(val);
    return Number.isNaN(num) ? val : num;
  }

  // Basic arithmetic (+, -, *, /, parentheses)
  const replaced = s.replace(/\b([A-Z]+\d+)\b/gi, (m) => {
    const val = evaluateCell(m, cells, visited);
    const num = toNumber(val);
    return Number.isNaN(num) ? '0' : String(num);
  });

  if (/^[0-9+\-*/().\s]+$/.test(replaced)) {
    const result = Function(`"use strict"; return (${replaced});`)();
    return Number.isFinite(result) ? result : '#ERR!';
  }

  return s;
}

function evalCondition(condStr, cells, visited) {
  const m = condStr.match(/^(.+?)(>=|<=|!=|=|>|<)(.+)$/);
  if (!m) {
    const v = evalExpr(condStr, cells, visited);
    return Boolean(v && v !== '0' && v !== 'false');
  }
  const left = evalExpr(m[1], cells, visited);
  const op = m[2];
  const right = evalExpr(m[3], cells, visited);
  const ln = toNumber(left);
  const rn = toNumber(right);
  const l = !Number.isNaN(ln) && !Number.isNaN(rn) ? ln : String(left);
  const r = !Number.isNaN(ln) && !Number.isNaN(rn) ? rn : String(right);

  if (op === '>') return l > r;
  if (op === '<') return l < r;
  if (op === '>=') return l >= r;
  if (op === '<=') return l <= r;
  if (op === '!=') return l !== r;
  return l === r;
}

export function formatCellDisplay(value, format = {}) {
  if (value === '' || value === undefined || value === null) return '';
  const num = toNumber(value);
  if (format.numFmt === 'currency' && !Number.isNaN(num)) {
    return '₱' + num.toLocaleString('en-PH', { maximumFractionDigits: 2 });
  }
  if (!Number.isNaN(num) && typeof value === 'number' && !Number.isInteger(num)) {
    return num.toLocaleString('en-PH', { maximumFractionDigits: 2 });
  }
  return String(value);
}
