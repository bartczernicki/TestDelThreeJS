using System.Globalization;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace TestDelThreeJS.Pages;

public class SystemOneModel : PageModel
{
    private const string SnapshotCommit = "8913a12151d278229613e5f5d498013b166fc335";
    private const string Repository = "https://github.com/bartczernicki/SystemOneDecisionsConsole";
    private const string Readme = Repository + "/blob/" + SnapshotCommit + "/README.MD";

    public string SourceCommit => SnapshotCommit;

    public string RepositoryUrl => Repository;

    public string SourceUrl => Readme;

    public string SourceCommitUrl => Repository + "/tree/" + SnapshotCommit;

    // Probabilities illustrate the README examples; they are not measured model results.
    public IReadOnlyList<DecisionPrimitive> Modes { get; } = CreateModes();

    public void OnGet()
    {
    }

    private static IReadOnlyList<DecisionPrimitive> CreateModes()
    {
        var choiceOutcomes = Array.AsReadOnly<DecisionOutcome>(
        [
            new("Billing", 0.95),
            new("Technical", 0.03),
            new("Shipping", 0.02)
        ]);
        var yesNoOutcomes = Array.AsReadOnly<DecisionOutcome>(
        [
            new("Yes", 0.90),
            new("No", 0.10)
        ]);
        var scoreOutcomes = Array.AsReadOnly<DecisionOutcome>(
        [
            new("Cosmetic", 0.10),
            new("Workaround", 0.70),
            new("Fully blocked", 0.20)
        ]);
        var expectedScore = scoreOutcomes.Select((outcome, index) => outcome.Probability * index).Sum();
        var scoreDisplay = expectedScore.ToString("0.0", CultureInfo.InvariantCulture) + " / " + (scoreOutcomes.Count - 1);

        return Array.AsReadOnly<DecisionPrimitive>(
        [
            new("choice", "Choice", "Select a category",
                "Compare a fixed set of options and return one category with the probability of every alternative.",
                "A customer reports two charges for one purchase.",
                "Which department should handle this request?",
                choiceOutcomes.MaxBy(outcome => outcome.Probability)!.Label, "Selected category",
                "Billing has the largest illustrative probability. The complete distribution also preserves the less likely alternatives.",
                "Routing, classification, and selecting an alternative",
                "criteria object", "choices array", true, choiceOutcomes,
                Readme + "#choice-select-one-option"),
            new("yes-no", "Yes/No", "Estimate a condition",
                "Estimate whether a stated condition is true and retain the uncertainty as a probability.",
                "A customer reports two charges for one purchase.",
                "Does the customer report a duplicate charge?",
                yesNoOutcomes[0].Probability.ToString("0%", CultureInfo.InvariantCulture), "Probability of Yes",
                "P(No) = 1 − P(Yes). This example reports both probabilities without applying a threshold that turns them into a boolean decision.",
                "Condition checks, forecasts, and decision-rule inputs",
                "noul", "predicate", false, yesNoOutcomes,
                Readme + "#yesno-noul--predicate"),
            new("score", "Score", "Rate an ordered rubric",
                "Distribute probability across ordered levels and summarize them with a weighted score.",
                "CSV export fails in Safari, but works in Chrome.",
                "How severe is the export failure?",
                scoreDisplay, "Probability-weighted score",
                "0 × 0.10 + 1 × 0.70 + 2 × 0.20 = " + expectedScore.ToString("0.0", CultureInfo.InvariantCulture) + ". Levels start at zero, so the score ranges from 0 to 2 and can fall between levels.",
                "Severity, prioritization, and rubric-based evaluation",
                "criteria array", "levels array", true, scoreOutcomes,
                Readme + "#score-rate-against-ordered-levels")
        ]);
    }
}

public sealed record DecisionPrimitive(
    string Id,
    string Title,
    string Subtitle,
    string Description,
    string ExampleInput,
    string Question,
    string ResultValue,
    string ResultLabel,
    string Explanation,
    string BestFor,
    string SystemOneShape,
    string DecisionsShape,
    bool HasConfidence,
    IReadOnlyList<DecisionOutcome> Outcomes,
    string SourceUrl);

public sealed record DecisionOutcome(string Label, double Probability);
