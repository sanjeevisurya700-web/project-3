const Stat = ({ label, value, warn }) => (
  <div className={`stat ${warn ? 'warn' : ''}`}><div className="statv">{value.toLocaleString()}</div><div className="muted">{label}</div></div>
);

export default function Profile({ profile }) {
  return (
    <>
      <div className="stats">
        <Stat label="Rows" value={profile.rows} />
        <Stat label="Columns" value={profile.columns} />
        <Stat label="Empty cells" value={profile.null_cells} warn={profile.null_cells > 0} />
        <Stat label="Rows with empty cells" value={profile.rows_with_nulls} warn={profile.rows_with_nulls > 0} />
        <Stat label="Duplicate rows" value={profile.duplicate_rows} warn={profile.duplicate_rows > 0} />
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Column</th><th>Type</th><th className="num">Empty</th><th className="num">Unique</th><th>Range / samples</th></tr></thead>
          <tbody>
            {profile.column_info.map((c) => (
              <tr key={c.name}>
                <td><strong>{c.name}</strong></td>
                <td>
                  {c.type}
                  {c.suggested_type && <span className="tag" title="Most values look like this type. Use a Convert type step.">looks like {c.suggested_type}</span>}
                </td>
                <td className="num">
                  {c.nulls ? <span className="warntext">{c.nulls.toLocaleString()} ({c.null_pct}%)</span> : '0'}
                </td>
                <td className="num">{c.unique.toLocaleString()}</td>
                <td className="muted">
                  {c.min !== undefined ? `${c.min} – ${c.max} (avg ${c.mean})` : c.sample.join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
