/** The label's page (FR-9.10). Label ids contain ":", so encode them. */
export const labelPath = (labelId: string) => `/labels/${encodeURIComponent(labelId)}`;
