/** Who answers complaints. Set by whoever runs HomeCare; never made up here. */
const name = process.env.NEXT_PUBLIC_GRIEVANCE_NAME;
const email = process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL;
const phone = process.env.NEXT_PUBLIC_GRIEVANCE_PHONE;

export const GRIEVANCE_OFFICER = name && email ? { name, email, phone } : null;
