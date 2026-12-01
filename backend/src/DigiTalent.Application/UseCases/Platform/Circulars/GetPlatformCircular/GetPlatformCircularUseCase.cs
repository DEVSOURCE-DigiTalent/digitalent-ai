using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>One circular with its whole framework and what is missing, for the editor.</summary>
public class GetPlatformCircularUseCase(IApplicationDbContext context) : IUseCase<GetPlatformCircularUseCaseInput, CircularDetailDto>
{
    public async Task<CircularDetailDto> ExecuteAsync(GetPlatformCircularUseCaseInput input)
    {
        var circular = await context.PlatformCirculars.AsNoTracking().FirstOrDefaultAsync(c => c.Id == input.Id)
                       ?? throw new NotFoundException("Không tìm thấy thông tư.");
        return await CircularDtoMapper.DetailAsync(context, circular);
    }
}
