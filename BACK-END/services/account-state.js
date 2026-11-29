// Admin restrictions are applied where public content and messaging links are read,
// so a timed suspension ends on its own and owner settings stay untouched.
const suspendedNow = alias =>
    `(${alias}.admin_status = 'suspended' AND (${alias}.suspended_until IS NULL OR ${alias}.suspended_until > now()))`;
const available = alias => `NOT ${suspendedNow(alias)}`;
const listed = alias => `(${alias}.profile_public AND ${available(alias)})`;
const reachable = alias =>
    `(${alias}.receive_messages AND NOT ${alias}.messaging_locked AND ${available(alias)})`;

module.exports = { suspendedNow, available, listed, reachable };
