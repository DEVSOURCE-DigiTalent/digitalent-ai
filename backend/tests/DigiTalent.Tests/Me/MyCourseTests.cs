using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.UseCases.Me;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.Me;

/// <summary>Khóa học của tôi trên PostgreSQL thật: tự ghi danh theo khóa tiên quyết, bài học cần ghi danh.</summary>
[Collection("PostgresIntegration")]
public class MyCourseTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task SelfEnroll_RequiresCompletedPrerequisite()
    {
        var world = await MeTestWorld.CreateAsync();
        var s = world.For(world.MeUser);
        var advanced = new Course
        {
            OrganizationId = world.Organization.Id,
            Code = world.Course.Code + "-ADV",
            VersionNo = 1,
            Title = "Advanced security",
            CertificateEnabled = true,
            Status = Statuses.Course.Published,
            CreatedByUserId = world.Reviewer.Id,
            RowVersion = 1,
        };
        world.Context.Courses.Add(advanced);
        world.Context.CourseCompetencies.Add(new CourseCompetency
        {
            CourseId = advanced.Id,
            CompetencyId = world.Competency.Id,
            TargetLevel = 3,
            CoverageType = Statuses.CourseCoverageType.Primary,
        });
        world.Context.CoursePrerequisites.Add(new CoursePrerequisite { CourseId = advanced.Id, PrerequisiteCourseId = world.Course.Id });
        await world.Context.SaveChangesAsync();
        var enroll = new EnrollInCourseUseCase(world.Context, s.Me, s.EnrollmentRules);

        var blocked = () => enroll.ExecuteAsync(new EnrollInCourseUseCaseInput { CourseId = advanced.Id });
        await blocked.Should().ThrowAsync<ConflictException>().WithMessage($"*{world.Course.Code}*");

        await world.Context.Enrollments.Where(e => e.Id == world.MyEnrollment.Id).ExecuteUpdateAsync(set => set
            .SetProperty(e => e.Status, Statuses.Enrollment.Completed)
            .SetProperty(e => e.StartedAt, DateTimeOffset.UtcNow.AddDays(-2))
            .SetProperty(e => e.CompletedAt, DateTimeOffset.UtcNow.AddDays(-1)));

        var output = await enroll.ExecuteAsync(new EnrollInCourseUseCaseInput { CourseId = advanced.Id });
        output.Status.Should().Be(Statuses.Enrollment.NotStarted);

        var again = () => enroll.ExecuteAsync(new EnrollInCourseUseCaseInput { CourseId = advanced.Id });
        await again.Should().ThrowAsync<ConflictException>();
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task Lesson_RequiresEnrollment()
    {
        var world = await MeTestWorld.CreateAsync();
        var s = world.For(world.MeUser);
        await world.Context.Enrollments.Where(e => e.Id == world.MyEnrollment.Id)
            .ExecuteUpdateAsync(set => set.SetProperty(e => e.Status, Statuses.Enrollment.Cancelled));

        var act = () => new GetMyLessonUseCase(world.Context, s.Me, s.Progress)
            .ExecuteAsync(new GetMyLessonUseCaseInput { CourseId = world.Course.Id, LessonId = world.ViewLesson.Id });

        await act.Should().ThrowAsync<ForbiddenException>();
    }
}
