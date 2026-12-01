using DigiTalent.Application.UseCases.Learning.ContentAi;
using DigiTalent.Application.UseCases.Platform.Circulars;
using DigiTalent.Infrastructure.AI.Frameworks;

namespace DigiTalent.Tests.Learning;

/// <summary>Always scans with one circular (Circular 02/2025 from the seed file unless given), for tests of the AI use cases.</summary>
public sealed class FixedCircular(CircularFramework? framework = null) : IContentAiCircularSource
{
    public CircularFramework Framework { get; } = framework ?? Tt02Framework.Framework(Guid.NewGuid());
    public Guid? Asked { get; private set; }

    public Task<CircularFramework> ResolveAsync(Guid? circularId)
    {
        Asked = circularId;
        return Task.FromResult(Framework);
    }
}
