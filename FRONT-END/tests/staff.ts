import { expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';

/** Set as ADMIN_ORIGIN by tests/stack.mjs; Chromium resolves *.localhost to this machine. */
export const adminOrigin = 'http://admin.localhost:4317';

export interface Staff {
    username: string;
    password: string;
}
export const staffFixture = async (role: 'moderator' | 'owner') =>
    JSON.parse(await readFile(`build/playwright/${role}.json`, 'utf8')) as Staff;

/** RFC 6238 code for a base32 secret, as an authenticator app computes it. */
export function authenticatorCode(secret: string) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bits = [...secret].map((char) => alphabet.indexOf(char).toString(2).padStart(5, '0')).join('');
    const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const hmac = createHmac('sha1', key).update(counter).digest();
    return String((hmac.readUInt32BE(hmac[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}

/** Fills the English sign-in form on the current page. */
export async function signIn(page: Page, account: Staff) {
    await page.getByRole('textbox', { name: 'Username or email' }).fill(account.username);
    await page.getByLabel('Password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Enrolls two-step verification from the console's setup screen and returns the secret. */
export async function enroll(page: Page, account: Staff) {
    await expect(page.getByRole('heading', { name: 'Set up two-step verification' })).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Continue' }).click();
    const secret = (await page.locator('.factor-secret').innerText()).replace(/\s/g, '');
    await page.getByLabel('6-digit code').fill(authenticatorCode(secret));
    await page.getByRole('button', { name: 'Verify and continue' }).click();
    await expect(page.locator('.recovery-codes li')).toHaveCount(10);
    await page.getByRole('button', { name: 'I saved them' }).click();
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    return secret;
}
