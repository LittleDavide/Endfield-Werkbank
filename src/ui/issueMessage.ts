import type { EntityIssue } from '../domain/placement';

export function issueMessage(issue: EntityIssue): string {
  switch (issue.kind) {
    case 'outside':
      return 'Ausserhalb der Baufläche';
    case 'border':
      return 'Nur Logistik im Randstreifen';
    case 'outer-edge':
      return 'Nur an der Außenkante mit Ausgang nach innen';
    case 'same-type-spacing':
      return `Mindestens ${issue.distance} Felder Abstand zum gleichen Gerät`;
    case 'pipe-limit':
      return `Rohr-Limit ${issue.limit} erreicht`;
    case 'depot-bus':
      return 'Nur am Depot-Bus';
    case 'overlap':
      return `Überlappt ${issue.name}`;
    case 'unique':
      return `${issue.name} gibt es nur einmal`;
    case 'unknown':
      return 'Unbekannter Gebäudetyp';
    case 'unavailable':
      return `In dieser Region nicht verfügbar (${issue.reason})`;
  }
}
