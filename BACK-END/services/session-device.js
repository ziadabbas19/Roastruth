module.exports = function sessionDevice(userAgent = '') {
    const agent = userAgent.slice(0, 512);
    const os = [
        [/iPhone|iPad|iPod|Macintosh.+Mobile/i, 'iOS'],
        [/Android/i, 'Android'],
        [/CrOS/i, 'ChromeOS'],
        [/Windows/i, 'Windows'],
        [/Macintosh|Mac OS/i, 'macOS'],
        [/Linux/i, 'Linux']
    ].find(([pattern]) => pattern.test(agent))?.[1];
    const browser = [
        [/Edg(?:A|iOS)?\//i, 'Edge'],
        [/OPR\/|OPiOS\/|Opera/i, 'Opera'],
        [/SamsungBrowser\//i, 'Samsung Internet'],
        [/Firefox\/|FxiOS\//i, 'Firefox'],
        [/Chrome\/|CriOS\//i, 'Chrome'],
        [/Safari\//i, 'Safari']
    ].find(([pattern]) => pattern.test(agent))?.[1];
    const type =
        /iPad|Tablet|Macintosh.+Mobile/i.test(agent) || (os === 'Android' && !/Mobile/i.test(agent))
            ? 'tablet'
            : /iPhone|iPod|Mobile/i.test(agent) || os === 'Android'
              ? 'phone'
              : os
                ? 'desktop'
                : 'unknown';
    return { type, browser: browser || null, os: os || null };
};
