/**
 * Kolomnamen die op een persoon wijzen, ook zonder foreign key naar users.
 * Gebruikt door de waaktests van de AVG-export en de bewaartermijnen.
 */
export const PERSOONSKOLOM =
  /(^|_)(e_?mail|phone|mobile|telefoon|iban|ip_address|user_agent)$|^(user_id|first_name|last_name|user_name|member_name|contact_person|contact_name|buyer_\w+|donor_\w+|borrower_\w+|counterparty_\w+|technician_name|appraiser_name|witness_info|username|performed_by|repaired_by|reported_by|created_by)$/i;
