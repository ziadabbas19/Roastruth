// Admin restrictions are applied where public content and messaging links are read,
// so a timed suspension ends on its own and owner settings stay untouched.
const suspendedNow = alias =>
    `(${alias}.admin_status = 'suspended' AND (${alias}.suspended_until IS NULL OR ${alias}.suspended_until > now()))`;
const available = alias => `NOT ${suspendedNow(alias)}`;
const listed = alias => `(${alias}.profile_public AND ${available(alias)})`;
const reachable = alias =>
    `(${alias}.receive_messages AND NOT ${alias}.messaging_locked AND ${available(alias)})`;

/** Addresses joined to their owner; only an owner's active message link matches its current generation. */
const activeAddress =
    'public_addresses a JOIN users u ON u.id = a.owner_id AND u.public_link_id = a.generation';
/**
 * A custom message link (name~ending) is private: only people who have it can send. The plain link and
 * the random links made before custom endings existed stay public, so profiles and Q&A may offer them.
 */
const openLink = alias =>
    `(${alias}.public_handle NOT LIKE '%~%' OR ${alias}.public_handle ~ '~[0-9a-f]{8}$')`;

module.exports = { suspendedNow, available, listed, reachable, activeAddress, openLink };
