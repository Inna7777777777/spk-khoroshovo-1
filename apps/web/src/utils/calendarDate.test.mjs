import test from 'node:test';
import assert from 'node:assert/strict';
import { mondayFirstIndex, parseCalendarDate } from './calendarDate.ts';
test('Sunday is the last column in a Monday-first calendar', () => {
 assert.equal(mondayFirstIndex(new Date(2026,11,20).getDay()),6);
});
test('YYYY-MM-DD is parsed as a local calendar date', () => {
 const date=parseCalendarDate('2026-12-20'); assert.ok(date);
 assert.equal(date.getDay(),0); assert.equal(date.getFullYear(),2026); assert.equal(date.getMonth(),11); assert.equal(date.getDate(),20);
});

test('DD.MM.YYYY rejects impossible dates instead of rolling them into another month', () => {
 assert.equal(parseCalendarDate('31.02.2026'), null); assert.equal(parseCalendarDate('29.02.2025'), null); assert.equal(parseCalendarDate('31.04.2026'), null);
});
test('DD.MM.YYYY accepts real dates, including leap day', () => {
 const leap=parseCalendarDate('29.02.2024'); assert.ok(leap); assert.equal(leap.getFullYear(),2024); assert.equal(leap.getMonth(),1); assert.equal(leap.getDate(),29); assert.equal(parseCalendarDate('31.12.2026')?.getDate(),31);
});
