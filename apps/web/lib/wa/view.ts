/** Where a "View" button's code leads (`wa_open_view`). */
export type OpenView = { template: string | null; about: string | null } & (
  { state: 'resident'; token: string } | { state: 'staff'; role: 'owner' | 'warden' }
);

export function viewPath(v: OpenView): string {
  if (v.state === 'resident') {
    const page = `/t/${v.token}`;
    switch (v.template) {
      case 'payment_approved':
        return `${page}/receipt/${v.about}`;
      case 'rent_due':
      case 'bill_updated':
      case 'cash_to_confirm':
      case 'cash_rest_due':
      case 'cash_approved':
      case 'proof_again':
        return `${page}#b-${v.about}`;
      default:
        return page;
    }
  }
  switch (v.template) {
    case 'payment_to_check':
    case 'cash_wrong':
    case 'flag_reply':
      return `/owner/rent/${v.about}`;
    case 'payment_flagged':
    case 'cash_claimed':
      return `/warden/cash#b-${v.about}`;
    case 'new_tenant':
      return `/owner/approvals/${v.about}`;
    case 'complaint_new':
    case 'complaint_late':
      return `/${v.role}/complaints?open=${v.about}`;
    default:
      return `/${v.role}`;
  }
}
