import { ArrowLeftRight, Columns3, Copy, Download, Eraser, FileSpreadsheet, Filter, PaintBucket, Pencil, Type } from 'lucide-react';

export const ICONS = {
  source: FileSpreadsheet, output: Download,
  remove_duplicates: Copy, drop_nulls: Eraser, fill_nulls: PaintBucket,
  filter: Filter, convert_type: ArrowLeftRight, format_text: Type,
  drop_columns: Columns3, rename_column: Pencil,
};

export const OUTPUT_META = { label: 'Download file', desc: 'Save the data as CSV or Excel', cat: 'output' };
export const metaOf = (type) => (type === 'output' ? OUTPUT_META : null);
