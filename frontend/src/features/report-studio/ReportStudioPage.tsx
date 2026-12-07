import { useState, type PointerEvent } from 'react';
import { ArrowUpRight, Building2, Copy, FileText, FolderOpen, LayoutTemplate, Plus, Search, Star, Trash2 } from 'lucide-react';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useManagedDepartment } from '@/hooks/use-managed-department';
import { PERMISSIONS, usePermission } from '@/hooks/use-permission';
import { LoadError } from '@/features/pulse-employee/components/ui';
import { NoDepartment } from '@/features/pulse-manager/components/ManagerUi';
import { PageLoading } from '@/components/shared/LoadingState';
import { Modal } from '@/components/shared/Modal';
import { fromTemplate, librarySchema, TEMPLATES, type LibraryItem, type ReportDefinition, type SectionType, type Source } from './report-definition';
import { ReportBlockArtwork } from './ReportBlockArtwork';
import { ReportDesigner } from './ReportDesigner';
import { SlidingControl } from './SlidingControl';
import './report-studio.css';

function readLibrary(key: string): LibraryItem[] {
  try {
    const parsed = librarySchema.safeParse(JSON.parse(localStorage.getItem(key) ?? '[]'));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function Thumbnail({ blocks }: { blocks: SectionType[] }) {
  return <div className="rs-thumbnail" aria-hidden="true"><div className="rs-thumbnail-paper">
    <i className="rs-thumbnail-title" />
    {blocks.length > 0 ? <div className="rs-thumbnail-blocks">{blocks.slice(0, 4).map((type) =>
      <ReportBlockArtwork key={type} type={type} />)}</div> : <FileText size={23} />}
  </div></div>;
}

function pointLight(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return;
  const element = event.currentTarget;
  const rect = element.getBoundingClientRect();
  element.style.setProperty('--rs-light-x', `${event.clientX - rect.left}px`);
  element.style.setProperty('--rs-light-y', `${event.clientY - rect.top}px`);
}

const featuredTemplates = TEMPLATES.slice(0, 3);
const featuredLabels = ['Đội ngũ', 'Đào tạo', 'Năng lực TT02'];

function LibraryHero({ department, onOpen }: { department: string; onOpen: (definition: ReportDefinition) => void }) {
  const [selected, setSelected] = useState(0);
  const featured = featuredTemplates[selected];

  return <header className="rs-hero" onPointerMove={pointLight}>
    <div className="rs-hero-grid" aria-hidden="true"><i /><i /><i /></div>
    <div className="rs-hero-copy">
      <span className="rs-org"><Building2 size={15} aria-hidden="true" />{department}</span>
      <h1>Report Studio</h1>
      <p>Tạo báo cáo học tập và năng lực cho phòng ban bạn phụ trách.</p>
      <button type="button" className="rs-primary" onClick={() => onOpen(fromTemplate(TEMPLATES[TEMPLATES.length - 1]))}>
        <Plus size={19} aria-hidden="true" />Tạo báo cáo
      </button>
    </div>
    <section className="rs-featured" aria-label="Xem trước mẫu báo cáo" data-template={featured.blocks[0]}>
      <SlidingControl label="Mẫu xem trước" value={featured.name}>
        {featuredTemplates.map((template, index) => <button type="button" key={template.name}
          aria-pressed={index === selected} onClick={() => setSelected(index)}>{featuredLabels[index]}</button>)}
      </SlidingControl>
      <div className="rs-featured-preview" key={featured.name}>
        <div className="rs-featured-text">
          <h2>{featured.name}</h2>
          <p>{featured.description}</p>
          <button type="button" className="rs-featured-open" aria-label={`Dùng mẫu ${featured.name}`}
            onClick={() => onOpen(fromTemplate(featured))}>Dùng mẫu <ArrowUpRight size={16} aria-hidden="true" /></button>
        </div>
        <Thumbnail blocks={featured.blocks} />
      </div>
    </section>
  </header>;
}

function ReportLibrary({ userId, organization }: { userId: string; organization: string }) {
  const { department, departments, selectDepartment, isLoading, isError, refetch } = useManagedDepartment();
  const { can } = usePermission();
  const allowedSources: Source[] = ['activity', 'courses'];
  if (can(PERMISSIONS.EMPLOYEE_READ)) allowedSources.push('competency');
  const key = `dt-report-studio-v1:${userId}`;
  const [library, setLibrary] = useState(() => readLibrary(key));
  const [opening, setOpening] = useState<{ key: string; definition: ReportDefinition; draftId?: string }>();
  const [filter, setFilter] = useState<'all' | 'draft' | 'template' | 'favorite'>('all');
  const [search, setSearch] = useState('');
  const [saveStatus, setSaveStatus] = useState('');
  const [pendingDelete, setPendingDelete] = useState<LibraryItem>();

  if (isLoading && !department) return <PageLoading label="Đang tải phạm vi báo cáo" />;
  if (isError) return <LoadError message="Không tải được danh sách phòng ban." onRetry={refetch} />;
  if (!department) return <NoDepartment />;

  function open(definition: ReportDefinition, draftId?: string) {
    setOpening({ key: crypto.randomUUID(), definition, draftId });
    setSaveStatus('');
  }

  function persist(next: LibraryItem[], message: string) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setLibrary(next);
      setSaveStatus(message);
      return true;
    } catch {
      setSaveStatus('Trình duyệt không lưu được cấu hình báo cáo.');
      return false;
    }
  }

  function save(definition: ReportDefinition, template: boolean) {
    const id = (!template && opening?.draftId) || crypto.randomUUID();
    const existing = library.find((item) => item.id === id);
    const file: LibraryItem = {
      id, definition: { ...definition, title: definition.title.trim(), notes: template ? '' : definition.notes },
      kind: template ? 'template' : 'draft',
      favorite: existing?.favorite ?? false, updatedAt: new Date().toISOString(),
    };
    if (persist([file, ...library.filter((item) => item.id !== id)], template ? 'Đã lưu mẫu cá nhân.' : 'Đã lưu bản nháp.') && !template)
      setOpening((current) => current && ({ ...current, draftId: id }));
  }

  const status = <p className="rs-library-status" role="status">{saveStatus}</p>;
  if (opening) return <div className="rs-studio">
    {status}
    <ReportDesigner key={opening.key} initial={opening.definition} department={department} departments={departments}
      organization={organization} allowedSources={allowedSources} canExport={can(PERMISSIONS.REPORT_EXPORT)}
      canInsight={can(PERMISSIONS.ASSISTANT_CHAT)}
      onDepartment={selectDepartment} onExit={() => { setSaveStatus(''); setOpening(undefined); }} onSave={save} />
  </div>;

  const query = search.trim().toLocaleLowerCase('vi');
  const saved = library.filter((item) => (
    (filter === 'all' || (filter === 'favorite' ? item.favorite : item.kind === filter)) &&
    item.definition.title.toLocaleLowerCase('vi').includes(query)
  ));
  const templates = TEMPLATES.filter((template) => template.name.toLocaleLowerCase('vi').includes(query));

  return <div className="rs-studio">
    <LibraryHero department={department.name} onOpen={open} />
    <div className="rs-library">
      <label className="rs-search"><Search size={18} aria-hidden="true" />
        <input type="search" aria-label="Tìm báo cáo hoặc mẫu" placeholder="Tìm báo cáo hoặc mẫu"
          value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      {(filter === 'all' || filter === 'template') && <section aria-labelledby="rs-template-library">
        <h2 id="rs-template-library">Mẫu báo cáo</h2>
        {templates.length ? <div className="rs-template-grid">{templates.map((template) => (
          <button type="button" className="rs-template" data-template={template.blocks[0] ?? 'blank'} key={template.name}
            onPointerMove={pointLight} onClick={() => open(fromTemplate(template))}>
            <Thumbnail blocks={template.blocks} />
            <span className="rs-template-label"><strong>{template.name}</strong><ArrowUpRight size={16} /></span>
            <span className="rs-template-description">{template.description}</span>
          </button>
        ))}</div> : <p>Không tìm thấy mẫu phù hợp.</p>}
      </section>}
      <section aria-labelledby="rs-saved-library">
        <div className="rs-library-heading"><h2 id="rs-saved-library">Báo cáo của tôi</h2>
          <SlidingControl label="Lọc thư viện" value={filter}>
            {(['all', 'draft', 'template', 'favorite'] as const).map((tab, index) => (
              <button type="button" key={tab} aria-pressed={filter === tab} onClick={() => setFilter(tab)}>
                {['Tất cả', 'Bản nháp', 'Mẫu', 'Yêu thích'][index]}
              </button>
            ))}
          </SlidingControl>
        </div>
        {saved.length ? <ul className="rs-saved-list">{saved.map((item) => <li key={item.id}>
          <button type="button" className="rs-open-saved" onClick={() => open(item.definition, item.kind === 'draft' ? item.id : undefined)}>
            {item.kind === 'draft' ? <FileText size={19} /> : <LayoutTemplate size={19} />}
            <span><strong>{item.definition.title}</strong><small>{item.kind === 'draft' ? 'Bản nháp' : 'Mẫu cá nhân'} · {new Date(item.updatedAt).toLocaleDateString('vi-VN')}</small></span>
          </button>
          <button type="button" aria-label={`${item.favorite ? 'Bỏ yêu thích' : 'Yêu thích'} ${item.definition.title}`} aria-pressed={item.favorite}
            className="rs-icon-action" data-tooltip={item.favorite ? 'Bỏ yêu thích' : 'Yêu thích'}
            onClick={() => persist(library.map((entry) => entry.id === item.id ? { ...entry, favorite: !entry.favorite } : entry), item.favorite ? 'Đã bỏ yêu thích.' : 'Đã thêm vào yêu thích.')}>
            <Star size={17} fill={item.favorite ? 'currentColor' : 'none'} />
          </button>
          <button type="button" className="rs-icon-action" data-tooltip="Nhân bản" aria-label={`Nhân bản ${item.definition.title}`} onClick={() => open({
            ...item.definition, title: `Bản sao ${item.definition.title}`.slice(0, 120),
          })}><Copy size={16} /></button>
          <button type="button" aria-label={`Xóa ${item.definition.title}`} aria-haspopup="dialog"
            className="rs-icon-action" data-tooltip="Xóa báo cáo" onClick={() => setPendingDelete(item)}><Trash2 size={16} /></button>
        </li>)}</ul> : <div className="rs-library-empty">
          <FolderOpen size={21} aria-hidden="true" />
          <span>{library.length ? 'Không có báo cáo phù hợp.' : 'Bản nháp và mẫu cá nhân sẽ xuất hiện ở đây sau khi lưu trên thiết bị này.'}</span>
        </div>}
        {status}
      </section>
    </div>
    {pendingDelete && <Modal open onClose={() => setPendingDelete(undefined)} size="sm" className="rs-delete-dialog"
      title="Xóa khỏi thư viện" footer={<>
        <button type="button" onClick={() => setPendingDelete(undefined)}>Giữ lại</button>
        <button type="button" className="rs-delete-confirm" onClick={() => {
          persist(library.filter((item) => item.id !== pendingDelete.id), 'Đã xóa khỏi thư viện.');
          setPendingDelete(undefined);
        }}><Trash2 size={16} aria-hidden="true" />Xóa {pendingDelete.kind === 'draft' ? 'bản nháp' : 'mẫu'}</button>
      </>}>
      <div className="rs-delete-copy"><span aria-hidden="true"><Trash2 size={23} /></span>
        <p>“<strong>{pendingDelete.definition.title}</strong>” sẽ bị xóa khỏi thư viện trên thiết bị này.</p>
      </div>
    </Modal>}
  </div>;
}

export function ReportStudioPage() {
  const user = useCurrentUser((state) => state.user);
  if (!user) return null;
  const account = `${user.organizationId ?? user.organization?.id ?? ''}:${user.id}`;
  return <ReportLibrary key={account} userId={account} organization={user.organization?.name ?? ''} />;
}
