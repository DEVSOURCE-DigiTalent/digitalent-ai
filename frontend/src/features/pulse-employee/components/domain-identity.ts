import { BrainCircuit, Database, Lightbulb, MessagesSquare, PenTool, ShieldCheck, type LucideIcon } from 'lucide-react';

/**
 * Same icon and two hues per domain as the course wheel (Khóa học) and the owner pages: a domain looks the same everywhere.
 * Colour never carries a domain alone: the icon and the name go with it (two neighbouring hues are close for colour-blind readers).
 */
const DOMAIN_ICONS: LucideIcon[] = [Database, MessagesSquare, PenTool, ShieldCheck, Lightbulb, BrainCircuit];
const DOMAIN_COLORS: [string, string][] = [
  ['#5fd8cb', '#1f97c4'], ['#8fb6fb', '#4766e0'], ['#ee9cf7', '#8d5cf6'],
  ['#6fdea4', '#11a07a'], ['#fdb27a', '#e5603f'], ['#b6a6fb', '#6552e6'],
];
const DOMAIN_SHORT = ['Dữ liệu', 'Giao tiếp', 'Nội dung số', 'An toàn', 'Giải quyết vấn đề', 'Trí tuệ nhân tạo'];

export const domainIcon = (number: number): LucideIcon => DOMAIN_ICONS[number - 1] ?? Database;
export const domainColors = (number: number): [string, string] => DOMAIN_COLORS[number - 1] ?? DOMAIN_COLORS[0];
export const domainShort = (number: number, name: string): string => DOMAIN_SHORT[number - 1] ?? name;
