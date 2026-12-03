import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../csv.js';

test('reads plain CSV', () => {
  assert.deepEqual(parseCsv('a,b\n1,2\n'), [['a', 'b'], ['1', '2']]);
});

test('reads Google Sheets gviz CSV (every cell quoted)', () => {
  assert.deepEqual(parseCsv('"Division","Teams"\n"Pro","10"'), [['Division', 'Teams'], ['Pro', '10']]);
});

test('keeps commas, doubled quotes and newlines inside quoted cells', () => {
  assert.deepEqual(parseCsv('"H2H, PD","say ""hi""","two\nlines"'), [['H2H, PD', 'say "hi"', 'two\nlines']]);
});

test('handles Windows line endings, BOM and empty cells', () => {
  assert.deepEqual(parseCsv('﻿a,,c\r\n1,2,\r\n'), [['a', '', 'c'], ['1', '2', '']]);
});

test('empty text gives no rows', () => {
  assert.deepEqual(parseCsv(''), []);
});
