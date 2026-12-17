using System.Text.Json.Serialization;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class UploadAnswerFileUseCaseInput
{
    public Guid AssignmentId { get; set; }
    public Guid SectionId { get; set; }
    public Stream Content { get; set; } = Stream.Null;
    public string? FileName { get; set; }
    public long Length { get; set; }
}

/// <summary>
/// A document of a "Nộp file" block, or a recording made elsewhere (a phone) for a spoken / video answer when the author
/// allows it: that one replaces the recording before it.
/// </summary>
public class UploadAnswerFileUseCase : IUseCase<UploadAnswerFileUseCaseInput, List<AnswerFileDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly AnswerWorkspace _workspace;
    private readonly AssessmentFiles _files;

    public UploadAnswerFileUseCase(IApplicationDbContext context, ICurrentUser currentUser, AnswerWorkspace workspace, AssessmentFiles files)
    {
        _context = context;
        _currentUser = currentUser;
        _workspace = workspace;
        _files = files;
    }

    public async Task<List<AnswerFileDto>> ExecuteAsync(UploadAnswerFileUseCaseInput input)
    {
        var work = await _workspace.LoadAsync(input.AssignmentId);
        _workspace.EnsureOpen(work);
        var (_, settings) = await _workspace.SectionAsync(work, input.SectionId);
        await EnsureRoomAsync(input, settings);
        var upload = await AssessmentFileRules.CheckAsync(input.Content, input.FileName, input.Length, AllowedTypes(settings));
        var file = await _files.StoreAsync(work.OrganizationId, _currentUser.UserId, input.Content, upload, input.Length,
            $"post-assessments/answers/{work.Assignment.Id:N}");

        List<string> replaced;
        try
        {
            replaced = await _context.InSerializableTransactionAsync(() => AttachAsync(input, settings, upload, file));
        }
        catch
        {
            await _files.DeleteContentAsync(file.ObjectKey);
            throw;
        }
        foreach (var path in replaced)
        {
            await _files.DeleteContentAsync(path);
        }
        return (await _workspace.FilesAsync(input.AssignmentId)).GetValueOrDefault(input.SectionId) ?? new List<AnswerFileDto>();
    }

    private async Task<List<string>> AttachAsync(UploadAnswerFileUseCaseInput input, PaperSettingsDto settings, CheckedUpload upload, FileObject file)
    {
        var work = await _workspace.LoadAsync(input.AssignmentId, tracking: true);
        _workspace.EnsureOpen(work);
        await EnsureRoomAsync(input, settings);
        var document = settings.AnswerMode == PostAssessments.AnswerMode.File;
        var take = document ? 0 : await _workspace.NextTakeAsync(input.AssignmentId, input.SectionId);
        var replaced = document
            ? new List<string>()
            : await _workspace.RemoveTakesAsync(input.AssignmentId, input.SectionId, _ => true);
        _context.FileObjects.Add(AssessmentFiles.CopyOf(file));
        _context.TaskAnswerFiles.Add(new TaskAnswerFile
        {
            AssignmentId = input.AssignmentId,
            SectionId = input.SectionId,
            Kind = document ? PostAssessments.AnswerFileKind.File : PaperSettings.TracksOf(settings)[0],
            TakeNo = take,
            Status = Statuses.AnswerFile.Ready,
            ContentType = upload.ContentType,
            FileObjectId = file.Id,
        });
        await _context.SaveChangesAsync();
        return replaced;
    }

    private async Task EnsureRoomAsync(UploadAnswerFileUseCaseInput input, PaperSettingsDto settings)
    {
        if (settings.AnswerMode != PostAssessments.AnswerMode.File)
        {
            return;
        }
        var count = await _context.TaskAnswerFiles.AsNoTracking().CountAsync(f => f.AssignmentId == input.AssignmentId
            && f.SectionId == input.SectionId && f.TakeNo == 0 && f.Status == Statuses.AnswerFile.Ready);
        if (count >= settings.MaxFiles)
        {
            throw new BadRequestException($"Phần này nhận tối đa {settings.MaxFiles} file. Bỏ bớt một file trước khi tải thêm.", "file", "TOO_MANY_FILES");
        }
    }

    private static IReadOnlyCollection<string> AllowedTypes(PaperSettingsDto settings) => settings.AnswerMode switch
    {
        PostAssessments.AnswerMode.File => settings.DocumentTypes!,
        PostAssessments.AnswerMode.Video when settings.AllowUpload == true => new[] { AssessmentFileRules.Video },
        PostAssessments.AnswerMode.Audio when settings.AllowUpload == true => new[] { AssessmentFileRules.Audio },
        _ => throw new BadRequestException("Phần này không nhận file tải lên.", "file", "UPLOAD_NOT_ALLOWED"),
    };
}

public class RemoveAnswerFileUseCaseInput
{
    public Guid AssignmentId { get; set; }
    public Guid FileId { get; set; }
}

/// <summary>Takes a document out of the answer, or the whole recording the file belongs to.</summary>
public class RemoveAnswerFileUseCase : IUseCase<RemoveAnswerFileUseCaseInput, List<AnswerFileDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly AnswerWorkspace _workspace;
    private readonly AssessmentFiles _files;

    public RemoveAnswerFileUseCase(IApplicationDbContext context, AnswerWorkspace workspace, AssessmentFiles files)
    {
        _context = context;
        _workspace = workspace;
        _files = files;
    }

    public async Task<List<AnswerFileDto>> ExecuteAsync(RemoveAnswerFileUseCaseInput input)
    {
        var (sectionId, paths) = await _context.InSerializableTransactionAsync(() => RemoveAsync(input));
        foreach (var path in paths)
        {
            await _files.DeleteContentAsync(path);
        }
        return (await _workspace.FilesAsync(input.AssignmentId)).GetValueOrDefault(sectionId) ?? new List<AnswerFileDto>();
    }

    private async Task<(Guid SectionId, List<string> Paths)> RemoveAsync(RemoveAnswerFileUseCaseInput input)
    {
        var work = await _workspace.LoadAsync(input.AssignmentId, tracking: true);
        _workspace.EnsureOpen(work);
        var file = await _context.TaskAnswerFiles.FirstOrDefaultAsync(f => f.Id == input.FileId && f.AssignmentId == input.AssignmentId)
                   ?? throw new NotFoundException("Không tìm thấy file trong bài làm.");
        var rows = file.TakeNo == 0
            ? new List<TaskAnswerFile> { file }
            : await _context.TaskAnswerFiles
                .Where(f => f.AssignmentId == input.AssignmentId && f.SectionId == file.SectionId && f.TakeNo == file.TakeNo)
                .ToListAsync();
        rows = rows.Where(r => r.Status != Statuses.AnswerFile.Removed).ToList();
        foreach (var row in rows)
        {
            row.Status = Statuses.AnswerFile.Removed;
        }
        await _context.SaveChangesAsync();
        return (file.SectionId, await _workspace.PathsAsync(rows));
    }
}

public class RecordingTrackInput
{
    /// <summary>CAMERA | SCREEN | AUDIO.</summary>
    public string? Kind { get; set; }
    /// <summary>What the browser records, e.g. video/webm;codecs=vp9,opus.</summary>
    public string? ContentType { get; set; }
}

public class StartAnswerRecordingUseCaseInput
{
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
    [JsonIgnore]
    public Guid SectionId { get; set; }
    public List<RecordingTrackInput> Tracks { get; set; } = new();
}

public sealed class AnswerRecordingDto
{
    public Guid Id { get; init; }
    public string Kind { get; init; } = string.Empty;
    public int TakeNo { get; init; }
}

/// <summary>
/// Opens a new recording of a block. The one before it stays the answer until this one is uploaded whole; a recording
/// abandoned half-way is thrown away here.
/// </summary>
public class StartAnswerRecordingUseCase : IUseCase<StartAnswerRecordingUseCaseInput, List<AnswerRecordingDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly AnswerWorkspace _workspace;
    private readonly AssessmentFiles _files;

    public StartAnswerRecordingUseCase(IApplicationDbContext context, AnswerWorkspace workspace, AssessmentFiles files)
    {
        _context = context;
        _workspace = workspace;
        _files = files;
    }

    public async Task<List<AnswerRecordingDto>> ExecuteAsync(StartAnswerRecordingUseCaseInput input)
    {
        var (created, abandoned) = await _context.InSerializableTransactionAsync(() => StartAsync(input));
        foreach (var path in abandoned)
        {
            await _files.DeleteContentAsync(path);
        }
        return created;
    }

    private async Task<(List<AnswerRecordingDto> Created, List<string> Abandoned)> StartAsync(StartAnswerRecordingUseCaseInput input)
    {
        var work = await _workspace.LoadAsync(input.AssignmentId, tracking: true);
        _workspace.EnsureOpen(work);
        var (_, settings) = await _workspace.SectionAsync(work, input.SectionId);
        var expected = PaperSettings.TracksOf(settings);
        if (expected.Count == 0)
        {
            throw new BadRequestException("Phần này không ghi hình hay ghi âm.", "tracks", "RECORDING_NOT_ALLOWED");
        }
        if (!input.Tracks.Select(t => t?.Kind).OrderBy(k => k, StringComparer.Ordinal).SequenceEqual(expected.OrderBy(k => k, StringComparer.Ordinal)))
        {
            throw new BadRequestException("Nguồn ghi không đúng yêu cầu của đề.", "tracks", "RECORDING_TRACKS_INVALID");
        }
        if (input.Tracks.Any(t => (t.ContentType ?? string.Empty).Length > 100 || !AssessmentFileRules.IsRecordingType(t.Kind!, t.ContentType)))
        {
            throw new BadRequestException("Trình duyệt này ghi định dạng chưa hỗ trợ. Hãy dùng Chrome, Edge hoặc Safari mới.", "tracks", "RECORDING_TYPE_INVALID");
        }

        var abandoned = await _workspace.RemoveTakesAsync(input.AssignmentId, input.SectionId, f => f.Status == Statuses.AnswerFile.Uploading);
        var take = await _workspace.NextTakeAsync(input.AssignmentId, input.SectionId);
        var rows = input.Tracks.Select(t => new TaskAnswerFile
        {
            AssignmentId = input.AssignmentId,
            SectionId = input.SectionId,
            Kind = t.Kind!,
            TakeNo = take,
            Status = Statuses.AnswerFile.Uploading,
            ContentType = t.ContentType!.Trim(),
        }).ToList();
        _context.TaskAnswerFiles.AddRange(rows);
        await _context.SaveChangesAsync();
        return (rows.Select(r => new AnswerRecordingDto { Id = r.Id, Kind = r.Kind, TakeNo = r.TakeNo }).ToList(), abandoned);
    }
}

public class AppendAnswerRecordingUseCaseInput
{
    public Guid AssignmentId { get; set; }
    public Guid FileId { get; set; }
    /// <summary>From 0.</summary>
    public int Seq { get; set; }
    public Stream Content { get; set; } = Stream.Null;
}

public sealed class AppendAnswerRecordingUseCaseOutput
{
    public int Received { get; init; }
}

/// <summary>
/// One piece of a recording, in order. A piece sent again after a network error is ignored; the number of pieces is the
/// concurrency token, taken before the content is written and given back when writing fails.
/// </summary>
public class AppendAnswerRecordingUseCase : IUseCase<AppendAnswerRecordingUseCaseInput, AppendAnswerRecordingUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly AnswerWorkspace _workspace;
    private readonly IFileStorageService _storage;

    public AppendAnswerRecordingUseCase(IApplicationDbContext context, ICurrentUser currentUser, AnswerWorkspace workspace, IFileStorageService storage)
    {
        _context = context;
        _currentUser = currentUser;
        _workspace = workspace;
        _storage = storage;
    }

    public async Task<AppendAnswerRecordingUseCaseOutput> ExecuteAsync(AppendAnswerRecordingUseCaseInput input)
    {
        var work = await _workspace.LoadAsync(input.AssignmentId);
        _workspace.EnsureOpen(work);
        var row = await _context.TaskAnswerFiles
                      .FirstOrDefaultAsync(f => f.Id == input.FileId && f.AssignmentId == input.AssignmentId && f.TakeNo > 0)
                  ?? throw new NotFoundException("Không tìm thấy bản ghi trong bài làm.");
        if (row.Status != Statuses.AnswerFile.Uploading)
        {
            throw new ConflictException("Bản ghi này đã đóng. Hãy ghi lại.", "fileId", "RECORDING_CLOSED");
        }
        if (input.Seq < row.ChunkCount)
        {
            return new AppendAnswerRecordingUseCaseOutput { Received = row.ChunkCount };
        }
        if (input.Seq > row.ChunkCount)
        {
            throw new BadRequestException($"Mẩu ghi không đúng thứ tự: cần mẩu {row.ChunkCount}.", "seq", "CHUNK_OUT_OF_ORDER");
        }

        using var buffer = await ReadAsync(input.Content);
        var file = row.FileObjectId is { } fileId ? await _context.FileObjects.FirstAsync(f => f.Id == fileId) : null;
        var limit = row.Kind == PostAssessments.AnswerFileKind.Audio ? PostAssessments.MaxAudioBytes : PostAssessments.MaxVideoBytes;
        if ((file?.SizeBytes ?? 0) + buffer.Length > limit)
        {
            throw new BadRequestException($"Bản ghi tối đa {limit / (1024 * 1024)} MB. Hãy ghi ngắn hơn.", "content", AssessmentFileRules.SizeCode);
        }

        row.ChunkCount += 1;
        await _context.SaveChangesAsync(); // two sends of the same piece: the second one stops here (409)
        try
        {
            await WriteAsync(work, row, file, buffer);
        }
        catch
        {
            row.ChunkCount -= 1;
            await _context.SaveChangesAsync();
            throw;
        }
        return new AppendAnswerRecordingUseCaseOutput { Received = row.ChunkCount };
    }

    private async Task WriteAsync(AnswerWork work, TaskAnswerFile row, FileObject? file, MemoryStream buffer)
    {
        if (file != null)
        {
            await _storage.AppendAsync(file.ObjectKey, buffer);
            file.SizeBytes += buffer.Length;
            await _context.SaveChangesAsync();
            return;
        }
        var contentType = row.ContentType.Split(';')[0].Trim();
        var name = $"{row.Kind.ToLowerInvariant()}-{row.TakeNo}{AssessmentFileRules.RecordingExtension(row.ContentType)}";
        var path = await _storage.UploadAsync(buffer, name, contentType, $"post-assessments/answers/{work.Assignment.Id:N}");
        var created = AssessmentFiles.Row(work.OrganizationId, _currentUser.UserId, path, new CheckedUpload(name, contentType), buffer.Length);
        _context.FileObjects.Add(created);
        row.FileObjectId = created.Id;
        await _context.SaveChangesAsync();
    }

    private static async Task<MemoryStream> ReadAsync(Stream content)
    {
        var buffer = new MemoryStream();
        var read = new byte[81920];
        int count;
        while ((count = await content.ReadAsync(read)) > 0)
        {
            if (buffer.Length + count > PostAssessments.MaxRecordingChunkBytes)
            {
                throw new BadRequestException("Mẩu ghi quá lớn.", "content", "CHUNK_TOO_LARGE");
            }
            buffer.Write(read, 0, count);
        }
        if (buffer.Length == 0)
        {
            throw new BadRequestException("Mẩu ghi rỗng.", "content", "CHUNK_EMPTY");
        }
        buffer.Position = 0;
        return buffer;
    }
}

public class EndAnswerRecordingUseCaseInput
{
    [JsonIgnore]
    public Guid AssignmentId { get; set; }
    [JsonIgnore]
    public Guid FileId { get; set; }
    /// <summary>How many pieces were sent: all of them must be here.</summary>
    public int ChunkCount { get; set; }
    public long DurationMs { get; set; }
}

/// <summary>
/// Closes one track. Once every track of the recording is whole it becomes the answer and the recording before it is
/// deleted.
/// </summary>
public class EndAnswerRecordingUseCase : IUseCase<EndAnswerRecordingUseCaseInput, List<AnswerFileDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly AnswerWorkspace _workspace;
    private readonly AssessmentFiles _files;
    private readonly IChunkedFileFinalizer? _finalizer;

    public EndAnswerRecordingUseCase(IApplicationDbContext context, AnswerWorkspace workspace, AssessmentFiles files,
        IChunkedFileFinalizer? finalizer = null)
    {
        _context = context;
        _workspace = workspace;
        _files = files;
        _finalizer = finalizer;
    }

    public async Task<List<AnswerFileDto>> ExecuteAsync(EndAnswerRecordingUseCaseInput input)
    {
        var work = await _workspace.LoadAsync(input.AssignmentId);
        _workspace.EnsureOpen(work);
        var row = await _context.TaskAnswerFiles.AsNoTracking()
                      .FirstOrDefaultAsync(f => f.Id == input.FileId && f.AssignmentId == input.AssignmentId && f.TakeNo > 0)
                  ?? throw new NotFoundException("Không tìm thấy bản ghi trong bài làm.");
        if (row.Status == Statuses.AnswerFile.Uploading)
        {
            await CloseAsync(work, row, input);
        }
        return (await _workspace.FilesAsync(input.AssignmentId)).GetValueOrDefault(row.SectionId) ?? new List<AnswerFileDto>();
    }

    private async Task CloseAsync(AnswerWork work, TaskAnswerFile row, EndAnswerRecordingUseCaseInput input)
    {
        if (row.FileObjectId is not { } fileId || row.ChunkCount == 0)
        {
            throw new BadRequestException("Bản ghi chưa có nội dung. Hãy ghi lại.", "fileId", "RECORDING_EMPTY");
        }
        if (row.ChunkCount != input.ChunkCount)
        {
            throw new ConflictException("Bản ghi chưa tải lên đủ.", "chunkCount", "RECORDING_NOT_FINISHED");
        }
        var (_, settings) = await _workspace.SectionAsync(work, row.SectionId);
        var limitMs = ((settings.MaxMinutes ?? PostAssessments.MaxRecordingMinutes) * 60L + PostAssessments.RecordingToleranceSeconds) * 1000;
        if (input.DurationMs > limitMs)
        {
            throw new BadRequestException($"Bản ghi dài quá {settings.MaxMinutes} phút. Hãy ghi lại ngắn hơn.", "durationMs", "RECORDING_TOO_LONG");
        }
        if (_finalizer != null)
        {
            var path = await _context.FileObjects.AsNoTracking().Where(f => f.Id == fileId).Select(f => f.ObjectKey).FirstAsync();
            await _finalizer.FinalizeAsync(path, row.ContentType.Split(';')[0].Trim());
        }

        var replaced = await _context.InSerializableTransactionAsync(async () =>
        {
            var current = await _context.TaskAnswerFiles.FirstAsync(f => f.Id == row.Id);
            if (current.Status != Statuses.AnswerFile.Uploading)
            {
                return new List<string>();
            }
            current.Status = Statuses.AnswerFile.Ready;
            current.DurationMs = Math.Max(0, input.DurationMs);
            var whole = !await _context.TaskAnswerFiles.AsNoTracking().AnyAsync(f => f.AssignmentId == current.AssignmentId
                && f.SectionId == current.SectionId && f.TakeNo == current.TakeNo && f.Id != current.Id
                && f.Status != Statuses.AnswerFile.Ready);
            var older = whole
                ? await _workspace.RemoveTakesAsync(current.AssignmentId, current.SectionId, f => f.TakeNo < current.TakeNo)
                : new List<string>();
            await _context.SaveChangesAsync();
            return older;
        });
        foreach (var path in replaced)
        {
            await _files.DeleteContentAsync(path);
        }
    }
}
