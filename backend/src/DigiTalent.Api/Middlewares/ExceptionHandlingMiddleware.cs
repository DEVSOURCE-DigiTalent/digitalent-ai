using System.Text.Json;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.Exceptions;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace DigiTalent.Api.Middlewares;

/// <summary>
/// Bắt mọi exception rồi đổi thành ApiResponse + status code phù hợp:
///   ValidationException → 400   (Input sai — do validator throw)
///   BadRequestException → 400
///   UnauthorizedException → 401 (sai thông tin đăng nhập)
///   ForbiddenException  → 403
///   NotFoundException   → 404
///   ConflictException   → 409
///   DbUpdateConcurrencyException / unique violation (PostgreSQL 23505) → 409
///   Hai transaction serializable đụng nhau (PostgreSQL 40001 / 40P01) → 409
///   PostgreSQL 22001 (giá trị quá dài) → 400 VALUE_TOO_LONG, 23514 (CHECK) → 400 INVALID_VALUE,
///   23503 (khóa ngoại) → 409 REFERENCE_CONFLICT — không lộ tên bảng/cột, chi tiết chỉ nằm trong log
///   Lỗi khác            → 500   (ghi log, không lộ chi tiết ra ngoài)
/// Nhờ vậy use case chỉ cần throw, controller không cần try/catch.
/// </summary>
public class ExceptionHandlingMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<ExceptionHandlingMiddleware> _logger;

    public ExceptionHandlingMiddleware(RequestDelegate next, ILogger<ExceptionHandlingMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (ValidationException ex)
        {
            var errors = ex.Errors
                .Select(e => new ApiError
                {
                    Field = JsonNamingPolicy.CamelCase.ConvertName(e.PropertyName), // "Code" → "code" cho khớp JSON
                    Message = e.ErrorMessage,
                })
                .ToList();

            await WriteErrorAsync(context, StatusCodes.Status400BadRequest, "Validation failed.", errors);
        }
        catch (BadRequestException ex)
        {
            var errors = ex.Errors
                .Select(e => new ApiError { Field = e.Field, Message = e.Code })
                .ToList();
            await WriteErrorAsync(context, StatusCodes.Status400BadRequest, ex.Message, errors);
        }
        catch (UnauthorizedException ex)
        {
            await WriteErrorAsync(context, StatusCodes.Status401Unauthorized, ex.Message);
        }
        catch (ForbiddenException ex)
        {
            await WriteErrorAsync(context, StatusCodes.Status403Forbidden, ex.Message);
        }
        catch (NotFoundException ex)
        {
            await WriteErrorAsync(context, StatusCodes.Status404NotFound, ex.Message);
        }
        catch (ConflictException ex)
        {
            var errors = ex.Code == null
                ? null
                : new List<ApiError> { new() { Field = ex.Field ?? string.Empty, Message = ex.Code } };
            await WriteErrorAsync(context, StatusCodes.Status409Conflict, ex.Message, errors);
        }
        // Ghi đồng thời mà use case không tự xử lý (use case có thể bắt để thử lại, VD LoginUseCase) → 409 thay vì 500
        catch (DbUpdateConcurrencyException)
        {
            await WriteErrorAsync(context, StatusCodes.Status409Conflict, "The record was changed by someone else. Reload it and try again.");
        }
        // Ràng buộc DB mà validator bỏ sót → 4xx có mã, không lộ tên bảng, cột, ràng buộc (chỉ ghi log phía máy chủ).
        // ExecuteUpdate / lệnh thô ném thẳng PostgresException, còn SaveChanges bọc trong DbUpdateException.
        catch (Exception ex) when (ConstraintFailureOf(ex) is { } failure)
        {
            _logger.LogWarning(ex, "Database constraint {SqlState} mapped to HTTP {Status} {Code}", failure.SqlState, failure.Status, failure.Code);
            await WriteErrorAsync(context, failure.Status, failure.Message,
                new List<ApiError> { new() { Field = string.Empty, Message = failure.Code } });
        }
        // EF bọc lỗi serializable của PostgreSQL trong InvalidOperationException, lúc COMMIT thì không → tìm ở mọi lớp
        catch (Exception ex) when (IsSerializationConflict(ex))
        {
            await WriteErrorAsync(context, StatusCodes.Status409Conflict, "Dữ liệu vừa được thay đổi ở nơi khác. Tải lại trang rồi thử lại.");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unhandled exception");
            await WriteErrorAsync(context, StatusCodes.Status500InternalServerError, "An unexpected error occurred.");
        }
    }

    private static bool IsSerializationConflict(Exception? ex)
    {
        for (; ex != null; ex = ex.InnerException)
        {
            if (ex is PostgresException { SqlState: PostgresErrorCodes.SerializationFailure or PostgresErrorCodes.DeadlockDetected })
            {
                return true;
            }
        }
        return false;
    }

    private sealed record ConstraintFailure(string SqlState, int Status, string Code, string Message);

    private static ConstraintFailure? ConstraintFailureOf(Exception ex)
    {
        var postgres = ex as PostgresException ?? (ex as DbUpdateException)?.InnerException as PostgresException;
        return postgres?.SqlState switch
        {
            PostgresErrorCodes.UniqueViolation => new(postgres.SqlState, StatusCodes.Status409Conflict, "DUPLICATE_VALUE",
                "A record with the same unique value already exists."),
            PostgresErrorCodes.StringDataRightTruncation => new(postgres.SqlState, StatusCodes.Status400BadRequest, "VALUE_TOO_LONG",
                "Một giá trị nhập vào quá dài."),
            PostgresErrorCodes.ForeignKeyViolation => new(postgres.SqlState, StatusCodes.Status409Conflict, "REFERENCE_CONFLICT",
                "Dữ liệu đang được dùng hoặc tham chiếu tới bản ghi không còn tồn tại."),
            PostgresErrorCodes.CheckViolation => new(postgres.SqlState, StatusCodes.Status400BadRequest, "INVALID_VALUE",
                "Một giá trị nhập vào không hợp lệ."),
            _ => null,
        };
    }

    private static async Task WriteErrorAsync(HttpContext context, int statusCode, string message, List<ApiError>? errors = null)
    {
        context.Response.StatusCode = statusCode;
        await context.Response.WriteAsJsonAsync(ApiResponse<object>.Fail(message, errors));
    }
}
