export const STEP_TYPES = {
  remove_duplicates: { label: 'Remove duplicates', icon: '⧉', cat: 'clean', desc: 'Delete repeated rows', init: () => ({ columns: [], keep: 'first' }) },
  drop_nulls: { label: 'Remove blank rows', icon: '🗑', cat: 'clean', desc: 'Delete rows with empty cells', init: () => ({ columns: [], how: 'any' }) },
  fill_nulls: { label: 'Fill blanks', icon: '🩹', cat: 'clean', desc: 'Replace empty cells', init: () => ({ columns: [], strategy: 'median', value: '' }) },
  filter: { label: 'Filter rows', icon: '🔍', cat: 'filter', desc: 'Keep rows that match', init: () => ({ logic: 'and', conditions: [{ column: '', operator: 'eq', value: '' }] }) },
  convert_type: { label: 'Change type', icon: '🔁', cat: 'transform', desc: 'Text → number, date…', init: () => ({ column: '', to: 'float', format: '', dayfirst: false }) },
  format_text: { label: 'Fix text', icon: 'Aa', cat: 'transform', desc: 'Spaces, capitals, dates', init: () => ({ column: '', action: 'trim', format: '%Y-%m-%d' }) },
  drop_columns: { label: 'Remove columns', icon: '✂', cat: 'columns', desc: 'Hide what you don’t need', init: () => ({ columns: [] }) },
  rename_column: { label: 'Rename column', icon: '✎', cat: 'columns', desc: 'Give a better name', init: () => ({ column: '', new_name: '' }) },
};

const OPERATORS = [
  ['eq', 'equals'], ['ne', 'does not equal'], ['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'],
  ['contains', 'contains'], ['not_contains', 'does not contain'], ['starts_with', 'starts with'], ['ends_with', 'ends with'],
  ['in', 'is one of (comma separated)'], ['is_null', 'is empty'], ['not_null', 'is not empty'],
];

/** Column names that exist just before step `index`, so later steps can use renamed columns. */
export function columnsBefore(original, ops, index) {
  let cols = [...original];
  for (const op of ops.slice(0, index)) {
    if (op.type === 'drop_columns') cols = cols.filter((c) => !op.columns?.includes(c));
    if (op.type === 'rename_column' && op.column && op.new_name?.trim()) cols = cols.map((c) => (c === op.column ? op.new_name.trim() : c));
  }
  return cols;
}

function ColumnSelect({ value, onChange, cols, placeholder = 'Choose column…' }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {cols.map((c) => <option key={c}>{c}</option>)}
    </select>
  );
}

function ColumnPicker({ value, onChange, cols, emptyLabel }) {
  const toggle = (c) => onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c]);
  return (
    <div>
      <div className="chips">
        {cols.map((c) => (
          <label key={c} className={`chip ${value.includes(c) ? 'on' : ''}`}>
            <input type="checkbox" checked={value.includes(c)} onChange={() => toggle(c)} />{c}
          </label>
        ))}
      </div>
      {emptyLabel && value.length === 0 && <div className="muted small">{emptyLabel}</div>}
    </div>
  );
}

export function Fields({ step, set, cols }) {
  switch (step.type) {
    case 'remove_duplicates':
      return (
        <>
          <label>Match on<ColumnPicker value={step.columns} onChange={(v) => set({ columns: v })} cols={cols} emptyLabel="All columns (exact duplicate rows)" /></label>
          <label>Keep
            <select value={step.keep} onChange={(e) => set({ keep: e.target.value })}>
              <option value="first">First occurrence</option><option value="last">Last occurrence</option><option value="none">None (remove every copy)</option>
            </select>
          </label>
        </>
      );
    case 'drop_nulls':
      return (
        <>
          <label>Look at<ColumnPicker value={step.columns} onChange={(v) => set({ columns: v })} cols={cols} emptyLabel="All columns" /></label>
          <label>Drop a row when
            <select value={step.how} onChange={(e) => set({ how: e.target.value })}>
              <option value="any">any of those cells is empty</option><option value="all">all of those cells are empty</option>
            </select>
          </label>
        </>
      );
    case 'fill_nulls':
      return (
        <>
          <label>Columns<ColumnPicker value={step.columns} onChange={(v) => set({ columns: v })} cols={cols} emptyLabel="All columns" /></label>
          <label>Fill with
            <select value={step.strategy} onChange={(e) => set({ strategy: e.target.value })}>
              <option value="mean">Mean (numeric)</option><option value="median">Median (numeric)</option><option value="mode">Most common value</option>
              <option value="constant">A fixed value</option><option value="ffill">Previous row’s value</option><option value="bfill">Next row’s value</option>
            </select>
          </label>
          {step.strategy === 'constant' && <label>Value<input value={step.value} onChange={(e) => set({ value: e.target.value })} /></label>}
        </>
      );
    case 'filter': {
      const upd = (i, patch) => set({ conditions: step.conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
      return (
        <>
          {step.conditions.length > 1 && (
            <label>Keep rows matching
              <select value={step.logic} onChange={(e) => set({ logic: e.target.value })}>
                <option value="and">all conditions</option><option value="or">any condition</option>
              </select>
            </label>
          )}
          {step.conditions.map((c, i) => (
            <div className="cond" key={i}>
              <ColumnSelect value={c.column} cols={cols} onChange={(v) => upd(i, { column: v })} />
              <select value={c.operator} onChange={(e) => upd(i, { operator: e.target.value })}>
                {OPERATORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              {!['is_null', 'not_null'].includes(c.operator) && <input placeholder="value" value={c.value} onChange={(e) => upd(i, { value: e.target.value })} />}
              {step.conditions.length > 1 && <button className="btn ghost" title="Remove condition" onClick={() => set({ conditions: step.conditions.filter((_, j) => j !== i) })}>✕</button>}
            </div>
          ))}
          <button className="btn ghost" onClick={() => set({ conditions: [...step.conditions, { column: '', operator: 'eq', value: '' }] })}>+ Add condition</button>
        </>
      );
    }
    case 'convert_type':
      return (
        <>
          <label>Column<ColumnSelect value={step.column} cols={cols} onChange={(v) => set({ column: v })} /></label>
          <label>Convert to
            <select value={step.to} onChange={(e) => set({ to: e.target.value })}>
              <option value="integer">Whole number</option><option value="float">Decimal number</option><option value="string">Text</option>
              <option value="datetime">Date / time</option><option value="boolean">True / false</option>
            </select>
          </label>
          {step.to === 'datetime' && (
            <>
              <label>Date format <span className="muted">(optional, e.g. %d/%m/%Y)</span><input value={step.format} onChange={(e) => set({ format: e.target.value })} /></label>
              <label className="inline"><input type="checkbox" checked={step.dayfirst} onChange={(e) => set({ dayfirst: e.target.checked })} /> Day comes first (31/12/2024)</label>
            </>
          )}
          {['integer', 'float'].includes(step.to) && <div className="muted small">Currency symbols, % and thousands separators are stripped first.</div>}
        </>
      );
    case 'format_text':
      return (
        <>
          <label>Column<ColumnSelect value={step.column} cols={cols} onChange={(v) => set({ column: v })} /></label>
          <label>Action
            <select value={step.action} onChange={(e) => set({ action: e.target.value })}>
              <option value="trim">Trim spaces</option><option value="lower">lowercase</option><option value="upper">UPPERCASE</option>
              <option value="title">Title Case</option><option value="remove_special">Remove special characters</option><option value="format_date">Format date as…</option>
            </select>
          </label>
          {step.action === 'format_date' && <label>Output format<input value={step.format} onChange={(e) => set({ format: e.target.value })} /></label>}
        </>
      );
    case 'drop_columns':
      return <label>Columns to remove<ColumnPicker value={step.columns} onChange={(v) => set({ columns: v })} cols={cols} /></label>;
    case 'rename_column':
      return (
        <>
          <label>Column<ColumnSelect value={step.column} cols={cols} onChange={(v) => set({ column: v })} /></label>
          <label>New name<input value={step.new_name} onChange={(e) => set({ new_name: e.target.value })} /></label>
        </>
      );
    default:
      return null;
  }
}

const OPSYM = Object.fromEntries(OPERATORS);
const STRAT = { mean: 'average', median: 'median', mode: 'most common', constant: 'fixed value', ffill: 'previous row', bfill: 'next row' };
const list = (a) => (a?.length ? a.join(', ') : 'all columns');

export function summary(op) {
  switch (op.type) {
    case 'remove_duplicates': return op.columns.length ? `same ${list(op.columns)}` : 'exact copies';
    case 'drop_nulls': return list(op.columns);
    case 'fill_nulls': return `${list(op.columns)} · ${STRAT[op.strategy]}`;
    case 'filter': return op.conditions.map((c) => `${c.column || '?'} ${OPSYM[c.operator] ?? ''} ${c.value ?? ''}`.trim()).join(op.logic === 'or' ? ' or ' : ' and ');
    case 'convert_type': return `${op.column || '?'} → ${op.to}`;
    case 'format_text': return `${op.column || '?'} · ${op.action.replace('_', ' ')}`;
    case 'drop_columns': return list(op.columns);
    case 'rename_column': return `${op.column || '?'} → ${op.new_name || '?'}`;
    default: return '';
  }
}
