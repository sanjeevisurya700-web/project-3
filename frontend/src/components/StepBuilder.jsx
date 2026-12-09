export const STEP_TYPES = {
  remove_duplicates: { label: 'Remove duplicates', desc: 'Delete repeated rows', init: () => ({ columns: [], keep: 'first' }) },
  drop_nulls: { label: 'Drop rows with empty cells', desc: 'Delete rows that have blanks', init: () => ({ columns: [], how: 'any' }) },
  fill_nulls: { label: 'Fill empty cells', desc: 'Replace blanks with a value', init: () => ({ columns: [], strategy: 'median', value: '' }) },
  filter: { label: 'Filter rows', desc: 'Keep only rows that match a rule', init: () => ({ logic: 'and', conditions: [{ column: '', operator: 'eq', value: '' }] }) },
  convert_type: { label: 'Convert data type', desc: 'Turn text into numbers, dates…', init: () => ({ column: '', to: 'float', format: '', dayfirst: false }) },
  format_text: { label: 'Format text / dates', desc: 'Fix spaces, capitals, date style', init: () => ({ column: '', action: 'trim', format: '%Y-%m-%d' }) },
  drop_columns: { label: 'Drop columns', desc: 'Remove columns you don’t need', init: () => ({ columns: [] }) },
  rename_column: { label: 'Rename column', desc: 'Give a column a better name', init: () => ({ column: '', new_name: '' }) },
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

function Fields({ step, set, cols }) {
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

export default function StepBuilder({ ops, setOps, originalColumns, log }) {
    const patch = (i, p) => setOps(ops.map((o, j) => (j === i ? { ...o, ...p } : o)));
  const move = (i, d) => {
    const next = [...ops];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setOps(next);
  };

  return (
    <div className="steps">
      {ops.length === 0 && <p className="muted">Your recipe is empty. Use a one-click fix above, or pick an action below. Steps run from top to bottom.</p>}
      {ops.map((op, i) => {
        const result = log?.find((l) => l.step === i + 1);
        return (
          <div className="card step" key={i}>
            <div className="stephead">
              <strong>{i + 1}. {STEP_TYPES[op.type]?.label}</strong>
              <span className="spacer" />
              <button className="btn ghost" disabled={i === 0} onClick={() => move(i, -1)} title="Move up">↑</button>
              <button className="btn ghost" disabled={i === ops.length - 1} onClick={() => move(i, 1)} title="Move down">↓</button>
              <button className="btn ghost danger" onClick={() => setOps(ops.filter((_, j) => j !== i))} title="Remove step">✕</button>
            </div>
            <Fields step={op} set={(p) => patch(i, p)} cols={columnsBefore(originalColumns, ops, i)} />
            {result && <div className="result">{result.note} <span className="muted">· {result.rows_before.toLocaleString()} → {result.rows_after.toLocaleString()} rows</span></div>}
          </div>
        );
      })}
      <div className="picker">
        <div className="muted small">{ops.length ? 'Add another step' : 'Choose what you want to do'}</div>
        <div className="pickgrid">
          {Object.entries(STEP_TYPES).map(([k, v]) => (
            <button key={k} className="pick" onClick={() => setOps([...ops, { type: k, ...v.init() }])}>
              <strong>{v.label}</strong><span className="muted small">{v.desc}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
