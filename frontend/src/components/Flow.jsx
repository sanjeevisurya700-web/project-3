import { useState } from 'react';
import { STEP_TYPES, summary } from './steps.jsx';

const n = (x) => (x ?? 0).toLocaleString();

function Palette({ onPick, onClose }) {
  return (
    <div className="palette">
      <div className="palettehead"><strong>Add a step</strong><button className="btn ghost" onClick={onClose}>Cancel</button></div>
      <div className="palettegrid">
        {Object.entries(STEP_TYPES).map(([k, v]) => (
          <button key={k} className={`pick cat-${v.cat}`} onClick={() => onPick(k)}>
            <span className="nodeicon">{v.icon}</span>
            <span><strong>{v.label}</strong><span className="muted small block">{v.desc}</span></span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The line between two nodes: shows how many rows flow through it, and a + to insert a step. */
function Connector({ rows, open, onToggle, onPick }) {
  return (
    <div className="connector">
      <div className="wire" />
      <div className="wirelabel">{rows !== undefined && <span className="muted small">{n(rows)} rows</span>}</div>
      <button className={`plus ${open ? 'open' : ''}`} aria-label="Add a step here" title="Add a step here" onClick={onToggle}>{open ? '×' : '+'}</button>
      <div className="wire" />
      {open && <Palette onPick={onPick} onClose={onToggle} />}
    </div>
  );
}

function Node({ icon, cls, title, text, selected, onClick, badge, warn }) {
  return (
    <button className={`node ${cls} ${selected ? 'selected' : ''} ${warn ? 'haswarn' : ''}`} onClick={onClick} aria-pressed={selected}>
      <span className="nodeicon">{icon}</span>
      <span className="nodetext"><strong>{title}</strong><span className="muted small block ellipsis">{text}</span></span>
      {warn ? <span className="badge warn" title="This step needs attention">!</span> : badge}
    </button>
  );
}

export default function Flow({ fileName, sourceRows, ops, rowsAfter, errorIndex, selected, onSelect, onInsert }) {
  const [adding, setAdding] = useState(null); // connector index whose palette is open
  const toggle = (i) => setAdding((a) => (a === i ? null : i));
  const pick = (i, type) => { setAdding(null); onInsert(i, type); };

  return (
    <div className="flow">
      <Node icon="📄" cls="cat-source" title="Your file" text={`${fileName} · ${n(sourceRows)} rows`} selected={selected === 'source'} onClick={() => onSelect('source')} />
      {ops.map((op, i) => {
        const meta = STEP_TYPES[op.type] ?? { icon: '?', label: op.type, cat: 'transform' };
        const before = i === 0 ? sourceRows : rowsAfter[i - 1];
        const delta = rowsAfter[i] !== undefined && before !== undefined ? rowsAfter[i] - before : 0;
        return (
          <div key={i} className="flowitem">
            <Connector rows={before} open={adding === i} onToggle={() => toggle(i)} onPick={(t) => pick(i, t)} />
            <Node
              icon={meta.icon} cls={`cat-${meta.cat}`} title={meta.label} text={summary(op) || 'Click to set up'}
              selected={selected === i} onClick={() => onSelect(i)} warn={errorIndex === i}
              badge={delta !== 0 && <span className={`badge ${delta < 0 ? 'neg' : 'pos'}`}>{delta > 0 ? '+' : '−'}{n(Math.abs(delta))}</span>}
            />
          </div>
        );
      })}
      <Connector rows={ops.length ? rowsAfter[ops.length - 1] : sourceRows} open={adding === ops.length} onToggle={() => toggle(ops.length)} onPick={(t) => pick(ops.length, t)} />
      <Node icon="📥" cls="cat-output" title="Cleaned file" text="Download as CSV or Excel" selected={selected === 'output'} onClick={() => onSelect('output')} />
      {ops.length === 0 && <p className="flowhint">Click the <b>+</b> to add your first step, or open “Your file” for suggestions.</p>}
    </div>
  );
}
