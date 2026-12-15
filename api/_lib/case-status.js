// Case status vocabulary, shared by the API, the sync, the verifier and the React UI so the
// literal strings live in exactly one place.
//
// `active` and `inactive` mirror APHIS's own Status column. `withdrawn` is the tracker's: APHIS
// has listed a case and then dropped it from ExportToCSV. Those are kept -- removing a confirmed
// case is a person's call, and a silent delete is indistinguishable from the sync losing a row --
// but they must not be counted, or the tracker overstates the public case count.
export const ACTIVE = 'active';
export const INACTIVE = 'inactive';
export const WITHDRAWN = 'withdrawn';

// A case APHIS still stands behind. Everything user-facing counts these and only these.
export const isCounted = (c) => c.status !== WITHDRAWN;
export const isActive = (c) => c.status === ACTIVE;
