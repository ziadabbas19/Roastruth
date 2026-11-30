// Spreadsheet apps run cells starting with these characters, after any spaces, as formulas.
const formula = /^\s*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/;

/** One quoted CSV cell. Text that a spreadsheet would read as a formula is kept as text. */
function cell(value) {
    if (value === null || value === undefined) return '""';
    let text =
        value instanceof Date ? value.toISOString() : Array.isArray(value) ? value.join(' ') : String(value);
    if (formula.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
}

/** CSV with a byte order mark so spreadsheet apps read Arabic text as UTF-8. */
function toCsv(columns, rows) {
    const lines = [columns.map(cell).join(',')];
    for (const row of rows) lines.push(columns.map(column => cell(row[column])).join(','));
    return '﻿' + lines.join('\r\n') + '\r\n';
}

module.exports = { cell, toCsv };
