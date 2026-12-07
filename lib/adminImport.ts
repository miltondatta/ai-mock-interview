// Shared (client + server) rules for the admin Bulk User Import (M3).
// The browser uses them for the wizard preview; the API route runs them again
// on submit, so the server never trusts the client's classification.

export const IMPORT_MAX_ROWS = 10_000;
export const IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB - parsed in the browser, rows sent as JSON
export const INVITATION_EXPIRY_DAYS = 7;

export type ImportField = "fullName" | "email" | "phone" | "role";

// Only fields backed by existing data structures. Organization, department and
// subscription plan are not importable: there is no organization model yet
// (M4) and plans are chosen by users through Clerk Billing.
export const IMPORT_FIELDS: { key: ImportField; label: string; required: boolean; aliases: string[] }[] = [
  { key: "fullName", label: "Full Name", required: true, aliases: ["full name", "name", "fullname", "user name", "candidate name"] },
  { key: "email", label: "Email Address", required: true, aliases: ["email address", "email", "e-mail", "mail", "email id"] },
  { key: "phone", label: "Phone Number", required: false, aliases: ["phone number", "phone", "mobile", "mobile number", "telephone", "contact number"] },
  { key: "role", label: "Role", required: false, aliases: ["role", "user role"] },
];

export const SUPPORTED_ROLES = ["Candidate"];

export const TEMPLATE_ROWS = [
  ["Full Name", "Email Address", "Phone Number", "Role"],
  ["Jordan Avery", "jordan.avery@example.com", "+1 555 010 1001", "Candidate"],
];

export type ColumnMapping = Record<number, ImportField | "">; // source column index -> field

export function autoMapColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<ImportField>();
  headers.forEach((h, i) => {
    const norm = h.trim().toLowerCase().replace(/[_\s]+/g, " ");
    const field = IMPORT_FIELDS.find((f) => !used.has(f.key) && f.aliases.includes(norm));
    mapping[i] = field ? field.key : "";
    if (field) used.add(field.key);
  });
  return mapping;
}

export function missingRequiredFields(mapping: ColumnMapping) {
  const mapped = new Set(Object.values(mapping).filter(Boolean));
  return IMPORT_FIELDS.filter((f) => f.required && !mapped.has(f.key));
}

export type ImportRecord = {
  rowNumber: number; // spreadsheet row (header is row 1)
  fullName: string;
  email: string;
  phone: string;
  role: string;
};

export function extractRecords(rows: string[][], mapping: ColumnMapping): ImportRecord[] {
  const col = (field: ImportField) => {
    const entry = Object.entries(mapping).find(([, f]) => f === field);
    return entry ? Number(entry[0]) : -1;
  };
  const idx = { fullName: col("fullName"), email: col("email"), phone: col("phone"), role: col("role") };
  const records: ImportRecord[] = [];
  rows.forEach((r, i) => {
    const get = (c: number) => (c >= 0 ? (r[c] ?? "").trim() : "");
    const rec = {
      rowNumber: i + 2,
      fullName: get(idx.fullName).replace(/\s+/g, " "),
      email: get(idx.email),
      phone: get(idx.phone),
      role: get(idx.role),
    };
    // Completely blank rows are spacing, not records.
    if (rec.fullName || rec.email || rec.phone || rec.role) records.push(rec);
  });
  return records;
}

const EMAIL_RE = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]{2,}$/;
const PHONE_RE = /^[+()\d\s.\-/]{5,30}$/;

export function isValidEmail(email: string) {
  return EMAIL_RE.test(email) && email.length <= 254;
}

// Returns every problem with a record (empty = valid).
export function recordProblems(r: ImportRecord): string[] {
  const problems: string[] = [];
  if (!r.fullName) problems.push("Missing full name");
  else if (r.fullName.length > 120) problems.push("Full name is longer than 120 characters");
  if (!r.email) problems.push("Missing email address");
  else if (!isValidEmail(r.email)) problems.push("Invalid email format");
  if (r.phone && !PHONE_RE.test(r.phone)) problems.push("Invalid phone number");
  if (r.role && !SUPPORTED_ROLES.some((x) => x.toLowerCase() === r.role.toLowerCase())) {
    problems.push(`Unsupported role "${r.role.slice(0, 40)}" (only Candidate is available)`);
  }
  return problems;
}

export type ImportStatus = "valid" | "invalid" | "duplicate" | "existing";

export type ClassifiedRecord = ImportRecord & {
  status: ImportStatus;
  reason: string | null;
  existingUserId?: string | null;
};

export type ExistingLookup = {
  users: Record<string, { id: string; name: string | null }>; // lowercased email
  pendingInvitations: Record<string, string>; // lowercased email -> Clerk invitation id
};

export function classifyRecords(records: ImportRecord[], existing: ExistingLookup | null): ClassifiedRecord[] {
  const firstRowForEmail = new Map<string, number>();
  return records.map((r) => {
    const problems = recordProblems(r);
    if (problems.length > 0) return { ...r, status: "invalid", reason: problems.join("; ") };
    const key = r.email.toLowerCase();
    const first = firstRowForEmail.get(key);
    if (first !== undefined) return { ...r, status: "duplicate", reason: `Duplicate of row ${first} in this file` };
    firstRowForEmail.set(key, r.rowNumber);
    if (existing?.users[key]) {
      return { ...r, status: "existing", reason: "Existing VivaLoops account", existingUserId: existing.users[key].id };
    }
    if (existing?.pendingInvitations[key]) {
      return { ...r, status: "existing", reason: "A pending invitation already exists for this email" };
    }
    return { ...r, status: "valid", reason: null };
  });
}

export function countClassified(rows: ClassifiedRecord[]) {
  const c = { total: rows.length, valid: 0, invalid: 0, duplicate: 0, existing: 0 };
  rows.forEach((r) => {
    c[r.status] += 1;
  });
  return c;
}
