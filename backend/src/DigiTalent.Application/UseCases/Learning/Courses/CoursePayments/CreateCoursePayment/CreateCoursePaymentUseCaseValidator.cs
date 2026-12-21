using FluentValidation;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CreateCoursePayment;

public class CreateCoursePaymentUseCaseValidator : AbstractValidator<CreateCoursePaymentUseCaseInput>
{
    /// <summary>6 domains × 2 paid levels.</summary>
    public const int MaxCourses = 12;

    public CreateCoursePaymentUseCaseValidator()
    {
        RuleFor(x => x.CourseIds)
            .NotEmpty().WithMessage("Chọn ít nhất 1 khóa học để thanh toán.")
            .Must(ids => ids.Count <= MaxCourses).WithMessage($"Một lần thanh toán tối đa {MaxCourses} khóa học.");
        RuleForEach(x => x.CourseIds).NotEmpty();
        RuleFor(x => x.BuyerName).MaximumLength(200);
        RuleFor(x => x.BuyerEmail).MaximumLength(254)
            .EmailAddress().When(x => !string.IsNullOrWhiteSpace(x.BuyerEmail)).WithMessage("Email không hợp lệ.");
        RuleFor(x => x.BuyerPhone).MaximumLength(30)
            .Matches(@"^[0-9+()\s.-]{8,30}$").When(x => !string.IsNullOrWhiteSpace(x.BuyerPhone)).WithMessage("Số điện thoại không hợp lệ.");
        RuleFor(x => x.Note).MaximumLength(1000);
    }
}
