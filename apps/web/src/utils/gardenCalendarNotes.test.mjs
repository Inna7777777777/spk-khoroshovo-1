import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGardenCalendarNotes } from '../lib/gardenCalendarNotes.ts';

test('garden reminders repeat for the requested year with stable unique ids', () => {
  const notes = buildGardenCalendarNotes(2027);
  assert.equal(notes.length, 22);
  assert.equal(new Set(notes.map((note) => note.id)).size, notes.length);
  assert.ok(notes.every((note) => note.date.startsWith('2027-')));
});

test('garden reminders are marked as notes and include local-climate guidance', () => {
  const notes = buildGardenCalendarNotes(2027);
  assert.ok(notes.every((note) => note.category === 'Садовые заметки'));
  assert.ok(notes.every((note) => note.target === 'calendar'));
  assert.ok(notes.every((note) => note.description.includes('Ориентир для Подмосковья')));
  assert.ok(notes.some((note) => note.title === 'Подготовить семена и инвентарь'));
  assert.ok(notes.some((note) => note.title === 'Составить план следующего сезона'));
});
