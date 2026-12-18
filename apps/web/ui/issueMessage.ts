import type { EntityIssue } from '../../../packages/engine/domain/placement';
import { buildingName } from './localization/buildingName';
import type { Language } from './localization/locale';

export function issueMessage(issue: EntityIssue, language: Language): string {
  const de = language === 'de';
  switch (issue.kind) {
    case 'outside':
      return de ? 'Ausserhalb der Baufläche' : 'Outside the building area';
    case 'border':
      return de
        ? 'Nur Logistik im Randstreifen'
        : 'Only logistics may be built along the border';
    case 'outer-edge':
      return de
        ? 'Nur an der Außenkante mit Ausgang nach innen'
        : 'Place on the outer edge with the output facing inwards';
    case 'same-type-spacing':
      return de
        ? `Mindestens ${issue.distance} Felder Abstand zum gleichen Gerät`
        : `Leave at least ${issue.distance} tiles between machines of this type`;
    case 'pipe-limit':
      return de
        ? `Rohr-Limit ${issue.limit} erreicht`
        : `Pipe limit of ${issue.limit} reached`;
    case 'depot-bus':
      return de ? 'Nur am Depot-Bus' : 'Must be placed on the depot bus';
    case 'overlap': {
      const name = buildingName(
        { id: issue.typeId, name: issue.name },
        language,
      );
      return de ? `Überlappt ${name}` : `Overlaps ${name}`;
    }
    case 'unique': {
      const name = buildingName(
        { id: issue.typeId, name: issue.name },
        language,
      );
      return de ? `${name} gibt es nur einmal` : `Only one ${name} is allowed`;
    }
    case 'unknown':
      return de ? 'Unbekannter Gebäudetyp' : 'Unknown building type';
    case 'unavailable':
      if (issue.reason === 'Andere Baufläche')
        return de
          ? 'Nur auf einer anderen Baufläche verfügbar'
          : 'Only available in another building area';
      // Wuling is the same verified region name in both languages. Do not
      // guess a translation for arbitrary reasons from future data packs.
      return de
        ? `In dieser Region nicht verfügbar (${issue.reason})`
        : issue.reason === 'Wuling'
          ? 'Not available in this region (Wuling)'
          : 'Not available in this region';
  }
}
