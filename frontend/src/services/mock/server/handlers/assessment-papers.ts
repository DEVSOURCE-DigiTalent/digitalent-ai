import { PERMISSIONS } from '../../../../hooks/use-permission';
import type {
  AnswerFileKind,
  CourseQuestions,
  MyPaper,
  MyPaperDetail,
  NewPaper,
  PaperCopySource,
  PaperPage,
  PaperSettings,
  PaperSources,
  SectionContent,
  SectionKind,
  Submission,
} from '../../../assessment-paper.service';
import {
  activeSections,
  addSection,
  answerFileDto,
  appendChunk,
  assignmentList,
  canAnswer,
  checkReason,
  checkUpload,
  closeRecording,
  copySections,
  counting,
  day,
  dayEnd,
  dueOf,
  ensureOpen,
  filesOfSection,
  isPending,
  keepFile,
  materialTypes,
  moveSection,
  normalizeSettings,
  overdue,
  paperDto,
  PRESETS,
  problemsOf,
  renumber,
  rule as paperRule,
  saveSection,
  sectionDto,
  submitAnswers,
  tracksOf,
  type MockAssignment,
  type MockPaper,
} from '../assessment-paper-logic';
import { COURSES } from '../catalog';
import { HttpError, notFound } from '../http';
import { QUESTION_BANK } from '../personal/question-bank';
import {
  taskCourses,
  canonicalCode,
  eligibility,
  endOf,
  headOf,
  MANAGERS_TASK_TITLE,
  type MockPostAssessmentCampaign,
  type MockPostAssessmentTask,
} from '../post-assessment-logic';
import { route, type RequestContext } from '../router';
import type { OrgData } from '../types';
import { campaignsOf, guard, newId, rule, visibleTaskIds } from './post-assessments';

/**
 * Mock of the paper, assignment and answer endpoints of Đánh giá sau học (G2): PostAssessmentTasksController
 * (`/post-assessments/tasks/{taskId}/paper|assignments`) and MyPostAssessmentsController (`/me/post-assessments`).
 * File contents stay in memory: after a reload the files are listed but cannot be opened.
 */
const P = PERMISSIONS;
const TASKS = '/post-assessments/tasks';
const MINE = '/me/post-assessments';

interface Found {
  data: OrgData;
  campaign: MockPostAssessmentCampaign;
  task: MockPostAssessmentTask;
  owner: boolean;
  employeeId?: string;
}

function findTask(data: OrgData, taskId: string) {
  for (const campaign of campaignsOf(data)) {
    const task = campaign.tasks.find((t) => t.id === taskId);
    if (task) return { campaign, task };
  }
  return undefined;
}

/** A task the caller may see (as the G1 task page). */
function visible(context: RequestContext, data: OrgData): Found {
  const { owner, employeeId } = guard(context);
  const ids = visibleTaskIds(data, owner, employeeId);
  const found = findTask(data, context.params.taskId);
  if (!found || found.campaign.status === 'DRAFT' || (ids !== null && !ids.has(found.task.id))) throw notFound('Không tìm thấy nhiệm vụ đánh giá.');
  return { data, ...found, owner, employeeId };
}

const handles = (found: Found) => (found.task.kind === 'MANAGERS' || found.task.handledByOwner
  ? found.owner
  : Boolean(found.employeeId) && headOf(found.data, found.task.departmentId)?.employeeId === found.employeeId && Boolean(headOf(found.data, found.task.departmentId)?.active));

/** Somebody given this paper who became its head since does not see its answers. */
function ensureNotOwnPaper(found: Found) {
  if (found.employeeId && (found.task.assignments ?? []).some((a) => a.employeeId === found.employeeId && a.status !== 'CANCELLED')) {
    throw new HttpError(403, 'Bạn cũng được giao bài này nên không xem được đề kèm đáp án. Nhờ chủ doanh nghiệp làm thay nhiệm vụ.');
  }
}

/** A task the caller runs, in a running campaign (backend PaperEditor.LoadAsync). */
function editable(context: RequestContext, data: OrgData): Found {
  const found = visible(context, data);
  if (!handles(found)) {
    throw paperRule(409, 'Trưởng phòng đang phụ trách nhiệm vụ này. Bấm “Tôi làm thay” trong đợt để tự làm.', 'TASK_NOT_YOURS', 'taskId');
  }
  ensureNotOwnPaper(found);
  if (found.campaign.status !== 'OPEN' || !(found.task.status === 'OPEN' || found.task.status === 'ASSIGNED')) {
    throw paperRule(409, 'Đợt không còn chạy nên không thay đổi được.', 'CAMPAIGN_NOT_OPEN', 'status');
  }
  return found;
}

/** Changes the paper (not handed out yet) and answers with the whole paper. */
function editPaper(context: RequestContext, change: (paper: MockPaper, found: Found) => void) {
  return context.update((data) => rule(() => {
    const found = editable(context, data);
    const paper = found.task.paper;
    if (!paper) throw notFound('Nhiệm vụ này chưa có bài đánh giá.');
    if (paper.lockedAt) throw paperRule(409, 'Bài đã giao cho nhân viên nên không sửa được nữa.', 'PAPER_LOCKED', 'paper');
    change(paper, found);
    paper.updatedAt = new Date().toISOString();
    return paperDto(paper, found.task.id, true);
  }));
}

const sectionOf = (paper: MockPaper, id: string) => {
  const section = activeSections(paper).find((s) => s.id === id);
  if (!section) throw notFound('Không tìm thấy khối này trong bài.');
  return section;
};

const taskTitle = (data: OrgData, task: MockPostAssessmentTask) =>
  task.kind === 'MANAGERS' ? MANAGERS_TASK_TITLE : headOf(data, task.departmentId)?.departmentName ?? '';

const uploaded = (context: RequestContext): File => {
  const body = context.body as unknown;
  const file = body instanceof FormData ? body.get('file') : null;
  if (!(file instanceof File)) throw new HttpError(400, 'Validation failed.', [{ field: 'file', message: 'Chọn file để tải lên.' }]);
  return file;
};

// ----- The paper -----------------------------------------------------------------------------------------

route('GET', `${TASKS}/:taskId/paper`, (context) => {
  const data = context.org();
  return rule((): PaperPage => {
    const found = visible(context, data);
    ensureNotOwnPaper(found);
    const canEdit = found.campaign.status === 'OPEN' && (found.task.status === 'OPEN' || found.task.status === 'ASSIGNED') && handles(found);
    return {
      paper: found.task.paper ? paperDto(found.task.paper, found.task.id, canEdit) : null,
      campaignId: found.campaign.id,
      campaignName: found.campaign.name,
      campaignObjective: found.campaign.objective,
      taskTitle: taskTitle(data, found.task),
      courses: taskCourses(data, found.campaign, found.task),
      canEdit,
    };
  });
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

/** The papers a person may copy (backend CopySources). */
function copySources(found: Found): { paper: MockPaper; campaign: MockPostAssessmentCampaign; task: MockPostAssessmentTask }[] {
  const headed = new Set(found.data.departments.filter((d) => found.employeeId && d.managerEmployeeId === found.employeeId).map((d) => d.id));
  return campaignsOf(found.data).flatMap((campaign) => campaign.tasks.flatMap((task) => {
    const paper = task.paper;
    if (!paper || activeSections(paper).length === 0) return [];
    if (!found.owner) {
      if ((task.assignments ?? []).some((a) => a.employeeId === found.employeeId && a.status !== 'CANCELLED')) return [];
      if (task.kind !== 'DEPARTMENT' || !(paper.lockedAt || (task.departmentId && headed.has(task.departmentId)))) return [];
    }
    return [{ paper, campaign, task }];
  }));
}

route('GET', `${TASKS}/:taskId/paper/sources`, (context) => {
  const data = context.org();
  return rule((): PaperSources => {
    const found = visible(context, data);
    const copies: PaperCopySource[] = copySources(found)
      .filter((c) => c.task.id !== found.task.id)
      .sort((a, b) => b.paper.updatedAt.localeCompare(a.paper.updatedAt))
      .slice(0, 30)
      .map(({ paper, campaign, task }) => ({
        id: paper.id,
        title: paper.title,
        campaignName: campaign.name,
        departmentName: taskTitle(data, task),
        sectionKinds: activeSections(paper).map((s) => s.kind),
        updatedAt: paper.updatedAt,
      }));
    return { presets: PRESETS.map(({ code, title, description, sectionKinds }) => ({ code, title, description, sectionKinds })), copies };
  });
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('GET', `${TASKS}/:taskId/paper/course-questions`, (context) => {
  const data = context.org();
  return rule((): CourseQuestions[] => {
    const found = visible(context, data);
    const done = new Set(data.assignments
      .filter((a) => a.employeeId === found.employeeId && a.completedAt)
      .map((a) => canonicalCode(COURSES.find((c) => c.id === a.courseId)?.code ?? '')));
    return taskCourses(data, found.campaign, found.task).map((course) => {
      const open = found.owner || done.has(course.code);
      return {
        courseCode: course.code,
        courseTitle: course.title,
        locked: !open,
        questions: open
          ? QUESTION_BANK.filter((q) => q.domainNumber === course.domainNumber && q.level === course.tier).map((q) => ({
            id: q.id,
            moduleTitle: `Năng lực ${q.competencyCode}`,
            text: q.text,
            options: q.options.map((text, index) => ({ id: `${q.id}-o${index}`, text, isCorrect: index === q.correctIndex })),
          }))
          : [],
      };
    });
  });
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('POST', `${TASKS}/:taskId/paper`, (context) => {
  const input = context.body as unknown as NewPaper;
  return context.update((data) => rule(() => {
    const found = editable(context, data);
    const old = found.task.paper;
    if (old?.lockedAt) throw paperRule(409, 'Bài đã giao cho nhân viên nên không sửa được nữa.', 'PAPER_LOCKED', 'paper');
    if (old && activeSections(old).length > 0 && !input.replace) throw paperRule(409, 'Nhiệm vụ đã có bài đang soạn.', 'PAPER_EXISTS', 'paper');
    const now = new Date().toISOString();
    const paper: MockPaper = { id: newId(), title: found.campaign.name.slice(0, 200), instructions: '', sections: [], updatedAt: now };
    if (input.source === 'PRESET') {
      const preset = PRESETS.find((p) => p.code === input.presetCode);
      if (!preset) throw paperRule(400, 'Bài dựng sẵn không còn dùng được. Chọn bài khác.', 'PRESET_INVALID', 'presetCode');
      paper.instructions = preset.instructions;
      for (const block of preset.blocks) addSection(paper, block.kind, newId, block);
    } else if (input.source === 'COPY') {
      const source = copySources(found).find((c) => c.paper.id === input.copyFromId);
      if (!source) throw notFound('Không tìm thấy bài để chép.');
      copySections(source.paper, paper, newId);
    } else if (input.source !== 'BLANK') {
      throw paperRule(400, 'Chọn cách bắt đầu bài.', 'SOURCE_INVALID', 'source');
    }
    found.task.paper = paper;
    return paperDto(paper, found.task.id, true);
  }));
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('PUT', `${TASKS}/:taskId/paper`, (context) => {
  const { title, instructions } = context.body as { title?: string; instructions?: string };
  if (!/[\p{L}\p{Nd}]/u.test(title ?? '')) throw new HttpError(400, 'Validation failed.', [{ field: 'title', message: 'Nhập tên bài.' }]);
  if ((title ?? '').length > 200) throw new HttpError(400, 'Validation failed.', [{ field: 'title', message: 'Tên bài tối đa 200 ký tự.' }]);
  if ((instructions ?? '').length > 4000) throw new HttpError(400, 'Validation failed.', [{ field: 'instructions', message: 'Lời dặn tối đa 4000 ký tự.' }]);
  return editPaper(context, (paper) => {
    paper.title = title!.trim();
    paper.instructions = (instructions ?? '').trim();
  });
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

const KINDS: SectionKind[] = ['MULTIPLE_CHOICE', 'ESSAY', 'FILE_UPLOAD', 'VIDEO_PRESENTATION', 'AUDIO_SCENARIO', 'VIDEO_SCENARIO'];

route('POST', `${TASKS}/:taskId/paper/sections`, (context) => {
  const kind = (context.body as { kind?: SectionKind }).kind;
  if (!kind || !KINDS.includes(kind)) throw new HttpError(400, 'Chọn loại khối.', [{ field: 'kind', message: 'SECTION_KIND_INVALID' }]);
  return editPaper(context, (paper) => {
    addSection(paper, kind, newId);
  });
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('PUT', `${TASKS}/:taskId/paper/sections/:sectionId`, (context) => {
  const input = context.body as unknown as SectionContent;
  return editPaper(context, (paper) => saveSection(sectionOf(paper, context.params.sectionId), input, newId));
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('PUT', `${TASKS}/:taskId/paper/sections/:sectionId/position`, (context) => {
  const toIndex = Number((context.body as { toIndex?: number }).toIndex);
  return editPaper(context, (paper) => moveSection(paper, context.params.sectionId, Number.isFinite(toIndex) ? toIndex : 0));
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('POST', `${TASKS}/:taskId/paper/sections/:sectionId/remove`, (context) => editPaper(context, (paper) => {
  const section = sectionOf(paper, context.params.sectionId);
  section.removed = true;
  renumber(paper);
}), { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('POST', `${TASKS}/:taskId/paper/sections/:sectionId/restore`, (context) => editPaper(context, (paper) => {
  const section = paper.sections.find((s) => s.id === context.params.sectionId);
  if (!section) throw notFound('Không tìm thấy khối này trong bài.');
  if (!section.removed) return;
  if (activeSections(paper).length >= 20) throw paperRule(400, 'Một bài có tối đa 20 khối.', 'TOO_MANY_SECTIONS', 'sections');
  const at = section.sortOrder;
  section.removed = false;
  const others = activeSections(paper).filter((s) => s.id !== section.id);
  others.splice(Math.min(at, others.length), 0, section);
  others.forEach((s, index) => {
    s.sortOrder = index;
  });
}), { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('POST', `${TASKS}/:taskId/paper/sections/:sectionId/material`, (context) => {
  const file = uploaded(context);
  return editPaper(context, (paper) => {
    const section = sectionOf(paper, context.params.sectionId);
    const allowed = materialTypes(section.kind);
    if (allowed.length === 0) throw paperRule(400, 'Khối trắc nghiệm không có file đính kèm.', 'FILE_TYPE_NOT_ALLOWED', 'file');
    const stored = checkUpload(file, allowed, newId());
    keepFile(stored.id, file);
    section.material = stored;
  });
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('POST', `${TASKS}/:taskId/paper/sections/:sectionId/material/remove`, (context) => editPaper(context, (paper) => {
  sectionOf(paper, context.params.sectionId).material = null;
}), { permission: P.POST_ASSESSMENT_TASK_MANAGE });

// ----- Handing it out ------------------------------------------------------------------------------------

route('POST', `${TASKS}/:taskId/assignments`, (context) => {
  const { employeeIds, dueDate } = context.body as { employeeIds?: string[]; dueDate?: string };
  const ids = [...new Set(employeeIds ?? [])];
  if (ids.length === 0) throw new HttpError(400, 'Validation failed.', [{ field: 'employeeIds', message: 'Chọn ít nhất một người làm bài.' }]);
  return context.update((data) => rule(() => {
    const found = editable(context, data);
    const { campaign, task } = found;
    const now = new Date();
    if (now.getTime() > new Date(endOf(campaign.assignDueDate)).getTime()) {
      throw paperRule(409, `Hạn giao bài của đợt là ${day(endOf(campaign.assignDueDate))}. Chủ doanh nghiệp dời hạn thì mới giao tiếp được.`,
        'ASSIGN_WINDOW_CLOSED', 'dueDate');
    }
    const paper = task.paper;
    if (!paper) throw paperRule(400, 'Soạn bài trước khi giao.', 'PAPER_INCOMPLETE', 'paper');
    const problems = problemsOf(paper);
    if (problems.length > 0) throw paperRule(400, `Bài còn ${problems.length} mục chưa xong: ${problems[0]!.message}`, 'PAPER_INCOMPLETE', 'paper');
    const dueAt = dayEnd(dueDate, 'dueDate');
    if (new Date(dueAt).getTime() <= now.getTime() || dueAt > endOf(campaign.submitDueDate)) {
      throw paperRule(400, `Hạn nộp phải từ hôm nay đến ${day(endOf(campaign.submitDueDate))} (hạn nộp bài của đợt).`, 'TASK_DUE_OUTSIDE_CAMPAIGN', 'dueDate');
    }
    if (found.employeeId && ids.includes(found.employeeId)) throw paperRule(400, 'Bạn không tự giao bài cho mình được.', 'SELF_ASSESSMENT', 'employeeIds');
    const nameOf = (id: string) => data.employees.find((e) => e.id === id)?.fullName ?? 'một người không có trong công ty';
    const names = (list: string[]) => [...new Set(list.map(nameOf))].slice(0, 5).join(', ');
    const given = ids.filter((id) => campaign.tasks.some((t) => (t.assignments ?? []).some((a) => a.employeeId === id && a.status !== 'CANCELLED')));
    if (given.length > 0) throw paperRule(409, `Đã có bài trong đợt này: ${names(given)}.`, 'DUPLICATE_ASSIGNMENT', 'employeeIds');
    const pools = eligibility(data, task.departmentId ? [task.departmentId] : campaign.departmentIds);
    const eligible = new Set((task.kind === 'MANAGERS' ? pools.managers : pools.departments.get(task.departmentId ?? '')?.eligible ?? []).map((p) => p.employeeId));
    const refused = ids.filter((id) => !eligible.has(id));
    if (refused.length > 0) {
      const outside = refused.filter((id) => {
        const person = data.employees.find((e) => e.id === id);
        return !person || (task.departmentId && person.departmentId !== task.departmentId);
      });
      throw outside.length > 0
        ? paperRule(400, `Không thuộc bộ phận này: ${names(outside)}.`, 'EMPLOYEE_NOT_IN_DEPARTMENT', 'employeeIds')
        : paperRule(400, `Chưa học xong đủ khóa của vị trí hoặc tài khoản không đăng nhập được: ${names(refused)}.`, 'COURSE_NOT_COMPLETED', 'employeeIds');
    }
    const by = data.employees.find((e) => e.id === found.employeeId);
    const created: MockAssignment[] = ids.map((employeeId) => ({
      id: newId(),
      employeeId,
      assignedByEmployeeId: found.employeeId ?? null,
      assignedByName: by?.fullName ?? context.session.fullName ?? null,
      status: 'ASSIGNED',
      assignedAt: now.toISOString(),
      dueAt,
      title: paper.title,
      instructions: paper.instructions,
      files: [],
    }));
    task.assignments = [...(task.assignments ?? []), ...created];
    paper.lockedAt ??= now.toISOString();
    task.status = 'ASSIGNED';
    return { assignedCount: ids.length };
  }));
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE, message: 'Đã giao bài.' });

function pending(found: Found, assignmentId: string): MockAssignment {
  const assignment = (found.task.assignments ?? []).find((a) => a.id === assignmentId);
  if (!assignment) throw notFound('Không tìm thấy bài đã giao.');
  if (!isPending(assignment.status)) {
    throw assignment.status === 'CANCELLED'
      ? paperRule(409, 'Bài này đã được thu hồi.', 'ASSIGNMENT_CANCELLED', 'status')
      : paperRule(409, 'Nhân viên đã nộp bài này.', 'ALREADY_SUBMITTED', 'status');
  }
  return assignment;
}

route('POST', `${TASKS}/:taskId/assignments/:assignmentId/reopen`, (context) => {
  const { until, reason } = context.body as { until?: string; reason?: string };
  return context.update((data) => rule(() => {
    const text = checkReason(reason);
    const end = dayEnd(until, 'until');
    const found = editable(context, data);
    const assignment = pending(found, context.params.assignmentId);
    const before = dueOf(assignment);
    const reviewDue = endOf(found.campaign.reviewDueDate);
    if (end <= before || new Date(end).getTime() <= Date.now() || end > reviewDue) {
      throw paperRule(400, `Hạn mới phải sau ${day(before)} và không quá ${day(reviewDue)} (hạn chấm của đợt).`, 'REOPEN_INVALID', 'until');
    }
    assignment.reopenedUntil = end;
    assignment.reopenReason = text;
    return assignmentList(data, found.task, found.employeeId, new Date());
  }));
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE, message: 'Đã gia hạn.' });

route('POST', `${TASKS}/:taskId/assignments/:assignmentId/cancel`, (context) => {
  const { reason } = context.body as { reason?: string };
  return context.update((data) => rule(() => {
    const text = checkReason(reason);
    const found = editable(context, data);
    const assignment = pending(found, context.params.assignmentId);
    assignment.status = 'CANCELLED';
    assignment.cancelReason = text;
    if (!(found.task.assignments ?? []).some((a) => a.status !== 'CANCELLED')) {
      found.task.status = 'OPEN';
      if (found.task.paper) found.task.paper.lockedAt = null;
    }
    return assignmentList(data, found.task, found.employeeId, new Date());
  }));
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE, message: 'Đã thu hồi bài.' });

route('GET', `${TASKS}/:taskId/assignments/:assignmentId/submission`, (context) => {
  const data = context.org();
  return rule((): Submission => {
    const found = visible(context, data);
    const list = assignmentList(data, found.task, found.employeeId, new Date());
    const person = list.find((a) => a.id === context.params.assignmentId);
    if (!person) throw notFound('Không tìm thấy bài đã giao.');
    if (person.isSelf) throw new HttpError(403, 'Bạn không xem bài của chính mình ở đây. Mở “Bài đánh giá” trong trang của bạn.');
    const assignment = found.task.assignments!.find((a) => a.id === person.id)!;
    if (assignment.status !== 'SUBMITTED' || !found.task.paper) throw paperRule(409, 'Nhân viên chưa nộp bài này.', 'NOT_SUBMITTED', 'status');
    const submitted = list.filter((a) => a.status === 'SUBMITTED' && !a.isSelf).map((a) => a.id);
    const at = submitted.indexOf(person.id);
    const sections = activeSections(found.task.paper);
    return {
      assignment: person,
      campaignName: found.campaign.name,
      paperTitle: assignment.title,
      sections: sections.map((s) => sectionDto(s, true)),
      answers: sections.map((section) => {
        const answer = assignment.answers?.find((x) => x.sectionId === section.id);
        return {
          sectionId: section.id,
          text: answer?.text ?? null,
          correctCount: answer?.autoPoints ?? null,
          questionCount: section.kind === 'MULTIPLE_CHOICE' ? section.questions.length : 0,
          choices: section.questions.map((q) => {
            const optionId = answer?.choices[q.id] ?? null;
            return { questionId: q.id, optionId, isCorrect: Boolean(q.options.find((o) => o.id === optionId)?.isCorrect) };
          }),
          files: filesOfSection(assignment, section.id),
        };
      }),
      previousId: at > 0 ? submitted[at - 1] : null,
      nextId: at >= 0 && at < submitted.length - 1 ? submitted[at + 1] : null,
    };
  });
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

// ----- The employee's side -------------------------------------------------------------------------------

interface Mine {
  campaign: MockPostAssessmentCampaign;
  task: MockPostAssessmentTask;
  assignment: MockAssignment;
}

function myPapers(data: OrgData, employeeId: string | undefined): Mine[] {
  if (!employeeId) return [];
  return campaignsOf(data).flatMap((campaign) => campaign.tasks.flatMap((task) =>
    (task.assignments ?? []).filter((a) => a.employeeId === employeeId).map((assignment) => ({ campaign, task, assignment }))));
}

function mine(context: RequestContext, data: OrgData): Mine {
  const found = myPapers(data, context.session.employeeId).find((m) => m.assignment.id === context.params.id);
  if (!found) throw notFound('Không tìm thấy bài đánh giá.');
  return found;
}

function myPaper(m: Mine, now: Date): MyPaper {
  const { assignment } = m;
  return {
    id: assignment.id,
    title: assignment.title,
    campaignName: m.campaign.name,
    status: assignment.status,
    assignedAt: assignment.assignedAt,
    dueAt: dueOf(assignment),
    reopened: Boolean(assignment.reopenedUntil),
    overdue: overdue(assignment, now),
    submittedAt: assignment.submittedAt ?? null,
    cancelReason: assignment.cancelReason ?? null,
    sectionKinds: m.task.paper ? activeSections(m.task.paper).map((s) => s.kind) : [],
  };
}

function myDetail(m: Mine): MyPaperDetail {
  const now = new Date();
  const { assignment } = m;
  const shown = assignment.status !== 'CANCELLED' && Boolean(assignment.startedAt) && m.task.paper;
  const sections = shown ? activeSections(m.task.paper!) : [];
  return {
    ...myPaper(m, now),
    instructions: assignment.instructions,
    objective: m.campaign.objective,
    assignedByName: assignment.assignedByName ?? null,
    canAnswer: canAnswer(assignment, m.campaign, now),
    sections: sections.map((s) => sectionDto(s, false)),
    answers: sections.map((s) => {
      const answer = assignment.answers?.find((x) => x.sectionId === s.id);
      return { sectionId: s.id, text: answer?.text ?? null, choices: answer?.choices ?? {}, files: filesOfSection(assignment, s.id) };
    }),
    result: resultOf(m, sections),
  };
}

/** The published result: the verdict and comment, the right answers of each choice block counted, never the key (spec §22). */
function resultOf(m: Mine, sections: ReturnType<typeof activeSections>): MyPaperDetail['result'] {
  const { assignment } = m;
  if (!assignment.publishedAt || !assignment.evaluation || (assignment.status !== 'PASSED' && assignment.status !== 'FAILED')) return null;
  return {
    verdict: assignment.evaluation.verdict,
    feedback: assignment.evaluation.feedback,
    reviewerName: assignment.evaluation.graderName,
    publishedAt: assignment.publishedAt,
    choices: sections.filter((x) => x.kind === 'MULTIPLE_CHOICE').map((x) => {
      const answer = assignment.answers?.find((y) => y.sectionId === x.id);
      return { sectionId: x.id, title: x.title, correct: answer?.autoPoints ?? 0, total: answer?.maxPoints ?? 0 };
    }),
  };
}

route('GET', MINE, (context) => {
  const user = context.session;
  if (user.enterpriseTrialStatus && !user.enterpriseTrialPurchased) return [];
  const now = new Date();
  return myPapers(context.org(), user.employeeId)
    .filter((m) => m.assignment.status !== 'CANCELLED')
    .map((m) => myPaper(m, now))
    .sort((a, b) => {
      const rank = (p: MyPaper) => (!isPending(p.status) ? 2 : p.overdue ? 1 : 0);
      return rank(a) - rank(b) || (isPending(a.status) ? a.dueAt.localeCompare(b.dueAt) : (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));
    });
}, { permission: P.TASK_READ });

route('GET', `${MINE}/:id`, (context) => myDetail(mine(context, context.org())), { permission: P.TASK_READ });

route('POST', `${MINE}/:id/start`, (context) => context.update((data) => rule(() => {
  const m = mine(context, data);
  ensureOpen(m.assignment, m.campaign, new Date(), false);
  if (m.assignment.status === 'ASSIGNED') {
    m.assignment.status = 'IN_PROGRESS';
    m.assignment.startedAt = new Date().toISOString();
  }
  return myDetail(m);
})), { permission: P.TASK_SUBMIT });

/** A block of the caller's paper with how it is answered. */
function myBlock(m: Mine, sectionId: string): { settings: PaperSettings; kind: SectionKind } {
  const section = m.task.paper ? activeSections(m.task.paper).find((s) => s.id === sectionId) : undefined;
  if (!section) throw notFound('Không tìm thấy phần này trong bài.');
  return { kind: section.kind, settings: normalizeSettings(section.kind, section.settings) };
}

route('POST', `${MINE}/:id/sections/:sectionId/files`, (context) => {
  const file = uploaded(context);
  return context.update((data) => rule(() => {
    const m = mine(context, data);
    ensureOpen(m.assignment, m.campaign, new Date());
    const { settings } = myBlock(m, context.params.sectionId);
    const files = m.assignment.files;
    const sectionId = context.params.sectionId;
    let allowed: string[];
    let kind: AnswerFileKind = 'FILE';
    if (settings.answerMode === 'FILE') {
      const count = files.filter((f) => f.sectionId === sectionId && f.takeNo === 0 && f.status === 'READY').length;
      if (count >= (settings.maxFiles ?? 3)) {
        throw paperRule(400, `Phần này nhận tối đa ${settings.maxFiles} file. Bỏ bớt một file trước khi tải thêm.`, 'TOO_MANY_FILES', 'file');
      }
      allowed = settings.documentTypes ?? ['WORD', 'PDF'];
    } else if ((settings.answerMode === 'AUDIO' || settings.answerMode === 'VIDEO') && settings.allowUpload) {
      allowed = [settings.answerMode];
      kind = settings.answerMode === 'AUDIO' ? 'AUDIO' : 'CAMERA';
    } else {
      throw paperRule(400, 'Phần này không nhận file tải lên.', 'UPLOAD_NOT_ALLOWED', 'file');
    }
    const stored = checkUpload(file, allowed, newId());
    keepFile(stored.id, file);
    const takeNo = kind === 'FILE' ? 0 : Math.max(0, ...files.filter((f) => f.sectionId === sectionId).map((f) => f.takeNo)) + 1;
    if (kind !== 'FILE') for (const f of files.filter((x) => x.sectionId === sectionId && x.takeNo > 0)) f.status = 'REMOVED';
    files.push({ id: stored.id, sectionId, kind, takeNo, status: 'READY', chunkCount: 0, file: stored, createdAt: new Date().toISOString() });
    return filesOfSection(m.assignment, sectionId);
  }));
}, { permission: P.TASK_SUBMIT });

route('POST', `${MINE}/:id/files/:fileId/remove`, (context) => context.update((data) => rule(() => {
  const m = mine(context, data);
  ensureOpen(m.assignment, m.campaign, new Date());
  const file = m.assignment.files.find((f) => f.id === context.params.fileId && f.status !== 'REMOVED');
  if (!file) throw notFound('Không tìm thấy file trong bài làm.');
  for (const f of m.assignment.files.filter((x) => x.sectionId === file.sectionId && (file.takeNo === 0 ? x.id === file.id : x.takeNo === file.takeNo))) {
    f.status = 'REMOVED';
  }
  return filesOfSection(m.assignment, file.sectionId);
})), { permission: P.TASK_SUBMIT });

const RECORDING_TYPES = /^(audio|video)\/(webm|mp4|ogg)(;.*)?$/i;

route('POST', `${MINE}/:id/sections/:sectionId/recordings`, (context) => {
  const tracks = ((context.body as { tracks?: { kind: AnswerFileKind; contentType: string }[] }).tracks ?? []);
  return context.update((data) => rule(() => {
    const m = mine(context, data);
    ensureOpen(m.assignment, m.campaign, new Date());
    const sectionId = context.params.sectionId;
    const wanted = tracksOf(myBlock(m, sectionId).settings);
    if (wanted.length === 0) throw paperRule(400, 'Phần này không ghi hình hay ghi âm.', 'RECORDING_NOT_ALLOWED', 'tracks');
    if ([...tracks.map((t) => t.kind)].sort().join() !== [...wanted].sort().join()) {
      throw paperRule(400, 'Nguồn ghi không đúng yêu cầu của đề.', 'RECORDING_TRACKS_INVALID', 'tracks');
    }
    if (tracks.some((t) => !RECORDING_TYPES.test(t.contentType))) {
      throw paperRule(400, 'Trình duyệt này ghi định dạng chưa hỗ trợ. Hãy dùng Chrome, Edge hoặc Safari mới.', 'RECORDING_TYPE_INVALID', 'tracks');
    }
    const files = m.assignment.files;
    for (const f of files.filter((x) => x.sectionId === sectionId && x.takeNo > 0 && x.status === 'UPLOADING')) f.status = 'REMOVED';
    const takeNo = Math.max(0, ...files.filter((f) => f.sectionId === sectionId).map((f) => f.takeNo)) + 1;
    const now = new Date().toISOString();
    const created = tracks.map((track) => ({
      id: newId(),
      sectionId,
      kind: track.kind,
      takeNo,
      status: 'UPLOADING' as const,
      chunkCount: 0,
      file: { id: '', fileName: `${track.kind.toLowerCase()}-${takeNo}.webm`, contentType: track.contentType.split(';')[0]!, sizeBytes: 0 },
      createdAt: now,
    }));
    for (const row of created) row.file.id = row.id;
    files.push(...created);
    return created.map((row) => ({ id: row.id, kind: row.kind, takeNo }));
  }));
}, { permission: P.TASK_SUBMIT });

route('PUT', `${MINE}/:id/files/:fileId/chunks/:seq`, (context) => context.update((data) => rule(() => {
  const m = mine(context, data);
  ensureOpen(m.assignment, m.campaign, new Date());
  const row = m.assignment.files.find((f) => f.id === context.params.fileId && f.takeNo > 0);
  if (!row) throw notFound('Không tìm thấy bản ghi trong bài làm.');
  if (row.status !== 'UPLOADING') throw paperRule(409, 'Bản ghi này đã đóng. Hãy ghi lại.', 'RECORDING_CLOSED', 'fileId');
  const seq = Number(context.params.seq);
  if (seq !== row.chunkCount) throw paperRule(400, `Mẩu ghi không đúng thứ tự: cần mẩu ${row.chunkCount}.`, 'CHUNK_OUT_OF_ORDER', 'seq');
  const body = context.body as unknown;
  const blob = body instanceof Blob ? body : new Blob([]);
  if (blob.size === 0) throw paperRule(400, 'Mẩu ghi rỗng.', 'CHUNK_EMPTY', 'content');
  appendChunk(row.id, blob);
  row.chunkCount += 1;
  if (row.file) row.file.sizeBytes += blob.size;
  return { received: row.chunkCount };
})), { permission: P.TASK_SUBMIT });

route('POST', `${MINE}/:id/files/:fileId/end`, (context) => {
  const { chunkCount, durationMs } = context.body as { chunkCount?: number; durationMs?: number };
  return context.update((data) => rule(() => {
    const m = mine(context, data);
    ensureOpen(m.assignment, m.campaign, new Date());
    const row = m.assignment.files.find((f) => f.id === context.params.fileId && f.takeNo > 0);
    if (!row || row.status === 'REMOVED') throw notFound('Không tìm thấy bản ghi trong bài làm.');
    const { settings } = myBlock(m, row.sectionId);
    if (row.status === 'UPLOADING') {
      if (row.chunkCount === 0) throw paperRule(400, 'Bản ghi chưa có nội dung. Hãy ghi lại.', 'RECORDING_EMPTY', 'fileId');
      if (chunkCount !== row.chunkCount) throw paperRule(409, 'Bản ghi chưa tải lên đủ.', 'RECORDING_NOT_FINISHED', 'chunkCount');
      if ((durationMs ?? 0) > (settings.maxMinutes ?? 30) * 60_000 + 5_000) {
        throw paperRule(400, `Bản ghi dài quá ${settings.maxMinutes} phút. Hãy ghi lại ngắn hơn.`, 'RECORDING_TOO_LONG', 'durationMs');
      }
      if (row.file) row.file.sizeBytes = closeRecording(row.id, row.file.contentType);
      row.status = 'READY';
      row.durationMs = Math.max(0, Math.round(durationMs ?? 0));
    }
    return counting(m.assignment.files.filter((f) => f.sectionId === row.sectionId)).map(answerFileDto);
  }));
}, { permission: P.TASK_SUBMIT });

route('POST', `${MINE}/:id/submit`, (context) => {
  const answers = ((context.body as { answers?: { sectionId: string; text?: string; choices?: Record<string, string> }[] }).answers ?? []);
  return context.update((data) => rule(() => {
    const m = mine(context, data);
    const now = new Date();
    ensureOpen(m.assignment, m.campaign, now);
    submitAnswers(m.assignment, m.task.paper!, answers, now);
    return myDetail(m);
  }));
}, { permission: P.TASK_SUBMIT, message: 'Đã nộp bài.' });

