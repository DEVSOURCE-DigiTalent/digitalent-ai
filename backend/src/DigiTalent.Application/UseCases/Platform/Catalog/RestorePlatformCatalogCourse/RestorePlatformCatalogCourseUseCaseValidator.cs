using DigiTalent.Domain.Constants;
using FluentValidation;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>The same limits as the builder's own edits (and the column sizes), so an undo never stores what an edit could not.</summary>
public class RestorePlatformCatalogCourseUseCaseValidator : AbstractValidator<RestorePlatformCatalogCourseUseCaseInput>
{
    public const int MaxModules = 100;
    public const int MaxBlocksPerModule = 300;
    public const int MaxQuestionsPerModule = 300;
    public const int MaxSlideItems = 200;

    public RestorePlatformCatalogCourseUseCaseValidator()
    {
        RuleFor(x => x.ExpectedStamp).NotEmpty();
        RuleFor(x => x.Course).NotNull();
        RuleFor(x => x.Course.Code)
            .Must(PlatformCourseRules.IsValidCode).When(x => !string.IsNullOrWhiteSpace(x.Course.Code))
            .WithMessage("Mã khóa học gồm 2–30 chữ in hoa, chữ số hoặc dấu gạch ngang.");
        RuleFor(x => x.Course.Title)
            .Must(t => !string.IsNullOrWhiteSpace(t) && t.Trim().Length >= 3).WithMessage("Tên khóa học cần ít nhất 3 ký tự.")
            .MaximumLength(250);
        RuleFor(x => x.Course.Outcome).MaximumLength(4000);
        RuleFor(x => x.Course.DomainId).NotEmpty();
        RuleFor(x => x.Course.Level).InclusiveBetween(PlatformCatalog.MinLevel, PlatformCatalog.MaxLevel);
        RuleFor(x => x.Course.Price).InclusiveBetween(0, 1_000_000_000).WithMessage("Giá khóa học không hợp lệ.");
        RuleFor(x => x.Course.SalesStatus).Must(Statuses.PlatformCourseSales.IsValid).WithMessage("Trạng thái bán không hợp lệ.");

        RuleFor(x => x.Course.Final.Title).NotEmpty().WithMessage("Bài cuối khóa cần có tên.").MaximumLength(250);
        RuleFor(x => x.Course.Final.PromptHtml).MaximumLength(PlatformCourseRules.MaxHtmlLength);
        RuleFor(x => x.Course.Final.Criteria).Must(c => c.Count <= 10).WithMessage("Tối đa 10 tiêu chí.");
        RuleForEach(x => x.Course.Final.Criteria).MaximumLength(250);

        RuleFor(x => x.Course.Modules).Must(m => m.Count <= MaxModules).WithMessage($"Tối đa {MaxModules} mô đun.");
        RuleForEach(x => x.Course.Modules).ChildRules(module =>
        {
            module.RuleFor(m => m.ModuleId).NotEmpty();
            module.RuleFor(m => m.Title).MaximumLength(250);
            module.RuleFor(m => m.QuizTitle).MaximumLength(250);
            module.RuleFor(m => m.Blocks).Must(b => b.Count <= MaxBlocksPerModule).WithMessage($"Tối đa {MaxBlocksPerModule} khối mỗi mô đun.");
            module.RuleFor(m => m.Questions).Must(q => q.Count <= MaxQuestionsPerModule).WithMessage($"Tối đa {MaxQuestionsPerModule} câu hỏi mỗi mô đun.");
            module.RuleForEach(m => m.Blocks).ChildRules(block =>
            {
                block.RuleFor(b => b.BlockId).NotEmpty();
                block.RuleFor(b => b.Type).Must(t => PlatformCatalog.BlockType.IsValid(t?.Trim().ToUpperInvariant())).WithMessage("Loại khối không hợp lệ.");
                block.RuleFor(b => b.BodyHtml).MaximumLength(PlatformCourseRules.MaxHtmlLength);
                block.RuleFor(b => b.Caption).MaximumLength(500);
                block.RuleFor(b => b.AltText).MaximumLength(500);
                block.RuleFor(b => b.Items).Must(i => i.Count <= MaxSlideItems).WithMessage($"Tối đa {MaxSlideItems} ảnh hoặc video mỗi slide.");
                block.RuleForEach(b => b.Items).ChildRules(item =>
                {
                    item.RuleFor(i => i.AssetId).NotEmpty();
                    item.RuleFor(i => i.Caption).MaximumLength(500);
                });
            });
            module.RuleForEach(m => m.Questions).ChildRules(question =>
            {
                question.RuleFor(q => q.QuestionId).NotEmpty();
                question.RuleFor(q => q.Text).MaximumLength(1000);
                question.RuleFor(q => q.Explanation).MaximumLength(1000);
                question.RuleFor(q => q.Options)
                    .Must(o => o.Count <= PlatformCatalog.MaxOptionsPerQuestion).WithMessage("Mỗi câu hỏi có tối đa 5 phương án.")
                    .Must(o => o.Count(x => x.IsCorrect) <= 1).WithMessage("Mỗi câu hỏi chỉ có một đáp án đúng.");
                question.RuleForEach(q => q.Options).ChildRules(option => option.RuleFor(o => o.Text).MaximumLength(500));
            });
        });
    }
}
