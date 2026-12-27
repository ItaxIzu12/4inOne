// Farben für Kalender, Listen und Projekte (gemeinsam genutzt von Kalender und Projekte & Ziele, Planner Phase 08).
import type { CalendarColor } from '../data/organization-api.service';

export const CALENDAR_COLORS: { value: CalendarColor; label: string }[] = [
  { value: 'green', label: 'Grün' },
  { value: 'blue', label: 'Blau' },
  { value: 'amber', label: 'Bernstein' },
  { value: 'rose', label: 'Rosé' },
  { value: 'violet', label: 'Violett' },
  { value: 'slate', label: 'Schiefer' },
];
