using DigiTalent.Domain.Common;

namespace DigiTalent.Domain.Events;

/// <summary>
/// A department got a head: chosen on the department page, or a head's invitation was activated. Work that follows the
/// department's current head (e.g. the tasks of a post-learning assessment) reaches the new head.
/// </summary>
public sealed record DepartmentManagerAssigned(Guid OrganizationId, Guid DepartmentId, Guid EmployeeId) : IDomainEvent
{
    public DateTimeOffset OccurredAt { get; } = DateTimeOffset.UtcNow;
}
