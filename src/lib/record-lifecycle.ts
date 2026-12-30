import { initDataStore } from '../data';

export async function archivePatient(id: string, actor: string, reason: string) {
  const repo = await initDataStore();
  await repo.transaction(async tx => {
    const patient = await tx.get('patients', id);
    if (!patient) throw new Error('Patient record not found.');
    if (patient.data().archivedAt) return;
    if (!reason.trim()) throw new Error('Enter a reason for archiving this patient.');
    await tx.update('patients', id, {
      archivedAt: new Date().toISOString(),
      archivedBy: actor,
      archiveReason: reason.trim(),
    });
  });
}

export async function withdrawReport(id: string, actor: string, reason: string) {
  const repo = await initDataStore();
  await repo.transaction(async tx => {
    const report = await tx.get('reports', id);
    if (!report) throw new Error('Report not found.');
    if (report.data().withdrawnAt) return;
    if (!reason.trim()) throw new Error('Enter a reason for closing this report.');
    await tx.update('reports', id, {
      withdrawnAt: new Date().toISOString(),
      withdrawnBy: actor,
      withdrawalReason: reason.trim(),
    });
  });
}

export async function recordReportDelivery(id: string, actor: string, note: string) {
  const repo = await initDataStore();
  await repo.transaction(async tx => {
    const report = await tx.get('reports', id);
    if (report?.data().status !== 'final' || report.data().withdrawnAt) {
      throw new Error('Issue an active report before recording delivery.');
    }
    if (!note.trim()) throw new Error('Enter the recipient and delivery method.');
    const deliveredAt = new Date().toISOString();
    await tx.add('reportNotes', {
      kind: 'delivery', reportId: id, version: report.data().version ?? 1,
      deliveredAt, deliveredBy: actor, deliveryNote: note.trim(),
    });
    await tx.update('reports', id, {
      deliveredAt, deliveredBy: actor, deliveryNote: note.trim(),
    });
  });
}

export async function recordCriticalContact(id: string, actor: string, note: string) {
  const details = note.trim();
  if (!details) throw new Error('Enter the contact details and outcome.');
  const repo = await initDataStore();
  await repo.transaction(async tx => {
    const report = await tx.get('reports', id);
    if (!report || report.data().withdrawnAt) throw new Error('Select an active report.');
    const at = new Date().toISOString();
    await tx.add('reportNotes', {
      kind: 'critical-contact',
      reportId: id,
      version: report.data().version ?? 1,
      at,
      actor,
      note: details.slice(0, 1000),
    });
    await tx.update('reports', id, {
      criticalContactAt: at,
      criticalContactBy: actor,
      criticalContactNote: details.slice(0, 1000),
    });
  });
}
