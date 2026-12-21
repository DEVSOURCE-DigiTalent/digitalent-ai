using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using DigiTalent.Infrastructure.AI;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Xunit;

namespace DigiTalent.Tests.AI;

/// <summary>Every Gemini call leaves one log line with its token usage, so the real cost per feature can be measured.</summary>
public class GeminiUsageTests
{
    private const string UsageJson = """
        {"candidates":[{"content":{"parts":[{"text":"{}"}]}}],
         "usageMetadata":{"promptTokenCount":1200,"candidatesTokenCount":340,"thoughtsTokenCount":55,"totalTokenCount":1595}}
        """;

    [Fact]
    public void Read_TakesTheFourCountersFromUsageMetadata()
    {
        var usage = GeminiUsage.Read(JsonNode.Parse(UsageJson));

        usage.Should().Be(new GeminiTokenUsage(1200, 340, 55, 1595));
    }

    [Theory]
    [InlineData("""{"candidates":[]}""")]
    [InlineData("""{"usageMetadata":{}}""")]
    [InlineData("""{"usageMetadata":"x"}""")]
    public void Read_ReturnsNull_WhenTheAnswerCarriesNoUsage(string json)
    {
        GeminiUsage.Read(JsonNode.Parse(json)).Should().BeNull();
    }

    [Fact]
    public void Read_AllowsAMissingThoughtsCounter()
    {
        var usage = GeminiUsage.Read(JsonNode.Parse("""{"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"totalTokenCount":15}}"""));

        usage.Should().Be(new GeminiTokenUsage(10, 5, 0, 15));
    }

    [Fact]
    public async Task AWholeAnswerCall_LogsFeatureModelAndTokens()
    {
        var log = new CapturingLogger<GeminiService>();
        var service = ServiceAnswering(UsageJson, log);

        await service.EvaluateEvidenceAsync("Bài làm.", "<p>Đề.</p>", new[] { "Tiêu chí" });

        var line = log.Messages.Should().ContainSingle(m => m.Contains("Gemini usage")).Subject;
        line.Should().MatchRegex(@"feature=\w+Async model=").And.Contain("model=gemini-usage-test")
            .And.Contain("promptTokens=1200").And.Contain("outputTokens=340").And.Contain("thoughtsTokens=55").And.Contain("totalTokens=1595");
        line.Should().NotContain("Bài làm", "the log carries numbers, never what the learner wrote");
    }

    [Fact]
    public async Task AStreamedCall_LogsTheUsageOfItsLastChunk()
    {
        var log = new CapturingLogger<GeminiService>();
        var body = "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"{}\"}]}}]}\n\n"
                   + "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"\"}]}}],\"usageMetadata\":{\"promptTokenCount\":700,\"candidatesTokenCount\":90,\"totalTokenCount\":790}}\n\n";
        var service = ServiceAnswering(body, log);

        await service.EvaluateEvidenceAsync("Bài làm.", "<p>Đề.</p>", new[] { "Tiêu chí" }, streamResponse: true);

        log.Messages.Should().ContainSingle(m => m.Contains("Gemini usage") && m.Contains("promptTokens=700") && m.Contains("totalTokens=790"));
    }

    [Fact]
    public async Task ACallWithoutUsage_StillLeavesALine_SayingTheCountIsUnknown()
    {
        var log = new CapturingLogger<GeminiService>();
        var service = ServiceAnswering("""{"candidates":[{"content":{"parts":[{"text":"{}"}]}}]}""", log);

        await service.EvaluateEvidenceAsync("Bài làm.", "<p>Đề.</p>", new[] { "Tiêu chí" });

        log.Messages.Should().ContainSingle(m => m.Contains("Gemini usage") && m.Contains("tokens=unknown"));
    }

    private static GeminiService ServiceAnswering(string body, ILogger<GeminiService> logger)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Gemini:ApiKey"] = "unit-test-key",
            ["Gemini:Model"] = "gemini-usage-test",
        }).Build();
        return new GeminiService(new HttpClient(new Fixed(body)), config, logger);
    }

    private sealed class Fixed(string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") });
    }

    private sealed class CapturingLogger<T> : ILogger<T>
    {
        public List<string> Messages { get; } = new();
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            Messages.Add(formatter(state, exception));
    }
}
