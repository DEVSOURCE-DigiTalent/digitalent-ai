import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_EMAILS, signInAsMock, signOut } from '@/test/session';
import {
  digitalNewsService,
  type DigitalNewsOverview,
  type NewsAiInsight,
  type NewsArticle,
  type NewsSearchResult,
  type NewsTopic,
} from '@/services/digital-news.service';
import { recentKey } from '../lib/search';
import { DigitalNewsPage } from '../pages/DigitalNewsPage';

const article = (id: string, extra: Partial<NewsArticle> = {}): NewsArticle => ({
  id,
  title: `Tin ${id}`,
  url: `https://example.org/${id}`,
  publishedAt: '2026-12-04T03:00:00Z',
  source: { id: `s-${id}`, code: id, name: `Nguồn ${id}`, kind: 'PRESS', region: 'VN', language: 'vi' },
  domains: [6],
  topics: ['AI_GENAI'],
  isPolicy: false,
  documentRefs: [],
  storyId: id,
  storySourceCount: 1,
  alsoReportedBy: [],
  ...extra,
});

const topic = (code: string, label: string, extra: Partial<NewsTopic>): NewsTopic => ({
  code, label, domain: 6, count: 0, previous: 0, domestic: 0, international: 0, domesticShare: 0, internationalShare: 0,
  signal: null, trend: 'STEADY', ...extra,
});

const gov = article('gov', {
  title: 'VinFuture 2026: Giải mã nền tảng của nền kinh tế AI',
  source: { id: 's-gov', code: 'BAOCHINHPHU', name: 'Báo Chính phủ', kind: 'GOVERNMENT', region: 'VN', language: 'vi' },
  storyId: 'story-1',
  storySourceCount: 2,
});
const press = article('press', {
  title: 'VinFuture 2026: Tìm lời giải cho kinh tế AI',
  source: { id: 's-dt', code: 'DANTRI', name: 'Dân trí', kind: 'PRESS', region: 'VN', language: 'vi' },
  storyId: 'story-1',
  storySourceCount: 2,
});
const policy = article('law', {
  title: 'Call for evidence on the Digital Services Act evaluation',
  source: { id: 's-eu', code: 'EU_DIGITAL', name: 'EU Digital Strategy', kind: 'ORGANIZATION', region: 'INTL', language: 'en' },
  isPolicy: true,
  documentRefs: ['Digital Services Act'],
  domains: [2],
});

const overview: DigitalNewsOverview = {
  generatedAt: '2026-12-05T02:00:00Z',
  lastRefreshAt: '2026-12-05T01:30:00Z',
  refreshMinutes: 120,
  days: 7,
  collectingSince: '2026-10-01T00:00:00Z',
  comparisonReady: true,
  totals: {
    articles: 40, previousArticles: 20, domestic: 25, international: 15, policies: 3, sharedStories: 1,
    activeSources: 24, domesticSources: 9, internationalSources: 15,
  },
  daily: Array.from({ length: 7 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 10, 29 + i)).toISOString().slice(0, 10), domestic: i, international: 7 - i,
  })),
  domains: [1, 2, 3, 4, 5, 6].map((number) => ({
    number,
    name: ['Khai thác dữ liệu và thông tin', 'Giao tiếp và hợp tác trong môi trường số', 'Sáng tạo nội dung số', 'An toàn',
      'Giải quyết vấn đề', 'Ứng dụng trí tuệ nhân tạo'][number - 1],
    count: number === 6 ? 30 : number === 2 ? 3 : 0,
    previous: number === 6 ? 15 : 0,
    domestic: number === 6 ? 20 : 0,
    international: number === 6 ? 10 : number === 2 ? 3 : 0,
    topTopics: number === 6 ? ['AI_GENAI'] : [],
    leadArticleId: number === 6 ? 'gov' : null,
  })),
  topics: [
    topic('AI_GENAI', 'AI tạo sinh & mô hình ngôn ngữ', { count: 20, domestic: 12, international: 8, domesticShare: 0.5, internationalShare: 0.4, trend: 'RISING', previous: 6 }),
    topic('AI_AGENTS', 'Tác tử AI & tự động hóa', { count: 6, domestic: 1, international: 5, domesticShare: 0.04, internationalShare: 0.33, signal: 'EARLY_SIGNAL' }),
  ],
  stories: [{
    id: 'story-1', title: gov.title, leadArticleId: 'gov', articleIds: ['gov', 'press'], sourceCount: 2, domesticSources: 2,
    internationalSources: 0, kinds: { GOVERNMENT: 1, PRESS: 1 }, domains: [6], topics: ['AI_GENAI'],
    firstSeen: '2026-12-03T02:00:00Z', lastSeen: '2026-12-04T03:00:00Z',
  }],
  policyArticleIds: ['law'],
  sources: [
    { id: 's-gov', code: 'BAOCHINHPHU', name: 'Báo Chính phủ', publisher: 'Văn phòng Chính phủ', kind: 'GOVERNMENT', region: 'VN', language: 'vi', homeUrl: 'https://baochinhphu.vn', health: 'OK', articles: 5, lastSuccessAt: '2026-12-05T01:30:00Z', latestArticleAt: '2026-12-04T03:00:00Z' },
    { id: 's-eu', code: 'EU_DIGITAL', name: 'EU Digital Strategy', publisher: 'European Commission', kind: 'ORGANIZATION', region: 'INTL', language: 'en', homeUrl: 'https://digital-strategy.ec.europa.eu', health: 'FAILING', articles: 1, lastSuccessAt: null, latestArticleAt: null },
  ],
  articles: [gov, press, policy],
};

const evidence = (item: NewsArticle) => ({
  articleId: item.id, title: item.title, url: item.url, sourceName: item.source.name, kind: item.source.kind,
  region: item.source.region, publishedAt: item.publishedAt,
});

const insight: NewsAiInsight = {
  status: 'READY',
  days: 7,
  focus: null,
  generatedAt: '2026-12-05T02:10:00Z',
  model: 'gemini-3.1-flash-lite',
  articles: 40,
  articlesRead: 30,
  comparable: true,
  outdated: false,
  headline: 'Kinh tế AI thành chủ đề chung của chính phủ và báo chí',
  summary: 'Các nguồn trong nước cùng nói về nền tảng của kinh tế AI [1][2].',
  trends: [{
    title: 'Doanh nghiệp đẩy nhanh AI tạo sinh',
    direction: 'RISING',
    impact: 3,
    horizon: 'NOW',
    explanation: 'Hai nguồn cùng đưa tin về giải thưởng VinFuture và kinh tế AI.',
    implication: 'Nhân viên cần biết dùng AI tạo sinh an toàn.',
    domains: [6],
    topics: ['AI_GENAI'],
    evidence: [evidence(gov), evidence(press)],
    sources: 2,
    domestic: 2,
    international: 0,
  }],
  signals: [{
    title: 'Châu Âu xem lại luật dịch vụ số',
    explanation: 'EU lấy ý kiến về Digital Services Act.',
    domains: [5],
    evidence: [evidence(policy)],
  }],
  // No "when": the plan puts it where its trend sits (act now → within 30 days).
  actions: [{ title: 'Cho nhân viên học khóa AI cơ bản', detail: 'Bắt đầu từ lĩnh vực 6.', domain: 6, trends: [1] }],
};

const scam = article('scam', {
  title: 'Cảnh báo lừa đảo trực tuyến dịp Tết',
  domains: [4],
  topics: ['CYBER'],
});

const searchResult: NewsSearchResult = {
  query: 'lừa', days: 7, total: 12, domestic: 9, international: 3, stories: 8, policies: 1,
  daily: overview.daily,
  topTopics: [{ code: 'CYBER', label: 'An ninh mạng & lừa đảo', domain: 4, count: 10 }],
  topSources: [],
  articles: [scam],
  topics: [{ code: 'CYBER', label: 'An ninh mạng & lừa đảo', domain: 4, count: 14 }],
  domains: [{ number: 4, name: 'An toàn', count: 14 }],
  sources: [],
  documents: [],
};

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/enterprise/digital-news']}>
        <DigitalNewsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DigitalNewsPage', () => {
  beforeEach(() => {
    vi.spyOn(digitalNewsService, 'overview').mockResolvedValue(overview);
    vi.spyOn(digitalNewsService, 'aiInsight').mockResolvedValue(insight);
    vi.spyOn(digitalNewsService, 'search').mockResolvedValue(searchResult);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    signOut();
  });

  it('reads the week as a front page: lead story, coverage, domains, mirror, policies, sources', async () => {
    signInAsMock(MOCK_EMAILS.owner);
    vi.spyOn(digitalNewsService, 'articles').mockResolvedValue({ items: [gov, policy], pageIndex: 1, pageSize: 12, totalItems: 2, totalPages: 1 });
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Bản tin năng lực số & AI' })).toBeInTheDocument();
    expect(await screen.findByText('9 nguồn trong nước · 15 nguồn quốc tế')).toBeInTheDocument();
    // The masthead keeps the title, the window and the search: no figures the sections below already tell.
    expect(screen.getByRole('group', { name: 'Khoảng thời gian' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^40 tin/ })).not.toBeInTheDocument();
    // The AI domain (30 vs 15) doubled: its lens tile says so.
    expect(screen.getByText('▲ 100% so với 7 ngày trước')).toBeInTheDocument();

    const lead = screen.getByRole('region', { name: /^VinFuture 2026: Giải mã/ });
    expect(within(lead).getByText('2 nguồn cùng đưa tin')).toBeInTheDocument();
    expect(within(lead).getByText('1 cơ quan chính phủ · 1 báo chí')).toBeInTheDocument();
    const links = within(lead).getAllByRole('link');
    expect(links.every((link) => link.getAttribute('rel') === 'noopener noreferrer')).toBe(true);

    const lens = screen.getByRole('region', { name: 'Lăng kính 6 lĩnh vực năng lực số' });
    expect(within(lens).getAllByRole('link', { name: 'Khóa học lĩnh vực này' }).map((link) => link.getAttribute('href')))
      .toContain('/enterprise/courses?focus=M6-F');
    // Domains 1, 3, 4 and 5 had no news this week.
    expect(within(lens).getAllByText('Chưa có tin trong 7 ngày qua')).toHaveLength(4);

    expect(screen.getByText('Quốc tế dành 33% tin cho “Tác tử AI & tự động hóa”, trong nước 4%.')).toBeInTheDocument();
    expect(screen.getByText('Digital Services Act')).toBeInTheDocument();
    expect(screen.getByText('2 nguồn · 1 đang đọc tốt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cập nhật ngay/ })).toBeInTheDocument();
    expect(await screen.findByText('2 tin · đang xem 2')).toBeInTheDocument();
  });

  it('does not compare with a week it has not read yet', async () => {
    signInAsMock(MOCK_EMAILS.owner);
    vi.mocked(digitalNewsService.overview).mockResolvedValue({
      ...overview,
      collectingSince: '2026-12-05T01:30:00Z',
      comparisonReady: false,
      topics: overview.topics.map((t) => ({ ...t, trend: 'STEADY' })),
    });
    vi.spyOn(digitalNewsService, 'articles').mockResolvedValue({ items: [gov], pageIndex: 1, pageSize: 12, totalItems: 1, totalPages: 1 });
    renderPage();

    const topics = await screen.findByRole('region', { name: 'Chủ đề nhiều tin nhất' });
    expect(screen.queryByText(/so với 7 ngày trước/)).not.toBeInTheDocument();
    expect(within(topics).getByRole('button', { name: 'AI tạo sinh & mô hình ngôn ngữ: 20 tin. Xem các tin.' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Chủ đề đang lên' })).not.toBeInTheDocument();
  });

  it('lets each section narrow the news list', async () => {
    signInAsMock(MOCK_EMAILS.owner);
    const articles = vi.spyOn(digitalNewsService, 'articles')
      .mockResolvedValue({ items: [gov], pageIndex: 1, pageSize: 12, totalItems: 1, totalPages: 1 });
    renderPage();
    await screen.findByText('1 tin · đang xem 1');
    expect(articles).toHaveBeenLastCalledWith(expect.objectContaining({ days: 7, collapse: true, pageIndex: 1 }));

    fireEvent.click(screen.getByRole('button', { name: /Tác tử AI & tự động hóa: trong nước 4%/ }));
    await waitFor(() => expect(articles).toHaveBeenLastCalledWith(expect.objectContaining({ topic: 'AI_AGENTS', collapse: true })));
    expect(screen.getByRole('button', { name: /Chủ đề: Tác tử AI/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Đọc cả 2 bài về sự kiện này' }));
    await waitFor(() => expect(articles).toHaveBeenLastCalledWith(expect.objectContaining({ storyId: 'story-1', collapse: false })));
    expect(articles).toHaveBeenLastCalledWith(expect.not.objectContaining({ topic: 'AI_AGENTS' }));

    fireEvent.click(screen.getByRole('button', { name: 'Xem 3 văn bản của 7 ngày qua' }));
    await waitFor(() => expect(articles).toHaveBeenLastCalledWith(expect.objectContaining({ policyOnly: true })));
    expect(articles).toHaveBeenLastCalledWith(expect.not.objectContaining({ storyId: 'story-1' }));
  });

  it('keeps read-later articles in this browser and hides refreshing from employees', async () => {
    const user = signInAsMock(MOCK_EMAILS.employee);
    vi.spyOn(digitalNewsService, 'articles').mockResolvedValue({ items: [press], pageIndex: 1, pageSize: 12, totalItems: 1, totalPages: 1 });
    renderPage();
    await screen.findByText('1 tin · đang xem 1');

    expect(screen.queryByRole('button', { name: /Cập nhật ngay/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Lộ trình của tôi' })[0]).toHaveAttribute('href', '/enterprise/me/path');

    fireEvent.click(screen.getByRole('button', { name: 'Đọc sau' }));
    expect(JSON.parse(localStorage.getItem(`dt-news-saved:${user.id}`) ?? '[]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Đọc sau \(1\)/ }));
    const feed = screen.getByRole('region', { name: 'Dòng tin' });
    const saved = await within(feed).findByRole('link', { name: /VinFuture 2026: Tìm lời giải/ });
    expect(saved).toHaveAttribute('href', press.url);
  });

  it('shows the AI trends as the AI\'s, each with the articles it rests on', async () => {
    signInAsMock(MOCK_EMAILS.owner);
    const articles = vi.spyOn(digitalNewsService, 'articles')
      .mockResolvedValue({ items: [gov], pageIndex: 1, pageSize: 12, totalItems: 1, totalPages: 1 });
    renderPage();

    const ai = await screen.findByRole('region', { name: 'Xu hướng do AI phân tích' });
    expect(digitalNewsService.aiInsight).toHaveBeenCalledWith(7, null);
    expect(within(ai).getByText('Do AI viết · cần kiểm chứng')).toBeInTheDocument();
    expect(await within(ai).findByText(insight.headline)).toBeInTheDocument();
    expect(within(ai).getByText(/AI đọc 30 tin tiêu biểu trong 40 tin của 7 ngày qua/)).toBeInTheDocument();

    expect(within(ai).getByText('gemini-3.1-flash-lite')).toBeInTheDocument();

    // The map: one mark per trend and signal, on the ring the AI chose; screen readers get what it shows.
    expect(within(ai).getByRole('img', {
      name: 'Bản đồ xu hướng: 1 xu hướng và 1 tín hiệu sớm; 1 ở vòng hành động ngay, 1 ở vòng theo dõi.',
    })).toBeInTheDocument();

    // The list beside it, by ring: the first trend is open, with its direction, impact and evidence.
    const now = within(ai).getByRole('region', { name: /^Hành động ngay/ });
    const trend = within(now).getByRole('button', { name: /Doanh nghiệp đẩy nhanh AI tạo sinh/ });
    expect(trend).toHaveAttribute('aria-expanded', 'true');
    expect(within(trend).getByText('Đang lên')).toBeInTheDocument();
    expect(within(trend).getByText('Tác động cao')).toBeInTheDocument();
    const panel = document.getElementById(trend.getAttribute('aria-controls')!)!;
    expect(within(panel).getByText('Nhân viên cần biết dùng AI tạo sinh an toàn.')).toBeInTheDocument();
    const todo = within(panel).getByRole('list', { name: 'Việc nên làm từ xu hướng này' });
    expect(within(todo).getByText('Trong 30 ngày')).toBeInTheDocument();
    expect(within(panel).getByText('Xem 2 tin làm căn cứ')).toBeInTheDocument();
    const sources = within(panel).getAllByRole('link', { hidden: true });
    expect(sources.map((link) => link.getAttribute('href'))).toEqual([gov.url, press.url]);
    expect(sources.every((link) => link.getAttribute('rel') === 'noopener noreferrer')).toBe(true);

    // An early signal sits on the watch ring; opening it folds the trend.
    const watch = within(ai).getByRole('region', { name: /^Theo dõi/ });
    const signal = within(watch).getByRole('button', { name: /Châu Âu xem lại luật dịch vụ số/ });
    fireEvent.click(signal);
    expect(signal).toHaveAttribute('aria-expanded', 'true');
    expect(trend).toHaveAttribute('aria-expanded', 'false');
    expect(within(watch).getByText('Căn cứ: 1 tin')).toBeInTheDocument();

    // The plan: the action without its own lane follows its trend into "within 30 days", and leads back to it.
    const plan = within(ai).getByRole('region', { name: 'Doanh nghiệp nên làm gì' });
    const lane = within(plan).getByText('Trong 30 ngày').closest('li')!;
    expect(within(lane).getByText('Cho nhân viên học khóa AI cơ bản')).toBeInTheDocument();
    expect(within(lane).getByRole('link', { name: 'Khóa học lĩnh vực này' })).toHaveAttribute('href', '/enterprise/courses?focus=M6-F');
    fireEvent.click(within(lane).getByRole('button', { name: 'Xem xu hướng 1' }));
    expect(trend).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(within(ai).getByRole('button', { name: 'Lọc tin cùng chủ đề' }));
    await waitFor(() => expect(articles).toHaveBeenLastCalledWith(expect.objectContaining({ topic: 'AI_GENAI' })));
  });

  it('says when the AI is not switched on and keeps the rest of the page', async () => {
    signInAsMock(MOCK_EMAILS.owner);
    vi.mocked(digitalNewsService.aiInsight).mockRejectedValue({
      response: { status: 400, data: { success: false, message: 'AI', errors: [{ field: null, message: 'AI_NOT_CONFIGURED' }] } },
    });
    vi.spyOn(digitalNewsService, 'articles').mockResolvedValue({ items: [gov], pageIndex: 1, pageSize: 12, totalItems: 1, totalPages: 1 });
    renderPage();

    expect(await screen.findByText(/AI chưa được bật cho bản tin/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /^VinFuture 2026: Giải mã/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Thử lại/ })).not.toBeInTheDocument();
  });

  it('the search box says what the bulletin holds and takes the reader there', async () => {
    const user = signInAsMock(MOCK_EMAILS.owner);
    const articles = vi.spyOn(digitalNewsService, 'articles')
      .mockResolvedValue({ items: [gov], pageIndex: 1, pageSize: 12, totalItems: 1, totalPages: 1 });
    renderPage();

    const box = await screen.findByRole('combobox', { name: 'Tìm trong bản tin' });
    // Before typing: the topics talked about most and shortcuts.
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    const list = screen.getByRole('listbox', { name: 'Gợi ý tìm kiếm' });
    expect(within(list).getByRole('option', { name: /AI tạo sinh & mô hình ngôn ngữ/ })).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: 'Chỉ văn bản, chính sách' })).toBeInTheDocument();

    fireEvent.change(box, { target: { value: 'lừa' } });
    await waitFor(() => expect(digitalNewsService.search).toHaveBeenCalledWith('lừa', 7));
    expect(await within(list).findByRole('option', { name: /^Xem cả 12 tin về/ })).toBeInTheDocument();
    expect(screen.getByText('8 sự kiện', { exact: false })).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: /^Hỏi AI: xu hướng quanh/ })).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: /^An toàn/ })).toBeInTheDocument();
    expect(list.querySelector('mark')).not.toBeNull();

    // Enter applies the words to the news list and keeps them in the recent searches.
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(articles).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'lừa' })));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(recentKey(user.id)) ?? '[]')).toEqual(['lừa']);

    // A topic narrows the list to it.
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /^An ninh mạng & lừa đảo/ }));
    await waitFor(() => expect(articles).toHaveBeenLastCalledWith(expect.objectContaining({ topic: 'CYBER' })));

    // "Hỏi AI" reads the articles about the words, chosen with the arrows.
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.getAttribute('aria-activedescendant')).toBe(
      within(screen.getByRole('listbox')).getByRole('option', { name: /^Hỏi AI/ }).id,
    );
    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter' });
    });
    await waitFor(() => expect(digitalNewsService.aiInsight).toHaveBeenLastCalledWith(7, 'lừa'));
    expect(await screen.findByRole('button', { name: /Về: lừa/ })).toBeInTheDocument();
  });

  it('offers no search box on an empty bulletin', async () => {
    signInAsMock(MOCK_EMAILS.owner);
    vi.mocked(digitalNewsService.overview).mockResolvedValue({
      ...overview, totals: { ...overview.totals, articles: 0 }, stories: [], articles: [], topics: [],
    });
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bản tin năng lực số & AI' });
    await waitFor(() => expect(digitalNewsService.overview).toHaveBeenCalled());
    expect(screen.queryByRole('combobox', { name: 'Tìm trong bản tin' })).not.toBeInTheDocument();
    expect(digitalNewsService.aiInsight).not.toHaveBeenCalled();
  });
});
