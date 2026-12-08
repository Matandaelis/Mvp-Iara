namespace Meridian.Api.Domain;

public sealed record ExchangeRate(string FromCurrency, string ToCurrency, DateOnly RateDate, decimal Rate);
public sealed record ProjectBudget(int ProjectId, int Type, DateOnly PeriodStart, DateOnly PeriodEnd, string Currency, DateOnly ValueDate, decimal Value);
public sealed record ProjectTransaction(int ProjectId, int Type, string Currency, DateOnly ValueDate, decimal Value);
public sealed record FundingTotals(decimal BudgetTotal, decimal IncomingFunds, decimal Committed, decimal Disbursed, decimal Spent, decimal BurnRatePercent, decimal DisbursementRatePercent);

public static class FinanceCalculations
{
    public static decimal ConvertCurrency(decimal amount, string from, string to, DateOnly date, IEnumerable<ExchangeRate> rates)
    {
        if (string.Equals(from, to, StringComparison.Ordinal)) return amount;
        var available = rates.Where(rate => rate.RateDate <= date && rate.Rate > 0).ToArray();
        decimal? Latest(string source, string destination) => available
            .Where(rate => rate.FromCurrency == source && rate.ToCurrency == destination)
            .OrderByDescending(rate => rate.RateDate)
            .Select(rate => (decimal?)rate.Rate)
            .FirstOrDefault();

        var direct = Latest(from, to);
        if (direct is not null) return amount * direct.Value;
        var toUsd = Latest(from, "USD");
        var fromUsd = Latest("USD", to);
        if (toUsd is not null && fromUsd is not null) return amount * toUsd.Value * fromUsd.Value;
        throw new InvalidOperationException($"No exchange rate available for {from} to {to} on {date:yyyy-MM-dd}.");
    }

    public static FundingTotals SummarizeFunding(int projectId, string currency, IEnumerable<ProjectBudget> budgets,
        IEnumerable<ProjectTransaction> transactions, IEnumerable<ExchangeRate> rates)
    {
        var exchangeRates = rates.ToArray();
        var effectiveBudgets = budgets.Where(budget => budget.ProjectId == projectId)
            .GroupBy(budget => (budget.PeriodStart, budget.PeriodEnd))
            .Select(group =>
            {
                var highestType = group.Max(budget => budget.Type);
                var selected = group.Where(budget => budget.Type == highestType).ToArray();
                if (selected.Length != 1)
                    throw new InvalidOperationException("More than one effective budget exists for the same period.");
                return selected[0];
            });
        var budgetTotal = effectiveBudgets.Sum(budget => ConvertCurrency(budget.Value, budget.Currency, currency, budget.ValueDate, exchangeRates));
        var projectTransactions = transactions.Where(transaction => transaction.ProjectId == projectId).ToArray();
        decimal SumType(int type) => projectTransactions.Where(transaction => transaction.Type == type)
            .Sum(transaction => ConvertCurrency(transaction.Value, transaction.Currency, currency, transaction.ValueDate, exchangeRates));
        var incoming = SumType(1);
        var committed = SumType(2);
        var disbursed = SumType(3);
        var spent = SumType(4);
        static decimal RoundWhole(decimal value) => decimal.Floor(value + 0.5m);
        static decimal RoundOne(decimal value) => decimal.Round(value, 1, MidpointRounding.AwayFromZero);
        return new(RoundWhole(budgetTotal), RoundWhole(incoming), RoundWhole(committed), RoundWhole(disbursed), RoundWhole(spent),
            budgetTotal > 0 ? RoundOne(100 * spent / budgetTotal) : 0,
            committed > 0 ? RoundOne(100 * disbursed / committed) : 0);
    }
}
