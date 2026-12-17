import { AlignLeft, ChartBarStacked, ChartColumn, ChartLine, ChartPie, LayoutGrid, Radar } from 'lucide-react';
import type { SectionType } from './report-definition';

export const sectionIcons = {
  kpi: LayoutGrid,
  trend: ChartLine,
  status: ChartPie,
  courses: ChartBarStacked,
  competency: ChartColumn,
  radar: Radar,
  notes: AlignLeft,
} satisfies Record<SectionType, typeof ChartLine>;
