using System.Data.Common;
using DigiTalent.Application.Common.Interfaces;

namespace DigiTalent.Application.Common;

/// <summary>
/// Check-then-write as if nobody else were writing: two people acting on the same thing at once (open and cancel a
/// campaign, the hourly job and a click) never both succeed on what they read before the other's change.
/// </summary>
public static class SerializableTransactions
{
    private const int Attempts = 3;

    /// <summary>
    /// Runs the work in a serializable transaction and runs it again when another transaction got in the way, so the
    /// second caller reads the new state and gets its real answer ("Đợt không còn chạy.") instead of a database error.
    /// <paramref name="work"/> loads everything it changes itself: nothing tracked survives a failed attempt.
    /// </summary>
    public static async Task<T> InSerializableTransactionAsync<T>(this IApplicationDbContext context, Func<Task<T>> work,
        CancellationToken cancellationToken = default)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                T result = default!;
                await context.ExecuteInSerializableTransactionAsync(async () => result = await work(), cancellationToken);
                return result;
            }
            catch (Exception ex) when (attempt < Attempts && IsWriteConflict(ex))
            {
                // the context was reset by the failed transaction: try again on fresh data
            }
        }
    }

    /// <summary>PostgreSQL: serialization failure, deadlock, or a unique index hit by a row written meanwhile.</summary>
    private static bool IsWriteConflict(Exception? ex)
    {
        for (; ex != null; ex = ex.InnerException)
        {
            if (ex is DbException { SqlState: "40001" or "40P01" or "23505" })
            {
                return true;
            }
        }
        return false;
    }
}
