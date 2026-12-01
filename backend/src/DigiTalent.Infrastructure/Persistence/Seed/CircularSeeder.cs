using DigiTalent.Application.UseCases.Platform.Circulars;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.AI.Frameworks;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Infrastructure.Persistence.Seed;

/// <summary>
/// The first circular of the course builder's AI (schema v3.14): Circular 02/2025/TT-BGDĐT from the file the backend
/// shipped before, published and default. Runs in every environment and only when the table is empty — after that the
/// circulars belong to Platform Admin, and a seed never overwrites their edits.
/// </summary>
public static class CircularSeeder
{
    public static async Task SeedAsync(AppDbContext db)
    {
        if (await db.PlatformCirculars.AnyAsync()) return;

        db.PlatformCirculars.Add(new PlatformCircular
        {
            DocumentNumber = Tt02Framework.DocumentNumber,
            Title = Tt02Framework.Title,
            Issuer = Tt02Framework.Issuer,
            IssuedOn = Tt02Framework.IssuedOn,
            EffectiveOn = Tt02Framework.EffectiveOn,
            Status = Statuses.PlatformCircular.Published,
            IsDefault = true,
            Content = CircularRules.Serialize(Tt02Framework.Content()),
            PublishedAt = DateTimeOffset.UtcNow,
        });
        await db.SaveChangesAsync();
    }
}
