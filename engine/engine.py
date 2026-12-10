"""Data engine: profiling, cleaning, filtering, transforming and exporting tabular files.

Protocol: `python engine.py` reads one JSON request from stdin and writes one JSON
response to stdout. Errors are reported as {"error": "..."} with exit code 1.

Request:
  action     "preview" | "export"
  path       file to read (.csv / .xlsx / .xls)
  ops        ordered list of cleaning operations (may be empty)
  page, page_size            (preview)
  out_path, format           (export; format = csv | xlsx)
"""
import json
import os
import sys
import warnings

import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")


class EngineError(Exception):
    pass


# --------------------------------------------------------------------------- IO

def load(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == ".csv":
        try:
            df = pd.read_csv(path, encoding="utf-8-sig")
        except UnicodeDecodeError:
            df = pd.read_csv(path, encoding="latin-1")
    elif ext in (".xlsx", ".xls"):
        df = pd.read_excel(path)
    else:
        raise EngineError(f"Unsupported file type '{ext}'. Upload a CSV or Excel file.")
    df.columns = [str(c).strip() for c in df.columns]
    if df.columns.duplicated().any():
        seen, cols = {}, []
        for c in df.columns:
            seen[c] = seen.get(c, -1) + 1
            cols.append(c if seen[c] == 0 else f"{c}.{seen[c]}")
        df.columns = cols
    # whitespace-only strings are really empty cells
    for c in df.columns:
        if df[c].dtype == object or pd.api.types.is_string_dtype(df[c]):
            df[c] = df[c].replace(r"^\s*$", np.nan, regex=True)
    return df


def to_records(df):
    return json.loads(df.to_json(orient="records", date_format="iso", default_handler=str))


# ------------------------------------------------------------------- profiling

def kind(s):
    if pd.api.types.is_bool_dtype(s):
        return "boolean"
    if pd.api.types.is_integer_dtype(s):
        return "integer"
    if pd.api.types.is_float_dtype(s):
        return "float"
    if pd.api.types.is_datetime64_any_dtype(s):
        return "datetime"
    return "text"


def suggest_type(s):
    """For text columns, guess whether they would convert cleanly to another type."""
    nn = s.dropna().astype("string")
    if nn.empty:
        return None
    nn = nn.head(1000)
    num = pd.to_numeric(nn.str.replace(r"[,$€£₹%\s]", "", regex=True), errors="coerce")
    if num.notna().mean() >= 0.95:
        return "integer" if (num.dropna() % 1 == 0).all() else "float"
    if nn.str.lower().isin(["true", "false", "yes", "no", "y", "n", "t", "f"]).mean() >= 0.95:
        return "boolean"
    if nn.str.contains(r"\d", regex=True).mean() >= 0.95 and nn.str.contains(r"[-/:]", regex=True).mean() >= 0.95:
        if pd.to_datetime(nn, errors="coerce").notna().mean() >= 0.95:
            return "datetime"
    return None


def profile(df):
    n = len(df)
    cols = []
    for c in df.columns:
        s = df[c]
        k = kind(s)
        nulls = int(s.isna().sum())
        info = {
            "name": c,
            "type": k,
            "nulls": nulls,
            "null_pct": round(100 * nulls / n, 1) if n else 0.0,
            "unique": int(s.nunique(dropna=True)),
            "sample": [str(v) for v in s.dropna().head(3).tolist()],
        }
        if k in ("integer", "float") and nulls < n:
            info.update(min=float(s.min()), max=float(s.max()), mean=round(float(s.mean()), 4))
        elif k == "text":
            info["suggested_type"] = suggest_type(s)
        cols.append(info)
    dup = int(df.duplicated().sum()) if n else 0
    return {
        "rows": n,
        "columns": len(df.columns),
        "null_cells": int(df.isna().sum().sum()),
        "rows_with_nulls": int(df.isna().any(axis=1).sum()),
        "duplicate_rows": dup,
        "memory_kb": round(float(df.memory_usage(deep=True).sum()) / 1024, 1),
        "column_info": cols,
    }


# ------------------------------------------------------------------ operations

def need_cols(df, columns):
    columns = columns or []
    missing = [c for c in columns if c not in df.columns]
    if missing:
        raise EngineError(f"Column not found: {', '.join(missing)}")
    return columns


def need_col(df, name):
    if not name:
        raise EngineError("Choose a column.")
    need_cols(df, [name])
    return name


def op_remove_duplicates(df, op):
    subset = need_cols(df, op.get("columns")) or None
    keep = {"first": "first", "last": "last", "none": False}.get(op.get("keep", "first"))
    if keep is None:
        raise EngineError("keep must be first, last or none.")
    out = df.drop_duplicates(subset=subset, keep=keep)
    return out, f"Removed {len(df) - len(out)} duplicate rows"


def op_drop_nulls(df, op):
    subset = need_cols(df, op.get("columns")) or None
    how = op.get("how", "any")
    if how not in ("any", "all"):
        raise EngineError("how must be any or all.")
    out = df.dropna(how=how, subset=subset)
    return out, f"Dropped {len(df) - len(out)} rows with missing values"


def op_fill_nulls(df, op):
    columns = need_cols(df, op.get("columns")) or list(df.columns)
    strategy = op.get("strategy", "constant")
    df = df.copy()
    filled, skipped = 0, []
    for c in columns:
        s = df[c]
        before = int(s.isna().sum())
        if before == 0:
            continue
        numeric = pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s)
        if strategy in ("mean", "median"):
            if not numeric:
                skipped.append(c)
                continue
            f = s.astype("float64")
            df[c] = f.fillna(f.mean() if strategy == "mean" else f.median())
        elif strategy == "mode":
            m = s.mode(dropna=True)
            if m.empty:
                continue
            df[c] = s.fillna(m.iloc[0])
        elif strategy == "constant":
            v = op.get("value")
            if v is None or v == "":
                raise EngineError("Provide a value to fill with.")
            if numeric:
                try:
                    v = float(v)
                except ValueError:
                    raise EngineError(f"'{v}' is not a number, but column '{c}' is numeric.")
                if pd.api.types.is_integer_dtype(s) and v.is_integer():
                    v = int(v)
                else:
                    s = s.astype("float64")
            df[c] = s.fillna(v)
        elif strategy in ("ffill", "bfill"):
            df[c] = getattr(s, strategy)()
        else:
            raise EngineError(f"Unknown fill strategy '{strategy}'.")
        filled += before - int(df[c].isna().sum())
    note = f"Filled {filled} missing cells ({strategy})"
    if skipped:
        note += f"; skipped non-numeric: {', '.join(skipped)}"
    return df, note


def _cond_mask(df, cond):
    col = need_col(df, cond.get("column"))
    s, o, v = df[col], cond.get("operator"), cond.get("value")
    if o == "is_null":
        return s.isna()
    if o == "not_null":
        return s.notna()
    if v is None or v == "":
        raise EngineError(f"Provide a value for the filter on '{col}'.")
    numeric = pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s)
    dt = pd.api.types.is_datetime64_any_dtype(s)

    def coerce(x):
        try:
            if numeric:
                return float(x)
            if dt:
                return pd.to_datetime(x)
        except Exception:
            raise EngineError(f"'{x}' is not a valid value for column '{col}' ({kind(s)}).")
        return str(x)

    if o in ("contains", "not_contains", "starts_with", "ends_with"):
        t = s.astype("string").str
        m = {"contains": lambda: t.contains(str(v), case=False, regex=False),
             "not_contains": lambda: ~t.contains(str(v), case=False, regex=False),
             "starts_with": lambda: t.lower().str.startswith(str(v).lower()),
             "ends_with": lambda: t.lower().str.endswith(str(v).lower())}[o]()
        return m.fillna(o == "not_contains")
    if o == "in":
        return s.isin([coerce(x.strip()) for x in str(v).split(",")])
    cmp = {"eq": "__eq__", "ne": "__ne__", "gt": "__gt__", "gte": "__ge__", "lt": "__lt__", "lte": "__le__"}
    if o not in cmp:
        raise EngineError(f"Unknown filter operator '{o}'.")
    val = coerce(v)
    if not (numeric or dt) and o in ("eq", "ne"):
        # text equality is case-insensitive and ignores surrounding spaces
        a = s.astype("string").str.strip().str.lower()
        val = str(val).strip().lower()
        m = a == val if o == "eq" else (a != val)
    else:
        m = getattr(s, cmp[o])(val)
    return pd.Series(m, index=df.index).fillna(False).astype(bool)


def op_filter(df, op):
    conds = op.get("conditions") or []
    if not conds:
        raise EngineError("Add at least one condition.")
    masks = [_cond_mask(df, c).fillna(False).astype(bool) for c in conds]
    m = masks[0]
    for x in masks[1:]:
        m = (m | x) if op.get("logic") == "or" else (m & x)
    out = df[m]
    return out, f"Kept {len(out)} of {len(df)} rows"


_BOOL = {"true": True, "yes": True, "y": True, "t": True, "1": True,
         "false": False, "no": False, "n": False, "f": False, "0": False}


def op_convert_type(df, op):
    col = need_col(df, op.get("column"))
    to = op.get("to")
    s = df[col]
    df = df.copy()
    if to in ("integer", "float"):
        txt = s.astype("string").str.replace(r"[,$€£₹%\s]", "", regex=True) if not pd.api.types.is_numeric_dtype(s) else s
        n = pd.to_numeric(txt, errors="coerce")
        if to == "integer":
            n = n.where(n % 1 == 0)
            out = n.astype("Int64")
        else:
            out = n.astype("float64")
    elif to == "string":
        out = s.astype("string")
    elif to == "datetime":
        out = pd.to_datetime(s, errors="coerce", format=op.get("format") or None, dayfirst=bool(op.get("dayfirst")))
    elif to == "boolean":
        out = s.astype("string").str.strip().str.lower().map(_BOOL).astype("boolean")
    else:
        raise EngineError(f"Unknown target type '{to}'.")
    failed = int((s.notna() & out.isna()).sum())
    df[col] = out
    note = f"Converted '{col}' to {to}"
    if failed:
        note += f" ({failed} values could not be converted and became empty)"
    return df, note


def op_format_text(df, op):
    col = need_col(df, op.get("column"))
    a = op.get("action")
    df = df.copy()
    if a == "format_date":
        fmt = op.get("format") or "%Y-%m-%d"
        d = df[col] if pd.api.types.is_datetime64_any_dtype(df[col]) else pd.to_datetime(df[col], errors="coerce")
        df[col] = d.dt.strftime(fmt)
        return df, f"Formatted dates in '{col}' as {fmt}"
    t = df[col].astype("string").str
    f = {"trim": lambda: t.strip().str.replace(r"\s+", " ", regex=True),
         "lower": lambda: t.lower(), "upper": lambda: t.upper(), "title": lambda: t.title(),
         "remove_special": lambda: t.replace(r"[^\w\s]", "", regex=True)}.get(a)
    if not f:
        raise EngineError(f"Unknown text action '{a}'.")
    df[col] = f()
    return df, f"Applied {a} to '{col}'"


def op_drop_columns(df, op):
    cols = need_cols(df, op.get("columns"))
    if not cols:
        raise EngineError("Choose at least one column.")
    return df.drop(columns=cols), f"Dropped columns: {', '.join(cols)}"


def op_rename_column(df, op):
    col = need_col(df, op.get("column"))
    new = (op.get("new_name") or "").strip()
    if not new:
        raise EngineError("Enter a new column name.")
    if new != col and new in df.columns:
        raise EngineError(f"A column named '{new}' already exists.")
    return df.rename(columns={col: new}), f"Renamed '{col}' to '{new}'"


OPS = {
    "remove_duplicates": op_remove_duplicates,
    "drop_nulls": op_drop_nulls,
    "fill_nulls": op_fill_nulls,
    "filter": op_filter,
    "convert_type": op_convert_type,
    "format_text": op_format_text,
    "drop_columns": op_drop_columns,
    "rename_column": op_rename_column,
}


def apply_ops(df, ops):
    log = []
    for i, op in enumerate(ops or []):
        fn = OPS.get(op.get("type"))
        if not fn:
            raise EngineError(f"Step {i + 1}: unknown operation '{op.get('type')}'.")
        before = len(df)
        try:
            df, note = fn(df, op)
        except EngineError as e:
            raise EngineError(f"Step {i + 1} ({op.get('type')}): {e}")
        log.append({"step": i + 1, "type": op["type"], "note": note,
                    "rows_before": before, "rows_after": len(df)})
    return df, log


# --------------------------------------------------------------------- actions

def view_of(df, req):
    """Search and sort for the on-screen table only. These never change the cleaned data."""
    search = str(req.get("search") or "").strip()[:100]
    if search and len(df):
        hit = df.astype("string").apply(lambda s: s.str.contains(search, case=False, regex=False, na=False)).any(axis=1)
        df = df[hit]
    by = req.get("sort_by")
    if by in df.columns:
        asc = req.get("sort_dir") != "desc"
        try:
            df = df.sort_values(by, ascending=asc, na_position="last", kind="stable")
        except TypeError:  # mixed types in one column
            key = "__sortkey__"
            df = df.assign(**{key: df[by].astype("string")}).sort_values(key, ascending=asc, na_position="last", kind="stable").drop(columns=key)
    return df


def do_preview(req):
    original = load(req["path"])
    df, log = apply_ops(original, req.get("ops"))
    shown = view_of(df, req)
    page = max(int(req.get("page", 1)), 1)
    size = min(max(int(req.get("page_size", 50)), 1), 500)
    chunk = shown.iloc[(page - 1) * size: page * size]
    return {
        "columns": [{"name": c, "type": kind(df[c])} for c in df.columns],
        "rows": to_records(chunk),
        "total_rows": len(df),
        "matched_rows": len(shown),
        "page": page,
        "page_size": size,
        "original_rows": len(original),
        "original_columns": len(original.columns),
        "profile": profile(df),
        "log": log,
    }


def do_export(req):
    df, log = apply_ops(load(req["path"]), req.get("ops"))
    fmt, out = req.get("format", "csv"), req["out_path"]
    if fmt == "csv":
        df.to_csv(out, index=False, encoding="utf-8-sig")
    elif fmt == "xlsx":
        df.to_excel(out, index=False, engine="openpyxl")
    else:
        raise EngineError("format must be csv or xlsx.")
    return {"rows": len(df), "columns": len(df.columns), "log": log}


ACTIONS = {"preview": do_preview, "export": do_export}


def main():
    try:
        req = json.loads(sys.stdin.read())
        fn = ACTIONS.get(req.get("action"))
        if not fn:
            raise EngineError(f"Unknown action '{req.get('action')}'.")
        sys.stdout.write(json.dumps(fn(req)))
    except EngineError as e:
        sys.stdout.write(json.dumps({"error": str(e)}))
        sys.exit(1)
    except Exception as e:  # unreadable file, corrupt Excel, etc.
        sys.stdout.write(json.dumps({"error": f"{type(e).__name__}: {e}"}))
        sys.exit(1)


if __name__ == "__main__":
    main()
