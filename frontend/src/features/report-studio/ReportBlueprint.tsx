import type { RefObject } from 'react';
import { radarPoint, statusSegments, trendStep, type Point } from './report-chart-geometry';
import type { Cell, ReportDocument } from './report-document';
import { SHEET_HEIGHT, SHEET_WIDTH, frameTransform, type DraftBlock, type DraftWave, type Frame, type draftLayout } from './report-motion';

const PEN = {
  layout: { name: 'Khung', color: '#6ddcff' },
  margin: { name: 'Căn lề', color: '#a6abff' },
  title: { name: 'Tiêu đề', color: '#ffbd6f' },
  footer: { name: 'Chân trang', color: '#e5a4ff' },
  axis: { name: 'Trục', color: '#8cc0fd' },
  grid: { name: 'Lưới', color: '#b3a1ff' },
  guide: { name: 'Đường dẫn', color: '#5aebd6' },
  scale: { name: 'Thang đo', color: '#f6d982' },
  kpi: { name: 'Chỉ số', color: '#83edae' },
  status: { name: 'Trạng thái', color: '#5aebd6' },
  table: { name: 'Bảng', color: '#d9ed82' },
  column: { name: 'Cột', color: '#83edae' },
  row: { name: 'Hàng', color: '#ffbd6f' },
  notes: { name: 'Nội dung', color: '#ffa7bf' },
  review: { name: 'Rà soát', color: '#83edae' },
};

const CHART_COLORS = ['#6ddcff', '#e5a4ff', '#ffbd6f', '#83edae'];
const GRID_COLOR = '#4c6778';
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
type Pen = typeof PEN[keyof typeof PEN];

function cellText(value: Cell, limit = 42) {
  if (value === null) return '—';
  if (typeof value === 'number') return number.format(value);
  const letters = Array.from(value.trim());
  return letters.length > limit ? `${letters.slice(0, limit - 1).join('')}…` : value.trim();
}

function line(points: Point[], close = false) {
  return points.length > 0 ? `M${points.map((point) => point.map((n) => Math.round(n * 100) / 100).join(' ')).join(' L')}${close ? ' Z' : ''}` : '';
}

function rectangle(x: number, y: number, width: number, height: number) {
  return `M${x} ${y} h${width} v${height} h-${width} Z`;
}

function Stroke({ path, at, duration, color, weight = 1.4, pen, labelSide = 'right', compact = false }: {
  path: string; at: number; duration: number; color: string; weight?: number; pen?: Pen;
  labelSide?: 'left' | 'right'; compact?: boolean;
}) {
  if (!path) return null;
  const labelWidth = pen ? 12 + pen.name.length * 6.2 : 0;
  const labelX = labelSide === 'left' ? -labelWidth - 4 : 12;
  const labelY = labelSide === 'left' ? -17 : 9;
  return <>
    <path d={path} fill="none" stroke={color} strokeWidth={weight} pathLength="1"
      strokeDasharray="1" strokeDashoffset="1" strokeLinecap="round" strokeLinejoin="round" className="rs-draft-stroke">
      <animate attributeName="stroke-dashoffset" from="1" to="0" begin={`${at}ms`} dur={`${duration}ms`} fill="freeze" />
    </path>
    {pen && <>
      {[112, 56].map((delay) => <circle key={delay} r={delay === 56 ? 2.4 : 1.5} fill={pen.color}
        opacity="0" aria-hidden="true" pointerEvents="none">
        <animate attributeName="opacity" values={delay === 56 ? '0;.38;.38;0' : '0;.2;.2;0'}
          keyTimes="0;.12;.79;1" begin={`${at + delay}ms`} dur={`${duration - delay}ms`} />
        <animateMotion path={path} begin={`${at + delay}ms`} dur={`${duration}ms`} calcMode="paced" />
      </circle>)}
      <g opacity="0" aria-hidden="true" pointerEvents="none" data-draft-pen={pen.name}>
        <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.06;.89;1" begin={`${at}ms`} dur={`${duration}ms`} />
        <animateMotion path={path} begin={`${at}ms`} dur={`${duration}ms`} calcMode="paced" />
        <path d={compact ? 'M0 0 L4 12 L7 7 L12 6 Z' : 'M0 0 L5 14 L8 8 L15 7 Z'}
          fill={pen.color} stroke="#0c1725" strokeWidth="1.4" />
        {!compact && <>
          <rect x={labelX} y={labelY} width={labelWidth} height="16" rx="3" fill={pen.color} />
          <text x={labelX + 6} y={labelY + 11} fill="#101722" fontSize="10" fontWeight="700">{pen.name}</text>
        </>}
      </g>
    </>}
  </>;
}

function Label({ x, y, at, children, color = '#deedf6', size = 12, strong = false, anchor }: {
  x: number; y: number; at: number; children: string; color?: string; size?: number; strong?: boolean; anchor?: 'middle' | 'end';
}) {
  return <text x={x} y={y} opacity="0" fill={color} fontSize={size} fontWeight={strong ? 700 : undefined} textAnchor={anchor}>
    <animate attributeName="opacity" from="0" to="1" begin={`${at}ms`} dur="250ms" fill="freeze" />
    {children}
  </text>;
}

function Trend({ block }: { block: DraftBlock }) {
  const { section: { rows, columns }, width, begin } = block;
  const left = 44;
  const right = width - 27;
  const bottom = 185;
  const step = trendStep(rows);
  const x = (index: number) => rows.length <= 1 ? (left + right) / 2 : left + index * (right - left) / (rows.length - 1);
  const y = (value: number) => bottom - 126 * value / (step * 3);
  return <>
    <Stroke path={`M${left} 59 V${bottom} H${right}`} at={begin + 400} duration={1190} color={GRID_COLOR} pen={PEN.axis} />
    {[0, step, step * 2, step * 3].map((tick, index) => {
      const pen = [undefined, PEN.guide, PEN.grid, PEN.scale][index];
      const yTick = y(tick);
      return <g key={tick}>
        <Stroke path={index === 1 ? `M${left} ${yTick} H${right}` : `M${right} ${yTick} H${left}`}
          at={begin + 520 + index * 105} duration={pen ? 1120 : 570}
          color={GRID_COLOR} weight={1} pen={pen} compact={index !== 2} labelSide="left" />
        <Label x={left - 7} y={yTick + 3} at={begin + 980 + index * 100} size={9} anchor="end">{number.format(tick)}</Label>
      </g>;
    })}
    {[1, 2].map((column) => {
      const points = rows.map((row, index): Point => [x(index), y(Number(row[column]))]);
      if (column === 2) points.reverse();
      const [firstX, firstY] = points[0];
      const direction = column === 1 ? 1 : -1;
      const trace = points.length === 1 ? line([[firstX - 5 * direction, firstY], [firstX + 5 * direction, firstY]]) : line(points);
      const at = begin + 820 + (column - 1) * 150;
      const color = CHART_COLORS[column - 1];
      return <g key={column}>
        <Stroke path={trace} at={at} duration={1460} color={color} weight={2.4}
          pen={{ name: columns[column], color }} labelSide={column === 1 ? 'right' : 'left'} />
        {points.map(([pointX, pointY], index) => <circle key={index} cx={pointX} cy={pointY} r="2.9" fill={color} opacity="0">
          <set attributeName="opacity" to="1" begin={`${at + 100 + index * (1310 / Math.max(1, points.length - 1))}ms`} fill="freeze" />
        </circle>)}
      </g>;
    })}
    {rows.map((row, index) => index % Math.max(1, Math.ceil(rows.length / 6)) === 0 &&
      <Label key={index} x={x(index)} y={203} at={begin + 2080} size={10} anchor="middle">{String(row[0]).slice(5)}</Label>)}
  </>;
}

function Radar({ block }: { block: DraftBlock }) {
  const { section: { rows }, width, begin } = block;
  if (rows.length < 3) return <DraftTable block={block} />;
  const center: Point = [width / 2, 128];
  const point = (index: number, level: number) => radarPoint(index, rows.length, level, center, 23);
  const labels = ['Đầu vào', 'Hiện tại', 'Trần'];
  return <>
    {[1, 2, 3].map((level) => <Stroke key={level} path={line(rows.map((_, index) => point(index, level)), true)}
      at={begin + 430 + level * 100} duration={level !== 2 ? 1220 : 610} color={GRID_COLOR}
      pen={level === 3 ? PEN.grid : level === 1 ? PEN.guide : undefined} compact={level === 1} labelSide="left" />)}
    {rows.map((row, index) => {
      const [x, y] = point(index, 3.52);
      const guide = index === Math.floor(rows.length / 2);
      return <g key={index}>
        <Stroke path={line([center, point(index, 3)])} at={begin + 600 + index * 62} duration={guide ? 1080 : 390}
          color={GRID_COLOR} pen={guide ? PEN.axis : undefined} />
        <Label x={x} y={y + 3} at={begin + 950 + index * 62} size={9} anchor="middle">{String(row[0]).replace('TT02_', '')}</Label>
      </g>;
    })}
    {[2, 3, 4].map((column, index) => {
      const at = begin + 870 + index * 140;
      const color = CHART_COLORS[index];
      const known = rows.flatMap((row, position) => typeof row[column] === 'number' ? [point(position, row[column])] : []);
      const first = Math.floor(index * known.length / 3);
      const points = [...known.slice(first), ...known.slice(0, first)];
      return <g key={column}>
        {points.length === rows.length && <Stroke path={line(points, true)} at={at} duration={1350}
          color={color} weight={2.2} pen={{ name: labels[index], color }} labelSide={index === 2 ? 'left' : 'right'} />}
        {points.map(([x, y], position) => <circle key={position} cx={x} cy={y} r="2.5" fill={color} opacity="0">
          <set attributeName="opacity" to="1" begin={`${at + 120 + position * (1120 / points.length)}ms`} fill="freeze" />
        </circle>)}
      </g>;
    })}
  </>;
}

function sweep(center: Point, radius: number, start: number, share: number) {
  const at = (position: number): Point => [
    center[0] + Math.sin(position * 2 * Math.PI / 100) * radius,
    center[1] - Math.cos(position * 2 * Math.PI / 100) * radius,
  ];
  const end = at(start + share);
  const first = at(start);
  const arc = (target: Point, large: number) => `A${radius} ${radius} 0 ${large} 1 ${target.join(' ')}`;
  return `M${first.join(' ')} ${share >= 100 ? `${arc(at(start + 50), 0)} ${arc(first, 0)}` : arc(end, share > 50 ? 1 : 0)}`;
}

function Status({ block }: { block: DraftBlock }) {
  const { total, segments } = statusSegments(block.section.rows);
  const { begin, width } = block;
  const center: Point = [width * .29, 121];
  const radius = Math.min(51, width * .16);
  const roles = ['Hoàn tất', 'Chờ duyệt', 'Đang học', 'Chưa học'];
  return <>
    <Stroke path={sweep(center, radius, 0, 100)} at={begin + 440} duration={1040} color={GRID_COLOR} pen={PEN.grid} />
    <Stroke path={`M${width * .48} 68 V178`} at={begin + 550} duration={1180} color={GRID_COLOR} pen={PEN.guide} compact />
    {segments.map(({ label, value, start, share }, index) => {
      const color = CHART_COLORS[index];
      const at = begin + 880 + index * 120;
      const y = 82 + index * 24;
      return <g key={index}>
        {share > 0 && <Stroke path={sweep(center, radius, start, share)} at={at}
          duration={700 + share * 9} color={color} weight={8}
          pen={{ name: roles[index], color }} labelSide={start >= 50 ? 'left' : 'right'} />}
        <Stroke path={`M${width * .51} ${y - 3} h9`} at={at + 200} duration={470} color={color} weight={2} />
        <Label x={width * .57} y={y} at={at + 500} color={color} size={10}>{`${label} · ${cellText(value)}`}</Label>
      </g>;
    })}
    <Label x={center[0]} y={center[1] + 6} at={begin + 2340} anchor="middle" color={PEN.status.color} size={22} strong>{number.format(total)}</Label>
  </>;
}

function Kpis({ block }: { block: DraftBlock }) {
  const { begin, width, section: { rows } } = block;
  const gap = 9;
  const cellWidth = (width - 30 - gap * (rows.length - 1)) / Math.max(1, rows.length);
  return rows.map(([label, value], index) => {
    const left = 15 + index * (cellWidth + gap);
    const at = begin + 570 + index * 120;
    const color = CHART_COLORS[index % CHART_COLORS.length];
    return <g key={index}>
      <Stroke path={rectangle(left, 48, cellWidth, 58)} at={at} duration={1110} color={PEN.kpi.color}
        pen={{ name: `${PEN.kpi.name} ${index + 1}`, color }} labelSide={index % 2 === 0 ? 'right' : 'left'} />
      <Label x={left + 7} y={66} at={at + 540} size={9}>{cellText(label, Math.floor((cellWidth - 13) / 5))}</Label>
      <Label x={left + 7} y={92} at={at + 790} color={PEN.kpi.color} size={20} strong>{cellText(value)}</Label>
    </g>;
  });
}

function DraftTable({ block }: { block: DraftBlock }) {
  const { section: { rows, columns }, width, height, begin } = block;
  const rowsInView = [columns, ...rows];
  const rowHeight = Math.min(23, (height - 67) / rowsInView.length);
  const cellWidth = (width - 24) / columns.length;
  const bottom = 49 + rowHeight * rowsInView.length;
  return <>
    <Stroke path={rectangle(12, 49, width - 24, bottom - 49)} at={begin + 560} duration={1260} color={PEN.table.color} pen={PEN.table} />
    {columns.slice(1).map((_, index) => {
      const x = 12 + (index + 1) * cellWidth;
      const pen = index === 0 ? PEN.column : index === columns.length - 2 ? PEN.grid : undefined;
      return <Stroke key={index} path={`M${x} 49 V${bottom}`} at={begin + 750 + index * 77}
        duration={pen ? 1150 : 460} color={GRID_COLOR} pen={pen} labelSide={index === 0 ? 'left' : 'right'} />;
    })}
    {rowsInView.map((row, index) => {
      const y = 49 + index * rowHeight;
      const at = begin + 920 + index * Math.min(170, 1300 / rowsInView.length);
      const firstRow = index === 1;
      const lastRow = index > 1 && index === rowsInView.length - 1;
      return <g key={index}>
        {index > 0 && <Stroke path={firstRow ? `M${width - 12} ${y} H12` : `M12 ${y} H${width - 12}`}
          at={lastRow ? begin + 1100 : at} duration={firstRow || lastRow ? 1120 : 310} color={GRID_COLOR}
          pen={firstRow ? PEN.row : lastRow ? PEN.review : undefined} labelSide={firstRow ? 'left' : 'right'} />}
        {row.map((value, column) => <Label key={column} x={16 + column * cellWidth} y={y + rowHeight * .68}
          at={at + 220} size={Math.min(10, rowHeight * .65)} color={index === 0 ? PEN.table.color : undefined}>
          {cellText(value, Math.max(3, Math.floor((cellWidth - 8) / 5)))}
        </Label>)}
      </g>;
    })}
  </>;
}

function Content({ block }: { block: DraftBlock }) {
  if (!block.section.rows.length) return <Label x={16} y={68} at={block.begin + 1100}>Chưa có dữ liệu phù hợp.</Label>;
  switch (block.section.type) {
    case 'kpi': return <Kpis block={block} />;
    case 'trend': return <Trend block={block} />;
    case 'radar': return <Radar block={block} />;
    case 'status': return <Status block={block} />;
    case 'notes': return <>
      <Stroke path={`M18 83 H${block.width / 2}`} at={block.begin + 590} duration={1120} color={PEN.notes.color} pen={PEN.notes} />
      <Stroke path={`M${block.width - 18} 83 H${block.width / 2}`} at={block.begin + 710} duration={1030}
        color={PEN.notes.color} pen={PEN.review} labelSide="left" />
      <Label x={18} y={72} at={block.begin + 1310} color={PEN.notes.color}>
        {cellText(block.section.rows[0][0], Math.floor((block.width - 34) / 7))}
      </Label>
    </>;
    default: return <DraftTable block={block} />;
  }
}

export function ReportBlueprint({ report, layout, frame, spotlight, svgRef }: {
  report: ReportDocument; layout: ReturnType<typeof draftLayout>; frame: Frame; spotlight?: DraftWave;
  svgRef: RefObject<SVGSVGElement | null>;
}) {
  return <svg ref={svgRef} className="rs-drafting-svg" viewBox="0 0 1000 680" role="img" aria-label="Bản vẽ đang được dựng từ số liệu báo cáo">
    <g className="rs-drafting-camera" style={{ transform: frameTransform(frame) }}>
      {layout.pages.map(({ y, begins }, index) => <g key={y} transform={`translate(0 ${y})`}>
        <rect className="rs-draft-sheet" width={SHEET_WIDTH} height={SHEET_HEIGHT} fill="#14273b" opacity="0">
          <animate attributeName="opacity" from="0" to="1" begin={`${begins}ms`} dur="530ms" fill="freeze" />
        </rect>
        <Stroke path={`M0 0 H${SHEET_WIDTH} V${SHEET_HEIGHT}`} at={begins} duration={1580} color={PEN.layout.color} pen={PEN.layout} />
        <Stroke path={`M${SHEET_WIDTH} ${SHEET_HEIGHT} H0 V0`} at={begins + 140} duration={1510}
          color={PEN.layout.color} pen={PEN.margin} labelSide="left" />
        <Stroke path="M684 110 H36" at={begins + 360} duration={1060} color={GRID_COLOR} pen={PEN.title} labelSide="left" />
        <Stroke path="M36 945 H684 V996 H36 Z" at={begins + 320} duration={1340} color={GRID_COLOR} pen={PEN.footer} />
        <Stroke path="M36 968 H684 M536 945 V996" at={begins + 530} duration={1100} color={GRID_COLOR} />
        <Label x={36} y={41} at={begins + 580} color={PEN.layout.color}>{report.organization || 'DigiTalent AI'}</Label>
        <Label x={36} y={80} at={begins + 860} size={27} strong>{cellText(report.title, 43)}</Label>
        <Label x={51} y={985} at={begins + 1510} size={11}>{cellText(report.department, 48)}</Label>
        <Label x={667} y={985} at={begins + 1590} anchor="end" size={11}>{`Trang ${index + 1} / ${layout.pages.length}`}</Label>
      </g>)}
      {layout.waves.map((wave) => <g key={wave.blocks[0].section.type} className="rs-draft-wave"
        data-spotlight={spotlight ? wave === spotlight : undefined}>
        {wave.blocks.map((block) => (
          <g key={block.section.type} transform={`translate(${block.x} ${block.y})`} data-draft-block={block.section.type}>
            <rect className="rs-draft-focus" x="-5" y="-5" width={block.width + 10} height={block.height + 10} rx="6" />
            <Stroke path={`M0 0 H${block.width} V${block.height}`} at={block.begin} duration={1380} color="#547894" pen={PEN.layout} labelSide="left" />
            <Stroke path={`M${block.width} ${block.height} H0 V0`} at={block.begin + 150} duration={1390}
              color="#547894" pen={PEN.margin} compact />
            <Stroke path={`M${block.width} 34 H0`} at={block.begin + 340} duration={1270}
              color={GRID_COLOR} pen={PEN.title} labelSide="left" />
            <Label x={14} y={23} at={block.begin + 480} size={13} strong>{cellText(block.section.title, Math.floor((block.width - 28) / 7.5))}</Label>
            <Content block={block} />
          </g>
        ))}
      </g>)}
    </g>
  </svg>;
}
