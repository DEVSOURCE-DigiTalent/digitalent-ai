namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CreateCoursePayment;

public class CreateCoursePaymentUseCaseInput
{
    /// <summary>The organization's paid courses to buy (ids of the course list); an Advanced course brings its Intermediate one.</summary>
    public List<Guid> CourseIds { get; set; } = new();
    /// <summary>The company's representative, printed on the payOS transaction.</summary>
    public string? BuyerName { get; set; }
    public string? BuyerEmail { get; set; }
    public string? BuyerPhone { get; set; }
    /// <summary>Purchase note kept on the orders (e-contract code, signer).</summary>
    public string? Note { get; set; }
}
