import { Handle, Position } from '@xyflow/react';
import { AlertTriangle, Plus } from 'lucide-react';
import { ICONS } from './icons.jsx';
import { STEP_TYPES, summary } from './steps.jsx';

const n = (x) => (x ?? 0).toLocaleString();

function Badge({ stat, error, orphan }) {
  if (error) return <span className="nbadge bad" title={error}><AlertTriangle size={12} /> Fix</span>;
  if (orphan) return <span className="nbadge warn">Not connected</span>;
  if (!stat) return null;
  if (stat.delta) return <span className={`nbadge ${stat.delta < 0 ? 'neg' : 'pos'}`}>{stat.delta > 0 ? '+' : '−'}{n(Math.abs(stat.delta))}</span>;
  return <span className="nbadge">{n(stat.rows)} rows</span>;
}

function Card({ id, selected, cat, icon, title, text, data, dark, noTarget, noSource }) {
  const Icon = ICONS[icon];
  return (
    <div className={`ncard cat-${cat} ${selected ? 'selected' : ''} ${data.error ? 'errored' : ''} ${dark ? 'dark' : ''}`}>
      {!noTarget && <Handle type="target" position={Position.Left} />}
      <span className="nicon">{Icon && <Icon size={20} strokeWidth={1.9} />}</span>
      <span className="ntext"><strong>{title}</strong><span className="nsub">{text}</span></span>
      <Badge stat={data.stat} error={data.error} orphan={data.orphan} />
      {!noSource && <Handle type="source" position={Position.Right} />}
      {!noSource && (
        <button className="nplus nodrag nopan" title="Add a step after this" aria-label="Add a step after this" onClick={(e) => { e.stopPropagation(); data.onAdd(id); }}>
          <Plus size={14} />
        </button>
      )}
    </div>
  );
}

export const SourceNode = ({ id, data, selected }) => (
  <Card id={id} data={data} selected={selected} cat="source" icon="source" title="Your file" text={data.fileName} noTarget />
);

export const StepNode = ({ id, data, selected }) => {
  const p = data.params;
  const meta = STEP_TYPES[p.type];
  return <Card id={id} data={data} selected={selected} cat={meta.cat} icon={p.type} title={meta.label} text={summary(p) || 'Click to set up'} />;
};

export const OutputNode = ({ id, data, selected }) => (
  <Card id={id} data={data} selected={selected} cat="output" icon="output" title="Download" text="CSV or Excel" dark noSource />
);

export const nodeTypes = { source: SourceNode, step: StepNode, output: OutputNode };
