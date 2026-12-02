const { createHmac, timingSafeEqual } = require('node:crypto');

// Arabic diacritics, tatweel and invisible direction marks are ignored when matching blocked words.
const ignored = /[\u064B-\u065F\u0670\u0640\u200B-\u200F\u2066-\u2069]/gu;
const arabicPrefixes = ['', 'ال', 'و', 'وال', 'ب', 'بال', 'ف', 'فال', 'ل', 'لل', 'يا'];

function normalize(text) {
    const words = text
        .normalize('NFKC')
        .toLowerCase()
        .replace(ignored, '')
        .replace(/[أإآٱ]/gu, 'ا')
        .replace(/ى/gu, 'ي')
        .replace(/ة/gu, 'ه')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    return words && ' ' + words + ' ';
}

/** Whole-word match in Arabic and English; Arabic words also match with common attached prefixes. */
function containsBlockedWord(content, words) {
    if (!words?.length) return false;
    const text = normalize(content);
    return words.some(word => {
        const core = normalize(word).trim();
        if (!core) return false;
        const prefixes = /\p{Script=Arabic}/u.test(core) ? arabicPrefixes : [''];
        return prefixes.some(prefix => text.includes(' ' + prefix + core + ' '));
    });
}

module.exports = function senderSafety(secret) {
    const key = createHmac('sha256', secret).update('roastruth sender keys v1').digest();
    const hash = (scope, id, token) =>
        token
            ? createHmac('sha256', key)
                  .update(scope + '\n' + id + '\n' + token)
                  .digest()
            : null;
    const isBlocked = async (one, ownerId, senderKey) =>
        Boolean(
            senderKey &&
            (await one('SELECT 1 AS blocked FROM sender_blocks WHERE owner_id=$1 AND sender_key=$2', [
                ownerId,
                senderKey
            ]))
        );
    return {
        /** Proves later that a follow-up comes from the browser that asked the thread's first question. */
        askerKey: (messageId, token) => hash('thread', messageId, token),
        /** Lets a recipient block a sender without learning anything that identifies them elsewhere. */
        senderKey: (recipientId, token) => hash('sender', recipientId, token),
        sameAsker(stored, messageId, token) {
            const candidate = hash('thread', messageId, token);
            return Boolean(stored && candidate) && timingSafeEqual(stored, candidate);
        },
        /** Messages from blocked senders or with blocked words are dropped without telling the sender. */
        async dropped(one, recipient, senderKey, content) {
            if (containsBlockedWord(content, recipient.blockedWords)) return true;
            return isBlocked(one, recipient.id, senderKey);
        },
        blocked: (one, ownerId, token) => isBlocked(one, ownerId, hash('sender', ownerId, token))
    };
};
module.exports.containsBlockedWord = containsBlockedWord;
