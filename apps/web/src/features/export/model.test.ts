import { describe, expect, it } from 'vitest';
import { emptyMonth } from '../../state/factory';
import { department } from './test-fixtures';
import { buildExportModel, buildHtmlExportModel, exportFileName, modelFileName } from './model';

describe('buildExportModel', () => {
  it('keeps Slot order and names every day in the month', () => {
    const model = buildExportModel(department(), '2026-05');
    expect(model.slotNames).toEqual(['Consultant', 'Junior Ward']);
    expect(model.rows).toHaveLength(31);
    const tuesday = model.rows[11]!;
    expect(tuesday.date).toBe('2026-05-12');
    expect(tuesday.dateLabel).toBe('12-May-26');
    expect(tuesday.day).toBe('Tuesday');
    expect(tuesday.cells).toEqual(['Dr. Cons One', 'Dr. Jun One']);
    expect(model.monthTitle).toBe('MAY 2026');
  });

  it('marks weekends and carries the holiday name', () => {
    const model = buildExportModel(department(), '2026-05');
    expect(model.rows[0]!.weekend).toBe(true); // 2026-05-01 is a Friday
    expect(model.rows[3]!.weekend).toBe(false); // Monday
    expect(model.rows[26]!.holiday).toBe('Eid Adha');
    expect(model.rows[3]!.holiday).toBeUndefined();
  });

  it('groups contacts by Grade in Grade order, sorted by name, phone-free', () => {
    const model = buildExportModel(department(), '2026-05');
    expect(model.contacts.map((group) => group.heading)).toEqual(['Consultant', 'Assistant Consultant', 'Senior Resident', 'Junior Resident']);
    expect(model.contacts[3]!.people.map((person) => person.name)).toEqual(['Dr. Jun One', 'Dr. Jun Two']);
    expect(JSON.stringify(model)).not.toContain('0500000001');
    expect(Object.hasOwn(model.contacts[3]!.people[0]!, 'phone')).toBe(false);
  });

  it('leaves residents out after their Attachment ends', () => {
    const model = buildExportModel(department((record) => {
      record.department.attachments = record.department.attachments.map((a) => ({ ...a, to: '2026-04-30' }));
    }), '2026-05');
    // Nobody is attached in May any more, so every resident is a plain member of their Unit.
    expect(model.contacts[2]!.people.map((person) => person.name)).toEqual(['Dr. Sen One', 'Dr. Sen Two']);
  });

  it('fills the Units table: A / B resident rows and the Assistant on the Unit first row', () => {
    const model = buildExportModel(department(), '2026-05');
    expect(model.units.header).toEqual(['Unit', 'Consultant', 'Assistant Consultant', 'Senior Resident', 'Junior Resident']);
    expect(model.units.rows).toEqual([
      ['Alpha', 'Dr. Cons One', 'Dr. Ass One', 'Dr. Sen One', 'Dr. Jun One / Dr. Jun Two'],
      ['Beta', 'Dr. Cons Two', '', 'Dr. Sen Two', ''],
    ]);
  });

  it('preserves the revision label and its calendar date, and marks nothing when published', () => {
    const model = buildExportModel(department(), '2026-05');
    expect(model.draft).toBe(false);
    expect(model.revisionLabel).toBe('1st revise');
    expect(model.revisionDate).toBe('04/05/2026');
  });

  it('marks an unpublished month as a Draft and exports its Draft Calls', () => {
    const record = department((r) => {
      r.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [{ date: '2026-05-02', slotId: r.department.slots[0]!.id, doctorId: r.department.doctors[0]!.id }] };
    });
    const model = buildExportModel(record, '2026-05');
    expect(model.draft).toBe(true);
    expect(model.revisionLabel).toBeUndefined();
    expect(model.revisionDate).toBeUndefined();
    expect(model.rows[1]!.cells[0]).toBe('Dr. Cons One');
  });

  it('never exports the working copy of a published month', () => {
    const record = department((r) => {
      r.months['2026-05']!.draft = [{ date: '2026-05-02', slotId: r.department.slots[0]!.id, doctorId: r.department.doctors[0]!.id }];
    });
    const model = buildExportModel(record, '2026-05');
    expect(model.rows[1]!.cells[0]).toBe('');
  });

  it('ignores Calls whose Slot no longer exists: no crash, no phantom column (plan 206y step 4)', () => {
    const record = department((r) => {
      // A Revision keeps the removed Slot's Calls: they are the record.
      const calls = [...r.months['2026-05']!.revisions[0]!.calls, { date: '2026-05-12', slotId: 'slot-removed', doctorId: r.department.doctors[0]!.id }];
      r.months['2026-05'] = { ...r.months['2026-05']!, revisions: [{ number: 1, publishedAt: '2026-05-04T12:00:00', calls, changes: [] }] };
    });
    const model = buildExportModel(record, '2026-05');
    expect(model.slotNames).toEqual(['Consultant', 'Junior Ward']);
    expect(model.rows[11]!.cells).toEqual(['Dr. Cons One', 'Dr. Jun One']);
  });
});

describe('buildHtmlExportModel', () => {
  it('carries phones only when opted in', () => {
    const record = department();
    const off = buildHtmlExportModel(record, '2026-05', { includePhones: false });
    expect(off.includePhones).toBe(false);
    expect(JSON.stringify(off)).not.toContain('0500000001');
    expect(Object.hasOwn(off.contacts[3]!.people[0]!, 'phone')).toBe(false);

    const on = buildHtmlExportModel(record, '2026-05', { includePhones: true });
    expect(on.includePhones).toBe(true);
    expect(on.contacts[3]!.people[0]).toEqual({ name: 'Dr. Jun One', phone: '0500000001' });
  });
});

describe('exportFileName and modelFileName', () => {
  it('suffixes the revision label, or draft', () => {
    expect(exportFileName(department(), '2026-05', 'pdf')).toBe('test-health-network-2026-05-1st-revise.pdf');
    expect(exportFileName(department(), '2026-05', 'xlsx')).toBe('test-health-network-2026-05-1st-revise.xlsx');
    const unpublished = department((r) => {
      r.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [] };
    });
    expect(exportFileName(unpublished, '2026-05', 'html')).toBe('test-health-network-2026-05-draft.html');
  });

  it('derives the same name from the model alone', () => {
    const record = department();
    const published = buildExportModel(record, '2026-05');
    expect(modelFileName(published, 'pdf')).toBe(exportFileName(record, '2026-05', 'pdf'));
    const unpublished = department((r) => {
      r.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [] };
    });
    expect(modelFileName(buildExportModel(unpublished, '2026-05'), 'html')).toBe(exportFileName(unpublished, '2026-05', 'html'));
  });
});

describe('call-type display in the export model (plan 220b)', () => {
  it('an all-default department exports bare Slot names and no legend', () => {
    const model = buildExportModel(department(), '2026-05');
    expect(model.slotNames).toEqual(['Consultant', 'Junior Ward']);
    expect(model.slotLegend).toBeUndefined();
  });

  it('a home backup Slot exports the suffixed name and the plain-text legend', () => {
    const model = buildExportModel(department((record) => {
      const ward = record.department.slots.find((s) => s.name === 'Junior Ward')!;
      ward.presence = 'home';
      ward.tier = 'backup';
      ward.primarySlotId = record.department.slots.find((s) => s.name === 'Consultant')!.id;
    }), '2026-05');
    expect(model.slotNames).toEqual(['Consultant', 'Junior Ward · home, backup for Consultant']);
    expect(model.slotLegend).toEqual(['Junior Ward: home, backup for Consultant', 'HC home call, PC post-call, NF night float']);
    expect(JSON.stringify(buildHtmlExportModel(department(), '2026-05', { includePhones: false }))).not.toContain('slotLegend');
  });
});
