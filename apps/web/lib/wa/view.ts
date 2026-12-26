/** Where a "View" button's code leads (`wa_open_view`). */
export type OpenView = { template: string | null; about: string | null } & (
  { state: 'resident'; token: string } | { state: 'staff'; role: 'owner' | 'warden' }
);

export function viewPath(v: OpenView): string {
  if (v.state === 'resident') {
    const page = `/t/${v.token}`;
    switch (v.template) {
      case 'rent_due':
        return `${page}#b-${v.about}`;
      case 'payment_approved':
        return `${page}/receipt/${v.about}`;
      case 'payment_sent_back':
        return `${page}?pay=1#pay`;
      default:
        return page;
    }
  }
  switch (v.template) {
    case 'proof_approval':
      return `/owner/rent#p-${v.about}`;
    case 'new_tenant':
      return `/owner/approvals/${v.about}`;
    case 'cash_sent_back':
      return `/warden/cash#p-${v.about}`;
    case 'complaint_new':
    case 'complaint_late':
      return `/${v.role}/complaints?open=${v.about}`;
    default:
      return `/${v.role}`;
  }
}
