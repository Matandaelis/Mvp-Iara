using Meridian.Api.Domain;
using Microsoft.Extensions.Configuration;

static void Expect(bool condition, string message)
{
    if (!condition) throw new InvalidOperationException(message);
}

static bool Has(IEnumerable<ValidationError> errors, string code) => errors.Any(error => error.Code == code);
static DateOnly Date(string value) => DateOnly.ParseExact(value, "yyyy-MM-dd");

Expect(Has(ValidationRules.ValidateSectors([]), "DAC_EMPTY"), "Empty sector allocations must be rejected.");
Expect(ValidationRules.ValidateSectors([new("11110", 40), new("12220", 60)]).Count == 0, "Valid allocations should pass.");
Expect(Has(ValidationRules.ValidateSectors([new("11110", 50), new("11110", 40)]), "DAC_DUPLICATE"), "Duplicate sector codes must be rejected.");
Expect(Has(ValidationRules.ValidateSectors([new("11110", 90)]), "DAC_SUM_NOT_100"), "Allocations must sum to 100.");
Expect(Has(ValidationRules.ValidateSectors([new("11110", 101)]), "DAC_PCT_RANGE"), "Out-of-range allocations must be rejected.");

var periods = new[] { new ReportingPeriod(1, "Q1", Date("2026-01-01"), Date("2026-03-31")) };
var scheduleErrors = ValidationRules.ValidateActivitySchedule(Date("2026-02-01"), Date("2026-01-01"), Date("2026-03-01"), Date("2026-02-01"), periods);
Expect(Has(scheduleErrors, "ACTIVITY_DATE_ORDER") && Has(scheduleErrors, "ACTUAL_DATE_ORDER") && Has(scheduleErrors, "PERIOD_OUTSIDE_ACTIVITY"), "Schedule invariants must be enforced.");
Expect(ValidationRules.ValidateActivitySchedule(Date("2026-01-01"), Date("2026-12-31"), null, null, periods).Count == 0, "Valid schedule should pass.");

var results = new[] { new ResultNode(1, 10, null), new ResultNode(2, 10, 1), new ResultNode(3, 11, null) };
Expect(Has(ValidationRules.ValidateParent(10, 1, 2, results), "RESULT_CYCLE"), "Result cycles must be rejected.");
Expect(Has(ValidationRules.ValidateParent(10, 1, 3, results), "PARENT_CROSS_PROJECT"), "Cross-project parents must be rejected.");
Expect(Has(ValidationRules.ValidateParent(10, 1, 999, results), "PARENT_NOT_FOUND"), "Missing parents must be rejected.");
Expect(ValidationRules.ValidateParent(10, 2, 1, results).Count == 0, "Valid hierarchy should pass.");

Expect(Has(ValidationRules.ValidatePeriod(1, Date("2026-03-31"), Date("2026-04-30"), "A", Date("2026-01-01"), Date("2026-12-31"), periods), "PERIOD_GIST_OVERLAP"), "Inclusive overlapping periods must be rejected.");
Expect(ValidationRules.ValidatePeriod(1, Date("2026-04-01"), Date("2026-06-30"), "A", Date("2026-01-01"), Date("2026-12-31"), periods).Count == 0, "Non-overlapping period should pass.");
Expect(Has(ValidationRules.ValidatePeriod(1, Date("2027-01-01"), Date("2027-02-01"), "A", Date("2026-01-01"), Date("2026-12-31"), periods), "PERIOD_OUTSIDE_ACTIVITY"), "Periods outside the activity must be rejected.");

Expect(Has(ValidationRules.ValidateDqaTransition("viewer", "approved", true, false), "DQA_FORBIDDEN_ROLE"), "Unauthorized roles must not transition DQA status.");
Expect(Has(ValidationRules.ValidateDqaTransition("admin", "approved", false, false), "DQA_EVIDENCE_REQUIRED"), "Approval requires evidence.");
Expect(ValidationRules.ValidateDqaTransition("project_manager", "approved", true, false).Count == 0, "Authorized approval with evidence should pass.");
Expect(Has(ValidationRules.ValidateDqaTransition("admin", "unknown", true, false), "DQA_INVALID_STATUS"), "Unknown statuses must be rejected.");

var parsed = new Npgsql.NpgsqlConnectionStringBuilder(Meridian.Api.DatabaseConnection.BuildConnectionString("postgresql://user:p%40ss@localhost:5433/mydb?sslmode=require&channel_binding=require"));
Expect(parsed.Host == "localhost" && parsed.Port == 5433 && parsed.Username == "user" && parsed.Password == "p@ss" && parsed.Database == "mydb", "PostgreSQL URLs must parse correctly.");
Expect(parsed.SslMode == Npgsql.SslMode.VerifyFull && parsed.ChannelBinding == Npgsql.ChannelBinding.Require, "The connection must verify TLS and honor required channel binding.");
try
{
    Meridian.Api.DatabaseConnection.BuildConnectionString("postgresql://user:password@localhost/mydb?sslmode=disable");
    throw new InvalidOperationException("Insecure TLS must be rejected.");
}
catch (ArgumentException) { }

var indicator = new DatapointIndicator(10, "IND-10", 1);
var year = new DatapointPeriod(20, 10, Date("2026-01-01"), Date("2026-12-31"));
var sets = new[] { new DisaggregationSet(1, []), new DisaggregationSet(2, [1]), new DisaggregationSet(3, [2]) };
var total = new DatapointValue(10, 20, "actual", 1, null, 10, null);
var female = total with { DisaggregationSetId = 2, NumericValue = 6 };
var male = total with { DisaggregationSetId = 3, NumericValue = 4 };
var rules = new[] { new IndicatorValueRule(10, "minimum five", "error", 5, null) };

Expect(DatapointValidation.Validate(total, indicator, year, sets, [], [female, male]).Count == 0, "Matching disaggregation totals should pass.");
Expect(Has(DatapointValidation.Validate(total with { NumericValue = 9 }, indicator, year, sets, [], [female, male]), "DISAGG_TOTAL_MISMATCH"), "Inconsistent disaggregation totals must fail.");
Expect(Has(DatapointValidation.Validate(male with { NumericValue = 5 }, indicator, year, sets, [], [total, female, male]), "DISAGG_EXCEEDS_TOTAL"), "Disaggregated values cannot exceed the total.");
Expect(DatapointValidation.Validate(male, indicator, year, sets, [], [total, female, male]).Count == 0, "An updated value must not be counted twice.");
Expect(Has(DatapointValidation.Validate(total with { NumericValue = 4 }, indicator, year, sets, rules, []), "VALIDATION_RULE_BREACH"), "Indicator bounds must be enforced.");
Expect(Has(DatapointValidation.Validate(total with { NumericValue = -1 }, indicator, year, sets, [], []), "NUMERIC_NON_NEGATIVE"), "Negative values must fail.");
Expect(Has(DatapointValidation.Validate(total with { NumericValue = 101 }, indicator with { Measure = 2 }, year, sets, [], []), "PCT_OUT_OF_RANGE"), "Percentages above 100 must fail.");
Expect(Has(DatapointValidation.Validate(total with { TextValue = "   " }, indicator with { Measure = 5 }, year, sets, [], []), "QUALITATIVE_TEXT_REQUIRED"), "Qualitative values require narrative text.");
Expect(Has(DatapointValidation.Validate(total with { Kind = "baseline" }, indicator, year with { End = Date("2026-06-30") }, sets, [], []), "BASELINE_CALENDAR_YEAR"), "Baselines require a calendar year.");
Expect(Has(DatapointValidation.Validate(total, indicator, year with { IndicatorId = 11 }, sets, [], []), "PERIOD_INDICATOR_MISMATCH"), "A period from another indicator must fail.");
Expect(Has(DatapointValidation.Validate(total with { DisaggregationSetId = 99 }, indicator, year, sets, [], []), "DISAGG_SET_NOT_FOUND"), "Unknown disaggregation sets must fail.");
Expect(Has(DatapointValidation.Validate(total with { Kind = "other" }, indicator, year, sets, [], []), "INVALID_DATAPOINT_KIND"), "Invalid kinds must fail.");
Expect(Has(DatapointValidation.Validate(total, null, year, sets, [], []), "FK_MISSING"), "A missing indicator must fail.");
Expect(DatapointValidation.Validate(total, indicator, year, sets, [], [female, male with { LocationId = 2 }]).Any(error => error.Code == "DISAGG_TOTAL_MISMATCH"), "Values in other locations must not be included in the sum.");

var identityId = Guid.NewGuid();
var otherId = Guid.NewGuid();
var config = new Microsoft.Extensions.Configuration.ConfigurationBuilder()
    .AddInMemoryCollection(new Dictionary<string, string?> { ["NEON_AUTH_BASE_URL"] = "https://auth.example.test/auth" }).Build();
var authHandler = new FakeAuthHandler();
var accounts = new FakeAccountStatus();
var verifier = new Meridian.Api.NeonSessionVerifier(new HttpClient(authHandler), config, accounts);
var session = $"{{\"user\":{{\"id\":\"{identityId}\"}},\"session\":{{\"userId\":\"{identityId}\",\"expiresAt\":\"{DateTimeOffset.UtcNow.AddHours(1):O}\",\"impersonatedBy\":null}}}}";
authHandler.Body = session;
Expect((await verifier.VerifyAsync(null, default)).Status == Meridian.Api.SessionStatus.Unauthenticated && authHandler.Calls == 0, "Missing credentials must never call the identity provider.");
Expect((await verifier.VerifyAsync("signed-cookie", default)).UserId == identityId && accounts.LastUserId == identityId, "A valid provider session and active account must authenticate.");
Expect(authHandler.LastCookie == "__Secure-neon-auth.session_token=signed-cookie" && authHandler.LastUri!.EndsWith("/get-session?disableCookieCache=true"), "Only the session cookie should be sent to the configured session endpoint.");
accounts.Active = false;
Expect((await verifier.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unauthenticated, "Inactive accounts must be denied.");
accounts.Active = true;
authHandler.Body = session.Replace(identityId.ToString(), otherId.ToString(), StringComparison.Ordinal).Replace($"\"userId\":\"{otherId}\"", $"\"userId\":\"{identityId}\"", StringComparison.Ordinal);
Expect((await verifier.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unauthenticated, "Mismatched user and session identities must be denied.");
authHandler.Body = session.Replace("\"impersonatedBy\":null", $"\"impersonatedBy\":\"{otherId}\"", StringComparison.Ordinal);
Expect((await verifier.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unauthenticated, "Impersonated sessions must be denied.");
authHandler.Body = $"{{\"user\":{{\"id\":\"{identityId}\"}},\"session\":{{\"userId\":\"{identityId}\",\"expiresAt\":\"{DateTimeOffset.UtcNow.AddHours(-1):O}\"}}}}";
Expect((await verifier.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unauthenticated, "Expired sessions must be denied.");
authHandler.Body = "null";
Expect((await verifier.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unauthenticated, "Invalid provider sessions must be denied.");
authHandler.Body = "{";
Expect((await verifier.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unavailable, "Malformed provider responses must fail closed.");
authHandler.Status = System.Net.HttpStatusCode.Unauthorized;
Expect((await verifier.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unauthenticated, "Provider rejection must deny access.");
authHandler.Status = System.Net.HttpStatusCode.ServiceUnavailable;
Expect((await verifier.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unavailable, "Provider errors must fail closed.");
Expect((await verifier.VerifyAsync("bad;cookie", default)).Status == Meridian.Api.SessionStatus.Unauthenticated, "Injected cookie separators must be denied.");
var unconfigured = new Meridian.Api.NeonSessionVerifier(new HttpClient(authHandler), new ConfigurationBuilder().Build(), accounts);
Expect((await unconfigured.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unavailable, "Missing provider configuration must fail closed.");
authHandler.Status = System.Net.HttpStatusCode.OK;
authHandler.Body = session;
accounts.Unavailable = true;
Expect((await verifier.VerifyAsync("signed-cookie", default)).Status == Meridian.Api.SessionStatus.Unavailable, "Account lookup errors must fail closed.");

var rates = new[]
{
    new ExchangeRate("EUR", "USD", Date("2026-01-01"), 2m),
    new ExchangeRate("EUR", "USD", Date("2026-03-01"), 3m),
    new ExchangeRate("USD", "GBP", Date("2026-01-01"), 0.5m),
    new ExchangeRate("USD", "GBP", Date("2026-03-01"), 0.25m)
};
Expect(FinanceCalculations.ConvertCurrency(10, "EUR", "EUR", Date("2026-02-01"), []) == 10, "Same-currency conversion must not require an exchange rate.");
Expect(FinanceCalculations.ConvertCurrency(10, "EUR", "USD", Date("2026-02-01"), rates) == 20, "Conversion must use the latest rate not later than the value date.");
Expect(FinanceCalculations.ConvertCurrency(10, "EUR", "GBP", Date("2026-02-01"), rates) == 10, "Cross rates must use only rates valid on the value date.");
try
{
    FinanceCalculations.ConvertCurrency(10, "JPY", "USD", Date("2026-02-01"), rates);
    throw new Exception("Missing exchange rates must not silently use a 1:1 rate.");
}
catch (InvalidOperationException) { }
var budgets = new[]
{
    new ProjectBudget(1, 1, Date("2026-01-01"), Date("2026-12-31"), "USD", Date("2026-02-01"), 100),
    new ProjectBudget(1, 2, Date("2026-01-01"), Date("2026-12-31"), "EUR", Date("2026-02-01"), 100),
    new ProjectBudget(2, 2, Date("2026-01-01"), Date("2026-12-31"), "USD", Date("2026-02-01"), 999)
};
var transactions = new[]
{
    new ProjectTransaction(1, 1, "USD", Date("2026-02-01"), 300),
    new ProjectTransaction(1, 2, "USD", Date("2026-02-01"), 100),
    new ProjectTransaction(1, 3, "USD", Date("2026-02-01"), 25),
    new ProjectTransaction(1, 4, "EUR", Date("2026-02-01"), 20),
    new ProjectTransaction(2, 4, "USD", Date("2026-02-01"), 900)
};
var funding = FinanceCalculations.SummarizeFunding(1, "USD", budgets, transactions, rates);
Expect(funding == new FundingTotals(200, 300, 100, 25, 40, 20, 25), "Funding totals must use revised budgets, dated FX and only the selected project.");
Expect(FinanceCalculations.SummarizeFunding(3, "USD", budgets, transactions, rates) == new FundingTotals(0, 0, 0, 0, 0, 0, 0), "Empty project funding must not divide by zero.");
try
{
    FinanceCalculations.SummarizeFunding(1, "USD", budgets.Concat([budgets[1]]), transactions, rates);
    throw new Exception("Ambiguous effective budgets must not be selected arbitrarily.");
}
catch (InvalidOperationException) { }

var csv = TabularInput.Parse("name,value,note\r\n\"Smith, A.\",42,\"first\nsecond\"\r\n\"A \"\"quote\"\"\",,ok");
Expect(csv.Headers.SequenceEqual(["name", "value", "note"]) && csv.Rows.Count == 2, "CSV headers and rows must be preserved.");
Expect(csv.Rows[0]["name"] == "Smith, A." && csv.Rows[0]["note"] == "first\nsecond" && csv.Rows[1]["name"] == "A \"quote\"", "Quoted CSV fields must preserve commas, line breaks, and escaped quotes.");
var json = TabularInput.Parse("[{\"a\":1,\"b\":true},{\"a\":null,\"c\":\"text\"}]");
Expect(json.Headers.SequenceEqual(["a", "b", "c"]) && json.Rows[0]["c"] == "" && json.Rows[1]["a"] == "" && json.Rows[0]["b"] == "true", "JSON columns must be combined and missing or null values normalized.");
Expect(TabularInput.Parse("{\"value\":0}").Rows[0]["value"] == "0", "A single JSON object must be accepted.");
Expect(TabularInput.Parse("").Rows.Count == 0, "Empty imports must not create rows.");
foreach (var invalid in new[] { "a,a\n1,2", "a,b\n1", "a\n\"unterminated", "a\n\"quoted\"suffix", "[{\"a\":1,\"a\":2}]", "[{\"a\":{}}]", "[1]", "[{broken]", "a\n" + new string('x', TabularInput.MaxCellLength + 1), new string('x', TabularInput.MaxPayloadBytes + 1) })
{
    try
    {
        TabularInput.Parse(invalid);
        throw new InvalidOperationException("Invalid import must be rejected.");
    }
    catch (FormatException) { }
}

var dimensions = new[] { new IndicatorDimension(1, "sex", true), new IndicatorDimension(2, "age", true) };
var dimensionOptions = new[] { new DimensionOption(20, 1, "female"), new DimensionOption(10, 2, "y15t24"), new DimensionOption(30, 1, "male") };
var normalized = DimensionNormalization.Normalize(new Dictionary<string, string> { ["sex"] = " Mujer ", ["age"] = "15-24 yrs" }, dimensions, dimensionOptions);
Expect(normalized.Errors.Count == 0 && normalized.CanonicalKey == "10,20", "Synonyms must resolve against the indicator's options in canonical order.");
Expect(Has(DimensionNormalization.Normalize(new Dictionary<string, string> { ["sex"] = "female" }, dimensions, dimensionOptions).Errors, "DIMENSION_REQUIRED"), "Missing required dimensions must fail.");
Expect(Has(DimensionNormalization.Normalize(new Dictionary<string, string> { ["sex"] = "unknown", ["age"] = "youth" }, dimensions, dimensionOptions).Errors, "DIMENSION_UNKNOWN_VALUE"), "Unknown dimension values must fail.");
Expect(Has(DimensionNormalization.Normalize(new Dictionary<string, string> { ["sex"] = "female", ["age"] = "youth", ["disability"] = "yes" }, dimensions, dimensionOptions).Errors, "DIMENSION_UNDECLARED"), "Undeclared dimensions must fail.");
Expect(Has(DimensionNormalization.Normalize(new Dictionary<string, string> { ["sex"] = "female", ["age"] = "youth" }, dimensions, dimensionOptions.Where(option => option.Code != "female").ToArray()).Errors, "DIMENSION_OPTION_UNAVAILABLE"), "Missing canonical options must fail instead of choosing a fallback.");
Expect(Has(DimensionNormalization.Normalize(new Dictionary<string, string> { ["sex"] = "female", ["age"] = "youth" }, dimensions, dimensionOptions.Concat([new DimensionOption(40, 1, "female")]).ToArray()).Errors, "DIMENSION_OPTION_UNAVAILABLE"), "Ambiguous canonical options must fail.");

Console.WriteLine("All domain, finance, identity, import and connection configuration checks passed.");

sealed class FakeAuthHandler : HttpMessageHandler
{
    public string Body { get; set; } = "null";
    public System.Net.HttpStatusCode Status { get; set; } = System.Net.HttpStatusCode.OK;
    public int Calls { get; private set; }
    public string? LastCookie { get; private set; }
    public string? LastUri { get; private set; }
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Calls++;
        LastCookie = request.Headers.GetValues("Cookie").Single();
        LastUri = request.RequestUri!.ToString();
        return Task.FromResult(new HttpResponseMessage(Status) { Content = new StringContent(Body) });
    }
}

sealed class FakeAccountStatus : Meridian.Api.IAccountStatusReader
{
    public bool Active { get; set; } = true;
    public bool Unavailable { get; set; }
    public Guid? LastUserId { get; private set; }
    public Task<bool> IsActiveAsync(Guid userId, CancellationToken cancellationToken)
    {
        if (Unavailable) throw new TimeoutException();
        LastUserId = userId;
        return Task.FromResult(Active);
    }
}
