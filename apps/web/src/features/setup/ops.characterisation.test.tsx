/**
 * Characterisation tests for plan 206w: each drives today's setup screens
 * through the UI, with a deterministic id generator and a fixed clock, and
 * snapshots the resulting record JSON. The snapshots were written before the
 * rules moved into ops.ts and must stay byte-identical afterwards.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { RULES } from '@rota/engine';
import type { Department } from '@rota/engine';
import { routes } from '../../routes';
import { useAppStore } from '../../state/store';
import type { DepartmentRecord } from '../../state/types';

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  }
});

let counter = 0;
beforeEach(async () => {
  counter = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => `id-${++counter}` as ReturnType<Crypto['randomUUID']>);
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 3, 15, 10, 0, 0) });
  await useAppStore.getState().load();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

function active(): DepartmentRecord {
  const { state } = useAppStore.getState();
  return state.departments.find((r) => r.department.id === state.activeDepartmentId)!;
}

function json(): string {
  return JSON.stringify(active());
}

function edit(fn: (d: Department) => Department) {
  useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({ ...r, department: fn(r.department) }));
}

function dialog() {
  return within(screen.getByRole('dialog'));
}

describe('characterisation: Department step', () => {
  it('name, weekend, Training Year, unit label and Grades', () => {
    useAppStore.getState().createDepartment('Char Department', 'generic');
    renderAt('/setup?step=department');

    fireEvent.change(screen.getByLabelText('Department name'), { target: { value: 'Char Department 2' } });
    const picker = within(screen.getByRole('group', { name: 'Weekend days' }));
    fireEvent.click(picker.getByLabelText('Friday'));
    fireEvent.click(picker.getByLabelText('Sunday'));
    fireEvent.change(screen.getByLabelText('Training Year start month'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Unit label'), { target: { value: 'Team' } });

    const addName = () => screen.getAllByLabelText('Grade name').at(-1)!;
    for (const name of ['Fellow', 'Fellow', '!!!', '  Registrar  ']) {
      fireEvent.change(addName(), { target: { value: name } });
      fireEvent.click(screen.getByRole('button', { name: 'Add Grade' }));
    }
    expect(json()).toMatchSnapshot('after add');

    // Rename the first "Fellow", make it a resident Grade, remove the clash.
    const fellowName = screen.getAllByLabelText('Grade name').find((el) => (el as HTMLInputElement).value === 'Fellow')!;
    fireEvent.change(fellowName, { target: { value: 'Fellow One' } });
    const fellowRow = screen.getAllByLabelText('Grade name').find((el) => (el as HTMLInputElement).value === 'Fellow One')!.closest('div.flex')!.parentElement!;
    fireEvent.click(within(fellowRow).getByLabelText('Resident Grade'));
    const clashRow = screen.getAllByLabelText('Grade name').filter((el) => (el as HTMLInputElement).value === 'Fellow')[0]!.closest('div.rounded-md')!;
    fireEvent.click(within(clashRow as HTMLElement).getByRole('button', { name: 'Remove' }));
    expect(json()).toMatchSnapshot('after rename, resident, remove');
  });

  it('Re-apply Preset resets Grades, rules, weekend and Academic Day', () => {
    useAppStore.getState().createDepartment('Char Saudi', 'saudi-scfhs');
    edit((d) => ({
      ...d,
      grades: [...d.grades, { id: 'fellow', name: 'Fellow', isResident: false }],
      weekendDays: [6],
      academicDay: undefined,
      rules: { ...d.rules, callGap: { ...d.rules.callGap, minDays: 9 } },
      trainingYearStartMonth: 3,
    }));
    renderAt('/setup?step=department');
    fireEvent.click(screen.getByRole('button', { name: 'Re-apply preset rules' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Re-apply' }));
    expect(json()).toMatchSnapshot();
  });
});

describe('characterisation: People and Residents steps', () => {
  it('Units: add, rename, remove clears the doctors', () => {
    useAppStore.getState().createDepartment('Char People', 'generic');
    renderAt('/setup?step=people');
    fireEvent.click(screen.getByRole('button', { name: 'Add Unit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Unit' }));
    fireEvent.change(screen.getAllByLabelText('Unit')[0]!, { target: { value: 'Unit Alpha' } });
    edit((d) => ({
      ...d,
      doctors: [
        { id: 'dr-a', name: 'Dr A', gradeId: 'attending', unitId: d.units[0]!.id, phone: '0500000001' },
        { id: 'dr-b', name: 'Dr B', gradeId: 'attending', unitId: d.units[1]!.id },
      ],
    }));
    expect(json()).toMatchSnapshot('before remove');
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!);
    fireEvent.click(dialog().getByRole('button', { name: 'Remove' }));
    expect(json()).toMatchSnapshot('after remove');
  });

  it('consultant: add with every field, then empty them again', () => {
    useAppStore.getState().createDepartment('Char Consultant', 'generic');
    edit((d) => ({
      ...d,
      units: [{ id: 'u-1', name: 'Unit 1' }],
      slots: [{ id: 'slot-a', name: 'Attending Slot', gradeIds: ['attending'], hours: { weekday: { start: '07:00', hours: 24 } } }],
    }));
    renderAt('/setup?step=people');
    fireEvent.click(screen.getByRole('button', { name: 'Add doctor' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  د. سارة ٠١٢ ۴۵۶  ' } });
    fireEvent.change(dialog().getByLabelText('Unit'), { target: { value: 'u-1' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: ' 0500000001 ' } });
    fireEvent.change(screen.getByLabelText('Active from'), { target: { value: '2026-05-01' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'OR Days' })).getByLabelText('Sunday'));
    fireEvent.click(screen.getByRole('button', { name: 'Add session' }));
    fireEvent.change(screen.getByLabelText('Maximum Calls per month'), { target: { value: '3' } });
    fireEvent.click(screen.getByLabelText('Attending Slot'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('added');

    fireEvent.click(within(screen.getByRole('row', { name: /سارة/ })).getByRole('button', { name: 'Edit' }));
    fireEvent.change(dialog().getByLabelText('Unit'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '   ' } });
    fireEvent.change(screen.getByLabelText('Active from'), { target: { value: '' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'OR Days' })).getByLabelText('Sunday'));
    fireEvent.click(dialog().getByRole('button', { name: 'Remove' }));
    fireEvent.change(screen.getByLabelText('Maximum Calls per month'), { target: { value: '' } });
    fireEvent.click(screen.getByLabelText('Attending Slot'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('emptied');
  });

  it('delete a doctor with Attachments and Academic Day lists', () => {
    useAppStore.getState().createDepartment('Char Delete', 'saudi-scfhs');
    edit((d) => ({
      ...d,
      doctors: [
        { id: 'dr-c', name: 'Dr Consultant', gradeId: 'consultant' },
        { id: 'dr-r', name: 'Dr Resident', gradeId: 'junior' },
      ],
      attachments: [{ residentId: 'dr-r', consultantId: 'dr-c', from: '2026-04-01', to: '2026-04-30' }],
      academicDay: { ...d.academicDay!, alsoReleased: ['dr-c'], notReleased: ['dr-r'] },
    }));
    renderAt('/setup?step=people');
    fireEvent.click(within(screen.getByRole('row', { name: /Dr Consultant/ })).getByRole('button', { name: 'Delete' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    expect(json()).toMatchSnapshot();
  });

  it('resident: add with Training Level and Attachment, then blank the level', () => {
    useAppStore.getState().createDepartment('Char Residents', 'generic');
    edit((d) => ({
      ...d,
      doctors: [{ id: 'dr-c', name: 'Dr Consultant', gradeId: 'attending', sessions: { orWeekdays: [0] } }],
      attachments: [],
    }));
    renderAt('/setup?step=residents');
    fireEvent.click(screen.getByRole('button', { name: 'Add resident' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Resident ١٢' } });
    fireEvent.change(screen.getByLabelText('Training Level'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Attachment' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('added');
    expect(screen.getByRole('row', { name: /Resident ١٢/ }).textContent).toMatchSnapshot('row text');

    fireEvent.click(within(screen.getByRole('row', { name: /Resident ١٢/ })).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Training Level'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('level blank, attachment removed');
  });

  it('currentAttachment: the one covering today, else the earliest', () => {
    useAppStore.getState().createDepartment('Char Current', 'generic');
    edit((d) => ({
      ...d,
      doctors: [
        { id: 'dr-c1', name: 'Dr First', gradeId: 'attending' },
        { id: 'dr-c2', name: 'Dr Second', gradeId: 'attending' },
        { id: 'dr-r1', name: 'Res Covered', gradeId: 'junior' },
        { id: 'dr-r2', name: 'Res Earliest', gradeId: 'junior' },
      ],
      attachments: [
        { residentId: 'dr-r1', consultantId: 'dr-c1', from: '2026-03-01', to: '2026-03-31' },
        { residentId: 'dr-r1', consultantId: 'dr-c2', from: '2026-04-01', to: '2026-04-30' },
        { residentId: 'dr-r2', consultantId: 'dr-c2', from: '2026-07-01', to: '2026-07-31' },
        { residentId: 'dr-r2', consultantId: 'dr-c1', from: '2026-06-01', to: '2026-06-30' },
      ],
    }));
    renderAt('/setup?step=residents');
    expect(screen.getByRole('row', { name: /Res Covered/ }).textContent).toMatchSnapshot('covered');
    expect(screen.getByRole('row', { name: /Res Earliest/ }).textContent).toMatchSnapshot('earliest');
  });
});

describe('characterisation: Slots step and Academic Day', () => {
  it('templates, reorder, add, edit and remove', () => {
    useAppStore.getState().createDepartment('Char Slots', 'generic');
    renderAt('/setup?step=slots');
    for (const name of ['Junior Ward + Junior ER (balanced)', 'Consultant (24 h, Weekend Block)', 'Night Float (Sun–Thu)']) {
      fireEvent.click(screen.getByText('Start from a template'));
      fireEvent.click(screen.getByRole('button', { name }));
    }
    fireEvent.click(within(screen.getAllByRole('row')[1]!).getByRole('button', { name: 'Move down' }));
    expect(json()).toMatchSnapshot('templates and reorder');

    fireEvent.click(screen.getByRole('button', { name: 'Add Slot' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Senior Night  ' } });
    fireEvent.change(screen.getByLabelText('Add a Grade'), { target: { value: 'senior' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(screen.getByLabelText('Add a Grade'), { target: { value: 'junior' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(screen.getByLabelText('Weekday — Hours'), { target: { value: '12' } });
    fireEvent.click(screen.getByLabelText('Different at weekends'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Runs on' })).getByLabelText('Friday'));
    fireEvent.change(screen.getByLabelText('Balance group'), { target: { value: ' seniors ' } });
    fireEvent.click(screen.getByLabelText('Weekend Block'));
    fireEvent.click(screen.getByLabelText('Night Float'));
    fireEvent.change(screen.getByLabelText('Block length (nights)'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Rest days after'), { target: { value: '1' } });
    fireEvent.click(screen.getByLabelText('Counts as a Call'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('added');

    fireEvent.click(within(screen.getByRole('row', { name: /Senior Night/ })).getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByLabelText('Night Float'));
    fireEvent.click(screen.getByLabelText('Different at weekends'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('edited');

    const wardId = active().department.slots.find((s) => s.name === 'Junior Ward')!.id;
    edit((d) => ({
      ...d,
      doctors: [
        { id: 'dr-x', name: 'Dr X', gradeId: 'junior', exception: { maxCallsPerMonth: 4, excludedSlotIds: [wardId, 'other'] } },
        { id: 'dr-y', name: 'Dr Y', gradeId: 'junior', exception: { excludedSlotIds: [wardId] } },
        { id: 'dr-z', name: 'Dr Z', gradeId: 'junior' },
      ],
    }));
    fireEvent.click(within(screen.getByRole('row', { name: /Junior Ward/ })).getByRole('button', { name: 'Delete' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    expect(json()).toMatchSnapshot('removed');
  });

  it('Academic Day toggles', () => {
    useAppStore.getState().createDepartment('Char Academic', 'generic');
    edit((d) => ({ ...d, doctors: [{ id: 'dr-1', name: 'Dr One', gradeId: 'attending' }, { id: 'dr-2', name: 'Dr Two', gradeId: 'junior' }] }));
    renderAt('/setup?step=slots');
    fireEvent.click(screen.getByLabelText('Academic Day'));
    expect(json()).toMatchSnapshot('on');
    fireEvent.change(screen.getByLabelText('Weekday'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '13:00' } });
    fireEvent.click(screen.getByLabelText('Senior Resident'));
    fireEvent.change(screen.getByLabelText('Pick a doctor…'), { target: { value: 'dr-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(screen.getByLabelText('Individual doctors'), { target: { value: 'not' } });
    fireEvent.change(screen.getByLabelText('Pick a doctor…'), { target: { value: 'dr-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(screen.getByLabelText('Family Medicine style: no Call on the Academic Day or the day before'));
    expect(json()).toMatchSnapshot('edited');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByLabelText('Senior Resident'));
    fireEvent.click(screen.getByLabelText('Family Medicine style: no Call on the Academic Day or the day before'));
    expect(json()).toMatchSnapshot('untoggled');
    fireEvent.click(screen.getByLabelText('Academic Day'));
    expect(json()).toMatchSnapshot('off');
  });
});

describe('characterisation: Rules step', () => {
  it('setRule, per-grade and per-level maps, reset', () => {
    useAppStore.getState().createDepartment('Char Rules', 'generic');
    renderAt('/setup?step=rules');
    fireEvent.change(screen.getByLabelText(`${RULES.callGap.title} — Strength`), { target: { value: 'soft' } });
    fireEvent.change(screen.getByLabelText('Minimum days between Calls'), { target: { value: '5' } });
    fireEvent.change(screen.getAllByLabelText('Default maximum')[0]!, { target: { value: '' } });
    fireEvent.change(screen.getAllByLabelText('Per Grade: Attending')[0]!, { target: { value: '6' } });
    fireEvent.change(screen.getAllByLabelText('Per Grade: Junior Resident')[0]!, { target: { value: '8' } });
    fireEvent.change(screen.getAllByLabelText('Per Grade: Attending')[1]!, { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('R1'), { target: { value: '9' } });
    fireEvent.click(screen.getByLabelText('Morning'));
    fireEvent.click(screen.getAllByLabelText('Attending')[0]!);
    fireEvent.click(screen.getByLabelText('Count Calls from earlier in the Training Year'));
    expect(json()).toMatchSnapshot('edited');

    fireEvent.change(screen.getAllByLabelText('Per Grade: Attending')[0]!, { target: { value: '' } });
    fireEvent.change(screen.getAllByLabelText('Per Grade: Junior Resident')[0]!, { target: { value: '' } });
    fireEvent.change(screen.getAllByLabelText('Per Grade: Attending')[1]!, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('R1'), { target: { value: '' } });
    fireEvent.click(screen.getAllByLabelText('Attending')[0]!);
    expect(json()).toMatchSnapshot('maps emptied');

    fireEvent.click(screen.getByRole('button', { name: 'Reset rules to Preset' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Reset' }));
    expect(json()).toMatchSnapshot('reset');
  });
});

describe('characterisation: Opening Balance step', () => {
  it('first month, cells, totals, Holidays, skip and finish', () => {
    useAppStore.getState().createDepartment('Char Opening', 'generic');
    edit((d) => ({
      ...d,
      doctors: [
        { id: 'dr-1', name: 'Dr One', gradeId: 'attending' },
        { id: 'dr-2', name: 'Dr Two', gradeId: 'attending' },
      ],
      slots: [{ id: 'att', name: 'Attending', gradeIds: ['attending'], hours: { weekday: { start: '07:00', hours: 24 } } }],
      holidays: [{ name: 'Eid', from: '2026-03-20', to: '2026-03-22' }],
    }));
    renderAt('/setup?step=opening');
    expect(json()).toMatchSnapshot('first month auto-set');

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    const cells = screen.getAllByLabelText(/^Attending — /);
    fireEvent.change(cells[0]!, { target: { value: 'dr-1' } });
    fireEvent.change(cells[1]!, { target: { value: 'dr-2' } });
    fireEvent.change(cells[1]!, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Dr One — Calls'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Dr Two — Weekends worked'), { target: { value: '-2' } });
    fireEvent.change(screen.getByLabelText('Dr Two — Calls'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Dr Two — Calls'), { target: { value: '' } });
    const eid = within(screen.getByRole('group', { name: 'Doctors who worked Eid last year' }));
    fireEvent.click(eid.getByLabelText('Dr One'));
    fireEvent.click(eid.getByLabelText('Dr Two'));
    fireEvent.click(eid.getByLabelText('Dr One'));
    expect(json()).toMatchSnapshot('edited');

    fireEvent.change(screen.getByLabelText('First month to schedule'), { target: { value: '2027-01' } });
    fireEvent.click(eid.getByLabelText('Dr One'));
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));
    expect(json()).toMatchSnapshot('finished');
  });
});

describe('characterisation: doctor import, sample department, set-up checks', () => {
  it('import confirm: new and existing Units, resident Training Level only', async () => {
    useAppStore.getState().createDepartment('Char Import', 'generic');
    edit((d) => ({ ...d, units: [{ id: 'u-old', name: 'Unit Old' }], doctors: [{ id: 'dr-0', name: 'Dr Zero', gradeId: 'attending' }] }));
    renderAt('/setup?step=residents');
    fireEvent.click(screen.getByRole('button', { name: 'Import doctors' }));
    fireEvent.change(screen.getByLabelText('Paste from a spreadsheet'), {
      target: {
        value: [
          'Name\tGrade\tLevel\tMobile\tUnit',
          'سارة أحمد\tJunior Resident\tR٢\t٠٥٠٠٠٠٠٠٠١\tunit old',
          'Test B\tAttending\tR3\t0500000002\tUnit New',
          'Test C\tSenior Resident\t\t\tUnit New',
          'Test D\tNo Such Grade\tR1\t0500000004\tUnit Other',
        ].join('\n'),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByText('First row is a header');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(json()).toMatchSnapshot();
  });

  it('Try a sample department', () => {
    renderAt('/');
    fireEvent.click(screen.getAllByRole('button', { name: 'Try a sample department' })[0]!);
    expect(json()).toMatchSnapshot();
  });

  it('set-up checks show names for known ids', () => {
    useAppStore.getState().createDepartment('Char Checks', 'generic');
    edit((d) => ({
      ...d,
      doctors: [
        { id: 'dr-c', name: 'Dr Consultant', gradeId: 'attending' },
        { id: 'dr-r', name: 'Dr Resident', gradeId: 'junior' },
      ],
      attachments: [
        { residentId: 'dr-r', consultantId: 'dr-c', from: '2026-04-01', to: '2026-04-30' },
        { residentId: 'dr-r', consultantId: 'dr-c', from: '2026-04-15', to: '2026-05-15' },
        { residentId: 'dr-c', consultantId: 'ghost', from: '2026-04-01', to: '2026-04-30' },
        { residentId: 'ghost-r', consultantId: 'dr-c', from: '2026-04-01', to: '2026-04-30' },
      ],
    }));
    renderAt('/setup?step=department');
    const heading = screen.getByRole('heading', { name: 'Set-up checks' });
    expect(heading.closest('div.text-sm')!.textContent).toMatchSnapshot();
  });
});

