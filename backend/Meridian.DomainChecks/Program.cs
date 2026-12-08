using Meridian.Api.Domain;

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

Console.WriteLine("All domain and connection configuration checks passed.");
