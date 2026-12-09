// Who may open the admin page (/admin, GET /api/staff/*): the people who run the service,
// named by email address in STAFF_EMAILS (comma separated). Nobody is staff by default,
// and no role inside a customer organization makes anyone staff.
export function staffEmails(env = process.env) {
  return String(env.STAFF_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

export function isStaffEmail(email, env = process.env) {
  const e = String(email || '').trim().toLowerCase();
  return !!e && staffEmails(env).includes(e);
}
