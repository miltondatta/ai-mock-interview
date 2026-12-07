// Client-safe organization constants and validation (M4). Kept in sync with
// convex/adminOrganizations.ts, which re-validates every write.

export const ORGANIZATION_TYPES = [
  "Corporate",
  "University",
  "Educational Institution",
  "Training Institute",
  "Recruitment Agency",
  "Other",
] as const;

export const ORGANIZATION_STATUSES = ["Active", "Pending", "Suspended", "Archived"] as const;

export const ORG_CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
export const ORG_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const ORG_LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const ORG_LOGO_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export type OrganizationFormValues = {
  name: string;
  code: string;
  type: string;
  description: string;
  website: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  addressLine: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  status: string;
};

export const EMPTY_ORGANIZATION: OrganizationFormValues = {
  name: "",
  code: "",
  type: "",
  description: "",
  website: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  addressLine: "",
  city: "",
  state: "",
  country: "",
  postalCode: "",
  status: "Active",
};

export function validateOrganization(v: OrganizationFormValues) {
  const e: Partial<Record<keyof OrganizationFormValues, string>> = {};
  if (!v.name.trim()) e.name = "Organization name is required.";
  const code = v.code.trim();
  if (!code) e.code = "Organization code is required.";
  else if (!ORG_CODE_RE.test(code)) e.code = "Use 2–30 uppercase letters, numbers and dashes.";
  if (!v.type) e.type = "Select an organization type.";
  if (!v.contactName.trim()) e.contactName = "Contact person is required.";
  if (!v.contactEmail.trim()) e.contactEmail = "Official email is required.";
  else if (!ORG_EMAIL_RE.test(v.contactEmail.trim())) e.contactEmail = "Enter a valid email address.";
  if (v.website.trim() && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(v.website.trim())) {
    e.website = "Enter a full URL starting with http:// or https://.";
  }
  return e;
}

export type AdminOrganization = {
  _id: string;
  name: string;
  code: string;
  type: string;
  description: string | null;
  website: string | null;
  logoUrl: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  status: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  memberCount: number;
  departmentCount: number;
  teamCount?: number;
};

export function formatOrganizationAddress(o: Pick<AdminOrganization, "addressLine" | "city" | "state" | "country" | "postalCode">) {
  const cityLine = [o.city, o.state].filter(Boolean).join(", ");
  return [o.addressLine, [cityLine, o.postalCode].filter(Boolean).join(" "), o.country].filter(Boolean).join(", ");
}
