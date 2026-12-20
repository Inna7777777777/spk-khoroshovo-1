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
