import { ageAsNumber, type PatientRecord } from './models';
import { findTestInfo, resolveReferenceRange, type PathologyTest } from './pathology-tests';
import type { LabSettings } from './settings';

export interface IssuedReportSnapshot {
  settingsId: string;
  patient: PatientRecord;
  tests: Record<string, {
    test: PathologyTest | null;
    interval: ReturnType<typeof resolveReferenceRange>;
  }>;
}

export async function captureIssuedReport(
  patient: PatientRecord,
  names: string[],
  settings: LabSettings,
): Promise<IssuedReportSnapshot> {
  const bytes = new TextEncoder().encode(JSON.stringify(settings));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const settingsId = 'issued-report-settings-' +
    Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
  const { id, name, age, ageUnit, gender, doctorName, createdAt } = patient;
  return {
    settingsId,
    patient: { id, name, age, ageUnit, gender, doctorName, createdAt },
    tests: Object.fromEntries([...new Set(names)].map(name => {
      const test = findTestInfo(name) ?? null;
      const interval = resolveReferenceRange(test?.ranges, ageAsNumber(patient), patient.gender);
      return [name, { test, interval }];
    })),
  };
}
