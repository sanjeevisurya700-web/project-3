/** Spreadsheet-style table. Pass onSort to make headers clickable; `total` is the number of matching rows. */
export default function DataTable({ columns, rows, page, pageSize, total, onPage, hidePager, sortBy, sortDir, onSort }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  return (
    <>
      <div className="tablewrap sheet">
        <table>
          <thead>
            <tr>
              <th className="rownum">#</th>
              {columns.map((c) => (
                <th key={c.name} className={onSort ? 'sortable' : ''} onClick={onSort ? () => onSort(c.name) : undefined} aria-sort={sortBy === c.name ? (sortDir === 'desc' ? 'descending' : 'ascending') : undefined}>
                  {c.name}{sortBy === c.name && <span className="arrow">{sortDir === 'desc' ? ' ▼' : ' ▲'}</span>}
                  <small>{c.type}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="rownum">{from + i}</td>
                {columns.map((c) => {
                  const v = r[c.name];
                  return v === null || v === undefined || v === ''
                    ? <td key={c.name} className="null">blank</td>
                    : <td key={c.name} className={c.type === 'integer' || c.type === 'float' ? 'num' : ''}>{String(v)}</td>;
                })}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={columns.length + 1} className="muted center">No rows</td></tr>}
          </tbody>
        </table>
      </div>
      {!hidePager && (
        <div className="pager">
          <span className="muted">{total ? `Rows ${from.toLocaleString()}–${Math.min(page * pageSize, total).toLocaleString()} of ${total.toLocaleString()}` : '0 rows'}</span>
          <span className="spacer" />
          <button className="btn ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
          <span>Page {page} / {pages}</span>
          <button className="btn ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
        </div>
      )}
    </>
  );
}
