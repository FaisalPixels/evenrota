import { type AppState, type ResidentGrade, type StaffingPlan } from './types';

/**
 * Applies the staffing plan to a state: creates whatever teams, residents and
 * consultants are missing to reach the planned counts, with placeholder names
 * to be filled in.
 *
 * This is deliberately one-directional. A department's headcount changes by
 * someone editing people — removing a leaver, adding a locum — never by the
 * plan quietly shrinking. Re-running with a smaller plan therefore leaves
 * everyone in place, and the Setup panel reports the surplus instead.
 */
export function applyStaffingPlan(state: AppState, plan: StaffingPlan): AppState {
  const teams = [...state.teams];
  const residents = [...state.residents];
  const consultants = [...state.consultants];
  let counter = 0;

  // Teams are pure slots here: naming a team is how its subspecialty and OR
  // days get filled in, so the placeholder must not pretend to know them.
  while (teams.length < plan.teams) {
    counter += 1;
    teams.push({
      id: `team-plan-${counter}-${teams.length}`,
      name: `Team ${teams.length + 1}`,
      consultantIds: [],
      residentIds: [],
      orDays: [],
      orExceptions: [],
      opdDays: [],
      opdExceptions: [],
    });
  }

  const juniorShortfall = Math.max(0, plan.juniorResidents - countGrade(residents, 'junior'));
  const seniorShortfall = Math.max(0, plan.seniorResidents - countGrade(residents, 'senior'));
  residents.push(...placeholderResidents(juniorShortfall, 'junior'));
  residents.push(...placeholderResidents(seniorShortfall, 'senior'));

  const consultantShortfall = Math.max(0, plan.consultants - consultants.length);
  consultants.push(
    ...Array.from({ length: consultantShortfall }, (_, i) => ({
      id: `c-plan-${consultants.length + i + 1}-${Date.now().toString(36)}`,
      name: `Consultant ${consultants.length + i + 1}`,
      teamId: '',
    })),
  );

  return { ...state, teams, residents, consultants, staffingPlan: plan };
}

function countGrade(residents: { grade?: ResidentGrade }[], grade: ResidentGrade): number {
  return residents.filter((r) => r.grade === grade).length;
}

function placeholderResidents(count: number, grade: ResidentGrade): AppState['residents'] {
  return Array.from({ length: count }, (_, i) => {
    const label = grade === 'junior' ? 'Junior resident' : 'Senior resident';
    return {
      id: `r-plan-${grade}-${Date.now().toString(36)}-${i}`,
      name: `${label} ${i + 1}`,
      teamId: '',
      grade,
    };
  });
}

/**
 * How many people of each kind are named versus planned, for the Setup hint.
 * A placeholder is anything still carrying its generated id; once renamed the
 * department can treat it as real.
 */
export function staffingShortfall(state: AppState): {
  teams: number;
  juniorResidents: number;
  seniorResidents: number;
  consultants: number;
} {
  const plan = state.staffingPlan;
  if (!plan) {
    return { teams: 0, juniorResidents: 0, seniorResidents: 0, consultants: 0 };
  }
  return {
    teams: Math.max(0, plan.teams - state.teams.length),
    juniorResidents: Math.max(
      0,
      plan.juniorResidents - state.residents.filter((r) => r.grade === 'junior').length,
    ),
    seniorResidents: Math.max(
      0,
      plan.seniorResidents - state.residents.filter((r) => r.grade === 'senior').length,
    ),
    consultants: Math.max(0, plan.consultants - state.consultants.length),
  };
}
