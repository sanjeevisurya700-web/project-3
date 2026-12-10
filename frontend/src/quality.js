/** 0–100 data-quality score from an engine profile: blanks, duplicates and mis-typed columns cost points. */
export function qualityScore(p) {
  if (!p || !p.rows || !p.columns) return 100;
  const blank = p.null_cells / (p.rows * p.columns);
  const dup = p.duplicate_rows / p.rows;
  const mistyped = p.column_info.filter((c) => c.suggested_type).length / p.columns;
  const penalty = Math.min(40, blank * 200) + Math.min(30, dup * 200) + Math.min(20, mistyped * 40);
  return Math.max(0, Math.round(100 - penalty));
}

export function qualityLabel(score) {
  if (score >= 90) return ['Excellent', 'good'];
  if (score >= 70) return ['Good', 'ok'];
  if (score >= 50) return ['Needs work', 'warn'];
  return ['Poor', 'bad'];
}
