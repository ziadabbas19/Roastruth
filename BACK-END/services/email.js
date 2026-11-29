const copy = {
    en: {
        welcome: ['Welcome to Roastruth', 'Your account is ready.'],
        registration: [
            'Roastruth registration code',
            'Enter this code on the Create Account page to continue.'
        ],
        verify: ['Verify your email', 'Enter this code in Roastruth to verify your email.'],
        reset: ['Reset your password', 'Enter this code in Roastruth to choose a new password.'],
        otp: ['Sign-in code', 'Enter this code to sign in to Roastruth.'],
        reauth: ['Confirm your identity', 'Enter this code to confirm your identity in Settings.'],
        change: ['Confirm your new email address', 'Enter this code in Roastruth to confirm this address.'],
        login: ['New sign-in', 'A new session was started on your Roastruth account.'],
        password: ['Password changed', 'Your Roastruth password was changed.'],
        email: ['Email address changed', 'The email address for your Roastruth account was changed.'],
        connection: ['Connected accounts changed', 'A sign-in method on your Roastruth account was changed.'],
        activity: ['You have new Roastruth activity', 'Open your notification history to see what’s new.'],
        digest: ['Your Roastruth activity summary', 'Open Roastruth to see your recent notifications.']
    },
    ar: {
        welcome: ['أهلًا بيك في روستروث', 'حسابك جاهز.'],
        registration: ['كود إنشاء حساب روستروث', 'اكتب الكود ده في صفحة إنشاء الحساب عشان تكمل.'],
        verify: ['أكد إيميلك', 'اكتب الكود ده في روستروث عشان تأكد الإيميل.'],
        reset: ['غيّر كلمة السر', 'اكتب الكود ده في روستروث عشان تختار كلمة سر جديدة.'],
        otp: ['كود تسجيل الدخول', 'اكتب الكود ده عشان تدخل روستروث.'],
        reauth: ['أكد هويتك', 'اكتب الكود ده في الإعدادات عشان تأكد هويتك.'],
        change: ['أكد إيميلك الجديد', 'اكتب الكود ده في روستروث عشان تأكد الإيميل الجديد.'],
        login: ['تسجيل دخول جديد', 'في تسجيل دخول جديد على حسابك في روستروث.'],
        password: ['كلمة السر اتغيّرت', 'كلمة سر حسابك في روستروث اتغيّرت.'],
        email: ['الإيميل اتغيّر', 'الإيميل بتاع حسابك في روستروث اتغيّر.'],
        connection: ['طرق الدخول اتغيّرت', 'طريقة من طرق دخول حسابك في روستروث اتغيّرت.'],
        activity: ['في نشاط جديد في روستروث', 'افتح الإشعارات عشان تشوف الجديد.'],
        digest: ['ملخص نشاطك في روستروث', 'افتح روستروث عشان تشوف آخر الإشعارات.']
    }
};

function emailContent({ kind, locale = 'en', code }, origin) {
    const ar = locale === 'ar';
    const [subject, body] = copy[ar ? 'ar' : 'en'][kind];
    const location = origin + '/' + (ar ? 'ar' : 'en') + '/app';
    const ignore = ar
        ? 'لو إنت ماطلبتش الكود، تجاهل الرسالة.'
        : 'If you didn’t request this code, you can ignore this email.';
    const text = [subject, body, code, code && ignore, location].filter(Boolean).join('\n\n');
    const html = `<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><meta name="viewport" content="width=device-width,initial-scale=1">
        <body style="margin:0;padding:24px;background:#f7f2e9;color:#21191a;font-family:Arial,sans-serif">
        <main style="margin:auto;max-width:520px;background:#efe9df;padding:24px;border:1px solid #d4c8bc;border-radius:12px">
        <strong style="color:#660000;font-size:21px">Roastruth</strong><h1 style="font-size:24px">${subject}</h1><p>${body}</p>
        ${code ? `<p dir="ltr" style="font-size:28px;letter-spacing:4px;font-weight:bold">${code}</p><p>${ignore}</p>` : ''}
        <p><a style="color:#660000" href="${location}">${ar ? 'افتح روستروث' : 'Open Roastruth'}</a></p></main></body></html>`;
    return { subject, text, html };
}

async function sendEmail(config, origin, job, id, request = fetch) {
    const { subject, html, text } = emailContent(job, origin);
    const response = await request('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': config.key, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
            sender: config.sender,
            to: [{ email: job.to }],
            subject,
            ...(config.format === 'text' ? { textContent: text } : { htmlContent: html }),
            headers: { IdempotencyKey: id }
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(6000)
    });
    await response.body?.cancel();
    if (!response.ok) {
        const error = new Error('Transactional email delivery failed.');
        error.permanent = response.status >= 400 && response.status < 500 && response.status !== 429;
        throw error;
    }
}

module.exports = { emailContent, sendEmail };
