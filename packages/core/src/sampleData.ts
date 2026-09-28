import { addDays, datesInMonth, type ISODate, type MonthKey } from './dates';
import { emptyState, type AppState, type Consultant, type Leave, type Resident, type Team } from './types';

export interface SampleOptions {
  month: MonthKey;
  /** First day of the rotation block; defaults to the first of the month. */
  blockStart?: ISODate;
  departmentName?: string;
}

/**
 * A realistic three-team department used by the tests, the web demo button and
 * the iOS first-run screen: 9 residents, 6 consultants, weekly operating lists,
 * OPD afternoons, a couple of leaves and a public holiday.
 */
export function createSampleState(month: MonthKey, options: SampleOptions = { month }): AppState {
  const state = emptyState();
  const blockStart = options.blockStart ?? `${month}-01`;

  const teams: Team[] = [
    {
      id: 'team-ugi',
      name: 'Upper GI & Hepatobiliary',
      consultantIds: ['c-alharbi', 'c-salem'],
      residentIds: ['r-huda', 'r-yousef', 'r-layla'],
      orDays: [0, 3], // Sunday, Wednesday
      orExceptions: [],
      opdDays: [1, 4], // Monday, Thursday afternoons
      opdExceptions: [],
    },
    {
      id: 'team-crc',
      name: 'Colorectal',
      consultantIds: ['c-khalid', 'c-farouk'],
      residentIds: ['r-omar', 'r-noura', 'r-tarek'],
      orDays: [1, 4], // Monday, Thursday
      orExceptions: [],
      opdDays: [2, 5], // Tuesday, Friday afternoons
      opdExceptions: [],
    },
    {
      id: 'team-breast',
      name: 'Breast & Endocrine',
      consultantIds: ['c-imran', 'c-dana'],
      residentIds: ['r-Sadeem', 'r-ziad', 'r-mariam'],
      orDays: [2, 5], // Tuesday, Friday
      orExceptions: [],
      opdDays: [0, 3], // Sunday, Wednesday
      opdExceptions: [],
    },
  ];

  const consultants: Consultant[] = [
    { id: 'c-alharbi', name: 'Dr. Alharbi', teamId: 'team-ugi' },
    { id: 'c-salem', name: 'Dr. Salem', teamId: 'team-ugi' },
    { id: 'c-khalid', name: 'Dr. Khalid', teamId: 'team-crc' },
    { id: 'c-farouk', name: 'Dr. Farouk', teamId: 'team-crc' },
    { id: 'c-imran', name: 'Dr. Imran', teamId: 'team-breast' },
    { id: 'c-dana', name: 'Dr. Dana', teamId: 'team-breast' },
  ];

  const residents: Resident[] = [
    { id: 'r-huda', name: 'Dr. Huda', teamId: 'team-ugi', grade: 'senior', rotationStart: blockStart },
    { id: 'r-yousef', name: 'Dr. Yousef', teamId: 'team-ugi', grade: 'junior', rotationStart: blockStart },
    { id: 'r-layla', name: 'Dr. Layla', teamId: 'team-ugi', grade: 'junior', rotationStart: blockStart },
    { id: 'r-omar', name: 'Dr. Omar', teamId: 'team-crc', grade: 'senior', rotationStart: blockStart },
    { id: 'r-noura', name: 'Dr. Noura', teamId: 'team-crc', grade: 'junior', rotationStart: blockStart },
    // Leaves the block part-way through, so the generator has to stop using them.
    {
      id: 'r-tarek',
      name: 'Dr. Tarek',
      teamId: 'team-crc',
      grade: 'senior',
      rotationStart: blockStart,
      rotationEnd: addDays(`${month}-20`, -1),
    },
    { id: 'r-Sadeem', name: 'Dr. Sadeem', teamId: 'team-breast', grade: 'junior', rotationStart: blockStart },
    { id: 'r-ziad', name: 'Dr. Ziad', teamId: 'team-breast', grade: 'junior', rotationStart: blockStart },
    { id: 'r-mariam', name: 'Dr. Mariam', teamId: 'team-breast', grade: 'senior', rotationStart: blockStart },
  ];

  const mid = datesInMonth(month)[9]!;
  const leaves: Leave[] = [
    { id: 'l-1', personId: 'r-huda', start: addDays(mid, 2), end: addDays(mid, 8), type: 'annual' },
    { id: 'l-2', personId: 'c-farouk', start: addDays(mid, 1), end: addDays(mid, 3), type: 'conference' },
    { id: 'l-3', personId: 'r-Sadeem', start: addDays(mid, 14), end: addDays(mid, 15), type: 'sick' },
  ];

  return {
    ...state,
    teams,
    consultants,
    residents,
    leaves,
    holidays: [addDays(`${month}-01`, 14)],
    settings: { ...state.settings, currentUserId: 'r-huda' },
  };
}
