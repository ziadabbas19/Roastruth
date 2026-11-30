const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cell, toCsv } = require('../services/admin/csv');
const { maskEmail } = require('../services/admin/console');
const { roles } = require('../services/admin/permissions');

test('CSV cells keep formulas as text', () => {
    for (const value of ['=1+1', '+1', '-2', '@SUM(A1)', '\t=1', '\r=1', '  =HYPERLINK("x")', '＝1'])
        assert.equal(cell(value).startsWith(`"'`), true, JSON.stringify(value));
    assert.equal(cell('plain'), '"plain"');
    assert.equal(cell('say "hi"'), '"say ""hi"""');
    assert.equal(cell(null), '""');
    assert.equal(cell(['password', 'google']), '"password google"');
    assert.equal(cell(new Date('2026-01-02T03:04:05Z')), '"2026-01-02T03:04:05.000Z"');
});

test('CSV export starts with a byte order mark and quotes every field', () => {
    const csv = toCsv(['username', 'displayName'], [{ username: 'a,b', displayName: 'سارة\n=cmd' }]);
    assert.equal(csv, '﻿"username","displayName"\r\n"a,b","سارة\n=cmd"\r\n');
});

test('only owners export; only owners and admins see full emails', () => {
    assert.ok(roles.owner.includes('users.export'));
    assert.ok(!roles.admin.includes('users.export'));
    assert.ok(!roles.moderator.includes('users.export'));
    assert.ok(roles.owner.includes('users.email') && roles.admin.includes('users.email'));
    assert.ok(!roles.moderator.includes('users.email'));
    assert.equal(maskEmail('target@admin.example.test'), 't***@a***.test');
    assert.equal(maskEmail(null), null);
});
