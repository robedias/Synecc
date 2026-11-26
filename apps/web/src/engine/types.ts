/**
 * Types of the standard CRUD engine (catalogue M01.4). An EntityDef describes one record type once;
 * the data grid, the filter panel, the record drawer and CSV export are all driven from it.
 */

export type FieldType = "text" | "number" | "select" | "multiselect" | "date" | "cidr" | "email" | "textarea" | "password";

/** How a field can be filtered in the advanced filter panel. */
export type FilterKind = "text" | "select" | "range" | "date";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: readonly string[];
  /** multiselect: label shown for each option value (the value list is stored as "a, b, c"). */
  optionLabels?: Readonly<Record<string, string>>;
  required?: boolean;
  /** Shown as a grid column (default true). */
  inGrid?: boolean;
  /** Advanced filter control; omitted = not in the advanced filter panel. */
  filter?: FilterKind;
  mono?: boolean;
  /** Unit appended in the grid, for example "%". */
  unit?: string;
  help?: string;
  /** Shown in the form but never edited or sent (for example a computed count). */
  readOnly?: boolean;
}

/** Every record has an opaque string id (never a sequential number in routes, AGENTS.md pillar 3). */
export type Row = { id: string } & Record<string, string | number | undefined>;

export interface EntityDef {
  id: string;
  singular: string;
  plural: string;
  fields: readonly FieldDef[];
  /** Platform data is read-only in v1: no add, edit or delete, whatever the user's role. */
  readOnly?: boolean;
  /** Why the records are read-only, shown in the drawer. */
  readOnlyReason?: string;
  /** Field used by the "Change status" bulk action. */
  statusField?: string;
  titleOf(row: Row): string;
  /** Plain-language consequence shown in the delete confirmation. */
  impactOf?(rows: readonly Row[]): string;
  blank(): Omit<Row, "id">;
  /** Rows are scoped to the customer selected in the top bar. */
  customerScoped?: boolean;
}
